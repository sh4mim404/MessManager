-- Extended tenant enforcement integration tests. Runs only on the disposable local Supabase stack.
begin;
select plan(39);

insert into public.messes(id,name,created_by)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc','Enforcement Test Mess','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2');
insert into public.mess_memberships(mess_id,user_id,role,status,permissions,joined_at)
values
 ('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1','user','active','{"expenses_view":true}'::jsonb,now()),
 ('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','admin','active','{}'::jsonb,now()),
 ('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3','user','active',
  '{"dashboard_view":true,"meals_view":true,"meals_add":true,"meals_edit":true,"meals_delete":true}'::jsonb,now());
delete from public.mess_memberships
where mess_id=(select id from public.messes where legacy_key='single-mess-state-1')
  and user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
insert into public.mess_tenant_state(mess_id,data,revision)
select 'cccccccc-cccc-cccc-cccc-cccccccccccc',
 jsonb_set(data,'{meals}', '[
  {"id":"meal-owned-3","ownerUserId":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3","amount":1},
  {"id":"meal-owned-2","ownerUserId":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2","amount":2}
 ]'::jsonb),revision
from public.mess_state where id=1;

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3',true);
select ok((public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data') ? 'meals'
 and not ((public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data') ? 'expenses'),
 'Read RPC exposes only the per-mess domains explicitly granted to the User');
select ok(not private.has_mess_permission('cccccccc-cccc-cccc-cccc-cccccccccccc','deposits_add'),
 'Missing Permission Matrix key is denied by default');
select throws_ok(
 $q$select public.mess_get_tenant_state((select id from public.messes where legacy_key='single-mess-state-1'))$q$,
 'P0001','Tenant read not authorized','User cannot read a mess they do not belong to');
select lives_ok(
 $q$select public.mess_push_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc',
  jsonb_set(public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data','{meals,0,amount}','3'::jsonb),
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint)$q$,
 'User can edit their own owned meal record');
select throws_ok(
 $q$select public.mess_push_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc',
  jsonb_set(public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data','{meals,1,amount}','4'::jsonb),
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint)$q$,
 'P0001','Meal permission or ownership denied','User cannot edit another member’s meal record');
select throws_ok(
 $q$select public.mess_push_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc',
  jsonb_set(public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data','{meals}',
   jsonb_build_array(public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data'->'meals'->0)),
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint)$q$,
 'P0001','Meal permission or ownership denied','User cannot delete another member’s meal record');
select throws_ok(
 $q$select public.mess_push_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc',
  public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data' ||
   jsonb_build_object('deposits','[{"id":"deposit-forged","ownerUserId":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3"}]'::jsonb),
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint)$q$,
 'P0001','Tenant permission denied for key: deposits','Default-deny blocks deposit writes without an explicit permission');
select throws_ok(
 $q$select public.mess_push_tenant_state((select id from public.messes where legacy_key='single-mess-state-1'),'{}'::jsonb,0)$q$,
 'P0001','Tenant write not authorized','User cannot write to a different tenant without membership');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',true);
select throws_ok(
 $q$update public.mess_memberships set status='disabled'
   where mess_id='cccccccc-cccc-cccc-cccc-cccccccccccc' and user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'$q$,
 'P0001','Cannot remove the last active Admin for this mess','Last active Admin cannot be disabled');
select throws_ok(
 $q$select public.mess_revoke_membership('cccccccc-cccc-cccc-cccc-cccccccccccc','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2')$q$,
 'P0001','Cannot remove the last active Admin for this mess','Last active Admin membership cannot be revoked');
select ok(public.mess_export_backup('cccccccc-cccc-cccc-cccc-cccccccccccc') ? 'checksum',
 'Tenant Admin can export a checksummed backup envelope');
select throws_ok(
 $q$select public.mess_restore_backup((select id from public.messes where legacy_key='single-mess-state-1'),
   public.mess_export_backup('cccccccc-cccc-cccc-cccc-cccccccccccc'),
   (public.mess_get_tenant_state((select id from public.messes where legacy_key='single-mess-state-1'))->>'revision')::bigint)$q$,
 'P0001','Backup restore is Admin-only','Backup restore cannot overwrite another tenant');
select throws_ok(
 $q$select public.mess_restore_backup('cccccccc-cccc-cccc-cccc-cccccccccccc',
   jsonb_set(public.mess_export_backup('cccccccc-cccc-cccc-cccc-cccccccccccc'),'{checksum}','"corrupt"'),
   (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint)$q$,
 'P0001','Backup checksum mismatch','Corrupt backup checksum is rejected');
select lives_ok(
 $q$with source as (
   select public.mess_export_backup('cccccccc-cccc-cccc-cccc-cccccccccccc') as b
 ), changed as (
   select jsonb_set(b,'{data,history}',coalesce(b->'data'->'history','[]'::jsonb)||'["restore-marker"]'::jsonb) as b from source
 ), sealed as (
   select b||jsonb_build_object('checksum',encode(extensions.digest(convert_to((b-'checksum')::text,'UTF8'),'sha256'),'hex')) as b from changed
 )
 select public.mess_restore_backup('cccccccc-cccc-cccc-cccc-cccccccccccc',
   (select b from sealed),
   (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint)$q$,
 'Valid backup restores only to its matching tenant');
select ok((public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data'->'history') ? 'restore-marker',
 'Tenant backup restore marker appears in selected tenant only');
select is(public.mess_queue_offline_operation(
  (select id from public.messes where legacy_key='single-mess-state-1'),
  'dddddddd-dddd-dddd-dddd-dddddddddddd',
  (public.mess_get_tenant_state((select id from public.messes where legacy_key='single-mess-state-1'))->>'revision')::bigint,
  jsonb_build_object('data',public.mess_get_tenant_state((select id from public.messes where legacy_key='single-mess-state-1'))->'data')),
 'queued','Offline queue accepts the user’s own tenant operation');
select is(public.mess_queue_offline_operation(
  'cccccccc-cccc-cccc-cccc-cccccccccccc','dddddddd-dddd-dddd-dddd-dddddddddddd',
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint,
  jsonb_build_object('data',public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data')),
 'queued','Same operation ID is isolated by tenant key');
select is((select count(*)::integer from public.mess_tenant_offline_ops
 where op_id='dddddddd-dddd-dddd-dddd-dddddddddddd' and user_id=auth.uid()),2,
 'Offline queue retains separate rows for each tenant');
select is(public.mess_queue_offline_operation(
  'cccccccc-cccc-cccc-cccc-cccccccccccc','dddddddd-dddd-dddd-dddd-dddddddddddd',
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint,
  jsonb_build_object('data',public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data')),
 'duplicate','Offline operation retry is idempotent');
create temporary table pre_conflict_state as
 select public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data' as data,
  (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint as revision;
select is(public.mess_queue_offline_operation(
  'cccccccc-cccc-cccc-cccc-cccccccccccc','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',0,
  jsonb_build_object('data',public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data')),
 'queued','Stale offline operation is retained for conflict resolution');
select is((select status from public.mess_reconcile_offline_queue('cccccccc-cccc-cccc-cccc-cccccccccccc')
 where op_id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'),
 'conflict','Reconnect reconciliation deterministically flags stale revision conflict');
select ok(public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->'data'=(select data from pre_conflict_state)
 and (public.mess_get_tenant_state('cccccccc-cccc-cccc-cccc-cccccccccccc')->>'revision')::bigint=(select revision from pre_conflict_state),
 'Stale offline conflict preserves the complete tenant snapshot and revision without data loss');
reset role;

select ok((select count(*)=1 and min(source_checksum)=min(tenant_checksum)
 from public.mess_tenant_backfill_checksums),'Legacy backfill checksum is verified and unique');
select ok(exists(select 1 from public.mess_tenant_audit_log
 where mess_id='cccccccc-cccc-cccc-cccc-cccccccccccc'
   and actor_user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'
   and record_type='meals' and record_id='meal-owned-3' and action='EDIT'),
 'Owned record edit is captured in tenant Audit Log with actor and record identity');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',true);
create temporary table created_tenant as
 select public.mess_create_tenant('Isolated New Mess') as mess_id;
select ok((select mess_id is not null from created_tenant),'Create-mess RPC creates a tenant for the authenticated owner');
select ok((public.mess_get_tenant_state((select mess_id from created_tenant))->'data'->'members')='[]'::jsonb
 and (public.mess_get_tenant_state((select mess_id from created_tenant))->'data'->'meals')='[]'::jsonb,
 'New tenant starts with an empty isolated ledger instead of copying legacy data');
select ok(private.is_mess_admin((select mess_id from created_tenant)),
 'Creator is activated as the new tenant Admin');
select ok(exists(select 1 from public.mess_tenant_audit_log
 where mess_id=(select mess_id from created_tenant) and action='CREATE_MESS' and record_type='mess'),
 'Tenant creation is captured in the tenant Audit Log');

create temporary table invite_accept as
 select public.mess_invite_member('cccccccc-cccc-cccc-cccc-cccccccccccc',
  'non-member@test.invalid','user','{"meals_view":true}'::jsonb) as token;
select ok(length((select token from invite_accept))>20,'Admin invitation RPC issues an opaque token');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3","email":"non-member@test.invalid","role":"authenticated","aud":"authenticated"}',true);
select is(public.mess_accept_invite((select token from invite_accept)),
 'cccccccc-cccc-cccc-cccc-cccccccccccc'::uuid,'Invitee can accept a matching-email invitation');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',true);
select ok(exists(select 1 from public.mess_tenant_audit_log
 where mess_id='cccccccc-cccc-cccc-cccc-cccccccccccc' and action='INVITE_ACCEPT'
  and record_type='invitation' and actor_user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'),
 'Invitation acceptance is captured with actor and invitation identity');

create temporary table invite_revoke as
 select public.mess_invite_member('cccccccc-cccc-cccc-cccc-cccccccccccc',
  'revoke-me@test.invalid','user','{}'::jsonb) as token;
select ok(length((select token from invite_revoke))>20,'Admin can create a second invitation for revocation testing');
select is(public.mess_revoke_invite((select id from public.mess_tenant_invites where email='revoke-me@test.invalid')),
 true,'Admin can revoke an unused invitation');
select ok(exists(select 1 from public.mess_tenant_audit_log
 where mess_id='cccccccc-cccc-cccc-cccc-cccccccccccc' and action='INVITE_REVOKE'
  and record_type='invitation'),
 'Invitation revocation is captured in the tenant Audit Log');
select is(public.mess_revoke_membership('cccccccc-cccc-cccc-cccc-cccccccccccc',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'),true,'Admin can revoke a non-Admin membership');
select ok(not exists(select 1 from public.mess_memberships
 where mess_id='cccccccc-cccc-cccc-cccc-cccccccccccc' and user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'),
 'Revoked membership is no longer active');
select ok(exists(select 1 from public.mess_tenant_audit_log
 where mess_id='cccccccc-cccc-cccc-cccc-cccccccccccc' and action='MEMBERSHIP_REVOKE'
  and record_type='membership' and record_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3'),
 'Membership revocation is captured in the tenant Audit Log');
reset role;

select throws_ok(
 $q$delete from public.mess_profiles where user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'$q$,
 'P0001',NULL,'Last Admin profile deletion is blocked');
select throws_ok(
 $q$delete from auth.users where id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'$q$,
 'P0001',NULL,'Auth account deletion cascade cannot remove the last Admin');
select * from finish();
rollback;
