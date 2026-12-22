-- Stock intake from a supplier receipt: many products added to one store in a single, all-or-nothing save.
-- The receipt id is made on the phone, so a double tap or a retry after bad network never adds the stock twice.
create table if not exists public.stock_receipts (
  id uuid primary key,
  store_id uuid not null references public.stores (id),
  staff_id uuid references public.staff (id),
  supplier text,
  receipt_no text,
  total_cost numeric(14, 2) not null default 0,
  lines jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists stock_receipts_store on public.stock_receipts (store_id, created_at desc);
alter table public.stock_receipts enable row level security;
drop policy if exists stock_receipts_read on public.stock_receipts;
create policy stock_receipts_read on public.stock_receipts for select to authenticated using (public.can_manage_store(store_id));
revoke all on public.stock_receipts from anon, authenticated;
grant select on public.stock_receipts to authenticated;

create or replace function public.receive_stock(p jsonb) returns public.stock_receipts
language plpgsql security definer set search_path = public as $$
declare
  v public.stock_receipts;
  v_id uuid := (p->>'id')::uuid;
  v_store uuid := (p->>'store_id')::uuid;
  v_supplier text := left(nullif(trim(p->>'supplier'), ''), 120);
  v_no text := left(nullif(trim(p->>'receipt_no'), ''), 60);
  v_note text;
  v_line jsonb;
  v_prod public.products;
  v_pid text;
  v_name text;
  v_qty int;
  v_cost numeric;
  v_price numeric;
  v_last numeric;
  v_total numeric := 0;
  v_saved jsonb := '[]'::jsonb;
begin
  if v_id is null or v_store is null then raise exception 'Choose a store'; end if;
  if not public.can_manage_store(v_store) then raise exception 'Only a manager or the owner can add stock'; end if;
  if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') = 0 then raise exception 'Add at least one product'; end if;
  if jsonb_array_length(p->'lines') > 300 then raise exception 'Too many products in one go. Split the receipt.'; end if;

  insert into public.stock_receipts (id, store_id, staff_id, supplier, receipt_no)
  values (v_id, v_store, auth.uid(), v_supplier, v_no) on conflict (id) do nothing returning * into v;
  if not found then
    select * into v from public.stock_receipts where id = v_id and store_id = v_store;
    if not found then raise exception 'This receipt was already used'; end if;
    return v; -- already saved: nothing is added again
  end if;
  v_note := concat_ws(' · ', 'Receipt', v_supplier, v_no);

  for v_line in select value from jsonb_array_elements(p->'lines') loop
    v_name := trim(coalesce(v_line->>'name', ''));
    v_qty := (v_line->>'qty')::int;
    v_cost := nullif(v_line->>'cost_price', '')::numeric;
    v_price := nullif(v_line->>'price', '')::numeric;
    v_last := nullif(v_line->>'last_price', '')::numeric;
    v_pid := nullif(v_line->>'product_id', '');
    if v_qty is null or v_qty < 1 or v_qty > 100000 then raise exception 'Enter how many of % arrived', coalesce(nullif(v_name, ''), 'this product'); end if;
    if coalesce(v_cost, 0) < 0 or coalesce(v_price, 0) < 0 or coalesce(v_last, 0) < 0 then raise exception 'Prices cannot be negative'; end if;

    if v_pid is null then
      -- New product: same rules and audit entry as adding it by hand.
      v_prod := public.save_store_product(jsonb_build_object('store_id', v_store, 'name', v_name, 'category', v_line->>'category',
        'price', coalesce(v_price, 0), 'cost_price', v_cost, 'last_price', v_last, 'add_qty', 0));
      v_pid := v_prod.id;
    else
      select * into v_prod from public.products where id = v_pid for update;
      if not found or (v_prod.store_id is not null and v_prod.store_id <> v_store) then raise exception '% is not in this store', coalesce(nullif(v_name, ''), 'A product'); end if;
      -- Shared products: stock can be added by a manager, but only the owner changes their prices.
      if v_prod.store_id is not null or public.is_super_admin() then
        v_price := coalesce(nullif(v_price, 0), (select price from public.inventory where store_id = v_store and product_id = v_pid), v_prod.base_price);
        v_last := coalesce(v_last, v_prod.last_price);
        if v_price > 0 and v_last > v_price then raise exception 'Last price of % can''t be higher than its selling price', v_prod.name; end if;
        update public.products set last_price = v_last, updated_at = now(),
          base_price = case when store_id is not null then v_price else base_price end where id = v_pid;
        insert into public.inventory (store_id, product_id, qty, price) values (v_store, v_pid, 0, v_price)
        on conflict (store_id, product_id) do update set price = excluded.price;
        if v_cost > 0 then
          insert into public.product_costs (product_id, cost_price) values (v_pid, v_cost)
          on conflict (product_id) do update set cost_price = excluded.cost_price, updated_at = now();
        end if;
      end if;
    end if;

    insert into public.inventory (store_id, product_id, qty) values (v_store, v_pid, v_qty)
    on conflict (store_id, product_id) do update set qty = public.inventory.qty + v_qty, updated_at = now();
    insert into public.stock_movements (store_id, product_id, delta, reason, ref_id, staff_id, note)
    values (v_store, v_pid, v_qty, 'receive', v_id, auth.uid(), v_note);
    v_total := v_total + v_qty * coalesce(v_cost, 0);
    v_saved := v_saved || jsonb_build_object('product_id', v_pid, 'name', v_prod.name, 'qty', v_qty, 'cost_price', v_cost, 'price', v_price, 'last_price', v_last,
      'new', nullif(v_line->>'product_id', '') is null);
  end loop;

  update public.stock_receipts set lines = v_saved, total_cost = v_total where id = v_id returning * into v;
  insert into public.audit_log (staff_id, store_id, action, details)
  values (auth.uid(), v_store, 'receive_stock', jsonb_build_object('receipt', v_id, 'supplier', v_supplier, 'receipt_no', v_no, 'products', jsonb_array_length(v_saved), 'total_cost', v_total));
  return v;
end $$;
revoke execute on function public.receive_stock(jsonb) from public, anon;
grant execute on function public.receive_stock(jsonb) to authenticated;
