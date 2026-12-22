import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { Check, Edit3, Package, Phone, Plus, Receipt, TrendingUp, UserCard, Users, X } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { confirmAction } from "@/components/Confirm";
import { Switch } from "@/components/ui/switch";
import { Top, Box, Row, KV, Pick, Panel, Seg, Field, Money, Status, Blocks, Failed, Empty, clock, dayMonth, lenCls, plural, shortStore } from "@/components/hq/ui";

type Customer = { id: string; name: string; phone: string | null; note: string | null; store_id: string | null; active: boolean };
type Line = { name: string; unit_price: number; unit_cost: number | null; quantity: number };
type Payment = { amount: number; method: string; created_at: string; staff_id: string | null };
type Order = {
  id: string; order_no: string; customer_id: string; store_id: string; cashier_id: string; created_at: string;
  total: number; paid: number; status: "open" | "cancelled"; note: string | null;
  bulk_order_lines: Line[]; bulk_order_payments: Payment[];
};
const FIRST = 5;

/** Bulk-order customers: the owner adds them; cashiers take their orders at the POS; HQ follows what's owed. */
const Customers = () => {
  const { stores, isOwner } = useHQ();
  const [params, setParams] = useSearchParams();
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [staff, setStaff] = useState<Map<string, string>>(new Map());
  const [form, setForm] = useState<Partial<Customer> | null>(null);
  const [personId, setPersonId] = useState("");
  const [all, setAll] = useState(false);
  const [payAmt, setPayAmt] = useState(0);
  const [payMethod, setPayMethod] = useState("transfer");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const [c, o, s] = await Promise.all([
      supabase!.from("customers").select("id,name,phone,note,store_id,active").order("name"),
      supabase!.from("bulk_orders").select("*, bulk_order_lines(name,unit_price,unit_cost,quantity), bulk_order_payments(amount,method,created_at,staff_id)").order("created_at", { ascending: false }).limit(1000),
      supabase!.from("staff").select("id,full_name"),
    ]);
    if (c.error || o.error) return setFailed(true);
    setCustomers((c.data ?? []) as Customer[]);
    setOrders(((o.data ?? []) as Order[]).map((x) => ({ ...x, total: Number(x.total), paid: Number(x.paid) })));
    setStaff(new Map((s.data ?? []).map((r) => [r.id as string, r.full_name as string] as const)));
    setUpdated(new Date()); setFailed(false);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);

  const openId = params.get("order") ?? "";
  const open = orders?.find((o) => o.id === openId);
  const openOrder = (id: string) => { setPersonId(""); setPayAmt(0); setParams(id ? { order: id } : {}, { replace: true }); };

  const custName = (id: string) => customers?.find((c) => c.id === id)?.name ?? "Customer";
  const storeName = (id: string | null) => (id ? shortStore(stores.find((s) => s.id === id)?.name ?? "Store") : "all stores");
  const live = useMemo(() => (orders ?? []).filter((o) => o.status === "open"), [orders]);
  const owing = useMemo(() => live.filter((o) => o.paid < o.total).sort((a, b) => b.total - b.paid - (a.total - a.paid)), [live]);
  const profitOf = (o: Order) => o.bulk_order_lines.reduce((s, l) => s + (l.unit_price - (l.unit_cost ?? l.unit_price)) * l.quantity, 0);
  const add = (f: (o: Order) => number, xs = live) => xs.reduce((t, o) => t + f(o), 0);
  const owed = add((o) => o.total - o.paid, owing);
  const owes = (id: string) => add((o) => o.total - o.paid, owing.filter((o) => o.customer_id === id));
  const person = customers?.find((c) => c.id === personId);
  const theirs = (orders ?? []).filter((o) => o.customer_id === personId);

  const save = async () => {
    if (!form?.name?.trim()) return toast.error("Enter the customer's name.");
    setBusy(true);
    try {
      await rpc("upsert_customer", { p: { id: form.id ?? "", name: form.name, phone: form.phone ?? "", note: form.note ?? "", store_id: form.store_id ?? "", active: form.active ?? true } });
      toast.success(form.id ? "Customer updated." : `${form.name} added.`);
      setForm(null);
      void load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const pay = async () => {
    if (!open || payAmt <= 0 || busy) return;
    setBusy(true);
    try {
      await rpc("add_bulk_payment", { p_order: open.id, p_amount: payAmt, p_method: payMethod });
      toast.success(`${formatPrice(payAmt)} recorded.`);
      setPayAmt(0);
      void load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!open || !(await confirmAction({ title: `Cancel ${custName(open.customer_id)}'s order?`, body: "The items go back into stock. Money already paid is not refunded automatically.", confirm: "Cancel order", cancel: "Keep it", danger: true }))) return;
    try { await rpc("cancel_bulk_order", { p_order: open.id }); toast.success("Order cancelled."); void load(); } catch (e) { toast.error((e as Error).message); }
  };

  const left = open ? open.total - open.paid : 0;
  const wait = (what: string, rows: number) => (failed ? <Failed what={what} retry={() => void load()} /> : <Blocks rows={rows} />);
  const shown = all ? owing : owing.slice(0, FIRST);

  return (
    <>
      <Helmet><title>Customers | Toyes Tech HQ</title></Helmet>
      <Top title="Customers" sub="Cashiers take orders and payments at the POS" asOf={updated}>
        {isOwner && <button onClick={() => setForm({ active: true, store_id: null })} className="q-btn go"><Plus />Add customer</button>}
      </Top>
      <div className="q-g">
        <Box s={8} m={24} o={1} className="A">
          <p className="q-k">Owed to you</p>
          {orders === null ? wait("What's owed", 3) : (
            <>
              <p className={`q-mid ${lenCls(owed)}`}>{formatPrice(owed)}</p>
              <p className="q-k">{owing.length ? `On ${plural(owing.length, "bulk order")}` : "Nobody owes you right now."}</p>
              <div className="mt-auto pt-6">
                <KV icon={Package} k="Bulk orders so far">{live.length.toLocaleString("en-NG")}</KV>
                <KV icon={Receipt} k="Total">{formatPrice(add((o) => o.total))}</KV>
                <KV icon={Check} k="Paid">{formatPrice(add((o) => o.paid))}</KV>
                <KV icon={TrendingUp} k="Profit">{formatPrice(add(profitOf))}</KV>
              </div>
            </>
          )}
        </Box>
        {shown.map((o) => {
          const c = customers?.find((x) => x.id === o.customer_id);
          return (
            <Box key={o.id} s={8} m={12} o={2} className="A">
              <h2>{c?.name ?? "Customer"}</h2>
              <p className="q-k">Ordered {dayMonth(o.created_at)}, {storeName(o.store_id)}</p>
              <p className="q-mid" style={{ marginTop: 20, fontSize: formatPrice(o.total - o.paid).length > 11 ? 30 : 36 }}>{formatPrice(o.total - o.paid)}</p>
              <p className="q-k">left to pay</p>
              <div className="mt-auto">
                <div className="q-prog"><i style={{ width: `${(o.paid / Math.max(1, o.total)) * 100}%` }} /></div>
                <p className="q-k">Paid {formatPrice(o.paid)} of {formatPrice(o.total)}</p>
                <div className="q-acts">{c?.phone && <a className="q-btn q" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}><Phone />Call</a>}<button className="q-btn go" onClick={() => openOrder(o.id)}>Open order</button></div>
              </div>
            </Box>
          );
        })}
        {owing.length > FIRST && <div style={{ order: 2, gridColumn: "1 / -1" }}><button className="q-btn w" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${owing.length} unpaid orders`}</button></div>}
        <Box o={3} icon={Users} title="All customers">
          {customers === null || orders === null ? wait("Customers", 3) : customers.length === 0 ? <Empty title="No customers yet.">{isOwner ? "Add your bulk buyers so cashiers can take their orders." : "The owner adds bulk-order customers."}</Empty> : (
            <ul className="q-rows">{customers.map((c) => {
              const v = owes(c.id), any = live.some((o) => o.customer_id === c.id);
              return <Row key={c.id} icon={UserCard} a={c.name} b={`${[c.phone, storeName(c.store_id)].filter(Boolean).join(", ")}${c.active ? "" : ", hidden from the POS"}`} v={v > 0 ? `Owes ${formatPrice(v)}` : any ? <Status kind="good">Fully paid</Status> : <span className="q-k">No orders</span>} onClick={() => setPersonId(c.id)} />;
            })}</ul>
          )}
        </Box>
      </div>

      <Panel open={!!person} onClose={() => setPersonId("")} title={person?.name ?? ""} sub={person && [person.phone, storeName(person.store_id)].filter(Boolean).join(", ")}>
        {person && (
          <>
            {person.note && <p className="mt-3">{person.note}</p>}
            <div className="q-acts mb-3">{person.phone && <a className="q-btn q" href={`tel:${person.phone.replace(/[^\d+]/g, "")}`}><Phone />Call</a>}{isOwner && <button className="q-btn q" onClick={() => { setForm(person); setPersonId(""); }}><Edit3 />Edit</button>}</div>
            {theirs.length ? <ul className="q-rows">{theirs.map((o) => <Row key={o.id} icon={Package} a={o.order_no} b={`${dayMonth(o.created_at)}, ${storeName(o.store_id)}, ${o.status === "cancelled" ? "cancelled" : o.paid >= o.total ? "fully paid" : `owes ${formatPrice(o.total - o.paid)}`}`} v={<span className={o.status === "cancelled" ? "q-cut" : ""}>{formatPrice(o.total)}</span>} onClick={() => openOrder(o.id)} />)}</ul> : <Empty title="No orders yet.">Cashiers take their orders at the POS.</Empty>}
          </>
        )}
      </Panel>

      <Panel open={!!form} onClose={() => setForm(null)} title={form?.id ? "Edit customer" : "Add customer"} sub="Cashiers pick this customer at the POS to take a bulk order.">
        {form && (
          <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <Field label="Name" autoFocus value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Field label="Phone" inputMode="tel" value={form.phone ?? ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <div><p className="q-label">Which store serves them</p><Pick label="Store" value={form.store_id || "all"} onChange={(v) => setForm({ ...form, store_id: v === "all" ? null : v })} options={[{ value: "all", label: "All stores" }, ...stores.map((s) => ({ value: s.id, label: s.name }))]} /></div>
            <Field label="Note, if you want one" value={form.note ?? ""} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            {form.id && <label className="flex min-h-[44px] items-center justify-between gap-3">Show at the POS<Switch checked={form.active ?? true} onCheckedChange={(active) => setForm({ ...form, active })} className="data-[state=checked]:bg-[#111114]" /></label>}
            <button disabled={busy} className="q-btn go w">{busy ? "Saving" : form.id ? "Save" : "Add customer"}</button>
          </form>
        )}
      </Panel>

      <Panel open={!!open} onClose={() => openOrder("")} title={open ? custName(open.customer_id) : ""} sub={open && `${open.order_no}, ${dayMonth(open.created_at)}, ${storeName(open.store_id)}. Taken by ${staff.get(open.cashier_id) ?? "staff"}`}>
        {open && (
          <>
            <p className={`q-mid !mt-4 ${lenCls(left)} ${open.status === "cancelled" ? "q-cut" : ""}`}>{formatPrice(open.status === "cancelled" ? open.total : left)}</p>
            <p className="q-k">{open.status === "cancelled" ? "Order cancelled" : left > 0 ? "left to pay" : "Nothing left to pay"}</p>
            {open.status === "open" && left > 0 && (
              <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); if (payAmt <= left) void pay(); }}>
                <Money label="They paid, ₦" value={payAmt} onChange={setPayAmt} state={payAmt > left && "wrong"} />
                {payAmt > left && <p role="alert" className="q-err">That's more than they owe.</p>}
                <Seg label="Paid by" value={payMethod} onChange={setPayMethod} options={[{ value: "transfer", label: "Transfer" }, { value: "cash", label: "Cash" }, { value: "card", label: "Card" }]} />
                <button disabled={busy || payAmt <= 0 || payAmt > left} className="q-btn go w">{busy ? "Saving" : payAmt > 0 && payAmt <= left ? `Record ${formatPrice(payAmt)}` : "Record payment"}</button>
              </form>
            )}
            <div className="mt-6">
              {open.bulk_order_lines.map((l, i) => <KV key={i} item k={<>{l.quantity} × {l.name}<small className="!font-normal">{formatPrice(l.unit_price)} each{l.unit_cost != null ? `, cost ${formatPrice(l.unit_cost)}` : ""}</small></>}>{formatPrice(l.unit_price * l.quantity)}</KV>)}
              <KV k="Total">{formatPrice(open.total)}</KV>
              <KV k="Paid">{formatPrice(open.paid)}</KV>
              <KV k="Profit">{formatPrice(profitOf(open))}</KV>
              {open.note && <KV k="Note"><span className="whitespace-normal">{open.note}</span></KV>}
            </div>
            {open.bulk_order_payments.length > 0 && <><h2 className="mb-1 mt-5">Payments</h2>{open.bulk_order_payments.map((p, i) => <KV key={i} k={`${dayMonth(p.created_at)}, ${clock(p.created_at)}, ${p.method}${p.staff_id && staff.get(p.staff_id) ? `, ${staff.get(p.staff_id)}` : ""}`}>{formatPrice(Number(p.amount))}</KV>)}</>}
            {open.status === "open" && <button onClick={cancel} className="q-btn q bad w mt-6"><X />Cancel order</button>}
          </>
        )}
      </Panel>
    </>
  );
};

export default Customers;
