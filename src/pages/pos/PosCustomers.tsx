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
const PosCustomers = ({ open, onOpenChange, storeId, products, priceOf, showFloor }: {
  open: boolean; onOpenChange: (o: boolean) => void; storeId: string; products: LocalProduct[]; priceOf: (id: string) => number;
  /** Cashiers are told a price is too low, but not what the lowest price is. */
  showFloor: boolean;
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
    <div className="p-seg" role="group" aria-label="Paid by">
      {METHODS.map((m) => <button key={m} aria-pressed={method === m} onClick={() => setMethod(m)}>{label(m)}</button>)}
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setCust(null); }}>
      <SheetContent side="right" className="p-sheet sm:max-w-none">
        {!cust ? (
          <>
            <SheetHeader><SheetTitle>Customers</SheetTitle><SheetDescription>Tap a customer to take a bulk order. Only the owner adds customers.</SheetDescription></SheetHeader>
            {err ? <p role="alert" className="p-er" style={{ marginTop: 20 }}>{err}</p> : (
              <>
                <input placeholder="Search customers" aria-label="Search customers" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ marginTop: 18 }} />
                {customers === null ? <p className="p-none p-k">Loading…</p> : shown.length === 0 ? <p className="p-none p-k">No customers yet. Ask the owner to add them in HQ.</p> : (
                  <ul className="p-rows" style={{ marginTop: 8 }}>
                    {shown.map((c) => (
                      <li key={c.id}><button onClick={() => pick(c)} className="p-row"><span><span className="p-b">{c.name}</span>{c.phone && <span className="p-k p-sm block">{c.phone}</span>}</span></button></li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <SheetHeader>
              <button onClick={() => setCust(null)} className="p-lk flex items-center gap-1.5 self-start" style={{ marginLeft: -10 }}><ArrowLeft className="h-5 w-5" /> Customers</button>
              <SheetTitle>{cust.name}</SheetTitle>
              <SheetDescription>{cust.phone ?? "Bulk order"}</SheetDescription>
            </SheetHeader>

            {orders.length > 0 && (
              <section style={{ marginTop: 22 }}>
                <h3 className="p-b">Their orders</h3>
                <ul className="p-rows">
                  {orders.map((o) => {
                    const left = o.total - o.paid;
                    return (
                      <li key={o.id} className="p-row">
                        <span><span className="p-n">{o.order_no}</span><span className="p-k p-sm block">{new Date(o.created_at).toLocaleDateString("en-NG")}, {formatPrice(o.total)}</span></span>
                        {left > 0
                          ? <span className="flex items-center gap-3"><span className="p-low p-n">{formatPrice(left)} left</span><button onClick={() => { setPayFor(o); setPayAmt(left); }} className="p-btn">Pay</button></span>
                          : <span className="p-st">Paid</span>}
                      </li>
                    );
                  })}
                </ul>
                {payFor && (
                  <div className="p-box" style={{ marginTop: 10 }}>
                    <MoneyInput label={`Payment for ${payFor.order_no}`} value={payAmt} onChange={setPayAmt} />
                    {methodPicker}
                    <div className="p-two">
                      <button onClick={() => setPayFor(null)} className="p-btn w">Cancel</button>
                      <button onClick={pay} disabled={busy || payAmt <= 0 || payAmt > payFor.total - payFor.paid} className="p-btn r">Save payment</button>
                    </div>
                  </div>
                )}
              </section>
            )}

            <h3 className="p-b" style={{ margin: "26px 0 10px" }}>New bulk order</h3>
            <input placeholder="Search product to add" aria-label="Search product to add" value={q} onChange={(e) => setQ(e.target.value)} />
            {matches.length > 0 && (
              <ul className="p-rows" style={{ padding: "4px 14px" }}>
                {matches.map((p) => <li key={p.id}><button onClick={() => add(p.id)} className="p-row"><span>{p.name}</span><span className="p-n">{formatPrice(priceOf(p.id))}</span></button></li>)}
              </ul>
            )}
            <ul className="p-rows" style={{ marginTop: 8 }}>
              {lines.map((l, i) => (
                <li key={l.product_id} style={{ padding: "12px 0" }}>
                  <div className="p-l1"><span>{l.name}</span><span className="p-n">{formatPrice(l.unit_price * l.quantity)}</span></div>
                  <div className="p-l2" style={{ alignItems: "flex-start" }}>
                    <div className="p-q">
                      <button aria-label={`One fewer ${l.name}`} onClick={() => setLines((p) => p.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))}><Minus /></button>
                      <input aria-label={`Quantity of ${l.name}`} inputMode="numeric" value={l.quantity} onChange={(e) => { const n = Math.max(1, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 1)); setLines((p) => p.map((x, j) => (j === i ? { ...x, quantity: n } : x))); }} />
                      <button aria-label={`One more ${l.name}`} onClick={() => setLines((p) => p.map((x, j) => (j === i ? { ...x, quantity: x.quantity + 1 } : x)))}><Plus /></button>
                    </div>
                    <div className="min-w-0 flex-1"><MoneyInput ariaLabel={`Price of one ${l.name}`} showWords={false} value={l.unit_price} onChange={(n) => setLines((p) => p.map((x, j) => (j === i ? { ...x, unit_price: n } : x)))} /></div>
                    <button aria-label={`Remove ${l.name}`} onClick={() => setLines((p) => p.filter((_, j) => j !== i))} className="p-ib"><Trash2 /></button>
                  </div>
                  {l.floor > 0 && l.unit_price < l.floor && <p role="alert" className="p-er" style={{ marginTop: 6 }}>{showFloor ? `Too low. The lowest is ${formatPrice(l.floor)}.` : "This price is too low. Raise it, or ask your manager."}</p>}
                </li>
              ))}
            </ul>
            {lines.length > 0 && (
              <div className="p-box" style={{ marginTop: 10 }}>
                <div className="p-tot"><span>Order total</span><b className="p-n lg">{formatPrice(total)}</b></div>
                <MoneyInput label="Amount paid now" value={paid} onChange={setPaid} />
                {methodPicker}
                <div className="p-tot"><span>Left to pay</span><span className={`p-n ${total - paid > 0 ? "p-low" : "p-st"}`}>{formatPrice(Math.max(0, total - paid))}</span></div>
                {paid > total && <p role="alert" className="p-er">The amount paid is more than the order total.</p>}
                <button onClick={save} disabled={!canSave} className="p-btn r full big">{busy ? "Saving…" : "Save bulk order"}</button>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default PosCustomers;
