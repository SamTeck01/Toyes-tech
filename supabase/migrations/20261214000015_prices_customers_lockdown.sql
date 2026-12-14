-- 1. Cashiers can't see sales history: sales, sale lines and shifts are readable by managers and the owner only.
-- 2. Three prices: cost (private to managers/owner), selling (inventory/base price) and last price (hard floor for everyone).
--    The old cashier discount cap is gone; the last price replaces it.
-- 3. Each sale line keeps the cost at the time of sale, so gross profit is exact and live.
-- 4. Customers (created by the owner) and bulk orders with part payments.

-- ───────── 1. Sales history: managers and owner only ─────────
drop policy if exists sales_read on public.sales;
create policy sales_read on public.sales for select to authenticated using (public.can_manage_store(store_id));
drop policy if exists sale_lines_read on public.sale_lines;
create policy sale_lines_read on public.sale_lines for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id and public.can_manage_store(s.store_id)));
drop policy if exists shifts_read on public.shifts;
create policy shifts_read on public.shifts for select to authenticated using (public.can_manage_store(store_id));

-- ───────── 2. Prices ─────────
alter table public.products add column if not exists last_price numeric(14, 2) not null default 0 check (last_price >= 0);

-- Cost price lives in its own table so cashiers (who can read products) never see it.
create table if not exists public.product_costs (
  product_id text primary key references public.products (id) on delete cascade,
  cost_price numeric(14, 2) not null default 0 check (cost_price >= 0),
  updated_at timestamptz not null default now()
);
alter table public.product_costs enable row level security;
drop policy if exists product_costs_read on public.product_costs;
create policy product_costs_read on public.product_costs for select to authenticated
  using (public.is_super_admin() or exists (select 1 from public.products p where p.id = product_id and p.store_id is not null and public.can_manage_store(p.store_id)));
grant select on public.product_costs to authenticated;

alter table public.sale_lines add column if not exists unit_cost numeric(14, 2);

-- Discount cap removed: cashiers keep the own-name and open-shift rules.
create or replace function public.guard_cashier_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare me public.staff;
begin
  select * into me from public.staff where id = auth.uid();
  if me.id is null or me.role <> 'cashier' then return new; end if;
  if new.cashier_id <> me.id then raise exception 'Sales can only be recorded in your own name'; end if;
  if not me.on_shift and (me.shift_changed_at is null or new.created_at > me.shift_changed_at) then
    raise exception 'Your shift is closed. Ask your manager to open it.';
  end if;
  return new;
end $$;

-- Every line: never below the last price (anyone), and remember the cost for profit.
create or replace function public.guard_cashier_line() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_floor numeric; v_cost numeric;
begin
  if new.product_id is null then return new; end if;
  select p.last_price, c.cost_price into v_floor, v_cost
    from public.products p left join public.product_costs c on c.product_id = p.id where p.id = new.product_id;
  if coalesce(v_floor, 0) > 0 and new.unit_price < v_floor then
    raise exception 'Price for % is below its last price (₦%)', new.name, to_char(v_floor, 'FM999,999,999,990');
  end if;
  new.unit_cost := v_cost;
  return new;
end $$;

-- A discount on the whole sale can't take it under the last prices either (checked when the sale is complete).
create or replace function public.check_sale_floor() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_floor numeric; v_total numeric;
begin
  select total into v_total from public.sales where id = new.id;
  if v_total is null then return null; end if;
  select coalesce(sum(coalesce(p.last_price, 0) * l.quantity), 0) into v_floor
    from public.sale_lines l join public.products p on p.id = l.product_id where l.sale_id = new.id;
  if v_total < v_floor then raise exception 'Sale total is below the last price of its items'; end if;
  return null;
end $$;
drop trigger if exists sales_floor on public.sales;
create constraint trigger sales_floor after insert on public.sales deferrable initially deferred
  for each row execute function public.check_sale_floor();

