import { useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useHQ, rpc } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/format";
import { confirmAction } from "@/components/Confirm";
import MoneyInput from "@/components/MoneyInput";
import { PageHeader, Panel, Pill, Segmented, EmptyState, SkeletonRows, StatCard, btn, field, label, table } from "@/components/hq/kit";
import { Plus, Users } from "@/components/icons";

type Customer = { id: string; name: string; phone: string | null; note: string | null; store_id: string | null; active: boolean };
type Line = { name: string; unit_price: number; unit_cost: number | null; quantity: number };
type Payment = { amount: number; method: string; created_at: string; staff_id: string | null };
type Order = {
  id: string; order_no: string; customer_id: string; store_id: string; cashier_id: string; created_at: string;
  total: number; paid: number; status: "open" | "cancelled"; note: string | null;
  bulk_order_lines: Line[]; bulk_order_payments: Payment[];
};
type Filter = "owing" | "all" | "paid";

/** Bulk-order customers: the owner adds them; cashiers take their orders at the POS; HQ follows what's owed. */
const Customers = () => {
  const { stores, isOwner } = useHQ();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [staff, setStaff] = useState<Map<string, string>>(new Map());
  const [form, setForm] = useState<Partial<Customer> | null>(null);
  const [filter, setFilter] = useState<Filter>("owing");
  const [onlyCust, setOnlyCust] = useState<string>("");
  const [open, setOpen] = useState<Order | null>(null);
  const [payAmt, setPayAmt] = useState(0);
  const [payMethod, setPayMethod] = useState("transfer");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [c, o, s] = await Promise.all([
      supabase!.from("customers").select("id,name,phone,note,store_id,active").order("name"),
      supabase!.from("bulk_orders").select("*, bulk_order_lines(name,unit_price,unit_cost,quantity), bulk_order_payments(amount,method,created_at,staff_id)").order("created_at", { ascending: false }).limit(1000),
      supabase!.from("staff").select("id,full_name"),
    ]);
    setCustomers((c.data ?? []) as Customer[]);
    setOrders(((o.data ?? []) as Order[]).map((x) => ({ ...x, total: Number(x.total), paid: Number(x.paid) })));
    setStaff(new Map((s.data ?? []).map((r) => [r.id as string, r.full_name as string] as const)));
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { if (open && orders) setOpen(orders.find((o) => o.id === open.id) ?? null); }, [orders]); // eslint-disable-line react-hooks/exhaustive-deps

  const custName = (id: string) => customers?.find((c) => c.id === id)?.name ?? "Customer";
  const storeName = (id: string | null) => (id ? stores.find((s) => s.id === id)?.name ?? "Store" : "All stores");
  const live = (orders ?? []).filter((o) => o.status === "open");
  const owedBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of live) m.set(o.customer_id, (m.get(o.customer_id) ?? 0) + o.total - o.paid);
    return m;
  }, [live]);
  const totalOwed = live.reduce((s, o) => s + o.total - o.paid, 0);
  const profitOf = (o: Order) => o.bulk_order_lines.reduce((s, l) => s + (l.unit_price - (l.unit_cost ?? l.unit_price)) * l.quantity, 0);
  const shown = (orders ?? []).filter((o) => (!onlyCust || o.customer_id === onlyCust) && (filter === "all" || (filter === "owing" ? o.status === "open" && o.paid < o.total : o.status === "open" && o.paid >= o.total)));

  const save = async () => {
    if (!form?.name?.trim()) return toast.error("Enter the customer's name.");
    setBusy(true);
    try {
      await rpc("upsert_customer", { p: { id: form.id ?? "", name: form.name, phone: form.phone ?? "", note: form.note ?? "", store_id: form.store_id ?? "", active: form.active ?? true } });
      toast.success(form.id ? "Customer updated" : `${form.name} added`);
      setForm(null);
      void load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const pay = async () => {
    if (!open || payAmt <= 0) return;
    setBusy(true);
    try {
      await rpc("add_bulk_payment", { p_order: open.id, p_amount: payAmt, p_method: payMethod });
      toast.success(`${formatPrice(payAmt)} recorded`);
      setPayAmt(0);
      void load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const cancel = async () => {
    if (!open || !(await confirmAction({ title: `Cancel ${open.order_no}?`, body: "The items go back into stock. Money already paid is not refunded automatically.", confirm: "Cancel order", danger: true }))) return;
    try { await rpc("cancel_bulk_order", { p_order: open.id }); toast.success("Order cancelled"); void load(); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="space-y-5">
      <Helmet><title>Customers | Toyes Tech HQ</title></Helmet>
      <PageHeader
        title="Customers & bulk orders"
        subtitle={isOwner ? "Add bulk-order customers here. Cashiers take their orders and payments at the POS." : "Bulk orders taken at your store."}
        actions={isOwner && <button onClick={() => setForm({ active: true, store_id: null })} className={btn.primary}><Plus className="h-4 w-4" /> Add customer</button>}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Owed to you" value={formatPrice(totalOwed)} tone={totalOwed > 0 ? "warn" : "good"} sub={`${live.filter((o) => o.paid < o.total).length} orders not fully paid`} />
        <StatCard label="Bulk orders (all time)" value={formatPrice(live.reduce((s, o) => s + o.total, 0))} sub={`${live.length} orders`} />
        <StatCard label="Gross profit on bulk orders" value={formatPrice(live.reduce((s, o) => s + profitOf(o), 0))} sub="Selling price minus cost price" />
      </div>

      <Panel title="Customers" padded={false}>
        {customers === null ? <SkeletonRows rows={3} /> : customers.length === 0 ? <EmptyState icon={Users} title="No customers yet">{isOwner ? "Add your bulk buyers so cashiers can take their orders." : "The owner adds bulk-order customers."}</EmptyState> : (
          <ul className="divide-y divide-line">
            {customers.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <button onClick={() => setOnlyCust(onlyCust === c.id ? "" : c.id)} className="min-w-0 flex-1 text-left">
                  <p className={`font-semibold ${c.active ? "" : "text-ink/50 line-through"}`}>{c.name} {onlyCust === c.id && <Pill tone="accent">showing orders</Pill>}</p>
                  <p className="text-xs text-ink/70">{[c.phone, storeName(c.store_id)].filter(Boolean).join(" · ")}</p>
                </button>
                {(owedBy.get(c.id) ?? 0) > 0 && <span className="text-sm font-bold text-amber-700">owes {formatPrice(owedBy.get(c.id)!)}</span>}
                {isOwner && <button onClick={() => setForm(c)} className={btn.ghost}>Edit</button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={onlyCust ? `Orders · ${custName(onlyCust)}` : "Bulk orders"} action={<Segmented<Filter> value={filter} onChange={setFilter} options={[{ value: "owing", label: "Owing" }, { value: "paid", label: "Paid" }, { value: "all", label: "All" }]} />} padded={false}>
        {orders === null ? <SkeletonRows rows={4} /> : shown.length === 0 ? <p className="px-5 py-8 text-center text-sm text-ink/70">No orders here.</p> : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}><tr><th className={table.th}>Order</th><th className={table.th}>Customer</th><th className={table.th}>Taken by</th><th className={`${table.th} text-right`}>Total</th><th className={`${table.th} text-right`}>Paid</th><th className={`${table.th} text-right`}>Left</th></tr></thead>
              <tbody>
                {shown.map((o) => (
                  <tr key={o.id} className={`${table.tr} cursor-pointer`} onClick={() => { setOpen(o); setPayAmt(0); }}>
                    <td className={table.td}><b>{o.order_no}</b><br /><span className="text-xs text-ink/70">{new Date(o.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })} · {storeName(o.store_id)}</span> {o.status === "cancelled" && <Pill tone="warn">cancelled</Pill>}</td>
                    <td className={table.td}>{custName(o.customer_id)}</td>
                    <td className={table.td}>{staff.get(o.cashier_id) ?? "—"}</td>
                    <td className={table.num}>{formatPrice(o.total)}</td>
                    <td className={table.num}>{formatPrice(o.paid)}</td>
                    <td className={`${table.num} ${o.total - o.paid > 0 && o.status === "open" ? "text-amber-700" : ""}`}>{formatPrice(o.total - o.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Sheet open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader><SheetTitle>{form?.id ? "Edit customer" : "Add customer"}</SheetTitle><SheetDescription>Cashiers can pick this customer at the POS to take a bulk order.</SheetDescription></SheetHeader>
          {form && (
            <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <label className={label}>Name<input autoFocus className={`${field} mt-1.5`} value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className={label}>Phone<input inputMode="tel" className={`${field} mt-1.5`} value={form.phone ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
              <label className={label}>Which store serves them
                <select className={`${field} mt-1.5`} value={form.store_id ?? ""} onChange={(e) => setForm({ ...form, store_id: e.target.value || null })}>
                  <option value="">All stores</option>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className={label}>Note<input className={`${field} mt-1.5`} value={form.note ?? ""} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
              {form.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active ?? true} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active (shows at the POS)</label>}
              <button disabled={busy} className={`${btn.primary} w-full`}>{busy ? "Saving…" : "Save"}</button>
            </form>
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open && (
            <>
              <SheetHeader><SheetTitle>{open.order_no} · {custName(open.customer_id)}</SheetTitle><SheetDescription>{storeName(open.store_id)} · taken by {staff.get(open.cashier_id) ?? "—"} · {new Date(open.created_at).toLocaleString("en-NG")}</SheetDescription></SheetHeader>
              <ul className="mt-4 divide-y divide-line text-sm">
                {open.bulk_order_lines.map((l, i) => <li key={i} className="flex justify-between py-2"><span>{l.name} × {l.quantity}<br /><span className="text-xs text-ink/70">{formatPrice(l.unit_price)} each{l.unit_cost != null ? ` · cost ${formatPrice(l.unit_cost)}` : ""}</span></span><b>{formatPrice(l.unit_price * l.quantity)}</b></li>)}
              </ul>
              <div className="mt-3 space-y-1 rounded-xl bg-stone-50 p-3 text-sm">
                <div className="flex justify-between"><span>Total</span><b>{formatPrice(open.total)}</b></div>
                <div className="flex justify-between"><span>Paid</span><b>{formatPrice(open.paid)}</b></div>
                <div className="flex justify-between"><span>Left</span><b className="text-amber-700">{formatPrice(open.total - open.paid)}</b></div>
                <div className="flex justify-between"><span>Gross profit</span><b>{formatPrice(profitOf(open))}</b></div>
              </div>
              {open.bulk_order_payments.length > 0 && (
                <>
                  <p className="mt-4 text-sm font-bold">Payments</p>
                  <ul className="mt-1 text-sm">{open.bulk_order_payments.map((p, i) => <li key={i} className="flex justify-between py-1"><span>{new Date(p.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })} · <span className="capitalize">{p.method}</span>{p.staff_id ? ` · ${staff.get(p.staff_id) ?? ""}` : ""}</span><b>{formatPrice(Number(p.amount))}</b></li>)}</ul>
                </>
              )}
              {open.status === "open" && open.paid < open.total && (
                <div className="mt-4 space-y-2">
                  <MoneyInput label="Record a payment" value={payAmt} onChange={setPayAmt} />
                  <Segmented value={payMethod} onChange={setPayMethod} options={[{ value: "cash", label: "Cash" }, { value: "transfer", label: "Transfer" }, { value: "card", label: "Card" }]} />
                  <button onClick={pay} disabled={busy || payAmt <= 0 || payAmt > open.total - open.paid} className={`${btn.primary} w-full`}>Record payment</button>
                </div>
              )}
              {open.status === "open" && <button onClick={cancel} className={`${btn.danger} mt-4`}>Cancel order (items back to stock)</button>}
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default Customers;
