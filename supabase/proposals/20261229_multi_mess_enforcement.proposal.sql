-- DESIGN PROPOSAL ONLY — additive tenant enforcement layer.
-- Apply only after 20261229_multi_mess_expand.proposal.sql in disposable local Supabase.
-- This file MUST remain under supabase/proposals/; never copy into migrations without separate approval.
begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.mess_tenant_invites (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.messes(id) on delete restrict,
  email text not null,
  token_hash text not null unique,
  role text not null default 'user' check (role in ('admin','user')),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions)='object'),
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete restrict,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique(mess_id,email,token_hash)
);
create index if not exists mess_tenant_invites_active_idx
  on public.mess_tenant_invites(mess_id,lower(email),expires_at)
  where accepted_at is null and revoked_at is null;

create table if not exists public.mess_tenant_offline_ops (
  mess_id uuid not null references public.messes(id) on delete restrict,
  op_id uuid not null,
  user_id uuid not null references auth.users(id) on delete restrict,
  base_revision bigint not null check(base_revision>=0),
  payload jsonb not null check(jsonb_typeof(payload)='object'),
  status text not null default 'pending' check(status in ('pending','applied','conflict','rejected')),
  resulting_revision bigint,
  conflict_reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  primary key(mess_id,op_id)
);
create index if not exists mess_tenant_offline_pending_idx
  on public.mess_tenant_offline_ops(mess_id,user_id,created_at,op_id)
  where status='pending';

create table if not exists public.mess_tenant_backfill_checksums (
  mess_id uuid primary key references public.messes(id) on delete restrict,
  source_checksum text not null,
  tenant_checksum text not null,
  verified_at timestamptz not null default now(),
  source_revision bigint not null,
  tenant_revision bigint not null
);

-- Strict allow-list: unknown/missing keys are never implicitly granted.
create or replace function private.mess_tenant_permission_allowed(p_key text)
returns boolean language sql immutable set search_path=''
as $$
 select p_key = any(array[
  'dashboard_view','members_view','members_manage','meals_view','meals_add','meals_edit','meals_delete','deposits_view','deposits_add',
  'deposits_edit','deposits_delete','expenses_view','expenses_add','expenses_edit',
  'expenses_delete','settings_manage','reports_view','backup_export','backup_restore'
 ]::text[]);
$$;

create or replace function private.has_mess_permission(p_mess_id uuid,p_key text)
returns boolean language sql stable security definer set search_path=''
as $$
 select case
  when auth.uid() is null or not private.mess_tenant_permission_allowed(p_key) then false
  when private.is_mess_admin(p_mess_id) then true
  when p_key='backup_restore' then false
  else exists(
   select 1 from public.mess_memberships m
   where m.mess_id=p_mess_id and m.user_id=auth.uid() and m.status='active'
     and m.permissions -> p_key = 'true'::jsonb
  )
 end;
$$;
revoke all on function private.has_mess_permission(uuid,text) from public,anon;
grant execute on function private.has_mess_permission(uuid,text) to authenticated;

create or replace function private.mess_tenant_owned_array_allowed(
 p_mess_id uuid,p_old jsonb,p_new jsonb,p_add text,p_edit text,p_delete text,
 p_admin_only_delete boolean default false
) returns boolean language plpgsql stable security definer set search_path=''
as $$
declare
 v_old jsonb; v_new jsonb; v_id jsonb; v_uid text := auth.uid()::text;
begin
 if auth.uid() is null or jsonb_typeof(p_old) is distinct from 'array' or jsonb_typeof(p_new) is distinct from 'array' then return false; end if;
 if exists(select 1 from jsonb_array_elements(p_new) x where jsonb_typeof(x.value)<>'object'
    or not (x.value ? 'id') or jsonb_typeof(x.value->'id') not in ('string','number')) then return false; end if;
 if (select count(*) from jsonb_array_elements(p_new)) <>
    (select count(distinct x.value->'id') from jsonb_array_elements(p_new) x) then return false; end if;
 for v_old in select value from jsonb_array_elements(p_old) loop
  v_id:=v_old->'id';
  select value into v_new from jsonb_array_elements(p_new) where value->'id'=v_id limit 1;
  if v_new is null then
   if (p_admin_only_delete and not private.is_mess_admin(p_mess_id))
      or v_old->>'ownerUserId' is distinct from v_uid
      or not private.has_mess_permission(p_mess_id,p_delete) then return false; end if;
  elsif v_new is distinct from v_old then
   if v_old->>'ownerUserId' is distinct from v_uid
      or v_new->>'ownerUserId' is distinct from v_uid
      or not private.has_mess_permission(p_mess_id,p_edit) then return false; end if;
  end if;
  v_new:=null;
 end loop;
 for v_new in select value from jsonb_array_elements(p_new) loop
  if not exists(select 1 from jsonb_array_elements(p_old) x where x.value->'id'=v_new->'id')
     and (v_new->>'ownerUserId' is distinct from v_uid
       or not private.has_mess_permission(p_mess_id,p_add)) then return false; end if;
 end loop;
 return true;