-- Products: managers (own store) and the owner. Adds cost and last price.
create or replace function public.save_store_product(p jsonb) returns public.products
language plpgsql security definer set search_path = public as $$
declare
  v public.products;
  v_existing public.products;
  v_store uuid := nullif(p->>'store_id', '')::uuid;
  v_id text := coalesce(nullif(p->>'id', ''), 'prd-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  v_price numeric := coalesce((p->>'price')::numeric, 0);
  v_add int := coalesce((p->>'add_qty')::int, 0);
  v_cost numeric := nullif(p->>'cost_price', '')::numeric;
  v_last numeric := nullif(p->>'last_price', '')::numeric;
begin
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the product name'; end if;
  if v_price < 0 or coalesce(v_cost, 0) < 0 or coalesce(v_last, 0) < 0 then raise exception 'Prices cannot be negative'; end if;
  if v_add < 0 then raise exception 'Quantity cannot be negative'; end if;

  select * into v_existing from public.products where id = v_id;
  if found then
    if v_existing.store_id is null and not public.is_super_admin() then raise exception 'Only the owner can edit shared products'; end if;
    if v_existing.store_id is not null and not public.can_manage_store(v_existing.store_id) then raise exception 'You can only edit your own store''s products'; end if;
    if v_store is not null and v_existing.store_id is distinct from v_store then raise exception 'This product belongs to another store'; end if;
    v_store := v_existing.store_id;
  else
    if v_store is null and not public.is_super_admin() then raise exception 'Choose a store'; end if;
    if v_store is not null and not public.can_manage_store(v_store) then raise exception 'You can only add products to your own store'; end if;
  end if;
  v_last := coalesce(v_last, v_existing.last_price, 0);
  if v_price > 0 and v_last > v_price then raise exception 'Last price can''t be higher than the selling price'; end if;

  insert into public.products (id, name, brand, category, subcategory, condition, base_price, last_price, image, barcode, active, store_id, updated_at)
  values (v_id, trim(p->>'name'), nullif(trim(p->>'brand'), ''), coalesce(nullif(p->>'category', ''), 'Gadgets'), nullif(trim(p->>'subcategory'), ''),
          nullif(p->>'condition', ''), v_price, v_last, nullif(p->>'image', ''), nullif(trim(p->>'barcode'), ''), coalesce((p->>'active')::boolean, true), v_store, now())
  on conflict (id) do update set name = excluded.name, brand = excluded.brand, category = excluded.category, subcategory = excluded.subcategory,
    condition = excluded.condition, base_price = excluded.base_price, last_price = excluded.last_price, image = excluded.image,
    barcode = excluded.barcode, active = excluded.active, updated_at = now()
  returning * into v;

  if v_cost is not null then
    insert into public.product_costs (product_id, cost_price) values (v_id, v_cost)
    on conflict (product_id) do update set cost_price = excluded.cost_price, updated_at = now();
  end if;

  if v_store is not null then
    insert into public.inventory (store_id, product_id, qty, price) values (v_store, v_id, 0, v_price)
    on conflict (store_id, product_id) do update set price = v_price, updated_at = now();
    if v_add > 0 then
      update public.inventory set qty = qty + v_add, updated_at = now() where store_id = v_store and product_id = v_id;
      insert into public.stock_movements (store_id, product_id, delta, reason, staff_id, note)
      values (v_store, v_id, v_add, 'receive', auth.uid(), 'Added with product');
    end if;
  end if;

  insert into public.audit_log (staff_id, store_id, action, details)
  values (auth.uid(), v_store, case when v_existing.id is null then 'add_product' else 'edit_product' end,
          jsonb_build_object('product', v_id, 'name', v.name, 'price', v_price, 'last_price', v_last, 'cost_price', v_cost, 'added_qty', v_add));
  return v;
end $$;

-- ───────── 4. Customers and bulk orders ─────────
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  note text,
  store_id uuid references public.stores (id),   -- null = every store can serve them
  active boolean not null default true,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
alter table public.customers enable row level security;
drop policy if exists customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated
  using (public.is_super_admin() or (active and public.current_staff() is not null and (store_id is null or public.can_access_store(store_id))));
grant select on public.customers to authenticated;

create table if not exists public.bulk_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique default ('B-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  customer_id uuid not null references public.customers (id),
  store_id uuid not null references public.stores (id),
  cashier_id uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  total numeric(14, 2) not null check (total >= 0),
  paid numeric(14, 2) not null default 0 check (paid >= 0),
  status text not null default 'open' check (status in ('open', 'cancelled')),
  note text
);
create table if not exists public.bulk_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.bulk_orders (id) on delete cascade,
  product_id text references public.products (id),
  name text not null,
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  unit_cost numeric(14, 2),
  quantity integer not null check (quantity > 0)
);
create table if not exists public.bulk_order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.bulk_orders (id) on delete cascade,
  amount numeric(14, 2) not null check (amount > 0),
  method text not null check (method in ('cash', 'transfer', 'card')),
  staff_id uuid references public.staff (id),
  created_at timestamptz not null default now()
);
alter table public.bulk_orders enable row level security;
alter table public.bulk_order_lines enable row level security;
alter table public.bulk_order_payments enable row level security;
-- Cashiers see only orders still owing (to take the next payment); managers/owner see everything.
drop policy if exists bulk_orders_read on public.bulk_orders;
create policy bulk_orders_read on public.bulk_orders for select to authenticated
  using (public.can_manage_store(store_id) or (status = 'open' and paid < total and public.can_access_store(store_id)));
