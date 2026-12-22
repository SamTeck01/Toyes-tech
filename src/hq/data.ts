import { errMsg } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import type { LocalSale } from "@/pos/localdb";

export interface SaleRow {
  id: string;
  receipt_no: string;
  store_id: string;
  cashier_id: string;
  created_at: string;
  synced_at: string;
  offline: boolean;
  subtotal: number;
  discount: number;
  total: number;
  change_given: number;
  payments: { method: "cash" | "transfer" | "card"; amount: number }[];
  customer_name: string | null;
  customer_phone: string | null;
  status: "completed" | "refunded";
  refund_reason: string | null;
  sale_lines: { product_id: string | null; name: string; unit_price: number; quantity: number }[];
}

const num = (x: unknown) => Number(x ?? 0);

/** The server hands back at most 1,000 rows per request, so bigger periods are read page by page. */
export const fetchSales = async (opts: { from: string; to?: string; storeId?: string; limit?: number }) => {
  const want = opts.limit ?? 1000;
  const PAGE = 1000;
  const rows: Record<string, unknown>[] = [];
  for (let start = 0; start < want; start += PAGE) {
    let q = supabase!
      .from("sales")
      .select("*, sale_lines(product_id,name,unit_price,quantity)")
      .gte("created_at", opts.from)
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, Math.min(want, start + PAGE) - 1);
    if (opts.to) q = q.lt("created_at", opts.to);
    if (opts.storeId) q = q.eq("store_id", opts.storeId);
    const { data, error } = await q;
    if (error) throw new Error(errMsg(error));
    rows.push(...(data ?? []));
    if ((data ?? []).length < Math.min(PAGE, want - start)) break;
  }
  return rows.map((s: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
    ...s,
    subtotal: num(s.subtotal),
    discount: num(s.discount),
    total: num(s.total),
    change_given: num(s.change_given),
    payments: (s.payments ?? []).map((p: { method: string; amount: unknown }) => ({ ...p, amount: num(p.amount) })),
    sale_lines: (s.sale_lines ?? []).map((l: { unit_price: unknown }) => ({ ...l, unit_price: num(l.unit_price) })),
  })) as SaleRow[];
};

/** Reads a whole table past the server's 1,000-row page. `q` must return a fresh, ordered query each time. */
const readAll = async <T,>(q: () => { range: (a: number, b: number) => PromiseLike<{ data: unknown; error: unknown }> }) => {
  const rows: T[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await q().range(start, start + 999);
    if (error) throw new Error(errMsg(error));
    rows.push(...((data ?? []) as T[]));
    if (((data ?? []) as T[]).length < 1000) return rows;
  }
};

export interface StockRow {
  id: string; at: string; store_id: string | null; name: string; brand: string | null; category: string; subcategory: string | null; condition: string | null;
  image: string | null; barcode: string | null; base_price: number; last_price: number; qty: number; price: number; low: number;
}
/** What each store sells and has: its own products plus the shared ones, with stock and the price charged there. */
export const fetchStock = async (storeIds: string[]): Promise<StockRow[]> => {
  if (!storeIds.length) return [];
  type P = Omit<StockRow, "at" | "qty" | "price" | "low">;
  type I = { store_id: string; product_id: string; qty: number; price: number | null; low_stock_at: number | null };
  const [products, inv] = await Promise.all([
    readAll<P>(() => supabase!.from("products").select("id,store_id,name,brand,category,subcategory,condition,image,barcode,base_price,last_price").eq("active", true).order("name").order("id")),
    readAll<I>(() => supabase!.from("inventory").select("store_id,product_id,qty,price,low_stock_at").in("store_id", storeIds).order("product_id").order("store_id")),
  ]);
  const have = new Map(inv.map((i) => [`${i.store_id}|${i.product_id}`, i]));
  return storeIds.flatMap((at) => products.filter((p) => p.store_id === null || p.store_id === at).map((p) => {
    const i = have.get(`${at}|${p.id}`);
    return { ...p, at, base_price: num(p.base_price), last_price: num(p.last_price), qty: i?.qty ?? 0, price: num(i?.price ?? p.base_price), low: i?.low_stock_at ?? 2 };
  }));
};

/** What each product cost, for people allowed to see it (the database hides it from cashiers). */
export const fetchCosts = async () =>
  new Map((await readAll<{ product_id: string; cost_price: number }>(() => supabase!.from("product_costs").select("product_id,cost_price").order("product_id"))).map((c) => [c.product_id, num(c.cost_price)] as const));

/** "HP ProBook and 1 more" */
export const saleTitle = (s: { sale_lines: { name: string; quantity: number }[] }) => {
  const [a, ...rest] = s.sale_lines;
  return !a ? "Sale" : `${a.quantity > 1 ? `${a.quantity} × ` : ""}${a.name || "Unlisted item"}${rest.length ? ` and ${rest.length} more` : ""}`;
};
export const saleItems = (s: { sale_lines: { name: string; quantity: number }[] }) => s.sale_lines.map((l) => `${l.quantity > 1 ? `${l.quantity} × ` : ""}${l.name || "Unlisted item"}`).join(", ") || "Sale";
export const paidBy = (p: { method: string }[]) => [...new Set(p.map((x) => x.method))].join(" and ") || "cash";
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fetchStaffNames = async () => {
  const { data } = await supabase!.from("staff").select("id,full_name");
  return new Map((data ?? []).map((s) => [s.id as string, s.full_name as string] as const));
};

/** Net takings per payment method (cash is net of change given). */
export const takings = (sales: SaleRow[]) => {
  const out = { cash: 0, transfer: 0, card: 0 };
  sales.filter((s) => s.status === "completed").forEach((s) => {
    s.payments.forEach((p) => (out[p.method] += p.amount));
    out.cash -= s.change_given;
  });
  return out;
};

/** Shape a server sale like a till sale so the same receipt component can print it. */
export const asReceipt = (s: SaleRow, storeName: string, cashierName: string): LocalSale => ({
  id: s.id,
  receipt_no: s.receipt_no,
  store_id: s.store_id,
  store_name: storeName,
  device_id: "",
  cashier_id: s.cashier_id,
  cashier_name: cashierName,
  created_at: s.created_at,
  offline: s.offline,
  lines: s.sale_lines,
  subtotal: s.subtotal,
  discount: s.discount,
  total: s.total,
  change_given: s.change_given,
  payments: s.payments,
  customer_name: s.customer_name ?? undefined,
  customer_phone: s.customer_phone ?? undefined,
  status: s.status,
  sync: "synced",
});

export const startOfDay = (daysAgo = 0) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
};
