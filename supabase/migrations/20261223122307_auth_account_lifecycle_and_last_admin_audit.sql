-- Secure lifecycle auditing and durable last-active-Admin protection.
-- Historical actor UUIDs are intentionally retained after Auth account deletion.
-- No existing audit rows are rewritten or removed.
alter table public.mess_audit_log
  drop constraint if exists mess_audit_log_actor_user_id_fkey,
  drop constraint if exists mess_audit_log_action_check,
  drop constraint if exists mess_audit_log_change_shape;
alter table public.mess_audit_log
  add constraint mess_audit_log_action_check check (
    action in ('ADD','EDIT','DELETE','ROLE_CHANGE','PERMISSION_CHANGE','ACCOUNT_DISABLE','ACCOUNT_ENABLE','ACCOUNT_CREATE','ACCOUNT_DELETE','LAST_ADMIN_PROTECTION_BLOCK')
  ),
  add constraint mess_audit_log_change_shape check (
    (action = 'ADD' and before_data is null and after_data is not null) or
    (action = 'EDIT' and before_data is not null and after_data is not null) or
    (action = 'DELETE' and before_data is not null and after_data is null) or
    (action = 'ACCOUNT_CREATE' and before_data is null and after_data is not null) or
    (action in ('ROLE_CHANGE','PERMISSION_CHANGE','ACCOUNT_DISABLE','ACCOUNT_ENABLE','ACCOUNT_DELETE','LAST_ADMIN_PROTECTION_BLOCK') and before_data is not null and after_data is not null)
  );
comment on column public.mess_audit_log.actor_user_id is
  'Historical actor UUID; intentionally has no Auth FK so account deletion cannot rewrite immutable audit history.';
create or replace function public.mess_protect_last_active_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  active_admin_count integer;
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  before_value jsonb;
  attempted_value jsonb;
begin
  if tg_op = 'UPDATE' and old.role = 'admin' and old.status = 'active'
     and (new.role <> 'admin' or new.status <> 'active') then
    perform pg_advisory_xact_lock(hashtext('mess_manager_last_active_admin'));
    select count(*) into active_admin_count from public.mess_profiles
      where role='admin' and status='active' and user_id<>old.user_id;
    if active_admin_count=0 then
      if actor_id is null then actor_name_value:='Auth service / dashboard';
      else
        select p.role,coalesce(nullif(p.name,''),nullif(p.email,''))
          into actor_role_value,actor_name_value from public.mess_profiles p where p.user_id=actor_id;
      end if;
      before_value:=jsonb_build_object('user_id',old.user_id,'name',old.name,'email',old.email,'role',old.role,'status',old.status);
      attempted_value:=jsonb_build_object('user_id',new.user_id,'name',new.name,'email',new.email,'role',new.role,'status',new.status,'blocked',true,'reason','last_active_admin_protection');
      insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
      values(actor_id,actor_role_value,coalesce(actor_name_value,'Auth service / dashboard'),'LAST_ADMIN_PROTECTION_BLOCK','profile',old.user_id::text,before_value,attempted_value,null);
      return null;
    end if;
  elsif tg_op='DELETE' and old.role='admin' and old.status='active' then
    perform pg_advisory_xact_lock(hashtext('mess_manager_last_active_admin'));
    select count(*) into active_admin_count from public.mess_profiles
      where role='admin' and status='active' and user_id<>old.user_id;
    if active_admin_count=0 then
      if actor_id is null then actor_name_value:='Auth service / dashboard';
      else
        select p.role,coalesce(nullif(p.name,''),nullif(p.email,''))
          into actor_role_value,actor_name_value from public.mess_profiles p where p.user_id=actor_id;
      end if;
      before_value:=jsonb_build_object('user_id',old.user_id,'name',old.name,'email',old.email,'role',old.role,'status',old.status);
      attempted_value:=jsonb_build_object('user_id',old.user_id,'deleted',true,'blocked',true,'reason','last_active_admin_protection');
      insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
      values(actor_id,actor_role_value,coalesce(actor_name_value,'Auth service / dashboard'),'LAST_ADMIN_PROTECTION_BLOCK','profile',old.user_id::text,before_value,attempted_value,null);
      return null;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.mess_protect_last_active_admin() from public,anon,authenticated;
