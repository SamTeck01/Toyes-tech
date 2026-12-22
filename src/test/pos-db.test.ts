// @vitest-environment node
/**
 * Runs the real POS migration on an in-memory Postgres (PGlite) and checks every money path:
 * sales, idempotent retries, server-side totals, permissions, refunds, stock and alerts.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const MIGRATIONS = join(__dirname, "../../supabase/migrations");
let db: PGlite;

const CEO = "00000000-0000-0000-0000-00000000000a";
const MGR_A = "00000000-0000-0000-0000-00000000000b";
const CASH_A = "00000000-0000-0000-0000-00000000000c";
const CASH_B = "00000000-0000-0000-0000-00000000000d";
let storeA = "";
let storeB = "";

/** Run SQL as a signed-in user, like a request through Supabase's API would. */
const as = async <T = Record<string, unknown>>(uid: string | null, sql: string, params: unknown[] = []) => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
  await db.exec(uid ? "set role authenticated" : "set role anon");
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
};

const sale = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  receipt_no: `A-T1-${Math.floor(Math.random() * 1e6)}`,
  store_id: storeA,
  cashier_id: CASH_A,
  created_at: new Date().toISOString(),
  offline: false,
  discount: 0,
  lines: [{ product_id: "g3", name: "JBL Flip 6", unit_price: 135000, quantity: 1 }],
  payments: [{ method: "cash", amount: 135000 }],
  ...over,
});

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  // Minimal stand-ins for what Supabase provides.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select jsonb_build_object('session_id', nullif(current_setting('request.jwt.claim.sub', true), '')) $$;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema public to anon, authenticated;
  `);
  // The schedules migration needs pg_cron/pg_net/vault (real Supabase only); it is tested against local Supabase instead.
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && !f.includes("schedules") && !f.includes("cron_secret") && !f.includes("storage")).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  }
  await db.exec(`insert into auth.users values ('${CEO}'), ('${MGR_A}'), ('${CASH_A}'), ('${CASH_B}');`);
  await db.exec(`insert into public.products (id, name, base_price) values ('g3', 'JBL Flip 6', 135000), ('p1', 'iPhone 15 Pro Max', 1550000);`);
});

describe("accounts and stores", () => {
  it("only allows one owner, and nobody can claim it directly", async () => {
    // Signed-in users can't claim ownership directly (that goes through the staff-admin function).
    await expect(as(MGR_A, "select public.claim_super_admin('Imposter', 'x')")).rejects.toThrow(/permission denied/);
    const [ceo] = await db.query<{ role: string }>(`select role::text from (select set_config('request.jwt.claim.sub', '${CEO}', false)) s, public.claim_super_admin('Mr CEO', 'ceo')`).then((r) => r.rows);
    expect(ceo.role).toBe("super_admin");
    await expect(db.query("select public.claim_super_admin('Imposter', 'x')")).rejects.toThrow(/already exists/);
  });

  it("only the owner can create stores", async () => {
    await expect(as(MGR_A, "select public.upsert_store(null, 'CMP', 'Campus', null, null)")).rejects.toThrow(/Only the owner/);
    [{ id: storeA }] = await as<{ id: string }>(CEO, "select (public.upsert_store(null, 'CMP', 'Campus store', 'Campus', null)).id");
    [{ id: storeB }] = await as<{ id: string }>(CEO, "select (public.upsert_store(null, 'CTY', 'City branch', 'City', null)).id");
    await db.exec(`
      insert into public.staff (id, full_name, username, role, store_id, on_shift) values
        ('${MGR_A}', 'Manager A', 'mgra', 'manager', '${storeA}', false),
        ('${CASH_A}', 'Tolu', 'tolu', 'cashier', '${storeA}', true),
        ('${CASH_B}', 'Bayo', 'bayo', 'cashier', '${storeB}', true);
    `);
  });

  it("gives each store its own inventory", async () => {
    await as(MGR_A, "select public.adjust_stock($1, 'g3', 5, 'receive', 'delivery')", [storeA]);
    await as(CEO, "select public.adjust_stock($1, 'g3', 9, 'receive')", [storeB]);
    const a = await as<{ qty: number }>(CASH_A, "select qty from public.inventory where product_id = 'g3'");
    expect(a).toEqual([{ qty: 5 }]); // cashier A sees only store A
    await expect(as(MGR_A, "select public.adjust_stock($1, 'g3', 1, 'receive')", [storeB])).rejects.toThrow(/manager or the owner/);
  });
});

describe("sales", () => {
  it("records a sale, takes it off stock and queues a WhatsApp alert", async () => {
    const s = sale();
    const [{ r }] = await as<{ r: { status: string; total: number } }>(CASH_A, "select public.submit_sale($1) as r", [s]);
    expect(r.status).toBe("created");
    const [{ qty }] = await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = 'g3'", [storeA]);
    expect(qty).toBe(4);
    const notes = await as<{ kind: string; message: string }>(CEO, "select kind, message from public.notifications where ref_id = $1", [s.id]);
    expect(notes.find((n) => n.kind === "sale")?.message).toContain("Campus store");
    expect(notes.find((n) => n.kind === "sale")?.message).toContain("135,000");
  });

  it("never duplicates a sale that is sent twice (sync retry)", async () => {
    const s = sale();
    await as(CASH_A, "select public.submit_sale($1)", [s]);
    const [{ r }] = await as<{ r: { status: string } }>(CASH_A, "select public.submit_sale($1) as r", [s]);
    expect(r.status).toBe("duplicate");
    const [{ n }] = await as<{ n: number }>(CEO, "select count(*)::int as n from public.sales where id = $1", [s.id]);
    expect(n).toBe(1);
  });

  it("recomputes money on the server and rejects underpayment", async () => {
    const tampered = sale({ subtotal: 1, total: 1, payments: [{ method: "cash", amount: 1000 }] });
    await expect(as(CASH_A, "select public.submit_sale($1)", [tampered])).rejects.toThrow(/less than total/);
    await expect(as(CASH_A, "select public.submit_sale($1)", [sale({ discount: 999999999 })])).rejects.toThrow(/Invalid discount/);
  });

  it("works out change from what the customer paid", async () => {
    const [{ r }] = await as<{ r: { change: number } }>(CASH_A, "select public.submit_sale($1) as r", [
      sale({ payments: [{ method: "cash", amount: 140000 }] }),
    ]);
    expect(Number(r.change)).toBe(5000);
  });

  it("stops a cashier selling for another store", async () => {
    await expect(as(CASH_B, "select public.submit_sale($1)", [sale({ cashier_id: CASH_B })])).rejects.toThrow(/No access/);
  });

  it("accepts quick-sale items that are not in inventory", async () => {
    const s = sale({ lines: [{ product_id: null, name: "Phone pouch", unit_price: 3000, quantity: 2 }], payments: [{ method: "transfer", amount: 6000 }] });
    await as(CASH_A, "select public.submit_sale($1)", [s]);
    const [{ kind }] = await as<{ kind: string }>(CEO, "select kind from public.notifications where ref_id = $1", [s.id]);
    expect(kind).toBe("quick_sale");
  });

  it("never blocks an offline sale even if stock runs out, but flags it", async () => {
    const s = sale({ offline: true, lines: [{ product_id: "g3", name: "JBL Flip 6", unit_price: 135000, quantity: 10 }], payments: [{ method: "cash", amount: 1350000 }] });
    await as(CASH_A, "select public.submit_sale($1)", [s]);
    const kinds = (await as<{ kind: string }>(CEO, "select kind from public.notifications where ref_id = $1", [s.id])).map((x) => x.kind);
    expect(kinds).toContain("negative_stock");
    const [{ message }] = await as<{ message: string }>(CEO, "select message from public.notifications where ref_id = $1 and kind = 'sale'", [s.id]);
    expect(message).toContain("made offline");
  });
});

describe("refunds and permissions", () => {
  it("cashiers cannot refund; managers can, and stock comes back once", async () => {
    const s = sale();
    await as(CASH_A, "select public.submit_sale($1)", [s]);
    const before = (await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = 'g3'", [storeA]))[0].qty;
    await expect(as(CASH_A, "select public.refund_sale($1, 'x')", [s.id])).rejects.toThrow(/manager or the owner/);
    await as(MGR_A, "select public.refund_sale($1, 'faulty')", [s.id]);
    await as(MGR_A, "select public.refund_sale($1, 'again')", [s.id]); // second refund is a no-op
    const after = (await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = 'g3'", [storeA]))[0].qty;
    expect(after).toBe(before + 1);
  });

  it("clients cannot write tables directly", async () => {
    await expect(as(CASH_A, "update public.inventory set qty = 999")).rejects.toThrow(/permission denied/);
    await expect(as(CASH_A, "insert into public.sales (id) values (gen_random_uuid())")).rejects.toThrow(/permission denied/);
  });

  it("other stores' sales are invisible to a cashier; the owner sees all", async () => {
    const seenByB = await as<{ n: number }>(CASH_B, "select count(*)::int as n from public.sales");
    expect(seenByB[0].n).toBe(0);
    const seenByCeo = await as<{ n: number }>(CEO, "select count(*)::int as n from public.sales");
    expect(seenByCeo[0].n).toBeGreaterThan(0);
  });

  it("only the owner moves stock between stores", async () => {
    await expect(as(MGR_A, "select public.transfer_stock($1, $2, 'g3', 1)", [storeB, storeA])).rejects.toThrow(/Only the owner/);
    await as(CEO, "select public.transfer_stock($1, $2, 'g3', 2)", [storeB, storeA]);
    const [{ qty }] = await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = 'g3'", [storeB]);
    expect(qty).toBe(7);
  });

  it("flags a cash shortage when a shift is closed", async () => {
    const id = crypto.randomUUID();
    const opened = new Date().toISOString();
    await as(CASH_A, "select public.save_shift($1)", [{ id, store_id: storeA, cashier_id: CASH_A, opened_at: opened, opening_cash: 10000 }]);
    await as(CASH_A, "select public.submit_sale($1)", [sale()]);
    const [shift] = await as<{ expected_cash: string }>(CASH_A, "select (public.save_shift($1)).expected_cash", [
      { id, store_id: storeA, cashier_id: CASH_A, opened_at: opened, closed_at: new Date(Date.now() + 1000).toISOString(), counted_cash: 100000 },
    ]);
    expect(Number(shift.expected_cash)).toBe(145000);
    const [{ n }] = await as<{ n: number }>(CEO, "select count(*)::int as n from public.notifications where kind = 'shift_short' and ref_id = $1", [id]);
    expect(n).toBe(1);
  });
});

describe("per-store products", () => {
  const save = (uid: string, p: Record<string, unknown>) =>
    as<{ id: string; store_id: string | null }>(uid, "select id, store_id from public.save_store_product($1)", [p]);

  it("a manager adds a product to their own store with price and opening stock in one step", async () => {
    const [prod] = await save(MGR_A, { name: "Oraimo Power Bank 20000", price: 18000, add_qty: 7, store_id: storeA, category: "Gadgets" });
    expect(prod.store_id).toBe(storeA);
    const [inv] = await as<{ qty: number; price: string }>(CEO, "select qty, price from public.inventory where store_id = $1 and product_id = $2", [storeA, prod.id]);
    expect(inv.qty).toBe(7);
    expect(Number(inv.price)).toBe(18000);
  });

  it("a manager cannot add to another store, or make a shared product", async () => {
    await expect(save(MGR_A, { name: "X", price: 1, store_id: storeB })).rejects.toThrow(/your own store/);
    await expect(save(MGR_A, { name: "X", price: 1 })).rejects.toThrow(/Choose a store/);
  });

  it("each store only sees its own products plus shared ones", async () => {
    const [onlyB] = await save(CEO, { name: "City-only Speaker", price: 50000, store_id: storeB });
    const seenByA = await as<{ id: string }>(CASH_A, "select id from public.products where id = $1", [onlyB.id]);
    const seenByB = await as<{ id: string }>(CASH_B, "select id from public.products where id = $1", [onlyB.id]);
    expect(seenByA).toHaveLength(0);
    expect(seenByB).toHaveLength(1);
    const shared = await as<{ id: string }>(CASH_A, "select id from public.products where id = 'g3'");
    expect(shared).toHaveLength(1);
  });

  it("cashiers cannot add products", async () => {
    await expect(save(CASH_A, { name: "X", price: 1, store_id: storeA })).rejects.toThrow(/your own store/);
  });
});

describe("cashier anti-fraud rules", () => {
  it("a cashier can only record sales in their own name", async () => {
    await expect(as(CASH_A, "select public.submit_sale($1)", [sale({ cashier_id: MGR_A })])).rejects.toThrow(/own name/);
  });

  it("nobody can sell below the last price, and each line keeps its cost", async () => {
    await as(CEO, "select public.save_store_product($1)", [{ id: "g3", store_id: "", name: "JBL Flip 6", price: 135000, last_price: 120000, cost_price: 100000 }]);
    const low = { lines: [{ product_id: "g3", name: "JBL Flip 6", unit_price: 110000, quantity: 1 }], payments: [{ method: "cash", amount: 110000 }] };
    await expect(as(CASH_A, "select public.submit_sale($1)", [sale(low)])).rejects.toThrow(/below its last price/);
    await expect(as(MGR_A, "select public.submit_sale($1)", [sale({ ...low, cashier_id: MGR_A })])).rejects.toThrow(/below its last price/);
    await expect(as(CASH_A, "select public.submit_sale($1)", [sale({ discount: 20000 })])).rejects.toThrow(/below the last price/);
    const ok = sale({ lines: [{ product_id: "g3", name: "JBL Flip 6", unit_price: 125000, quantity: 2 }], payments: [{ method: "transfer", amount: 250000 }] });
    await as(CASH_A, "select public.submit_sale($1)", [ok]);
    const [l] = await as<{ unit_cost: string }>(CEO, "select unit_cost from public.sale_lines where sale_id = $1", [ok.id]);
    expect(Number(l.unit_cost)).toBe(100000);
    await expect(as(CEO, "select public.save_store_product($1)", [{ id: "g3", store_id: "", name: "JBL Flip 6", price: 135000, last_price: 140000 }])).rejects.toThrow(/higher than the selling price/);
  });

  it("cashiers can't read sales, sale lines, shifts or cost prices; managers can", async () => {
    for (const t of ["sales", "sale_lines", "shifts", "product_costs"]) {
      const [{ n }] = await as<{ n: number }>(CASH_A, `select count(*)::int as n from public.${t}`);
      expect(n, t).toBe(0);
    }
    const [{ n }] = await as<{ n: number }>(MGR_A, "select count(*)::int as n from public.sales");
    expect(n).toBeGreaterThan(0);
  });

  it("bulk orders: owner adds customers, cashier takes the order and part payments", async () => {
    await expect(as(CASH_A, "select public.upsert_customer($1)", [{ name: "Big Buyer" }])).rejects.toThrow(/Only the owner/);
    const [{ id: cust }] = await as<{ id: string }>(CEO, "select (public.upsert_customer($1)).id", [{ name: "Big Buyer", phone: "080" }]);
    const [{ qty: before }] = await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = 'g3'", [storeA]);
    const order = (price: number, paid: number) => ({ customer_id: cust, store_id: storeA, paid, method: "transfer", lines: [{ product_id: "g3", name: "JBL Flip 6", unit_price: price, quantity: 3 }] });
    await expect(as(CASH_A, "select public.create_bulk_order($1)", [order(100000, 0)])).rejects.toThrow(/below its last price/);
    const [{ id }] = await as<{ id: string }>(CASH_A, "select (public.create_bulk_order($1)).id", [order(125000, 200000)]);
    const [o] = await as<{ total: string; paid: string }>(CASH_A, "select total, paid from public.bulk_orders where id = $1", [id]);
    expect([Number(o.total), Number(o.paid)]).toEqual([375000, 200000]);
    expect(await as(CASH_A, "select * from public.bulk_order_lines")).toEqual([]);
    await expect(as(CASH_A, "select public.add_bulk_payment($1, 200000, 'cash')", [id])).rejects.toThrow(/not more than what is owed/);
    await as(CASH_A, "select public.add_bulk_payment($1, 175000, 'cash')", [id]);
    expect(await as(CASH_A, "select * from public.bulk_orders where id = $1", [id])).toEqual([]); // paid off: off the cashier's list
    await expect(as(CASH_A, "select public.cancel_bulk_order($1)", [id])).rejects.toThrow(/Order not found|manager/);
    await as(MGR_A, "select public.cancel_bulk_order($1)", [id]);
    const [{ qty: after }] = await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = 'g3'", [storeA]);
    expect(after).toBe(before);
  });

  it("receipt intake: adds known and new products once, all or nothing", async () => {
    const stock = async (id: string) => Number((await as<{ qty: number }>(CEO, "select qty from public.inventory where store_id = $1 and product_id = $2", [storeA, id]))[0]?.qty ?? 0);
    const [{ id: own }] = await as<{ id: string }>(MGR_A, "select (public.save_store_product($1)).id", [{ store_id: storeA, name: "Oraimo 20W", price: 9000, cost_price: 5000, last_price: 8000, add_qty: 5 }]);
    const id = crypto.randomUUID();
    const receipt = { id, store_id: storeA, supplier: "Alaba Imports", receipt_no: "0042", lines: [
      { product_id: own, name: "Oraimo 20W", qty: 10, cost_price: 5500, price: 9500 },
      { product_id: null, name: "Type C cable", category: "Gadgets", qty: 20, cost_price: 800, price: 2000, last_price: 1500 },
    ] };
    await expect(as(CASH_A, "select public.receive_stock($1)", [receipt])).rejects.toThrow(/Only a manager/);
    await expect(as(MGR_A, "select public.receive_stock($1)", [{ ...receipt, store_id: storeB }])).rejects.toThrow(/Only a manager/);
    // One bad line: nothing at all is saved.
    await expect(as(MGR_A, "select public.receive_stock($1)", [{ ...receipt, lines: [receipt.lines[0], { name: "Bad", qty: 0 }] }])).rejects.toThrow(/how many of Bad/);
    await expect(as(MGR_A, "select public.receive_stock($1)", [{ ...receipt, lines: [{ ...receipt.lines[0], price: 7000 }] }])).rejects.toThrow(/Last price of Oraimo 20W/);
    expect(await stock(own)).toBe(5);
    await as(MGR_A, "select public.receive_stock($1)", [receipt]);
    await as(MGR_A, "select public.receive_stock($1)", [receipt]); // double tap
    expect(await stock(own)).toBe(15);
    const [p] = await as<Record<string, string>>(MGR_A, "select p.base_price, p.last_price, c.cost_price, i.price from public.products p join public.product_costs c on c.product_id = p.id join public.inventory i on i.product_id = p.id where p.id = $1", [own]);
    expect([p.base_price, p.last_price, p.cost_price, p.price].map(Number)).toEqual([9500, 8000, 5500, 9500]);
    const made = await as<{ id: string }>(MGR_A, "select id from public.products where name = 'Type C cable' and store_id = $1", [storeA]);
    expect(made).toHaveLength(1);
    expect(await stock(made[0].id)).toBe(20);
    const [r] = await as<{ total_cost: string }>(MGR_A, "select total_cost from public.stock_receipts where id = $1", [id]);
    expect(Number(r.total_cost)).toBe(71000);
    expect(await as(CASH_A, "select * from public.stock_receipts")).toEqual([]);
    // Shared products: a manager adds stock but can't change the price.
    const before = await stock("g3");
    await as(MGR_A, "select public.receive_stock($1)", [{ id: crypto.randomUUID(), store_id: storeA, lines: [{ product_id: "g3", name: "JBL", qty: 2, cost_price: 1, price: 999999 }] }]);
    expect(await stock("g3")).toBe(before + 2);
    const [g] = await as<{ base_price: string }>(CEO, "select base_price from public.products where id = 'g3'");
    expect(Number(g.base_price)).toBe(135000);
  });

  it("no new sales once the shift is closed, but sales made before closing still sync", async () => {
    const before = new Date(Date.now() - 60_000).toISOString();
    await db.exec(`update public.staff set on_shift = false, shift_changed_at = now() where id = '${CASH_A}'`);
    await expect(as(CASH_A, "select public.submit_sale($1)", [sale({ created_at: new Date(Date.now() + 1000).toISOString() })])).rejects.toThrow(/shift is closed/);
    await as(CASH_A, "select public.submit_sale($1)", [sale({ created_at: before })]);
    await db.exec(`update public.staff set on_shift = true where id = '${CASH_A}'`);
  });

});
