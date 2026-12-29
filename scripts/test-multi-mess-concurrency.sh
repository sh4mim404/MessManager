#!/usr/bin/env bash
set -euo pipefail

DB_URL="${1:-${DB_URL:-}}"
if [[ -z "$DB_URL" ]]; then
  echo "A disposable local Supabase DB_URL is required." >&2
  exit 2
fi

MESS_ID='ffffffff-ffff-ffff-ffff-ffffffffffff'
ADMIN_A='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1'
ADMIN_B='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'
LOG_A="${RUNNER_TEMP:-/tmp}/mess-manager-race-a.log"
LOG_B="${RUNNER_TEMP:-/tmp}/mess-manager-race-b.log"

cleanup() {
  psql "$DB_URL" -v ON_ERROR_STOP=1 >/dev/null <<SQL || true
alter table public.mess_tenant_audit_log disable trigger user;
delete from public.mess_tenant_audit_log where mess_id='$MESS_ID';
alter table public.mess_tenant_audit_log enable trigger user;
delete from public.mess_tenant_offline_ops where mess_id='$MESS_ID';
delete from public.mess_tenant_invites where mess_id='$MESS_ID';
delete from public.mess_tenant_state where mess_id='$MESS_ID';
alter table public.mess_memberships disable trigger user;
delete from public.mess_memberships where mess_id='$MESS_ID';
alter table public.mess_memberships enable trigger user;
delete from public.messes where id='$MESS_ID';
SQL
}
trap cleanup EXIT

psql "$DB_URL" -v ON_ERROR_STOP=1 >/dev/null <<SQL
insert into public.messes(id,name,created_by) values('$MESS_ID','Concurrent Admin Guard Test','$ADMIN_A');
insert into public.mess_memberships(mess_id,user_id,role,status,permissions,joined_at)
values
 ('$MESS_ID','$ADMIN_A','admin','active','{}'::jsonb,now()),
 ('$MESS_ID','$ADMIN_B','admin','active','{}'::jsonb,now());
insert into public.mess_tenant_state(mess_id,data,revision)
values('$MESS_ID',jsonb_build_object(
 'members','[]'::jsonb,'meals','[]'::jsonb,'deposits','[]'::jsonb,
 'expenses','[]'::jsonb,'settings','{}'::jsonb,'history','[]'::jsonb,
 'nextId',1,'month','2026-12','preparerName',''
),0);
SQL

run_race() {
  local label="$1"
  local sql_a="$2"
  local sql_b="$3"
  psql "$DB_URL" -v ON_ERROR_STOP=1 -c "begin; $sql_a; select pg_sleep(1.5); commit;" >"$LOG_A" 2>&1 &
  local pid_a=$!
  psql "$DB_URL" -v ON_ERROR_STOP=1 -c "begin; $sql_b; select pg_sleep(1.5); commit;" >"$LOG_B" 2>&1 &
  local pid_b=$!
  local status_a=0 status_b=0
  set +e
  wait "$pid_a"; status_a=$?
  wait "$pid_b"; status_b=$?
  set -e
  if ! { [[ "$status_a" -eq 0 && "$status_b" -ne 0 ]] || [[ "$status_a" -ne 0 && "$status_b" -eq 0 ]]; }; then
    echo "FAIL: $label should allow exactly one concurrent operation (exit codes $status_a/$status_b)." >&2
    cat "$LOG_A" "$LOG_B" >&2
    return 1
  fi
  echo "PASS: $label serialized; exactly one operation succeeded."
}

run_race "concurrent Admin demotion" \
 "update public.mess_memberships set role='user' where mess_id='$MESS_ID' and user_id='$ADMIN_A'" \
 "update public.mess_memberships set role='user' where mess_id='$MESS_ID' and user_id='$ADMIN_B'"

active_admins="$(psql "$DB_URL" -Atqc "select count(*) from public.mess_memberships where mess_id='$MESS_ID' and role='admin' and status='active'")"
if [[ "$active_admins" != "1" ]]; then
  echo "FAIL: concurrent demotion left $active_admins active Admins; expected exactly one." >&2
  exit 1
fi

psql "$DB_URL" -v ON_ERROR_STOP=1 -c "update public.mess_memberships set role='admin' where mess_id='$MESS_ID'" >/dev/null
run_race "concurrent Admin membership deletion" \
 "delete from public.mess_memberships where mess_id='$MESS_ID' and user_id='$ADMIN_A'" \
 "delete from public.mess_memberships where mess_id='$MESS_ID' and user_id='$ADMIN_B'"

remaining="$(psql "$DB_URL" -Atqc "select count(*) from public.mess_memberships where mess_id='$MESS_ID' and role='admin' and status='active'")"
members="$(psql "$DB_URL" -Atqc "select count(*) from public.mess_memberships where mess_id='$MESS_ID'")"
if [[ "$remaining" != "1" || "$members" != "1" ]]; then
  echo "FAIL: concurrent deletion left $remaining Admins / $members memberships; expected 1/1." >&2
  exit 1
fi
echo "PASS: concurrent demotion and deletion never remove the last active Admin."
