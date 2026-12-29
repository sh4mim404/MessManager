#!/usr/bin/env bash
set -euo pipefail

# No project ref, access token, or remote database URL is accepted here.
# Supabase CLI v3 targets the local stack by default; this script never uses --remote.
if [[ ! -f supabase/config.jsonc && ! -f supabase/config.toml ]]; then
  supabase init
fi

cleanup() {
  supabase stop --no-backup >/dev/null 2>&1 || true
}
trap cleanup EXIT

SUPABASE_START_LOG="${RUNNER_TEMP:-/tmp}/mess-manager-supabase-start.log"
if ! supabase start >"$SUPABASE_START_LOG" 2>&1; then
  grep -Ei 'error|failed|fatal' "$SUPABASE_START_LOG" | tail -n 30 || true
  exit 1
fi
echo "Disposable local Supabase stack started (service credentials kept out of CI logs)."
echo "Resetting the disposable local database and applying existing migrations."
supabase db reset

echo "Installing the PostgreSQL client for local-only fixture loading."
sudo apt-get update
sudo apt-get install -y postgresql-client

DB_URL="$(supabase status -o env | sed -n 's/^DB_URL=//p' | head -n 1 | tr -d '"')"
if [[ -z "$DB_URL" ]]; then
  echo "Could not obtain the disposable local Supabase DB_URL." >&2
  exit 1
fi

echo "Seeding throwaway Auth/profile fixtures into the local database."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/proposals/multi_mess_local_setup.sql
echo "Applying the non-production tenant expansion proposal locally."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/proposals/20261229_multi_mess_expand.proposal.sql
echo "Re-running additive backfill to verify idempotency (no overwrite or duplicate rows)."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/proposals/20261229_multi_mess_expand.proposal.sql
echo "Applying the additive tenant enforcement proposal to the disposable local database."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/proposals/20261229_multi_mess_enforcement.proposal.sql
echo "Running pgTAP tenant RLS and audit tests against the local stack only."
timeout 180s supabase test db
echo "Running concurrent last-Admin demotion and deletion checks on the disposable local database."
bash scripts/test-multi-mess-concurrency.sh "$DB_URL"
echo "Verifying unsafe rollback aborts while an extra tenant exists."
ROLLBACK_PROBE_ID="eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"
psql "$DB_URL" -v ON_ERROR_STOP=1 -c "insert into public.messes(id,name,created_by) values('$ROLLBACK_PROBE_ID','Rollback Guard Probe','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1')" >/dev/null
set +e
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/proposals/20261229_multi_mess_rollback.proposal.sql > "${RUNNER_TEMP:-/tmp}/mess-manager-unsafe-rollback.log" 2>&1
unsafe_rollback_status=$?
set -e
if [[ "$unsafe_rollback_status" -eq 0 ]]; then
  echo "FAIL: unsafe rollback unexpectedly succeeded." >&2
  exit 1
fi
if ! grep -q "Rollback refused: another tenant exists" "${RUNNER_TEMP:-/tmp}/mess-manager-unsafe-rollback.log"; then
  cat "${RUNNER_TEMP:-/tmp}/mess-manager-unsafe-rollback.log" >&2
  echo "FAIL: unsafe rollback aborted for an unexpected reason." >&2
  exit 1
fi
if [[ "$(psql "$DB_URL" -Atqc "select count(*) from public.messes")" != "2" ]]; then
  echo "FAIL: unsafe rollback changed the schema before aborting." >&2
  exit 1
fi
psql "$DB_URL" -v ON_ERROR_STOP=1 -c "delete from public.messes where id='$ROLLBACK_PROBE_ID'" >/dev/null
echo "PASS: unsafe rollback refused without dropping tenant tables."
echo "Running the guarded rollback against the disposable local schema."
psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/proposals/20261229_multi_mess_rollback.proposal.sql
if [[ "$(psql "$DB_URL" -Atqc "select to_regclass('public.messes') is null")" != "t" ]]; then
  echo "Guarded rollback did not remove the isolated proposal tables." >&2
  exit 1
fi
