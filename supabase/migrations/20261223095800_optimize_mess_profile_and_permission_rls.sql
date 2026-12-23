-- Cover the updated_by foreign key so deletes/updates on auth.users do not scan this table.
create index if not exists mess_user_permissions_updated_by_idx
  on public.mess_user_permissions (updated_by);

-- Cache auth/RLS helper results once per statement instead of once per row.
drop policy if exists "profile read self or admin" on public.mess_profiles;
create policy "profile read self or admin"
  on public.mess_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.mess_is_admin()));

-- Replace two overlapping UPDATE policies with one equivalent policy.
drop policy if exists "admin manage profiles" on public.mess_profiles;
drop policy if exists "profile self update" on public.mess_profiles;
create policy "profile update self or admin"
  on public.mess_profiles for update to authenticated
  using (user_id = (select auth.uid()) or (select public.mess_is_admin()))
  with check (user_id = (select auth.uid()) or (select public.mess_is_admin()));

drop policy if exists "users read own permissions or admins read all" on public.mess_user_permissions;
create policy "users read own permissions or admins read all"
  on public.mess_user_permissions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.mess_is_admin()));
