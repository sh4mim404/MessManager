-- Local-only fixture setup for the Multi-Mess proposal integration test.
-- Runs after all existing migrations on a disposable Supabase stack.
begin;

insert into auth.users (
  id,aud,role,email,encrypted_password,email_confirmed_at,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at
) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1','authenticated','authenticated','tenant-admin-a@test.invalid','',now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','authenticated','authenticated','tenant-admin-b@test.invalid','',now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now()),
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3','authenticated','authenticated','non-member@test.invalid','',now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now())
on conflict(id) do nothing;

-- Bootstrap disposable fixtures as the database owner; the application guard remains enabled afterward.
alter table public.mess_profiles disable trigger mess_guard_profile_privileges;
update public.mess_profiles
set role='admin',status='active',name='Tenant A Admin'
where user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
update public.mess_profiles
set role='user',status='active',name='Tenant B Admin'
where user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2';
update public.mess_profiles
set role='user',status='active',name='Non Member'
where user_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3';

insert into public.mess_user_permissions(user_id,permissions)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','{"meals_add":true,"expenses_view":true}'::jsonb)
on conflict(user_id) do update set permissions=excluded.permissions;

alter table public.mess_profiles enable trigger mess_guard_profile_privileges;

commit;