drop policy if exists bulk_order_lines_read on public.bulk_order_lines;
create policy bulk_order_lines_read on public.bulk_order_lines for select to authenticated
  using (exists (select 1 from public.bulk_orders o where o.id = order_id and public.can_manage_store(o.store_id)));
drop policy if exists bulk_order_payments_read on public.bulk_order_payments;
create policy bulk_order_payments_read on public.bulk_order_payments for select to authenticated
  using (exists (select 1 from public.bulk_orders o where o.id = order_id and public.can_manage_store(o.store_id)));
grant select on public.bulk_orders, public.bulk_order_lines, public.bulk_order_payments to authenticated;

create or replace function public.upsert_customer(p jsonb) returns public.customers
language plpgsql security definer set search_path = public as $$
declare v public.customers; v_id uuid := nullif(p->>'id', '')::uuid;
begin
  if not public.is_super_admin() then raise exception 'Only the owner can add or edit customers'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the customer''s name'; end if;
  if v_id is null then
    insert into public.customers (name, phone, note, store_id, created_by)
    values (trim(p->>'name'), nullif(trim(p->>'phone'), ''), nullif(trim(p->>'note'), ''), nullif(p->>'store_id', '')::uuid, auth.uid())
    returning * into v;
  else
    update public.customers set name = trim(p->>'name'), phone = nullif(trim(p->>'phone'), ''), note = nullif(trim(p->>'note'), ''),
      store_id = nullif(p->>'store_id', '')::uuid, active = coalesce((p->>'active')::boolean, active)
    where id = v_id returning * into v;
    if v.id is null then raise exception 'Customer not found'; end if;
  end if;
  return v;
end $$;

-- Take a bulk order: stock comes off now, the customer can pay part now and the rest later.
create or replace function public.create_bulk_order(p jsonb) returns public.bulk_orders
language plpgsql security definer set search_path = public as $$
declare
  v public.bulk_orders;
  c public.customers;
  v_store uuid := (p->>'store_id')::uuid;
  v_line jsonb;
  v_total numeric := 0;
  v_paid numeric := coalesce((p->>'paid')::numeric, 0);
  v_method text := coalesce(nullif(p->>'method', ''), 'cash');
  v_floor numeric;
  v_cost numeric;
  v_qty int;
