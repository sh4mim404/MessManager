-- DESIGN PROPOSAL ONLY — local isolated rollback guard.
-- Refuses rollback if any tenant data/activity differs from the untouched legacy source.
begin;

do $$
declare
  v_legacy_id uuid;
  v_profile_count bigint;
  v_membership_count bigint;
begin
  select id into v_legacy_id from public.messes where legacy_key='single-mess-state-1';
  if v_legacy_id is null then
    raise exception 'Rollback refused: legacy tenant marker is missing';
  end if;
  if exists(select 1 from public.messes where id<>v_legacy_id) then
    raise exception 'Rollback refused: another tenant exists';
  end if;
  if exists(select 1 from public.mess_tenant_audit_log)
     or exists(select 1 from public.mess_tenant_offline_ops)
     or exists(select 1 from public.mess_tenant_invites) then
    raise exception 'Rollback refused: tenant audit activity exists';
  end if;
  if (select count(*) from public.mess_tenant_state)<>1
     or not exists(
       select 1 from public.mess_tenant_state t
       join public.mess_state s on s.id=1
       where t.mess_id=v_legacy_id and t.data=s.data and t.revision=s.revision
     ) then
    raise exception 'Rollback refused: tenant state no longer exactly matches the legacy source';
  end if;

  select count(*) into v_profile_count from public.mess_profiles;
  select count(*) into v_membership_count from public.mess_memberships where mess_id=v_legacy_id;
  if v_profile_count<>v_membership_count
     or exists(select 1 from public.mess_memberships where mess_id<>v_legacy_id) then
    raise exception 'Rollback refused: tenant memberships were added or removed';
  end if;
  if exists(
    select 1
    from public.mess_profiles p
    left join public.mess_user_permissions up on up.user_id=p.user_id
    left join public.mess_memberships m on m.mess_id=v_legacy_id and m.user_id=p.user_id
    where m.user_id is null
       or m.role is distinct from p.role
       or m.status is distinct from p.status
       or m.permissions is distinct from coalesce(up.permissions,'{}'::jsonb)
  ) then
    raise exception 'Rollback refused: tenant membership roles, status or permissions changed';
  end if;
end;
$$;

-- Never roll back after tenant-specific records, invitations, queued operations,
-- or audit activity have been created. The preconditions above abort in those cases.
-- Drop proposal-owned triggers before their trigger functions so rollback is dependency-safe.
drop trigger if exists mess_tenant_audit_no_insert on public.mess_tenant_audit_log;
drop trigger if exists tenant_audit_immutable on public.mess_tenant_audit_log;
drop trigger if exists mess_tenant_state_enforce on public.mess_tenant_state;
drop trigger if exists mess_tenant_state_audit on public.mess_tenant_state;
drop trigger if exists mess_tenant_membership_last_admin on public.mess_memberships;
drop trigger if exists mess_tenant_membership_audit_trigger on public.mess_memberships;
drop trigger if exists mess_tenant_profile_last_admin_guard on public.mess_profiles;
drop trigger if exists mess_tenant_invite_audit_trigger on public.mess_tenant_invites;

drop function if exists public.mess_reconcile_offline_queue(uuid);
drop function if exists public.mess_queue_offline_operation(uuid,uuid,bigint,jsonb);
drop function if exists public.mess_restore_backup(uuid,jsonb,bigint);
drop function if exists public.mess_export_backup(uuid);
drop function if exists public.mess_revoke_membership(uuid,uuid);
drop function if exists public.mess_revoke_invite(uuid);
drop function if exists public.mess_accept_invite(text);
drop function if exists public.mess_invite_member(uuid,text,text,jsonb);
drop function if exists public.mess_create_tenant(text);
drop function if exists private.mess_tenant_audit_insert_guard();
drop function if exists private.mess_tenant_membership_audit();
drop function if exists private.mess_tenant_membership_guard();
drop function if exists private.mess_tenant_profile_delete_guard();
drop function if exists private.mess_tenant_capture_invite_audit();
drop function if exists private.mess_tenant_capture_state_audit();
drop function if exists private.mess_tenant_enforce_state();
drop function if exists private.mess_tenant_owned_array_allowed(uuid,jsonb,jsonb,text,text,text,boolean);
drop function if exists private.mess_tenant_permission_allowed(text);
drop table if exists public.mess_tenant_backfill_checksums cascade;
drop table if exists public.mess_tenant_offline_ops cascade;
drop table if exists public.mess_tenant_invites cascade;
drop table public.mess_tenant_audit_log cascade;
drop table public.mess_tenant_state cascade;
drop table public.mess_memberships cascade;
drop table public.messes cascade;
drop function if exists private.prevent_tenant_audit_mutation();
drop function if exists private.has_mess_permission(uuid,text);
drop function if exists private.is_mess_admin(uuid);
drop function if exists private.is_mess_member(uuid);

commit;

-- The private schema is intentionally left in place; it may be shared by other
-- reviewed database functions and is never dropped wholesale by this rollback.
