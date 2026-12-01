-- Optional email sign-in code for managers and the owner on HQ. OFF by default: switched on later, once the
-- shop's email sending (domain) is set up. The POS never asks for a code.
create or replace function public.require_two_step() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'require_2fa')::boolean from public.app_settings where key = 'security'), false);
$$;
revoke execute on function public.require_two_step() from anon, public;
grant execute on function public.require_two_step() to authenticated;

-- Pending codes (service role only), kept at most 10 minutes until the code is entered.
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
