# Multi-Mess Architecture Proposal (Single-Mess Safe Expansion)

Status: **design only — not production-ready; do not apply the SQL proposal to any live project**.

## Current boundary

The deployed application is still a single-mess product. `public.mess_state` has the fixed key `id = 1` and stores the complete ledger as one JSONB document. `mess_profiles` stores a global account role/status, `mess_user_permissions` stores one global permission document per user, and `mess_audit_log` is append-only for the shared ledger. The browser offline queue is keyed by authenticated user, not by mess. These structures cannot safely represent two independent messes for one account.

The existing accounting calculations, JSON record IDs, ownership checks, default-deny permission behavior, append-only audit history, and offline merge/tombstone semantics must remain unchanged for the legacy tenant.

## Target data model

- `messes`: one row per tenant; immutable UUID, display name, creator, lifecycle status, timestamps.
- `mess_memberships`: composite primary key `(mess_id,user_id)`; per-tenant role, status, permission JSON, inviter/joined timestamps. A user's role in Mess A must never grant authority in Mess B.
- `mess_tenant_state`: one ledger snapshot per mess with `mess_id` primary key, JSONB data, monotonic revision, updated_at. This is an expand-phase copy of the existing ledger, not a rewrite of accounting formulas.
- `mess_tenant_audit_log`: append-only events with `mess_id`, actor UUID/role/name snapshot, action, record type/id, before/after payload, revision and database timestamp. No client INSERT/UPDATE/DELETE.
- Optional later normalized tables for members, meals, deposits and expenses are explicitly out of scope for the first tenant split.

Account profile data remains in `mess_profiles`. Global profile identity and per-mess membership/permissions are separate concepts.

## Authorization model

1. Every tenant-owned row carries a non-null `mess_id`; no implicit default tenant is accepted by write APIs.
2. RLS is enabled on every exposed tenant table. Policies use both authenticated identity and membership for the exact `mess_id`.
3. Authorization helpers live in a non-exposed `private` schema, use fully-qualified names and `search_path = ''`, explicitly require `auth.uid()`, and expose only boolean membership/permission results. Revoke EXECUTE from `public` and `anon`; grant only what authenticated RLS policies require.
4. Membership permissions are default-deny. Only an active Admin membership in the same mess can manage that mess's members, roles, permissions, or tenant settings. User-editable `user_metadata` is never an authorization source.
5. UPDATE policies require both USING and WITH CHECK. INSERT must bind `mess_id` to a tenant the actor can administer. A client cannot change `mess_id`, actor identity, role, or owner IDs to escape a tenant.
6. Preserve current per-record ownership checks for User changes. The existing permission matrix must be evaluated against the membership for the row's tenant, not the user's global profile.
7. Serialize Admin membership demotion/deletion per tenant and prevent removal/disablement of the last active Admin. A blocked attempt should itself be audited without mutating the membership.
8. Audit writes are trigger-only; tenant admins can read only their own tenant's audit rows. No tenant can read another tenant's history.

## Backup / restore

A tenant backup is versioned and includes `messId`, schema version, exported timestamp, ledger snapshot, and revision metadata. Export authorization is checked against that tenant's membership. Restore is Admin-only for the selected tenant, validates the entire payload and tenant identity before any write, increments revision atomically, and appends a RESTORE audit event. Restore never imports another tenant's audit rows or membership records. A restore preview/dry-run must show counts and totals before confirmation.

## Offline queue

Change the storage key from user-only to a composite account+tenant key, e.g. `mess-manager-pending-sync-v2:<userId>:<messId>`. Each queued item stores `userId`, `messId`, snapshot UUID, schema version, base revision, base snapshot and local state. On account or tenant switch, only that exact queue may be read/flushed. The server re-checks membership and permissions on every flush; client-side queue ownership is not authorization. A stale base revision must use the existing three-way merge/tombstone rules; missing baseline means preserve the queue and report conflict, never overwrite server state. Idempotency uses snapshot UUID plus tenant ID.

## Backward-compatible migration (expand / verify / cutover)

1. **No production execution in this task.** Use a throwaway local Supabase stack or free public-repository CI runner with ephemeral containers. Never use a Supabase paid branch or create a cloud project that could incur compute charges.
2. Expand only: create new tenant tables and private authorization helpers; leave all existing tables, policies, triggers and app paths untouched.
3. In a transaction, create exactly one legacy tenant using the existing `mess_state(id=1)`. Seed one membership per existing `mess_profiles` row, mapping role/status and copying the existing `mess_user_permissions.permissions` JSON. Do not select or invent a production owner from outside the existing active Admin set. Abort if no active Admin exists or if the source state row is missing.
4. Copy the existing `mess_state.data` and `revision` byte-for-byte into `mess_tenant_state`. Record a migration marker and row counts/checksum. Never delete or rewrite the legacy source row.
5. Run isolated integration tests: two tenants, shared user with different roles, tenant boundary reads/writes, default-deny, ownership, last-admin protection, immutable audit, tenant-specific backup/restore, queue isolation and concurrent revision conflicts.
6. Deploy application code with a server-side and client-side feature flag defaulting to **false**. False means the existing Single-Mess code path and schema remain authoritative. Do not enable for any account until authenticated smoke tests pass in an isolated environment.
7. Verify legacy and tenant snapshots match by canonical JSON checksum and accounting totals. Test dual-read in isolation. Only after explicit approval may a later change switch reads/writes for production.

