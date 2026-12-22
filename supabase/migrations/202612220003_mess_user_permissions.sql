-- Flexible per-user permissions for Mess Manager.
-- Safe additive migration: existing profiles and mess_state data remain untouched.

create table if not exists public.mess_user_permissions (
  user_id uuid primary key references public.mess_profiles(user_id) on delete cascade,
  permissions jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint mess_user_permissions_object check (jsonb_typeof(permissions) = 'object')
);

alter table public.mess_user_permissions enable row level security;

drop policy if exists "users read own permissions or admins read all" on public.mess_user_permissions;
create policy "users read own permissions or admins read all"
on public.mess_user_permissions for select to authenticated
using (user_id = auth.uid() or public.mess_is_admin());

drop policy if exists "admins insert user permissions" on public.mess_user_permissions;
create policy "admins insert user permissions"
on public.mess_user_permissions for insert to authenticated
with check (public.mess_is_admin());

drop policy if exists "admins update user permissions" on public.mess_user_permissions;
create policy "admins update user permissions"
on public.mess_user_permissions for update to authenticated
using (public.mess_is_admin())
with check (public.mess_is_admin());

drop policy if exists "admins delete user permissions" on public.mess_user_permissions;
create policy "admins delete user permissions"
on public.mess_user_permissions for delete to authenticated
using (public.mess_is_admin());

grant select, insert, update, delete on public.mess_user_permissions to authenticated;

-- Permission lookup is default-deny. Admins retain full access.
create or replace function public.mess_has_permission(permission_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not public.mess_is_active() then false
    when public.mess_is_admin() then true
    else exists (
      select 1
      from public.mess_user_permissions p
      where p.user_id = auth.uid()
        and p.permissions -> permission_key = 'true'::jsonb
    )
  end;
$$;

revoke all on function public.mess_has_permission(text) from public;
grant execute on function public.mess_has_permission(text) to authenticated;

-- Prevent accidentally removing the final active administrator.
create or replace function public.mess_protect_last_active_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  active_admin_count integer;
begin
  if tg_op = 'UPDATE'
     and old.role = 'admin' and old.status = 'active'
     and (new.role <> 'admin' or new.status <> 'active') then
    perform pg_advisory_xact_lock(hashtext('mess_manager_last_active_admin'));
    select count(*) into active_admin_count
    from public.mess_profiles
    where role = 'admin' and status = 'active'
      and user_id <> old.user_id;
    if active_admin_count = 0 then
      raise exception 'শেষ সক্রিয় Admin-কে demote বা disable করা যাবে না';
    end if;
  elsif tg_op = 'DELETE'
     and old.role = 'admin' and old.status = 'active' then
    perform pg_advisory_xact_lock(hashtext('mess_manager_last_active_admin'));
    select count(*) into active_admin_count
    from public.mess_profiles
    where role = 'admin' and status = 'active'
      and user_id <> old.user_id;
    if active_admin_count = 0 then
      raise exception 'শেষ সক্রিয় Admin-কে delete করা যাবে না';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists mess_protect_last_active_admin on public.mess_profiles;
create trigger mess_protect_last_active_admin
before update or delete on public.mess_profiles
for each row execute function public.mess_protect_last_active_admin();

comment on table public.mess_user_permissions is
  'Per-user permission flags. Writes are Admin-only; absent flags are denied.';

-- Important architecture boundary:
-- mess_state is currently one shared JSON document. Granular data-write permissions
-- cannot be safely enforced on individual records until the planned relational
-- migration. Until then, the existing Admin-only mess_state UPDATE policy remains.
