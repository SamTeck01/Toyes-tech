-- 2-step sign-in policy. Managers and the owner must use an authenticator-app code unless the owner turns it off.
create or replace function public.require_two_step() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'require_2fa')::boolean from public.app_settings where key = 'security'), true);
$$;
revoke execute on function public.require_two_step() from anon, public;
grant execute on function public.require_two_step() to authenticated;

-- Anyone who has 2-step turned on must have entered their code in this session (aal2) to use owner/manager powers.
-- (A stolen password alone is not enough.)
create or replace function public.two_step_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke execute on function public.two_step_ok() from anon, public;
grant execute on function public.two_step_ok() to authenticated;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where id = auth.uid() and active and role = 'super_admin') and public.two_step_ok()
$$;

create or replace function public.can_manage_store(p_store uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.staff
    where id = auth.uid() and active and (role = 'super_admin' or (role = 'manager' and store_id = p_store))
  ) and public.two_step_ok()
$$;
