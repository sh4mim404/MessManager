-- Real PostgreSQL RLS integration checks for the isolated proposal.
-- Invoked only after local setup fixtures and the proposal SQL are applied.
begin;
select plan(28);

insert into public.messes(id,name,created_by)
values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Test Mess B','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2');
insert into public.mess_memberships(mess_id,user_id,role,status,permissions,joined_at)
values
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1','user','active','{"expenses_view":true}'::jsonb,now()),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','admin','active','{}'::jsonb,now());
delete from public.mess_memberships
where mess_id=(select id from public.messes where legacy_key='single-mess-state-1')
  and user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';
insert into public.mess_tenant_state(mess_id,data,revision)
select 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',data,revision
from public.mess_state where id=1;

insert into public.mess_tenant_audit_log(
  mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision
) values (
 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','admin','Tenant B Admin',
 'EDIT','state','tenant-b-fixture','{}'::jsonb,'{"test":true}'::jsonb,1
);

select ok(not has_table_privilege('authenticated','public.mess_tenant_audit_log','INSERT'),
  'authenticated cannot insert audit rows directly');
select ok(not has_table_privilege('authenticated','public.mess_tenant_audit_log','UPDATE'),
  'authenticated cannot update audit rows directly');
select ok(not has_table_privilege('authenticated','public.mess_tenant_audit_log','DELETE'),
  'authenticated cannot delete audit rows directly');
select ok(not has_table_privilege('anon','public.messes','SELECT'),
  'anon cannot read tenant registry');
select ok(not has_table_privilege('anon','public.mess_tenant_state','SELECT'),
  'anon cannot read tenant ledger');
select ok(not has_table_privilege('anon','public.mess_memberships','SELECT'),
  'anon cannot read tenant memberships');

select throws_ok(
  $$update public.mess_tenant_audit_log set actor_name='tampered' where record_id='tenant-b-fixture'$$,
  'P0001', 'Tenant Audit Log is append-only',
  'audit mutation trigger rejects UPDATE');
select throws_ok(
  $$delete from public.mess_tenant_audit_log where record_id='tenant-b-fixture'$$,
  'P0001', 'Tenant Audit Log is append-only',
  'audit mutation trigger rejects DELETE');

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',true);
select is((select count(*)::integer from public.messes),2,'Tenant A Admin sees only their two memberships');
select ok(private.is_mess_admin((select id from public.messes where legacy_key='single-mess-state-1')),'User is Admin in tenant A');
select ok(not private.is_mess_admin('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),'Tenant A Admin is not Admin in tenant B');
select ok(not private.has_mess_permission('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','meals_add'),'Permission flags do not bleed across tenants');
select ok(private.has_mess_permission('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','expenses_view'),'Tenant B explicit permission is honored');
select is((select count(*)::integer from public.mess_tenant_state),2,'Member reads only the two tenant states they belong to');
select is((select count(*)::integer from public.mess_tenant_audit_log),0,'Non-admin member cannot read tenant B Audit Log');
select lives_ok(
  $$update public.mess_tenant_state set data=jsonb_set(data,'{history}',coalesce(data->'history','[]'::jsonb)||'[\"admin-write-a\"]'::jsonb),revision=revision+1 where mess_id=(select id from public.messes where legacy_key='single-mess-state-1')$$,
  'Tenant A Admin can update tenant A state');
select is((select revision::integer from public.mess_tenant_state where mess_id=(select id from public.messes where legacy_key='single-mess-state-1')),1,'Tenant A revision changed');
with changed as (
  update public.mess_tenant_state set revision=revision+1
  where mess_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  returning 1
) select is((select count(*)::integer from changed),0,'Tenant A Admin cannot update tenant B state');
with changed as (
  update public.mess_memberships set status='disabled'
  where mess_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    and user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2'
  returning 1
) select is((select count(*)::integer from changed),0,'Tenant A Admin cannot change tenant B membership');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',true);
select ok(not private.is_mess_admin((select id from public.messes where legacy_key='single-mess-state-1')),'Tenant B Admin is not Admin in tenant A');
select ok(private.is_mess_admin('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),'User is Admin in tenant B');
select ok(private.has_mess_permission((select id from public.messes where legacy_key='single-mess-state-1'),'meals_add'),'Tenant A membership permission is honored');
select is((select count(*)::integer from public.mess_tenant_audit_log),1,'Tenant B Admin can read tenant B Audit Log');
with changed as (
  update public.mess_tenant_state set revision=revision+1
  where mess_id=(select id from public.messes where legacy_key='single-mess-state-1')
  returning 1
) select is((select count(*)::integer from changed),0,'Tenant B Admin cannot update tenant A state');
select lives_ok(
  $$update public.mess_tenant_state set data=jsonb_set(data,'{history}',coalesce(data->'history','[]'::jsonb)||'[\"admin-write-b\"]'::jsonb),revision=revision+1 where mess_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$,
  'Tenant B Admin can update tenant B state');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3',true);
select is((select count(*)::integer from public.messes),0,'Non-member cannot list any mess');
select is((select count(*)::integer from public.mess_memberships),0,'Non-member cannot read membership rows');
select is((select count(*)::integer from public.mess_tenant_state),0,'Non-member cannot read any tenant ledger');
reset role;

select * from finish();
rollback;