## Rollback

- Before any tenant data is created: disable the flag, stop tenant writes, and drop only the newly created proposal tables/functions in reverse dependency order. Keep all legacy objects untouched.
- After any tenant has real data: **do not drop tenant tables or attempt destructive reverse migration**. Disable the feature flag, make the legacy path authoritative, preserve tenant tables and backups, and prepare a separately reviewed reconciliation/export plan. A rollback must never merge tenant ledgers into `mess_state(id=1)` automatically.
- `supabase/proposals/20261229_multi_mess_rollback.proposal.sql` is a local-only guarded rollback script. It refuses rollback if another tenant exists, audit activity exists, the copied state differs, or memberships/permissions have changed; it drops only the proposal tables/functions and never touches the legacy source.
- The proposal SQL intentionally has no automatic production rollback and is not in `supabase/migrations`.

## Test coverage required before implementation

- RLS matrix: anonymous denied; non-member denied; active User sees only member tenant; Admin of A cannot read/write B; same user can have distinct roles/permissions in A and B.
- Write matrix: default-deny for every permission key; add/edit/delete require the matching tenant permission and existing ownership rules; changing tenant/owner/actor IDs is rejected.
- Membership: only same-tenant Admin manages membership; last active Admin cannot be demoted, disabled or deleted; concurrent last-admin attempts serialize.
- Audit: every state/membership/security event has tenant ID and server timestamp; no direct client insert/update/delete; cross-tenant reads denied.
- Backup: export and restore are tenant-scoped; User restore denied; invalid/wrong-tenant backup is rejected atomically; restore produces an audit event.
- Offline: account/tenant switch cannot expose or flush another queue; stale revisions preserve local data and use merge/tombstone rules; missing baseline never overwrites remote.
- Accounting: run the existing accounting regression suite unchanged against each tenant fixture; formulas and rounding must be byte-for-byte behaviorally equivalent.

## Gate / decision

A feature implementation is **not safe yet**. This PR adds a free ephemeral local Supabase CI runner (GitHub-hosted runner plus a disposable local Docker stack; no cloud project or branch) and PostgreSQL RLS tests for tenant visibility, per-tenant Admin roles, cross-tenant writes, membership updates, default-deny permissions and append-only audit behavior. The SQL proposal remains a review artifact, not a production migration. Remaining gates are real integration coverage for per-record ownership triggers, last-Admin concurrency, audit event capture, backup/restore, offline queue reconciliation and rollback; only then implement the feature behind the disabled-by-default flag in a separate PR and run authenticated isolated smoke tests.

## Tenant-aware implementation specification (proposal completion)

### Per-record ownership and Permission Matrix
The legacy ledger stores JSON collections: members, meals, deposits and expenses. Its existing ownership contract is defined by ownerUserId and public.mess_owned_array_change_allowed(old_rows,new_rows). Tenant mode must preserve that exact diff behavior while resolving role and permission from mess_memberships for the selected mess, never from account-global mess_profiles or global permission JSON.

For every state write, one transaction must lock the selected tenant-state row, compare base_revision with the current revision, require active membership in that exact tenant, validate the four collection arrays and unique record IDs, then evaluate each changed collection against its matching permission key. New User records must have ownerUserId equal to auth.uid(); edits/deletes must target records already owned by that same user; legacy records without ownerUserId remain Admin-only. Missing, false, null, unknown or malformed permissions deny. Settings, backup export/restore, month/preparer, history, nextId and unknown JSON keys must retain the current Single-Mess semantics but be mapped to explicit tenant permission keys. Changing mess_id, actor, owner, role, permissions or client revision is rejected. The enforcement point is a server-side private.enforce_tenant_state_permissions() trigger; formulas and current Single-Mess trigger remain untouched.

### Concurrency-safe last Admin
All membership role/status changes and deletes pass through private.guard_last_mess_admin(). Acquire a transaction-scoped advisory lock derived from the tenant UUID before counting active Admin memberships. If the mutation would leave zero active Admins, append LAST_ADMIN_PROTECTION_BLOCK in the same transaction and cancel the mutation. A plain COUNT without serialization is insufficient. Concurrent demote/delete attempts serialize per tenant; Auth-account deletion must not cascade around the guard. Membership FKs use ON DELETE RESTRICT and account deletion first verifies every tenant retains an active Admin.

