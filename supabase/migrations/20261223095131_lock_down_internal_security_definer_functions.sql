-- Internal SECURITY DEFINER helpers and trigger handlers are not public RPC APIs.
-- The app-facing state read/write and dashboard RPCs retain authenticated-only access.
revoke all on function public.mess_guard_profile_privileges() from public, anon, authenticated;
revoke all on function public.mess_handle_new_user() from public, anon, authenticated;
revoke all on function public.mess_is_active() from public, anon, authenticated;
revoke all on function public.mess_is_admin() from public, anon, authenticated;
revoke all on function public.mess_protect_last_active_admin() from public, anon, authenticated;
revoke all on function public.mess_has_permission(text) from public, anon, authenticated;
