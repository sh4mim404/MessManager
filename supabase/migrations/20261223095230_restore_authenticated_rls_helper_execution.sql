-- These SECURITY DEFINER helpers are used directly by authenticated RLS policies.
-- Keep them callable by signed-in sessions only; anon and PUBLIC remain blocked.
grant execute on function public.mess_is_active() to authenticated;
grant execute on function public.mess_is_admin() to authenticated;