begin
  if not public.can_access_store(v_store) then raise exception 'No access to this store'; end if;
  select * into c from public.customers where id = (p->>'customer_id')::uuid and active;
  if c.id is null or (c.store_id is not null and c.store_id <> v_store) then raise exception 'Customer not found'; end if;
  if jsonb_array_length(coalesce(p->'lines', '[]')) = 0 then raise exception 'Order has no items'; end if;
  for v_line in select * from jsonb_array_elements(p->'lines') loop
    if (v_line->>'quantity')::int <= 0 or (v_line->>'unit_price')::numeric < 0 then raise exception 'Invalid line'; end if;
    v_total := v_total + (v_line->>'unit_price')::numeric * (v_line->>'quantity')::int;
  end loop;
  if v_paid < 0 or v_paid > v_total then raise exception 'Amount paid must be between 0 and the order total'; end if;

  insert into public.bulk_orders (customer_id, store_id, cashier_id, total, paid, note)
  values (c.id, v_store, auth.uid(), v_total, v_paid, nullif(trim(p->>'note'), '')) returning * into v;

  for v_line in select * from jsonb_array_elements(p->'lines') loop
    v_qty := (v_line->>'quantity')::int;
    v_floor := null; v_cost := null;
    if nullif(v_line->>'product_id', '') is not null then
      select pr.last_price, pc.cost_price into v_floor, v_cost
        from public.products pr left join public.product_costs pc on pc.product_id = pr.id where pr.id = v_line->>'product_id';
      if coalesce(v_floor, 0) > 0 and (v_line->>'unit_price')::numeric < v_floor then
        raise exception 'Price for % is below its last price (₦%)', v_line->>'name', to_char(v_floor, 'FM999,999,999,990');
      end if;
      insert into public.inventory (store_id, product_id, qty) values (v_store, v_line->>'product_id', -v_qty)
      on conflict (store_id, product_id) do update set qty = public.inventory.qty - v_qty, updated_at = now();
      insert into public.stock_movements (store_id, product_id, delta, reason, ref_id, staff_id, note)
      values (v_store, v_line->>'product_id', -v_qty, 'sale', v.id, auth.uid(), 'Bulk order ' || v.order_no);
    end if;
    insert into public.bulk_order_lines (order_id, product_id, name, unit_price, unit_cost, quantity)
    values (v.id, nullif(v_line->>'product_id', ''), v_line->>'name', (v_line->>'unit_price')::numeric, v_cost, v_qty);
  end loop;

  if v_paid > 0 then
    insert into public.bulk_order_payments (order_id, amount, method, staff_id) values (v.id, v_paid, v_method, auth.uid());
  end if;
  insert into public.notifications (kind, store_id, ref_id, message)
  select 'sale', v_store, v.id, format(E'📦 Bulk order · %s\n%s · ₦%s\nPaid ₦%s · Owing ₦%s · %s',
    s.name, c.name, to_char(v_total, 'FM999,999,999,990'), to_char(v_paid, 'FM999,999,999,990'),
    to_char(v_total - v_paid, 'FM999,999,999,990'), v.order_no)
  from public.stores s where s.id = v_store;
  return v;
end $$;

create or replace function public.add_bulk_payment(p_order uuid, p_amount numeric, p_method text) returns public.bulk_orders
language plpgsql security definer set search_path = public as $$
declare v public.bulk_orders;
begin
  select * into v from public.bulk_orders where id = p_order for update;
  if v.id is null or not public.can_access_store(v.store_id) then raise exception 'Order not found'; end if;
  if v.status <> 'open' then raise exception 'This order was cancelled'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > v.total - v.paid then raise exception 'Amount must be more than 0 and not more than what is owed'; end if;
  insert into public.bulk_order_payments (order_id, amount, method, staff_id) values (p_order, p_amount, coalesce(p_method, 'cash'), auth.uid());
  update public.bulk_orders set paid = paid + p_amount where id = p_order returning * into v;
  return v;
end $$;

-- Cancel: managers/owner; puts the items back in stock.
create or replace function public.cancel_bulk_order(p_order uuid) returns public.bulk_orders
language plpgsql security definer set search_path = public as $$
declare v public.bulk_orders; l record;
begin
  select * into v from public.bulk_orders where id = p_order for update;
  if v.id is null then raise exception 'Order not found'; end if;
  if not public.can_manage_store(v.store_id) then raise exception 'Only a manager or the owner can cancel'; end if;
  if v.status = 'cancelled' then return v; end if;
  for l in select * from public.bulk_order_lines where order_id = p_order and product_id is not null loop
    update public.inventory set qty = qty + l.quantity, updated_at = now() where store_id = v.store_id and product_id = l.product_id;
    insert into public.stock_movements (store_id, product_id, delta, reason, ref_id, staff_id, note)
    values (v.store_id, l.product_id, l.quantity, 'refund', p_order, auth.uid(), 'Bulk order cancelled');
  end loop;
  update public.bulk_orders set status = 'cancelled' where id = p_order returning * into v;
  return v;
end $$;

revoke execute on function public.upsert_customer(jsonb), public.create_bulk_order(jsonb), public.add_bulk_payment(uuid, numeric, text),
  public.cancel_bulk_order(uuid), public.check_sale_floor() from anon, public;
grant execute on function public.upsert_customer(jsonb), public.create_bulk_order(jsonb), public.add_bulk_payment(uuid, numeric, text),
  public.cancel_bulk_order(uuid) to authenticated;