create or replace function public.mess_capture_profile_lifecycle_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  target_value jsonb;
begin
  if actor_id is not null then
    if tg_op='DELETE' and actor_id=old.user_id then
      actor_role_value:=old.role;
      actor_name_value:=coalesce(nullif(old.name,''),nullif(old.email,''));
    else
      select p.role,coalesce(nullif(p.name,''),nullif(p.email,''))
        into actor_role_value,actor_name_value from public.mess_profiles p where p.user_id=actor_id;
    end if;
  end if;
  if tg_op='INSERT' then
    target_value:=jsonb_build_object('user_id',new.user_id,'name',new.name,'email',new.email,'role',new.role,'status',new.status);
    insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
    values(actor_id,actor_role_value,coalesce(actor_name_value,'Self-service signup'),'ACCOUNT_CREATE','profile',new.user_id::text,null,target_value,null);
    return new;
  elsif tg_op='DELETE' then
    target_value:=jsonb_build_object('user_id',old.user_id,'name',old.name,'email',old.email,'role',old.role,'status',old.status);
    insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
    values(actor_id,actor_role_value,coalesce(actor_name_value,'Auth service / dashboard'),'ACCOUNT_DELETE','profile',old.user_id::text,target_value,jsonb_build_object('user_id',old.user_id,'deleted',true),null);
    return old;
  end if;
  return null;
end;
$$;
revoke all on function public.mess_capture_profile_lifecycle_audit() from public,anon,authenticated;
drop trigger if exists mess_profiles_capture_lifecycle_audit on public.mess_profiles;
create trigger mess_profiles_capture_lifecycle_audit after insert or delete on public.mess_profiles
for each row execute function public.mess_capture_profile_lifecycle_audit();
create or replace function public.mess_auth_user_prevent_last_admin_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target_profile public.mess_profiles%rowtype;
  active_admin_count integer;
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
begin
  select * into target_profile from public.mess_profiles where user_id=old.id;
  if not found or target_profile.role<>'admin' or target_profile.status<>'active' then return old; end if;
  perform pg_advisory_xact_lock(hashtext('mess_manager_last_active_admin'));
  select count(*) into active_admin_count from public.mess_profiles
    where role='admin' and status='active' and user_id<>old.id;
  if active_admin_count=0 then
    if actor_id is not null then
      select p.role,coalesce(nullif(p.name,''),nullif(p.email,''))
        into actor_role_value,actor_name_value from public.mess_profiles p where p.user_id=actor_id;
    end if;
    insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
    values(actor_id,actor_role_value,coalesce(actor_name_value,'Auth service / dashboard'),'LAST_ADMIN_PROTECTION_BLOCK','profile',old.id::text,
      jsonb_build_object('user_id',target_profile.user_id,'name',target_profile.name,'email',target_profile.email,'role',target_profile.role,'status',target_profile.status),
      jsonb_build_object('user_id',old.id,'deleted',true,'blocked',true,'reason','last_active_admin_protection','source','auth.users'),null);
    return null;
  end if;
  return old;
end;
$$;
revoke all on function public.mess_auth_user_prevent_last_admin_delete() from public,anon,authenticated;
drop trigger if exists mess_auth_user_prevent_last_admin_delete on auth.users;
create trigger mess_auth_user_prevent_last_admin_delete before delete on auth.users
for each row execute function public.mess_auth_user_prevent_last_admin_delete();
comment on function public.mess_auth_user_prevent_last_admin_delete() is
  'Internal Auth trigger: prevents deleting the last active Admin and durably records the blocked attempt.';
comment on function public.mess_capture_profile_lifecycle_audit() is
  'Internal trigger: append-only account creation and deletion events; timestamps are database generated.';