### Complete tenant Audit Log capture
A tenant-state AFTER UPDATE trigger diffs all four collections by stable id and appends ADD/EDIT/DELETE with mess_id, auth.uid(), role/name snapshot, record type/id, before/after JSON and committed revision. A membership trigger records create/invite/join, role/permission/status changes and blocked last-Admin attempts. Restore appends RESTORE with validated counts/checksum. Actor and tenant are derived from authenticated context and row, never client-supplied payload. API roles have no audit INSERT/UPDATE/DELETE; only internal trigger functions append. Immutable trigger rejects UPDATE/DELETE; RLS grants reads only to active Admins of that same mess.

### Tenant-specific backup / restore
private.export_mess_backup(mess_id) requires active membership and backup_export permission (Admin may export). It returns a versioned envelope with tenant UUID, schema version, export time, revision, ledger JSON and canonical checksum. It excludes credentials, other memberships, other tenants and audit rows unless separately authorized. private.restore_mess_backup(mess_id,envelope,expected_revision) is Admin-only; validates tenant UUID, schema version, JSON shape, required collections, unique IDs, checksum and expected revision before writing. It locks only that tenant state row, applies atomically, increments revision and emits normal diff plus RESTORE audit events. Wrong-tenant restore is rejected before any write. Preview is read-only and returns counts/totals. No paid storage or third-party backup is assumed.

### Tenant-specific offline queue and reconnect
Queue v2 key: mess-manager-pending-sync-v2:<auth.uid>:<mess_id>. Each item contains tenant UUID, user UUID, operation UUID, base revision, base snapshot/checksum, local snapshot and schema version. Account/mess switching cannot read/display/flush another key. Reconnect sends one tenant batch at a time; server revalidates membership and Permission Matrix for every operation. Operation UUID is idempotent per tenant. Matching revision applies atomically; stale revision returns conflict and uses the existing three-way merge/tombstone rules only within that tenant. Missing baseline, revoked permission, disabled membership or inactive tenant preserves the queue and stops automatic overwrite. Legacy queue remains authoritative only for Single-Mess until a separately tested migration exists.

### Create-mess and invitation flow
Create-mess is one authenticated transaction: create tenant, creator's active Admin membership, empty validated state and CREATE audit event; all commit or roll back together. Admin invite creates a pending membership with one-time random token hash, expiry, inviter and requested role; raw token is never stored/logged. Invitee accepts while authenticated; server validates token, expiry, account binding and pending membership, activates only that user's membership and appends JOIN. Token cannot be replayed or transferred. Admin may revoke pending invites. Role/permission changes are tenant-scoped and audited. No public tenant enumeration or open signup auto-join. A user may belong to multiple messes with different roles; selected tenant is UI state only and every request validates its UUID.

### Backfill and rollback protocol
Backfill is idempotent via the fixed legacy marker and ON CONFLICT DO NOTHING; it never updates/deletes mess_state(id=1). Before any future migration, calculate canonical JSON checksum and collection counts, compare source and tenant snapshots plus accounting totals, and abort for missing source, missing active Admin, duplicate record IDs, or a marker pointing to non-identical state. Run in a transaction; re-runs must not duplicate tenant, memberships or state.

Pre-cutover rollback: disable flag, block tenant writes, verify only legacy tenant exists, zero tenant audit activity, state checksum/revision equals source, memberships/permissions match source profiles, and no invites/backups/queue checkpoints exist. Drop only proposal objects in reverse dependency order. After any tenant write or invite acceptance, never drop tenant tables or fold state into singleton; turn flag off, preserve tenant data/backups and use a separately reviewed reconciliation/export plan. Rollback fails closed if any check is unknown.

### Isolated authenticated smoke-test checklist
- Create two disposable messes/accounts; verify each account sees only active memberships in tenant switcher.
- Admin A/B can read/write only own tenant; A cannot see B ledger, members, settings, backup or audit.
- User A: test every Permission Matrix key allow and deny, ownership add/edit/delete and unowned legacy record.
- Attempt last-Admin demote/disable/delete; repeat concurrent attempts and verify at least one active Admin remains.
- Verify every ledger change writes actor/mess/action/before/after/revision; direct audit mutation and cross-tenant read fail.
- Export A, mutate A, restore A; verify B unchanged. Attempt A backup restore into B and verify atomic rejection.
- Offline edits in A, switch tenant/account, reconnect; only A queue flushes. Repeat stale revision, duplicate operation, permission revocation and missing baseline.
- Compare accounting totals/rates/rounding to existing regression fixtures; verify refresh/session and default-off flag preserve Single-Mess path.
- Destroy disposable fixtures and local stack after tests; never create fixtures in production.

## Current implementation status
The SQL under supabase/proposals currently implements only additive tenant tables, legacy copy, membership-scoped RLS helpers, basic tenant read/write isolation and audit mutation denial. The record-diff trigger, last-Admin concurrency trigger, complete audit-capture triggers, create/invite RPCs, tenant backup/restore RPCs and queue v2/reconciliation are not implemented or proven by the current pgTAP suite. These are design contracts only. No app flag or Multi-Mess app code exists; Single-Mess remains authoritative.
