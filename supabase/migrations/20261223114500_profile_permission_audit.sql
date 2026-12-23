-- Extend the existing immutable audit log to security-sensitive account administration events.
-- Existing rows and the existing UPDATE/DELETE immutability trigger are preserved.

alter table public.mess_audit_log
  drop constraint if exists mess_audit_log_action_check,
  drop constraint if exists mess_audit_log_record_type_check,
  drop constraint if exists mess_audit_log_change_shape;

alter table public.mess_audit_log
  add constraint mess_audit_log_action_check check (
    action in ('ADD','EDIT','DELETE','ROLE_CHANGE','PERMISSION_CHANGE','ACCOUNT_DISABLE','ACCOUNT_ENABLE')
  ),
  add constraint mess_audit_log_record_type_check check (
    record_type in ('member','deposit','expense','meal','profile','permission')
  ),
  alter column revision drop not null;

alter table public.mess_audit_log
  add constraint mess_audit_log_change_shape check (
    (action = 'ADD' and before_data is null and after_data is not null) or
    (action = 'EDIT' and before_data is not null and after_data is not null) or
    (action = 'DELETE' and before_data is not null and after_data is null) or
    (action in ('ROLE_CHANGE','PERMISSION_CHANGE','ACCOUNT_DISABLE','ACCOUNT_ENABLE')
      and before_data is not null and after_data is not null)
  );

create or replace function public.mess_capture_profile_admin_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  target_before jsonb;
  target_after jsonb;
begin
  if tg_op <> 'UPDATE' then return coalesce(new,old); end if;
  if new.role is not distinct from old.role and new.status is not distinct from old.status then
    return new;
  end if;

  if actor_id = old.user_id then
    actor_role_value := old.role;
    actor_name_value := coalesce(nullif(old.name,''),old.email);
  else
    select p.role,coalesce(nullif(p.name,''),p.email)
      into actor_role_value,actor_name_value
    from public.mess_profiles p where p.user_id=actor_id;
  end if;

  target_before := jsonb_build_object('user_id',old.user_id,'name',old.name,'email',old.email,
    'role',old.role,'status',old.status);
  target_after := jsonb_build_object('user_id',new.user_id,'name',new.name,'email',new.email,
    'role',new.role,'status',new.status);

  if new.role is distinct from old.role then
    insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
    values(actor_id,actor_role_value,actor_name_value,'ROLE_CHANGE','profile',old.user_id::text,target_before,target_after,null);
  end if;

  if new.status is distinct from old.status then
    insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
    values(actor_id,actor_role_value,actor_name_value,
      case when new.status='active' then 'ACCOUNT_ENABLE' else 'ACCOUNT_DISABLE' end,
      'profile',old.user_id::text,target_before,target_after,null);
  end if;
  return new;
end;
$$;
revoke all on function public.mess_capture_profile_admin_audit() from public,anon,authenticated;
drop trigger if exists mess_profiles_capture_admin_audit on public.mess_profiles;
create trigger mess_profiles_capture_admin_audit
  after update of role,status on public.mess_profiles
  for each row when (old.role is distinct from new.role or old.status is distinct from new.status)
  execute function public.mess_capture_profile_admin_audit();

create or replace function public.mess_capture_permission_admin_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
  target_id uuid;
  before_value jsonb;
  after_value jsonb;
begin
  if tg_op='INSERT' then
    target_id:=new.user_id;
    before_value:=jsonb_build_object('exists',false);
    after_value:=jsonb_build_object('exists',true,'user_id',new.user_id,
      'permissions',new.permissions,'updated_by',new.updated_by,'updated_at',new.updated_at);
  elsif tg_op='DELETE' then
    target_id:=old.user_id;
    before_value:=jsonb_build_object('exists',true,'user_id',old.user_id,
      'permissions',old.permissions,'updated_by',old.updated_by,'updated_at',old.updated_at);
    after_value:=jsonb_build_object('exists',false);
  else
    target_id:=new.user_id;
    if new.permissions is not distinct from old.permissions and new.user_id is not distinct from old.user_id then
      return new;
    end if;
    before_value:=jsonb_build_object('exists',true,'user_id',old.user_id,
      'permissions',old.permissions,'updated_by',old.updated_by,'updated_at',old.updated_at);
    after_value:=jsonb_build_object('exists',true,'user_id',new.user_id,
      'permissions',new.permissions,'updated_by',new.updated_by,'updated_at',new.updated_at);
  end if;

  select p.role,coalesce(nullif(p.name,''),p.email)
    into actor_role_value,actor_name_value
  from public.mess_profiles p where p.user_id=actor_id;

  insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
  values(actor_id,actor_role_value,actor_name_value,'PERMISSION_CHANGE','permission',target_id::text,before_value,after_value,null);

  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.mess_capture_permission_admin_audit() from public,anon,authenticated;
drop trigger if exists mess_user_permissions_capture_admin_audit on public.mess_user_permissions;
create trigger mess_user_permissions_capture_admin_audit
  after insert or update or delete on public.mess_user_permissions
  for each row execute function public.mess_capture_permission_admin_audit();

create index if not exists mess_audit_log_target_profile_idx
  on public.mess_audit_log (record_type,record_id,id desc)
  where record_type in ('profile','permission');

comment on function public.mess_capture_profile_admin_audit() is
  'Internal trigger: append-only records for profile role and account status transitions.';
comment on function public.mess_capture_permission_admin_audit() is
  'Internal trigger: append-only records for permission grant changes.';
