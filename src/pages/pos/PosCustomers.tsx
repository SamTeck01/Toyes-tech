import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Plus, Minus, Trash2 } from "@/components/icons";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/format";
import { searchProducts } from "@/lib/search";
import MoneyInput from "@/components/MoneyInput";
import type { LocalProduct } from "@/pos/localdb";
import type { Product } from "@/data/products";

type Customer = { id: string; name: string; phone: string | null; note: string | null };
type Order = { id: string; order_no: string; created_at: string; total: number; paid: number };
type Line = { product_id: string; name: string; unit_price: number; quantity: number; floor: number };
type Method = "cash" | "transfer" | "card";
const METHODS: Method[] = ["cash", "transfer", "card"];
const label = (m: Method) => (m === "cash" ? "Cash" : m === "card" ? "Card" : "Transfer");

/** Cashier side of bulk orders: pick a customer (the owner adds them), take the order, record what's paid and what's owed. Needs internet. */
const PosCustomers = ({ open, onOpenChange, storeId, products, priceOf }: {
  open: boolean; onOpenChange: (o: boolean) => void; storeId: string; products: LocalProduct[]; priceOf: (id: string) => number;
}) => {
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("");
  const [cust, setCust] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [paid, setPaid] = useState(0);
  const [method, setMethod] = useState<Method>("transfer");
  const [busy, setBusy] = useState(false);
  const [payFor, setPayFor] = useState<Order | null>(null);
  const [payAmt, setPayAmt] = useState(0);

  useEffect(() => {
    if (!open || !supabase) return;
    setErr("");
    if (!navigator.onLine) { setErr("Customers need internet. Turn on data and try again."); return; }
    supabase.from("customers").select("id,name,phone,note").eq("active", true).order("name").then(({ data, error }) => {
      if (error) setErr(error.message); else setCustomers(data as Customer[]);
    });
  }, [open]);

  const loadOrders = async (c: Customer) => {
    const { data } = await supabase!.from("bulk_orders").select("id,order_no,created_at,total,paid").eq("customer_id", c.id).eq("store_id", storeId).order("created_at", { ascending: false });
    setOrders(((data ?? []) as Order[]).map((o) => ({ ...o, total: Number(o.total), paid: Number(o.paid) })));
  };
  const pick = (c: Customer) => { setCust(c); setLines([]); setPaid(0); setQ(""); void loadOrders(c); };

  const matches = useMemo(() => {
    if (!q.trim()) return [];
    const asProducts = products.map((p) => ({ ...p, price: p.base_price, inStock: true, stock: 0 }) as unknown as Product);
    return searchProducts(asProducts, q).slice(0, 8);
  }, [q, products]);

  const add = (id: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    setLines((prev) => prev.some((l) => l.product_id === id)
      ? prev.map((l) => (l.product_id === id ? { ...l, quantity: l.quantity + 1 } : l))
      : [...prev, { product_id: id, name: p.name, unit_price: priceOf(id), quantity: 1, floor: p.last_price ?? 0 }]);
    setQ("");
  };
  const total = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const low = lines.filter((l) => l.floor > 0 && l.unit_price < l.floor);
  const canSave = !!cust && lines.length > 0 && low.length === 0 && lines.every((l) => l.unit_price > 0) && paid <= total && !busy;

  const save = async () => {
    if (!canSave || !cust) return;
    setBusy(true);
    try {
      const { error } = await supabase!.rpc("create_bulk_order", { p: { customer_id: cust.id, store_id: storeId, paid, method, lines: lines.map(({ floor: _f, ...l }) => l) } });
      if (error) throw error;
      toast.success(`Bulk order saved · ${formatPrice(total)} · owing ${formatPrice(total - paid)}`);
      setLines([]); setPaid(0);
      void loadOrders(cust);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const pay = async () => {
    if (!payFor || !cust || payAmt <= 0) return;
    setBusy(true);
    try {
      const { error } = await supabase!.rpc("add_bulk_payment", { p_order: payFor.id, p_amount: payAmt, p_method: method });
      if (error) throw error;
      toast.success(`Payment of ${formatPrice(payAmt)} recorded`);
      setPayFor(null); setPayAmt(0);
      void loadOrders(cust);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const shown = (customers ?? []).filter((c) => !filter || `${c.name} ${c.phone ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  const methodPicker = (
    <div className="grid grid-cols-3 gap-1.5">
      {METHODS.map((m) => <button key={m} onClick={() => setMethod(m)} className={`rounded-lg py-2 text-sm font-bold ${method === m ? "bg-ink text-white" : "border border-line"}`}>{label(m)}</button>)}
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setCust(null); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {!cust ? (
          <>
            <SheetHeader><SheetTitle>Customers</SheetTitle><SheetDescription>Tap a customer to take a bulk order. Only the owner adds customers.</SheetDescription></SheetHeader>
            {err ? <p className="mt-6 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{err}</p> : (
              <>
                <input placeholder="Search customers" value={filter} onChange={(e) => setFilter(e.target.value)} className="mt-4 w-full rounded-xl border border-line px-4 py-2.5 text-sm outline-none focus:border-ink/40" />
                {customers === null ? <p className="py-8 text-center text-sm text-ink/70">Loading…</p> : shown.length === 0 ? <p className="py-8 text-center text-sm text-ink/70">No customers yet. Ask the owner to add them in HQ.</p> : (
                  <ul className="mt-3 divide-y divide-line">
                    {shown.map((c) => (
                      <li key={c.id}><button onClick={() => pick(c)} className="w-full py-3 text-left"><p className="font-bold">{c.name}</p>{c.phone && <p className="text-xs text-ink/70">{c.phone}</p>}</button></li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <SheetHeader>
              <button onClick={() => setCust(null)} className="flex items-center gap-1 text-sm font-semibold text-ink/70"><ArrowLeft className="h-4 w-4" /> Customers</button>
              <SheetTitle>{cust.name}</SheetTitle>
              <SheetDescription>{cust.phone ?? "Bulk order"}</SheetDescription>
            </SheetHeader>

            {orders.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-sm font-bold">Still owing</p>
                <ul className="mt-2 space-y-2">
                  {orders.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>{o.order_no} · {new Date(o.created_at).toLocaleDateString("en-NG")}<br /><b>{formatPrice(o.total - o.paid)}</b> left of {formatPrice(o.total)}</span>
                      <button onClick={() => { setPayFor(o); setPayAmt(o.total - o.paid); }} className="rounded-lg bg-ink px-3 py-1.5 text-xs font-bold text-white">Add payment</button>
                    </li>
                  ))}
                </ul>
                {payFor && (
                  <div className="mt-3 space-y-2 border-t border-amber-200 pt-3">
                    <MoneyInput label={`Payment for ${payFor.order_no}`} value={payAmt} onChange={setPayAmt} />
                    {methodPicker}
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={pay} disabled={busy || payAmt <= 0 || payAmt > payFor.total - payFor.paid} className="rounded-xl bg-primary py-2.5 text-sm font-bold text-white disabled:opacity-40">Record payment</button>
                      <button onClick={() => setPayFor(null)} className="rounded-xl border border-line py-2.5 text-sm font-bold">Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="mt-5 text-sm font-bold">New bulk order</p>
            <input placeholder="Search product to add" value={q} onChange={(e) => setQ(e.target.value)} className="mt-2 w-full rounded-xl border border-line px-4 py-2.5 text-sm outline-none focus:border-ink/40" />
            {matches.length > 0 && (
              <ul className="mt-1 divide-y divide-line rounded-xl border border-line">
                {matches.map((p) => <li key={p.id}><button onClick={() => add(p.id)} className="flex w-full justify-between px-3 py-2 text-left text-sm"><span>{p.name}</span><b>{formatPrice(priceOf(p.id))}</b></button></li>)}
              </ul>
            )}
            <ul className="mt-3 divide-y divide-line">
              {lines.map((l, i) => (
                <li key={l.product_id} className="py-2">
                  <p className="text-sm font-bold">{l.name}</p>
                  <div className="mt-1 flex items-center gap-2">
                    <div className="flex items-center rounded-lg border border-line">
                      <button aria-label="Decrease" onClick={() => setLines((p) => p.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} className="p-2"><Minus className="h-4 w-4" /></button>
                      <input aria-label="Quantity" inputMode="numeric" value={l.quantity} onChange={(e) => { const n = Math.max(1, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 1)); setLines((p) => p.map((x, j) => (j === i ? { ...x, quantity: n } : x))); }} className="w-12 text-center text-sm font-bold outline-none" />
                      <button aria-label="Increase" onClick={() => setLines((p) => p.map((x, j) => (j === i ? { ...x, quantity: x.quantity + 1 } : x)))} className="p-2"><Plus className="h-4 w-4" /></button>
                    </div>
                    <span className="text-xs text-ink/70">×</span>
                    <div className="w-32"><MoneyInput value={l.unit_price} onChange={(n) => setLines((p) => p.map((x, j) => (j === i ? { ...x, unit_price: n } : x)))} /></div>
                    <button aria-label={`Remove ${l.name}`} onClick={() => setLines((p) => p.filter((_, j) => j !== i))} className="ml-auto p-2 text-ink/70 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                  </div>
                  {l.floor > 0 && l.unit_price < l.floor && <p className="mt-1 text-xs font-semibold text-red-700">Too low. Lowest allowed is {formatPrice(l.floor)}.</p>}
                </li>
              ))}
            </ul>
            {lines.length > 0 && (
              <div className="mt-3 space-y-3 rounded-xl bg-stone-50 p-3">
                <div className="flex justify-between text-sm"><span>Order total</span><b className="text-lg">{formatPrice(total)}</b></div>
                <MoneyInput label="Amount paid now" value={paid} onChange={setPaid} />
                {methodPicker}
                <div className="flex justify-between text-sm"><span>Amount left</span><b className={total - paid > 0 ? "text-amber-700" : "text-emerald-700"}>{formatPrice(Math.max(0, total - paid))}</b></div>
                {paid > total && <p className="text-xs font-semibold text-red-700">Amount paid is more than the order total.</p>}
                <button onClick={save} disabled={!canSave} className="w-full rounded-xl bg-primary py-3.5 font-bold text-white disabled:opacity-40">{busy ? "Saving…" : "Save bulk order"}</button>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default PosCustomers;
