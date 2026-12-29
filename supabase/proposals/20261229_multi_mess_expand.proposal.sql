-- DESIGN PROPOSAL ONLY — NOT A PRODUCTION MIGRATION.
-- Apply only inside an isolated local Supabase test stack after review.
-- This is an additive EXPAND draft. It never alters or deletes mess_state.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.messes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  created_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'active' check (status in ('active','archived')),
  legacy_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mess_memberships (
  mess_id uuid not null references public.messes(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'user' check (role in ('admin','user')),
  status text not null default 'pending' check (status in ('pending','active','disabled')),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (mess_id,user_id)
);
create index if not exists mess_memberships_user_status_idx
  on public.mess_memberships(user_id,status,mess_id);

create table if not exists public.mess_tenant_state (
  mess_id uuid primary key references public.messes(id) on delete restrict,
  data jsonb not null,
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now(),
  constraint mess_tenant_state_data_object check (jsonb_typeof(data) = 'object')
);

create table if not exists public.mess_tenant_audit_log (
  id bigint generated always as identity primary key,
  mess_id uuid not null references public.messes(id) on delete restrict,
  actor_user_id uuid,
  actor_role text check (actor_role is null or actor_role in ('admin','user')),
  actor_name text,
  action text not null check (action in ('ADD','EDIT','DELETE','ROLE_CHANGE','PERMISSION_CHANGE','RESTORE','LAST_ADMIN_PROTECTION_BLOCK')),
  record_type text not null,
  record_id text not null,
  before_data jsonb,
  after_data jsonb,
  revision bigint,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists mess_tenant_audit_tenant_created_idx
  on public.mess_tenant_audit_log(mess_id,created_at desc,id desc);
create index if not exists mess_tenant_audit_record_idx
  on public.mess_tenant_audit_log(mess_id,record_type,record_id,id desc);

-- Legacy expansion: create exactly one tenant from the existing Single-Mess state.
-- Abort rather than guess if the old active Admin or singleton state is missing.
do $$
declare
  v_mess_id uuid;
  v_admin_id uuid;
begin
  select id into v_mess_id from public.messes where legacy_key='single-mess-state-1';
  if v_mess_id is null then
    select user_id into v_admin_id
      from public.mess_profiles
      where role='admin' and status='active'
      order by created_at,user_id
      limit 1;
    if v_admin_id is null then
      raise exception 'Multi-Mess expansion aborted: no active legacy Admin exists';
    end if;
    if not exists(select 1 from public.mess_state where id=1) then
      raise exception 'Multi-Mess expansion aborted: legacy mess_state(id=1) is missing';
    end if;
    insert into public.messes(name,created_by,legacy_key)
      select coalesce(nullif(data->>'messName',''),'Legacy Mess'),v_admin_id,'single-mess-state-1'
      from public.mess_state where id=1
      returning id into v_mess_id;
  end if;

  insert into public.mess_memberships(mess_id,user_id,role,status,permissions,joined_at)
  select v_mess_id,p.user_id,p.role,p.status,
         coalesce(up.permissions,'{}'::jsonb),
         case when p.status='active' then p.created_at else null end
    from public.mess_profiles p
    left join public.mess_user_permissions up on up.user_id=p.user_id
  on conflict(mess_id,user_id) do nothing;

  insert into public.mess_tenant_state(mess_id,data,revision)
    select v_mess_id,data,revision from public.mess_state where id=1
  on conflict(mess_id) do nothing;
end;
$$;

create or replace function private.is_mess_member(p_mess_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select auth.uid() is not null and exists(
    select 1 from public.mess_memberships m
    where m.mess_id=p_mess_id and m.user_id=auth.uid() and m.status='active'
  );
$$;

create or replace function private.is_mess_admin(p_mess_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select auth.uid() is not null and exists(
    select 1 from public.mess_memberships m
    where m.mess_id=p_mess_id and m.user_id=auth.uid()
      and m.status='active' and m.role='admin'
  );
$$;

create or replace function private.has_mess_permission(p_mess_id uuid,p_key text)
returns boolean language sql stable security definer set search_path=''
as $$
  select case
    when auth.uid() is null then false
    when private.is_mess_admin(p_mess_id) then true
    else exists(
      select 1 from public.mess_memberships m
      where m.mess_id=p_mess_id and m.user_id=auth.uid() and m.status='active'
        and m.permissions -> p_key = 'true'::jsonb
    )
  end;
$$;

revoke all on function private.is_mess_member(uuid) from public,anon;
revoke all on function private.is_mess_admin(uuid) from public,anon;
revoke all on function private.has_mess_permission(uuid,text) from public,anon;
grant execute on function private.is_mess_member(uuid) to authenticated;
grant execute on function private.is_mess_admin(uuid) to authenticated;
grant execute on function private.has_mess_permission(uuid,text) to authenticated;

alter table public.messes enable row level security;
alter table public.mess_memberships enable row level security;
alter table public.mess_tenant_state enable row level security;
alter table public.mess_tenant_audit_log enable row level security;

drop policy if exists tenant_messes_select on public.messes;
create policy tenant_messes_select on public.messes for select to authenticated
  using (private.is_mess_member(id));

drop policy if exists tenant_memberships_select on public.mess_memberships;
create policy tenant_memberships_select on public.mess_memberships for select to authenticated
  using (user_id=auth.uid() or private.is_mess_member(mess_id));

drop policy if exists tenant_memberships_insert_admin on public.mess_memberships;
create policy tenant_memberships_insert_admin on public.mess_memberships for insert to authenticated
  with check (private.is_mess_admin(mess_id));

drop policy if exists tenant_memberships_update_admin on public.mess_memberships;
create policy tenant_memberships_update_admin on public.mess_memberships for update to authenticated
  using (private.is_mess_admin(mess_id))
  with check (private.is_mess_admin(mess_id));

drop policy if exists tenant_memberships_delete_admin on public.mess_memberships;
create policy tenant_memberships_delete_admin on public.mess_memberships for delete to authenticated
  using (private.is_mess_admin(mess_id));

drop policy if exists tenant_state_select_member on public.mess_tenant_state;
create policy tenant_state_select_member on public.mess_tenant_state for select to authenticated
  using (private.is_mess_member(mess_id));

-- The state-write policy is intentionally Admin-only until the per-tenant
-- permission/ownership trigger is implemented and integration-tested.
drop policy if exists tenant_state_update_admin on public.mess_tenant_state;
create policy tenant_state_update_admin on public.mess_tenant_state for update to authenticated
  using (private.is_mess_admin(mess_id))
  with check (private.is_mess_admin(mess_id));

drop policy if exists tenant_audit_select_admin on public.mess_tenant_audit_log;
create policy tenant_audit_select_admin on public.mess_tenant_audit_log for select to authenticated
  using (private.is_mess_admin(mess_id));

revoke all on public.messes,public.mess_memberships,public.mess_tenant_state,public.mess_tenant_audit_log
  from public,anon,authenticated;
grant select on public.messes,public.mess_memberships,public.mess_tenant_state,public.mess_tenant_audit_log
  to authenticated;
grant insert,update,delete on public.mess_memberships to authenticated;
grant update on public.mess_tenant_state to authenticated;

-- Append-only guard. Trigger-owned inserts are added in the later tested
-- tenant audit trigger; no client receives INSERT/UPDATE/DELETE privileges.
create or replace function private.prevent_tenant_audit_mutation()
returns trigger language plpgsql security definer set search_path=''
as $$ begin raise exception 'Tenant Audit Log is append-only'; end; $$;
revoke all on function private.prevent_tenant_audit_mutation() from public,anon,authenticated;
drop trigger if exists tenant_audit_immutable on public.mess_tenant_audit_log;
create trigger tenant_audit_immutable before update or delete on public.mess_tenant_audit_log
  for each row execute function private.prevent_tenant_audit_mutation();

comment on table public.messes is 'Tenant registry; proposal only, not production enabled.';
comment on table public.mess_memberships is 'Per-tenant roles and default-deny permissions.';
comment on table public.mess_tenant_state is 'Isolated tenant ledger snapshot; legacy mess_state remains unchanged.';
comment on table public.mess_tenant_audit_log is 'Append-only per-tenant audit history; trigger-only writes.';

commit;

-- IMPORTANT GAPS BEFORE THIS CAN BECOME A REAL MIGRATION:
-- 1. Implement/test tenant-aware per-record ownership and permission enforcement
--    (this draft intentionally keeps tenant state UPDATE Admin-only).
-- 2. Add transactional create_mess/invite/join flows and last-active-Admin trigger.
-- 3. Add tenant-aware audit capture trigger and RESTORE event implementation.
-- 4. Add real pgTAP RLS integration tests and concurrency tests.
-- 5. Add tenant-aware backup/restore and composite offline queue client code.
-- 6. Keep app feature flag false until all above and authenticated smoke tests pass.
