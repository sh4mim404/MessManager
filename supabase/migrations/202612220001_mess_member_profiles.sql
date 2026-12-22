-- Member identity fields for each authenticated account
alter table public.mess_profiles add column if not exists name text;
alter table public.mess_profiles add column if not exists phone text;

-- A signed-in member may edit only their own name and phone.
drop policy if exists "profile self update" on public.mess_profiles;
create policy "profile self update" on public.mess_profiles
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- Prevent non-admin users from changing their own role or approval status.
create or replace function public.mess_guard_profile_privileges()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  if not public.mess_is_admin() and
     (new.role is distinct from old.role or new.status is distinct from old.status or
      new.email is distinct from old.email or new.user_id is distinct from old.user_id or
      new.created_at is distinct from old.created_at) then
    raise exception 'Members may update only their own name and phone';
  end if;
  return new;
end;
$$;

drop trigger if exists mess_guard_profile_privileges on public.mess_profiles;
create trigger mess_guard_profile_privileges
before update on public.mess_profiles
for each row execute function public.mess_guard_profile_privileges();

revoke update on public.mess_profiles from authenticated;
grant update(name, phone, role, status) on public.mess_profiles to authenticated;
