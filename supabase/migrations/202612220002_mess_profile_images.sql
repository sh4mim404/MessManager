-- Profile image URL and private ownership of each user's uploaded image path.
alter table public.mess_profiles add column if not exists profile_image text;

-- Public read is intentional so member avatars can be shown in the roster.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-images', 'profile-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Profile images are publicly readable" on storage.objects;
create policy "Profile images are publicly readable" on storage.objects
for select to public using (bucket_id = 'profile-images');

drop policy if exists "Users upload their own profile image" on storage.objects;
create policy "Users upload their own profile image" on storage.objects
for insert to authenticated
with check (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users update their own profile image" on storage.objects;
create policy "Users update their own profile image" on storage.objects
for update to authenticated
using (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users delete their own profile image" on storage.objects;
create policy "Users delete their own profile image" on storage.objects
for delete to authenticated
using (bucket_id = 'profile-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- Allow a member to update only their own profile_image, in addition to name and phone.
revoke update on public.mess_profiles from authenticated;
grant update(name, phone, profile_image, role, status) on public.mess_profiles to authenticated;
