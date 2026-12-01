-- Shift access and anti-fraud rules for cashiers.
-- * The manager switches a cashier "on shift" to let them use the POS, and "off shift" when they close.
-- * A cashier can only record sales in their own name, only while on shift (offline sales made before the
--   shift closed still sync), and can't cut prices or give discounts beyond the owner's limit.
alter table public.staff add column if not exists on_shift boolean not null default false;
alter table public.staff add column if not exists shift_changed_at timestamptz;
grant select (on_shift, shift_changed_at) on public.staff to authenticated;

-- POS rules the owner controls. max_discount_pct: biggest total discount (price cuts + discount) a cashier may give.
create or replace function public.pos_rules() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('max_discount_pct', 10) || coalesce((select value from public.app_settings where key = 'pos_rules'), '{}'::jsonb);
$$;
revoke execute on function public.pos_rules() from anon, public;
grant execute on function public.pos_rules() to authenticated;

create or replace function public.guard_cashier_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  me public.staff;
  v_max numeric := coalesce((public.pos_rules()->>'max_discount_pct')::numeric, 10);
begin
  select * into me from public.staff where id = auth.uid();
  if me.id is null or me.role <> 'cashier' then return new; end if;
  if new.cashier_id <> me.id then raise exception 'Sales can only be recorded in your own name'; end if;
  if not me.on_shift and (me.shift_changed_at is null or new.created_at > me.shift_changed_at) then
    raise exception 'Your shift is closed. Ask your manager to open it.';
  end if;
  if new.discount > round(new.subtotal * v_max / 100, 2) then
    raise exception 'Discount is above the % %% limit for cashiers', v_max;
  end if;
  return new;
end $$;
drop trigger if exists sales_guard_cashier on public.sales;
create trigger sales_guard_cashier before insert on public.sales for each row execute function public.guard_cashier_sale();

-- A cashier can't sell a listed product below its price (price cuts must go through the capped discount).
create or replace function public.guard_cashier_line() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_store uuid;
  v_price numeric;
begin
  select role into v_role from public.staff where id = auth.uid();
  if v_role is distinct from 'cashier' or new.product_id is null then return new; end if;
  select store_id into v_store from public.sales where id = new.sale_id;
  select coalesce(i.price, p.base_price) into v_price
    from public.products p left join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.id = new.product_id;
  if coalesce(v_price, 0) > 0 and new.unit_price < v_price then
    raise exception 'Price for % is below the store price', new.name;
  end if;
  return new;
end $$;
drop trigger if exists sale_lines_guard_cashier on public.sale_lines;
create trigger sale_lines_guard_cashier before insert on public.sale_lines for each row execute function public.guard_cashier_line();
