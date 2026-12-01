-- 2-step sign-in by EMAIL CODE for managers and the owner (HQ only; the POS never asks for a code).
-- The login function holds the new session until the emailed code is entered, then marks the session verified.
-- Owner/manager powers in the database only work from a verified session, so a password alone (even used
-- directly against the auth API, skipping the login function) is not enough.

create or replace function public.require_two_step() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'require_2fa')::boolean from public.app_settings where key = 'security'), true);
$$;
revoke execute on function public.require_two_step() from anon, public;
grant execute on function public.require_two_step() to authenticated;

-- Pending codes (service role only). Tokens are kept here for at most 10 minutes, until the code is entered.
create table if not exists public.login_codes (
  ticket uuid primary key,
  user_id uuid not null,
  code_hash text not null,
  access_token text not null,
  refresh_token text not null,
  attempts int not null default 0,
  expires_at timestamptz not null
);
alter table public.login_codes enable row level security;
revoke all on public.login_codes from anon, authenticated;

-- Sessions that came through the login function (with the code when one was needed).
create table if not exists public.verified_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  hq boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.verified_sessions enable row level security;
revoke all on public.verified_sessions from anon, authenticated;

create or replace function public.two_step_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.verified_sessions v
    where v.session_id = nullif(auth.jwt()->>'session_id', '')::uuid and v.user_id = auth.uid() and v.hq
  );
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