end;
$$;
revoke all on function private.mess_tenant_owned_array_allowed(uuid,jsonb,jsonb,text,text,text,boolean) from public,anon;
grant execute on function private.mess_tenant_owned_array_allowed(uuid,jsonb,jsonb,text,text,text,boolean) to authenticated;

create or replace function private.mess_tenant_enforce_state()
returns trigger language plpgsql security definer set search_path=''
as $$
declare k text; v_admin boolean := private.is_mess_admin(new.mess_id);
begin
 if new.mess_id is distinct from old.mess_id then raise exception 'Tenant identity is immutable'; end if;
 if jsonb_typeof(new.data) is distinct from 'object'
    or jsonb_typeof(new.data->'members') is distinct from 'array'
    or jsonb_typeof(new.data->'meals') is distinct from 'array'
    or jsonb_typeof(new.data->'deposits') is distinct from 'array'
    or jsonb_typeof(new.data->'expenses') is distinct from 'array'
    or jsonb_typeof(new.data->'settings') is distinct from 'object'
    or jsonb_typeof(new.data->'history') is distinct from 'array'
    or jsonb_typeof(new.data->'nextId') is distinct from 'number' then
  raise exception 'Tenant state schema is invalid or missing required fields';
 end if;

 if new.revision is distinct from old.revision+1 then raise exception 'Stale tenant revision; refresh before retry'; end if;
 if jsonb_typeof(new.data)<>'object' then raise exception 'Tenant state must be a JSON object'; end if;
 if new.data is not distinct from old.data then raise exception 'No tenant data change'; end if;
 for k in
  select key from (select jsonb_object_keys(old.data) key union select jsonb_object_keys(new.data) key) keys
  where old.data->keys.key is distinct from new.data->keys.key
 loop
  case k
   when 'members' then
    if jsonb_typeof(old.data->k)<>'array' or jsonb_typeof(new.data->k)<>'array'
       or not private.mess_tenant_owned_array_allowed(new.mess_id,old.data->k,new.data->k,
          'members_manage','members_manage','members_manage',true) then
      if not v_admin then raise exception 'Member changes require Admin or valid member ownership permission'; end if;
    end if;
   when 'meals' then
    if not v_admin and not private.mess_tenant_owned_array_allowed(new.mess_id,old.data->k,new.data->k,'meals_add','meals_edit','meals_delete') then raise exception 'Meal permission or ownership denied'; end if;
   when 'deposits' then
    if not v_admin and not private.mess_tenant_owned_array_allowed(new.mess_id,old.data->k,new.data->k,'deposits_add','deposits_edit','deposits_delete') then raise exception 'Deposit permission or ownership denied'; end if;
   when 'expenses' then
    if not v_admin and not private.mess_tenant_owned_array_allowed(new.mess_id,old.data->k,new.data->k,'expenses_add','expenses_edit','expenses_delete') then raise exception 'Expense permission or ownership denied'; end if;
   when 'settings' then
    if not v_admin and (jsonb_typeof(new.data->k)<>'object' or not private.has_mess_permission(new.mess_id,'settings_manage')) then raise exception 'Settings permission denied'; end if;
   when 'month','preparerName' then
    if not v_admin and not private.has_mess_permission(new.mess_id,'settings_manage') then raise exception 'Settings permission denied'; end if;
   when 'history','nextId' then
    if not v_admin and not private.has_mess_permission(new.mess_id,'settings_manage') then raise exception 'Internal ledger metadata cannot be changed independently'; end if;
   else
    raise exception 'Unknown tenant state key denied: %',k;
  end case;
 end loop;
 new.updated_at:=clock_timestamp();
 return new;
end;
$$;
revoke all on function private.mess_tenant_enforce_state() from public,anon,authenticated;
drop trigger if exists mess_tenant_state_enforce on public.mess_tenant_state;
create trigger mess_tenant_state_enforce before update on public.mess_tenant_state
for each row execute function private.mess_tenant_enforce_state();

