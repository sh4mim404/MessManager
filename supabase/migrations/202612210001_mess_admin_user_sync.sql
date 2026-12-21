-- Mess Manager: single-mess Admin/User + online sync
create extension if not exists pgcrypto;

create table if not exists public.mess_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'user' check (role in ('admin','user')),
  status text not null default 'pending' check (status in ('pending','active','disabled')),
  created_at timestamptz not null default now()
);

create or replace function public.mess_is_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.mess_profiles where user_id=auth.uid() and role='admin' and status='active'); $$;

create or replace function public.mess_is_active()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.mess_profiles where user_id=auth.uid() and status='active'); $$;

create or replace function public.mess_handle_new_user()
returns trigger language plpgsql security definer set search_path=public
as $$ begin
 insert into public.mess_profiles(user_id,email,role,status)
 values(new.id,coalesce(new.email,''),'user','pending')
 on conflict(user_id) do update set email=excluded.email;
 return new;
end; $$;

drop trigger if exists mess_auth_user_created on auth.users;
create trigger mess_auth_user_created after insert on auth.users
for each row execute procedure public.mess_handle_new_user();

create table if not exists public.mess_state (
 id integer primary key check(id=1),
 data jsonb not null default '{}'::jsonb,
 revision bigint not null default 0,
 updated_at timestamptz not null default now()
);
insert into public.mess_state(id,data,revision) values(1,'{}'::jsonb,0)
on conflict(id) do nothing;

alter table public.mess_profiles enable row level security;
alter table public.mess_state enable row level security;

drop policy if exists "profile read self or admin" on public.mess_profiles;
create policy "profile read self or admin" on public.mess_profiles for select to authenticated
using (user_id=auth.uid() or public.mess_is_admin());

drop policy if exists "admin manage profiles" on public.mess_profiles;
create policy "admin manage profiles" on public.mess_profiles for update to authenticated
using (public.mess_is_admin()) with check (public.mess_is_admin());

drop policy if exists "active members read shared mess state" on public.mess_state;
create policy "active members read shared mess state" on public.mess_state for select to authenticated
using (public.mess_is_active());

drop policy if exists "admins update shared mess state" on public.mess_state;
create policy "admins update shared mess state" on public.mess_state for update to authenticated
using (public.mess_is_admin()) with check (public.mess_is_admin());

grant select, update on public.mess_profiles to authenticated;
grant select, update on public.mess_state to authenticated;

do $$ begin
 alter publication supabase_realtime add table public.mess_state;
exception when duplicate_object then null;
when undefined_object then raise notice 'supabase_realtime publication not found; enable Realtime for mess_state in Dashboard';
end $$;

-- FIRST ADMIN SETUP (run once after the owner signs up):
-- update public.mess_profiles set role='admin', status='active'
-- where email = 'YOUR_OWNER_EMAIL';
-- Then the Admin can approve/promote other registered users from the app.