-- Audit is generated by trusted database triggers, not supplied by clients.
create or replace function private.mess_tenant_capture_state_audit()
returns trigger language plpgsql security definer set search_path=''
as $$
declare k text; a jsonb; b jsonb; rid text; act text; override_action text:=nullif(current_setting('app.mess_tenant_audit_action',true),''); actor uuid:=auth.uid(); actor_role text; actor_name text;
begin
 select role into actor_role from public.mess_memberships where mess_id=new.mess_id and user_id=actor and status='active';
 select coalesce(nullif(name,''),email) into actor_name from public.mess_profiles where user_id=actor;
 for k in select key from (select jsonb_object_keys(old.data) key union select jsonb_object_keys(new.data) key) q
  where old.data->q.key is distinct from new.data->q.key
 loop
  if k in ('members','meals','deposits','expenses') and jsonb_typeof(old.data->k)='array' and jsonb_typeof(new.data->k)='array' then
   for a in select value from jsonb_array_elements(old.data->k) loop
    select value into b from jsonb_array_elements(new.data->k) where value->'id'=a->'id' limit 1;
    if b is null then act:=coalesce(override_action,'DELETE'); rid:=coalesce(a->>'id','unknown');
    elsif b is distinct from a then act:=coalesce(override_action,'EDIT'); rid:=coalesce(a->>'id','unknown');
    else continue; end if;
    insert into public.mess_tenant_audit_log(mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
    values(new.mess_id,actor,actor_role,actor_name,act,k,rid,a,b,new.revision);
    b:=null;
   end loop;
   for b in select value from jsonb_array_elements(new.data->k) loop
    if not exists(select 1 from jsonb_array_elements(old.data->k) x where x.value->'id'=b->'id') then
     insert into public.mess_tenant_audit_log(mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
     values(new.mess_id,actor,actor_role,actor_name,coalesce(override_action,'ADD'),k,coalesce(b->>'id','unknown'),null,b,new.revision);
    end if;
   end loop;
  else
   insert into public.mess_tenant_audit_log(mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
   values(new.mess_id,actor,actor_role,actor_name,coalesce(override_action,'EDIT'),k,k,old.data->k,new.data->k,new.revision);
  end if;
 end loop;
 return new;
end;
$$;
revoke all on function private.mess_tenant_capture_state_audit() from public,anon,authenticated;
drop trigger if exists mess_tenant_state_audit on public.mess_tenant_state;
create trigger mess_tenant_state_audit after update on public.mess_tenant_state
for each row execute function private.mess_tenant_capture_state_audit();

create or replace function private.mess_tenant_membership_guard()
returns trigger language plpgsql security definer set search_path=''
as $$
declare mid uuid; uid uuid; old_admin boolean; new_admin boolean; n integer;
begin
 mid:=case when tg_op='DELETE' then old.mess_id else new.mess_id end;
 uid:=case when tg_op='DELETE' then old.user_id else new.user_id end;
 perform pg_advisory_xact_lock(hashtextextended(mid::text,731924));
 old_admin:=tg_op<>'INSERT' and old.role='admin' and old.status='active';
 new_admin:=tg_op<>'DELETE' and new.role='admin' and new.status='active';
 if tg_op='UPDATE' and (new.mess_id<>old.mess_id or new.user_id<>old.user_id) then raise exception 'Membership identity is immutable'; end if;
 if old_admin and not new_admin then
  select count(*) into n from public.mess_memberships m
   where m.mess_id=mid and m.role='admin' and m.status='active' and m.user_id<>uid;
  if n=0 then raise exception 'Cannot remove the last active Admin for this mess'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
revoke all on function private.mess_tenant_membership_guard() from public,anon,authenticated;
drop trigger if exists mess_tenant_membership_last_admin on public.mess_memberships;
create trigger mess_tenant_membership_last_admin before update or delete on public.mess_memberships
for each row execute function private.mess_tenant_membership_guard();

create or replace function private.mess_tenant_membership_audit()
returns trigger language plpgsql security definer set search_path=''
as $$
declare mid uuid; uid uuid; before_v jsonb; after_v jsonb; actor uuid:=auth.uid(); actor_role text; actor_name text; action_v text;
begin
 mid:=case when tg_op='DELETE' then old.mess_id else new.mess_id end;
 uid:=case when tg_op='DELETE' then old.user_id else new.user_id end;
 select role into actor_role from public.mess_memberships where mess_id=mid and user_id=actor and status='active';
 select coalesce(nullif(name,''),email) into actor_name from public.mess_profiles where user_id=actor;
 if tg_op<>'INSERT' then before_v:=jsonb_build_object('user_id',old.user_id,'role',old.role,'status',old.status,'permissions',old.permissions); end if;
 if tg_op<>'DELETE' then after_v:=jsonb_build_object('user_id',new.user_id,'role',new.role,'status',new.status,'permissions',new.permissions); end if;
 action_v:=coalesce(nullif(current_setting('app.mess_tenant_audit_action',true),''),
   case when tg_op='INSERT' then 'ADD' when tg_op='DELETE' then 'DELETE'
    when old.role is distinct from new.role then 'ROLE_CHANGE'
    when old.permissions is distinct from new.permissions then 'PERMISSION_CHANGE' else 'EDIT' end);
 insert into public.mess_tenant_audit_log(mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
 values(mid,actor,actor_role,actor_name,action_v,'membership',uid::text,before_v,after_v,
   (select revision from public.mess_tenant_state where mess_id=mid));
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
revoke all on function private.mess_tenant_membership_audit() from public,anon,authenticated;
drop trigger if exists mess_tenant_membership_audit_trigger on public.mess_memberships;
create trigger mess_tenant_membership_audit_trigger after insert or update or delete on public.mess_memberships
for each row execute function private.mess_tenant_membership_audit();

-- Extend the tenant audit vocabulary for lifecycle and backup events.
alter table public.mess_tenant_audit_log drop constraint if exists mess_tenant_audit_log_action_check;
alter table public.mess_tenant_audit_log add constraint mess_tenant_audit_log_action_check
 check(action in ('ADD','EDIT','DELETE','ROLE_CHANGE','PERMISSION_CHANGE','RESTORE',
  'LAST_ADMIN_PROTECTION_BLOCK','CREATE_MESS','INVITE','INVITE_ACCEPT','INVITE_REVOKE','MEMBERSHIP_REVOKE'));

create or replace function private.mess_tenant_capture_invite_audit()
returns trigger language plpgsql security definer set search_path=''
as $invite$
declare actor uuid:=auth.uid(); actor_role text; actor_name text; action_v text;
 before_v jsonb; after_v jsonb;
begin
 select role into actor_role from public.mess_memberships
  where mess_id=new.mess_id and user_id=actor and status='active';
 select coalesce(nullif(name,''),email) into actor_name from public.mess_profiles where user_id=actor;
 if tg_op='INSERT' then
  action_v:='INVITE';
  after_v:=jsonb_build_object('email',new.email,'role',new.role,'permissions',new.permissions,
    'invited_by',new.invited_by,'expires_at',new.expires_at,'status','pending');
 else
  before_v:=jsonb_build_object('email',old.email,'role',old.role,'permissions',old.permissions,
    'accepted_by',old.accepted_by,'accepted_at',old.accepted_at,'revoked_at',old.revoked_at);
  after_v:=jsonb_build_object('email',new.email,'role',new.role,'permissions',new.permissions,
    'accepted_by',new.accepted_by,'accepted_at',new.accepted_at,'revoked_at',new.revoked_at);
  action_v:=case when old.accepted_at is null and new.accepted_at is not null then 'INVITE_ACCEPT'
    when old.revoked_at is null and new.revoked_at is not null then 'INVITE_REVOKE' else 'EDIT' end;
 end if;
 insert into public.mess_tenant_audit_log(mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
 values(new.mess_id,actor,actor_role,actor_name,action_v,'invitation',new.id::text,before_v,after_v,
  (select revision from public.mess_tenant_state where mess_id=new.mess_id));
 return new;
end;
$invite$;
revoke all on function private.mess_tenant_capture_invite_audit() from public,anon,authenticated;
drop trigger if exists mess_tenant_invite_audit_trigger on public.mess_tenant_invites;
create trigger mess_tenant_invite_audit_trigger after insert or update on public.mess_tenant_invites
for each row execute function private.mess_tenant_capture_invite_audit();

-- Protect the last active Admin through direct profile deletion and auth.users cascade paths.
create or replace function private.mess_tenant_profile_delete_guard()
returns trigger language plpgsql security definer set search_path=''
as $guard$
declare mid uuid; remaining_admins integer;
begin
 for mid in
  select m.mess_id from public.mess_memberships m
  where m.user_id=old.user_id and m.role='admin' and m.status='active'
  order by m.mess_id
 loop
  perform pg_advisory_xact_lock(hashtextextended(mid::text,731924));
  select count(*) into remaining_admins from public.mess_memberships m
   where m.mess_id=mid and m.role='admin' and m.status='active' and m.user_id<>old.user_id;
  if remaining_admins=0 then
   raise exception 'Cannot delete profile for the last active Admin in mess %',mid;
  end if;
 end loop;
 return old;
end;
$guard$;
revoke all on function private.mess_tenant_profile_delete_guard() from public,anon,authenticated;
drop trigger if exists mess_tenant_profile_last_admin_guard on public.mess_profiles;
create trigger mess_tenant_profile_last_admin_guard before delete on public.mess_profiles
for each row execute function private.mess_tenant_profile_delete_guard();

-- Client writes to audit are denied at both privilege and trigger layers.
revoke insert,update,delete,truncate,references,trigger on public.mess_tenant_audit_log from public,anon,authenticated;
drop trigger if exists mess_tenant_audit_no_insert on public.mess_tenant_audit_log;
create or replace function private.mess_tenant_audit_insert_guard()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
 if current_user not in ('postgres','supabase_admin') then raise exception 'Tenant Audit Log insert is trigger-only'; end if;
 return new;
end; $$;
revoke all on function private.mess_tenant_audit_insert_guard() from public,anon,authenticated;
create trigger mess_tenant_audit_no_insert before insert on public.mess_tenant_audit_log
for each row execute function private.mess_tenant_audit_insert_guard();

-- Membership create/invite/accept/revoke is transactional and tenant scoped.
create or replace function public.mess_create_tenant(p_name text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare mid uuid; uid uuid:=auth.uid();
begin
 if uid is null or length(btrim(p_name)) not between 1 and 120 then raise exception 'Authenticated user and valid mess name required'; end if;
 insert into public.messes(name,created_by) values(btrim(p_name),uid) returning id into mid;
 insert into public.mess_memberships(mess_id,user_id,role,status,permissions,joined_at)
 values(mid,uid,'admin','active','{}'::jsonb,now());
 insert into public.mess_tenant_state(mess_id,data,revision) values(mid,jsonb_build_object(
  'messName',btrim(p_name),'members','[]'::jsonb,'meals','[]'::jsonb,
  'deposits','[]'::jsonb,'expenses','[]'::jsonb,'settings','{}'::jsonb,
  'history','[]'::jsonb,'nextId',1,'month',to_char(current_date,'YYYY-MM'),
  'preparerName',''
 ),0);
 insert into public.mess_tenant_audit_log(mess_id,actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
 values(mid,uid,'admin',(select coalesce(nullif(name,''),email) from public.mess_profiles where user_id=uid),
  'CREATE_MESS','mess',mid::text,null,jsonb_build_object('name',btrim(p_name)),0);
 return mid;
end;
$$;
revoke all on function public.mess_create_tenant(text) from public,anon;
grant execute on function public.mess_create_tenant(text) to authenticated;

create or replace function public.mess_invite_member(p_mess_id uuid,p_email text,p_role text default 'user',p_permissions jsonb default '{}'::jsonb)
returns text language plpgsql security definer set search_path=''
as $$
declare token_v text:=encode(extensions.gen_random_bytes(32),'hex'); normalized text:=lower(btrim(p_email));
begin
 if not private.is_mess_admin(p_mess_id) or normalized !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
   or p_role not in ('admin','user') or jsonb_typeof(p_permissions)<>'object' then raise exception 'Invite not authorized or invalid'; end if;
 insert into public.mess_tenant_invites(mess_id,email,token_hash,role,permissions,invited_by,expires_at)
 values(p_mess_id,normalized,encode(extensions.digest(convert_to(token_v,'UTF8'),'sha256'),'hex'),p_role,p_permissions,auth.uid(),now()+interval '7 days');
 return token_v;
end;
$$;
revoke all on function public.mess_invite_member(uuid,text,text,jsonb) from public,anon;
grant execute on function public.mess_invite_member(uuid,text,text,jsonb) to authenticated;

create or replace function public.mess_accept_invite(p_token text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare uid uuid:=auth.uid(); email_v text:=lower(coalesce(auth.jwt()->>'email','')); inv public.mess_tenant_invites%rowtype;
begin
 if uid is null or p_token is null then raise exception 'Authentication and invitation token required'; end if;
 select * into inv from public.mess_tenant_invites
 where token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
   and accepted_at is null and revoked_at is null and expires_at>now() for update;
 if not found or inv.email<>email_v then raise exception 'Invitation invalid, expired, revoked, or email mismatch'; end if;
 insert into public.mess_memberships(mess_id,user_id,role,status,permissions,invited_by,joined_at)
 values(inv.mess_id,uid,inv.role,'active',inv.permissions,inv.invited_by,now())
 on conflict(mess_id,user_id) do update set role=excluded.role,status='active',permissions=excluded.permissions,joined_at=now();
 update public.mess_tenant_invites set accepted_by=uid,accepted_at=now() where id=inv.id;
 return inv.mess_id;
end;
$$;
revoke all on function public.mess_accept_invite(text) from public,anon;
grant execute on function public.mess_accept_invite(text) to authenticated;

create or replace function public.mess_revoke_invite(p_invite_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare mid uuid;
begin
 select mess_id into mid from public.mess_tenant_invites where id=p_invite_id;
 if mid is null or not private.is_mess_admin(mid) then raise exception 'Invite revoke not authorized'; end if;
 update public.mess_tenant_invites set revoked_at=now() where id=p_invite_id and accepted_at is null and revoked_at is null;
 return found;
end;
$$;
revoke all on function public.mess_revoke_invite(uuid) from public,anon;
grant execute on function public.mess_revoke_invite(uuid) to authenticated;

create or replace function public.mess_revoke_membership(p_mess_id uuid,p_user_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
 if not private.is_mess_admin(p_mess_id) then raise exception 'Membership revoke not authorized'; end if;
 perform set_config('app.mess_tenant_audit_action','MEMBERSHIP_REVOKE',true);
 delete from public.mess_memberships where mess_id=p_mess_id and user_id=p_user_id;
 perform set_config('app.mess_tenant_audit_action','',true);
 return found;
end;
$$;
revoke all on function public.mess_revoke_membership(uuid,uuid) from public,anon;
grant execute on function public.mess_revoke_membership(uuid,uuid) to authenticated;

-- Tenant-specific backup envelope. The checksum binds tenant, schema, data and revision.
create or replace function public.mess_export_backup(p_mess_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare d jsonb; r bigint; envelope jsonb; checksum text;
begin
 if not private.is_mess_member(p_mess_id) or not private.has_mess_permission(p_mess_id,'backup_export') then raise exception 'Backup export not authorized'; end if;
 select data,revision into d,r from public.mess_tenant_state where mess_id=p_mess_id;
 envelope:=jsonb_build_object('mess_id',p_mess_id,'schema_version',1,'revision',r,'data',d);
 checksum:=encode(extensions.digest(convert_to(envelope::text,'UTF8'),'sha256'),'hex');
 return envelope||jsonb_build_object('checksum',checksum);
end;
$$;
revoke all on function public.mess_export_backup(uuid) from public,anon;
grant execute on function public.mess_export_backup(uuid) to authenticated;

create or replace function public.mess_restore_backup(p_mess_id uuid,p_backup jsonb,p_expected_revision bigint)
returns bigint language plpgsql security definer set search_path=''
as $$
declare core jsonb; expected text; actual text; next_rev bigint;
begin
 if not private.is_mess_admin(p_mess_id) then raise exception 'Backup restore is Admin-only'; end if;
 if jsonb_typeof(p_backup)<>'object' or (p_backup->>'mess_id')::uuid is distinct from p_mess_id
   or (p_backup->>'schema_version')::integer is distinct from 1
   or jsonb_typeof(p_backup->'data')<>'object' then raise exception 'Backup tenant/schema/data invalid'; end if;
 core:=p_backup-'checksum'; expected:=p_backup->>'checksum';
 actual:=encode(extensions.digest(convert_to(core::text,'UTF8'),'sha256'),'hex');
 if expected is null or expected<>actual then raise exception 'Backup checksum mismatch'; end if;
 if (p_backup->>'revision')::bigint is null or p_expected_revision is null then raise exception 'Backup revision missing'; end if;
 perform set_config('app.mess_tenant_audit_action','RESTORE',true);
 update public.mess_tenant_state set data=p_backup->'data',revision=revision+1
 where mess_id=p_mess_id and revision=p_expected_revision returning revision into next_rev;
 perform set_config('app.mess_tenant_audit_action','',true);
 if next_rev is null then raise exception 'Restore revision conflict; refresh and retry'; end if;
 return next_rev;
end;
$$;
revoke all on function public.mess_restore_backup(uuid,jsonb,bigint) from public,anon;
grant execute on function public.mess_restore_backup(uuid,jsonb,bigint) to authenticated;

-- Offline queue stores each operation once per tenant. Reconciliation is ordered,
-- idempotent and fail-closed: stale revisions become explicit conflicts, never overwrites.
create or replace function public.mess_queue_offline_operation(p_mess_id uuid,p_op_id uuid,p_base_revision bigint,p_payload jsonb)
returns text language plpgsql security definer set search_path=''
as $$
begin
 if not private.is_mess_member(p_mess_id) or jsonb_typeof(p_payload)<>'object' then raise exception 'Offline operation not authorized or invalid'; end if;
 insert into public.mess_tenant_offline_ops(mess_id,op_id,user_id,base_revision,payload)
 values(p_mess_id,p_op_id,auth.uid(),p_base_revision,p_payload)
 on conflict(mess_id,op_id) do nothing;
 if not found and exists(select 1 from public.mess_tenant_offline_ops where mess_id=p_mess_id and op_id=p_op_id and user_id=auth.uid() and payload=p_payload) then return 'duplicate'; end if;
 if not found then raise exception 'Operation id already belongs to another payload or user'; end if;
 return 'queued';
end;
$$;
revoke all on function public.mess_queue_offline_operation(uuid,uuid,bigint,jsonb) from public,anon;
grant execute on function public.mess_queue_offline_operation(uuid,uuid,bigint,jsonb) to authenticated;

create or replace function public.mess_reconcile_offline_queue(p_mess_id uuid)
returns table(op_id uuid,status text,resulting_revision bigint,conflict_reason text)
language plpgsql security definer set search_path=''
as $$
declare op record; current_rev bigint; payload_data jsonb;
begin
 if not private.is_mess_member(p_mess_id) then raise exception 'Offline reconciliation not authorized'; end if;
 for op in select * from public.mess_tenant_offline_ops q
   where q.mess_id=p_mess_id and q.user_id=auth.uid() and q.status='pending'
   order by q.created_at,q.op_id for update
 loop
  select revision into current_rev from public.mess_tenant_state where mess_id=p_mess_id for update;
  if op.base_revision<>current_rev then
   update public.mess_tenant_offline_ops set status='conflict',conflict_reason='stale_base_revision',resolved_at=now()
    where mess_id=p_mess_id and mess_tenant_offline_ops.op_id=op.op_id;
  elsif not (op.payload ? 'data') or jsonb_typeof(op.payload->'data')<>'object' then
   update public.mess_tenant_offline_ops set status='rejected',conflict_reason='invalid_payload',resolved_at=now()
    where mess_id=p_mess_id and mess_tenant_offline_ops.op_id=op.op_id;
  else
   begin
    select public.mess_push_tenant_state(p_mess_id,op.payload->'data',op.base_revision) into current_rev;
    update public.mess_tenant_offline_ops set status='applied',resulting_revision=current_rev,resolved_at=now()
     where mess_id=p_mess_id and mess_tenant_offline_ops.op_id=op.op_id;
   exception when others then
    update public.mess_tenant_offline_ops set status='rejected',conflict_reason=sqlstate||':'||sqlerrm,resolved_at=now()
     where mess_id=p_mess_id and mess_tenant_offline_ops.op_id=op.op_id;
   end;
  end if;
  return query select q.op_id,q.status,q.resulting_revision,q.conflict_reason
    from public.mess_tenant_offline_ops q where q.mess_id=p_mess_id and q.op_id=op.op_id;
 end loop;
end;
$$;
revoke all on function public.mess_reconcile_offline_queue(uuid) from public,anon;
grant execute on function public.mess_reconcile_offline_queue(uuid) to authenticated;

-- Verify the legacy copy by deterministic JSONB SHA-256. Existing tenant data is
-- never overwritten on rerun; mismatches abort rather than conceal divergence.
do $$
declare mid uuid; src jsonb; dst jsonb; sr bigint; dr bigint; sh text; dh text;
begin
 select id into mid from public.messes where legacy_key='single-mess-state-1';
 if mid is null then raise exception 'Legacy tenant missing for checksum verification'; end if;
 select data,revision into src,sr from public.mess_state where id=1;
 select data,revision into dst,dr from public.mess_tenant_state where mess_id=mid;
 if src is null or dst is null then raise exception 'Backfill source or destination missing'; end if;
 sh:=encode(extensions.digest(convert_to(jsonb_build_object('data',src,'revision',sr)::text,'UTF8'),'sha256'),'hex');
 dh:=encode(extensions.digest(convert_to(jsonb_build_object('data',dst,'revision',dr)::text,'UTF8'),'sha256'),'hex');
 if sh<>dh then raise exception 'Legacy backfill checksum mismatch; refusing to continue'; end if;
 insert into public.mess_tenant_backfill_checksums(mess_id,source_checksum,tenant_checksum,source_revision,tenant_revision)
 values(mid,sh,dh,sr,dr)
 on conflict(mess_id) do update set source_checksum=excluded.source_checksum,tenant_checksum=excluded.tenant_checksum,
  source_revision=excluded.source_revision,tenant_revision=excluded.tenant_revision,verified_at=now()
 where public.mess_tenant_backfill_checksums.source_checksum=excluded.source_checksum
   and public.mess_tenant_backfill_checksums.tenant_checksum=excluded.tenant_checksum;
 if not found then raise exception 'Backfill checksum record conflicts with prior verified source'; end if;
end;
$$;


-- Permission-filtered read contract: never expose the raw tenant JSON snapshot
-- to ordinary clients. This mirrors the legacy server read-permission domains.
create or replace function public.mess_get_tenant_state(p_mess_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $body$
declare d jsonb; r bigint; can_members boolean; can_meals boolean; can_deposits boolean;
 can_expenses boolean; can_settings boolean; can_history boolean; can_dashboard boolean;
begin
 if not private.is_mess_member(p_mess_id) then raise exception 'Tenant read not authorized'; end if;
 can_members:=private.has_mess_permission(p_mess_id,'members_view') or private.has_mess_permission(p_mess_id,'members_manage') or private.has_mess_permission(p_mess_id,'backup_export');
 can_meals:=private.has_mess_permission(p_mess_id,'meals_view') or private.has_mess_permission(p_mess_id,'meals_add') or private.has_mess_permission(p_mess_id,'meals_edit') or private.has_mess_permission(p_mess_id,'meals_delete') or private.has_mess_permission(p_mess_id,'backup_export');
 can_deposits:=private.has_mess_permission(p_mess_id,'deposits_view') or private.has_mess_permission(p_mess_id,'deposits_add') or private.has_mess_permission(p_mess_id,'deposits_edit') or private.has_mess_permission(p_mess_id,'deposits_delete') or private.has_mess_permission(p_mess_id,'backup_export');
 can_expenses:=private.has_mess_permission(p_mess_id,'expenses_view') or private.has_mess_permission(p_mess_id,'expenses_add') or private.has_mess_permission(p_mess_id,'expenses_edit') or private.has_mess_permission(p_mess_id,'expenses_delete') or private.has_mess_permission(p_mess_id,'backup_export');
 can_settings:=private.has_mess_permission(p_mess_id,'settings_manage') or private.has_mess_permission(p_mess_id,'backup_export') or private.has_mess_permission(p_mess_id,'backup_restore');
 can_history:=private.has_mess_permission(p_mess_id,'reports_view') or private.has_mess_permission(p_mess_id,'backup_export');
 can_dashboard:=private.has_mess_permission(p_mess_id,'dashboard_view');
 if not (can_members or can_meals or can_deposits or can_expenses or can_settings or can_history or can_dashboard) then
  raise exception 'No tenant read permission granted';
 end if;
 select data,revision into d,r from public.mess_tenant_state where mess_id=p_mess_id;
 if d is null then raise exception 'Tenant state not found'; end if;
 return jsonb_build_object('mess_id',p_mess_id,'revision',r,'data',jsonb_strip_nulls(jsonb_build_object(
  'members',case when can_members then d->'members' end,
  'meals',case when can_meals then d->'meals' end,
  'deposits',case when can_deposits then d->'deposits' end,
  'expenses',case when can_expenses then d->'expenses' end,
  'settings',case when can_settings then d->'settings' end,
  'history',case when can_history then d->'history' end,
  'month',case when can_dashboard or can_settings then d->'month' end,
  'preparerName',case when can_dashboard or can_settings then d->'preparerName' end,
  'messName',case when can_dashboard then d->'messName' end
 )));
end;
$body$;
revoke all on function public.mess_get_tenant_state(uuid) from public,anon;
grant execute on function public.mess_get_tenant_state(uuid) to authenticated;

create or replace function public.mess_push_tenant_state(p_mess_id uuid,p_data jsonb,p_revision bigint)
returns bigint language plpgsql security definer set search_path=''
as $$
declare current_data jsonb; merged_data jsonb; current_revision bigint; next_revision bigint; k text; allowed boolean;
begin
 if not private.is_mess_member(p_mess_id) then raise exception 'Tenant write not authorized'; end if;
 if jsonb_typeof(p_data)<>'object' then raise exception 'Tenant state payload must be an object'; end if;
 select data,revision into current_data,current_revision from public.mess_tenant_state where mess_id=p_mess_id for update;
 if current_data is null then raise exception 'Tenant state not found'; end if;
 if current_revision<>p_revision then raise exception 'Stale tenant revision; refresh before retry'; end if;
 merged_data:=current_data;
 for k in select jsonb_object_keys(p_data) loop
  if p_data->k is distinct from current_data->k then
   allowed:=case k
    when 'members' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'members_manage')
    when 'meals' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'meals_add') or private.has_mess_permission(p_mess_id,'meals_edit') or private.has_mess_permission(p_mess_id,'meals_delete')
    when 'deposits' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'deposits_add') or private.has_mess_permission(p_mess_id,'deposits_edit') or private.has_mess_permission(p_mess_id,'deposits_delete')
    when 'expenses' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'expenses_add') or private.has_mess_permission(p_mess_id,'expenses_edit') or private.has_mess_permission(p_mess_id,'expenses_delete')
    when 'settings' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'settings_manage')
    when 'month' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'settings_manage')
    when 'preparerName' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'settings_manage')
    when 'history' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'settings_manage')
    when 'nextId' then private.is_mess_admin(p_mess_id) or private.has_mess_permission(p_mess_id,'settings_manage')
    else false end;
   if not coalesce(allowed,false) then raise exception 'Tenant permission denied for key: %',k; end if;
   merged_data:=jsonb_set(merged_data,array[k],p_data->k,true);
  end if;
 end loop;
 if merged_data is not distinct from current_data then raise exception 'No tenant data change'; end if;
 update public.mess_tenant_state set data=merged_data,revision=revision+1
  where mess_id=p_mess_id and revision=current_revision returning revision into next_revision;
 if next_revision is null then raise exception 'Stale tenant revision; refresh before retry'; end if;
 return next_revision;
end;
$$;
revoke all on function public.mess_push_tenant_state(uuid,jsonb,bigint) from public,anon;
grant execute on function public.mess_push_tenant_state(uuid,jsonb,bigint) to authenticated;

-- All tenant ledger reads/writes go through the permission-filtered RPCs.
revoke select,update on public.mess_tenant_state from authenticated;

-- RLS and least-privilege grants for the new tenant operational tables.
alter table public.mess_tenant_invites enable row level security;
alter table public.mess_tenant_offline_ops enable row level security;
alter table public.mess_tenant_backfill_checksums enable row level security;
revoke all on public.mess_tenant_invites,public.mess_tenant_offline_ops,public.mess_tenant_backfill_checksums from public,anon,authenticated;
grant select on public.mess_tenant_invites,public.mess_tenant_offline_ops to authenticated;
create policy tenant_invites_admin_read on public.mess_tenant_invites for select to authenticated using(private.is_mess_admin(mess_id));
create policy tenant_offline_owner_read on public.mess_tenant_offline_ops for select to authenticated using(user_id=auth.uid() and private.is_mess_member(mess_id));
create policy tenant_backfill_admin_read on public.mess_tenant_backfill_checksums for select to authenticated using(private.is_mess_admin(mess_id));

commit;
