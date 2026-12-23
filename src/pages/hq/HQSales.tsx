import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { printReceipt } from "@/lib/printReceipt";
import { useHQ, rpc } from "@/hq/HQContext";
import { fetchSales, fetchStaffNames, asReceipt, takings, saleItems, paidBy, ymd, type SaleRow } from "@/hq/data";
import { Calendar, Cash, Clock, CreditCard, Download, MapPin, Printer, RotateCcw, Smartphone, TrendingUp, User } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import DayRange from "@/components/hq/DayRange";
import { dayBounds, daysLabel, tidyDays, type Days } from "@/lib/days";
import PosReceipt from "@/pages/pos/PosReceipt";
import { Top, Box, Row, KV, Pick, Panel, Field, Blocks, Failed, Empty, Ic, clock, dayMonth, first, lenCls, plural, shortStore, payIcon } from "@/components/hq/ui";

const RANGES = { yesterday: ["Yesterday", 1], week: ["Last 7 days", 6], month: ["Last 30 days", 29] } as const;
type Range = keyof typeof RANGES;
const PAGE = 100;
const shiftDay = (v: string, n: number) => { const d = new Date(v + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const longDay = (v: string) => new Date(v + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

const HQSales = () => {
  const { stores, canManage, isOwner, storeId, setStoreId } = useHQ();
  const [params, setParams] = useSearchParams();
  const today = ymd(new Date());
  const range = (params.get("range") ?? "") as Range | "";
  const picked = tidyDays(params.get("from"), params.get("to"), today);
  const span: Days | null = picked ?? (range === "week" || range === "month" ? { from: shiftDay(today, -RANGES[range][1]), to: today } : null);
  const many = !!span;
  const day = range === "yesterday" ? shiftDay(today, -1) : params.get("day") ?? today;
  const saleId = params.get("sale") ?? "";
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [who, setWho] = useState("");
  const [asking, setAsking] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [failed, setFailed] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = async (alive = () => true) => {
    try {
      const [s, n] = await Promise.all([
        fetchSales({ ...dayBounds(span ?? { from: day, to: day }), storeId: storeId || undefined, limit: 20000 }),
        fetchStaffNames(),
      ]);
      if (!alive()) return;
      setSales(s); setNames(n); setUpdated(new Date()); setFailed(false);
    } catch { if (alive()) setFailed(true); }
  };
  useEffect(() => {
    let on = true;
    setSales(null); setFailed(false); setWho(""); setAsking(""); setLimit(PAGE);
    void load(() => on);
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [span?.from, span?.to, day, storeId]);
  // Today keeps itself fresh, so a sale just made at a till shows up without a reload.
  useEffect(() => {
    if (many || day !== today) return;
    let on = true;
    const t = setInterval(() => void load(() => on), 20_000);
    return () => { on = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [many, day, storeId, today]);

  const set = (next: Record<string, string>) => setParams(next, { replace: true });
  const period: Record<string, string> = picked ? picked : many ? { range } : day === today ? {} : { day };
  const pick = (id: string, page = false) => { setAsking(""); setParams({ ...period, sale: id }, { replace: !page }); };
  const choose = (next: Record<string, string>) => { setChoosing(false); set(next); };

  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? "Store";
  const all = useMemo(() => sales ?? [], [sales]);
  const done = useMemo(() => all.filter((s) => s.status === "completed"), [all]);
  const total = (xs: SaleRow[]) => xs.reduce((t, s) => t + s.total, 0);
  const sellers = useMemo(() => {
    const m = new Map<string, { n: number; total: number }>();
    all.forEach((s) => { const e = m.get(s.cashier_id) ?? { n: 0, total: 0 }; if (s.status === "completed") { e.n++; e.total += s.total; } m.set(s.cashier_id, e); });
    return [...m].sort((a, b) => b[1].total - a[1].total);
  }, [all]);
  const seller = sellers.some(([id]) => id === who) ? who : "";
  const list = seller ? all.filter((s) => s.cashier_id === seller) : all;
  const chosen = all.find((s) => s.id === saleId);
  const shown = chosen && list.includes(chosen) ? chosen : list[0];
  const pay = takings(all);
  const refunds = all.filter((s) => s.status === "refunded");
  const discounts = done.reduce((t, s) => t + s.discount, 0);
  const unlisted = useMemo(() => done.flatMap((s) => s.sale_lines.filter((l) => !l.product_id).map((l, i) => ({ ...l, sale: s, key: s.id + i }))), [done]);
  const when = (s: SaleRow) => (many ? `${dayMonth(s.created_at)}, ${clock(s.created_at)}` : clock(s.created_at));
  const title = picked ? daysLabel(picked) : many ? RANGES[range as Range][0] : longDay(day);

  const exportCsv = () => {
    const rows = [["Receipt", "Date", "Store", "Cashier", "Items", "Subtotal", "Discount", "Total", "Status", "Made offline"],
      ...all.map((s) => [s.receipt_no, new Date(s.created_at).toLocaleString("en-NG"), storeName(s.store_id), names.get(s.cashier_id) ?? "", s.sale_lines.map((l) => `${l.quantity}x ${l.name}${l.product_id ? "" : " (quick)"}`).join("; "), s.subtotal, s.discount, s.total, s.status, s.offline ? "yes" : "no"])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
    a.download = `toyes-sales-${span ? `${span.from}_to_${span.to}` : day}.csv`;
    a.click();
  };

  const refund = async (s: SaleRow) => {
    if (busy || !reason.trim()) return;
    setBusy(true);
    try {
      await rpc("refund_sale", { p_sale: s.id, p_reason: reason.trim() });
      toast.success(`Refunded ${formatPrice(s.total)}`);
      setAsking(""); setReason("");
      await load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const receipt = (s: SaleRow) => {
    const gone = s.status === "refunded";
    return (
      <>
        <div className="q-hd"><h2>Total</h2><span className="q-k">{s.receipt_no}</span></div>
        <p className={`q-mid ${lenCls(s.total)} ${gone ? "q-cut" : ""}`}>{formatPrice(s.total)}</p>
        <p className="q-k mb-[18px]">{gone ? `Refunded${s.refund_reason ? `: ${s.refund_reason}` : ""}` : `Paid by ${paidBy(s.payments)} ${many || day !== today ? `on ${dayMonth(s.created_at)} at` : "at"} ${clock(s.created_at)}`}</p>
        {s.sale_lines.map((l, i) => <KV key={i} item k={<>{l.quantity > 1 && `${l.quantity} × `}{l.name || "Unlisted item"}{!l.product_id && <small>Not in your products</small>}</>}>{formatPrice(l.unit_price * l.quantity)}</KV>)}
        {s.discount > 0 && <KV k="Discount">−{formatPrice(s.discount)}</KV>}
        {s.payments.length > 1 && s.payments.map((p, i) => <KV key={i} k={<span className="capitalize">{p.method}</span>}>{formatPrice(p.amount)}</KV>)}
        {s.change_given > 0 && <KV k="Change given">{formatPrice(s.change_given)}</KV>}
        <KV icon={User} k="Sold by">{names.get(s.cashier_id) ?? "Staff"}</KV>
        <KV icon={MapPin} k="Store">{shortStore(storeName(s.store_id))}</KV>
        {s.customer_name && <KV k="Customer">{s.customer_name}</KV>}
        {asking === s.id ? (
          <form className="q-note !block" onSubmit={(e) => { e.preventDefault(); void refund(s); }}>
            <p>Give {formatPrice(s.total)} back to the customer? The items return to {shortStore(storeName(s.store_id))} stock. This can't be undone.</p>
            <Field label="Why?" className="mt-3 !text-[#111114]" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Faulty, changed mind" />
            <div className="q-acts"><button type="button" className="q-btn" onClick={() => setAsking("")}>Keep sale</button><button className="q-btn go" disabled={busy || !reason.trim()}>{busy ? "Refunding" : "Yes, refund"}</button></div>
          </form>
        ) : (
          <div className="q-acts"><button className="q-btn q" onClick={() => printReceipt()}><Printer />Print</button>{canManage && !gone && <button className="q-btn q bad" onClick={() => { setAsking(s.id); setReason(""); }}><RotateCcw />Refund</button>}</div>
        )}
        <div className="print-area hidden"><PosReceipt sale={asReceipt(s, storeName(s.store_id), names.get(s.cashier_id) ?? "")} store={stores.find((x) => x.id === s.store_id)} /></div>
      </>
    );
  };

  const summary = (o: number) => (
    <Box title={many || day !== today ? "This period" : "The day so far"} o={o} className="pad">
      <KV icon={Cash} k="Cash, after change">{formatPrice(pay.cash)}</KV>
      <KV icon={Smartphone} k="Transfer">{formatPrice(pay.transfer)}</KV>
      <KV icon={CreditCard} k="Card">{formatPrice(pay.card)}</KV>
      {discounts > 0 && <KV k="Discounts given">{formatPrice(discounts)}</KV>}
      <KV icon={RotateCcw} k="Refunds">{refunds.length ? `${refunds.length}, ${formatPrice(total(refunds))}` : "None"}</KV>
      {unlisted.length > 0 && <details className="border-t border-[#ECEAE6]"><summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3"><span className="q-k">Sold but not in your products</span><span>{plural(unlisted.length, "item")}</span></summary>
        {unlisted.slice(0, 30).map((u) => <KV key={u.key} item k={<>{u.quantity > 1 && `${u.quantity} × `}{u.name || "Unlisted item"}<small>{shortStore(storeName(u.sale.store_id))}, {when(u.sale)}</small></>}>{formatPrice(u.unit_price * u.quantity)}</KV>)}</details>}
      <button className="q-btn q w mt-3" onClick={exportCsv} disabled={!all.length}><Download />Download for Excel</button>
    </Box>
  );
  const phonePage = !!saleId; // on a phone, a tapped sale opens as its own page

  return (
    <>
      <Helmet><title>Sales | Toyes Tech HQ</title></Helmet>
      {phonePage && (
        <div className="q-ph">
          <header className="q-top"><button className="q-back" aria-label="Back to sales" onClick={() => set(period)}><Ic n="chev" /></button><div className="q-tt"><h1>Receipt</h1></div></header>
          <div className="q-g"><Box className="li pad">{chosen ? receipt(chosen) : failed ? <Failed what="This receipt" retry={() => void load()} /> : sales ? <Empty title="That sale isn't in these days." /> : <Blocks />}</Box></div>
        </div>
      )}
      <div className={phonePage ? "q-lap" : ""}>
        <Top title="Sales" sub={title} asOf={updated}>
          {isOwner && stores.length > 1 && <Pick bare label="Store" value={storeId || "all"} onChange={(v) => setStoreId(v === "all" ? "" : v)} options={[{ value: "all", label: "All stores" }, ...stores.map((s) => ({ value: s.id, label: s.name }))]} />}
          <button className="q-btn q-lap" onClick={() => setChoosing(true)}><Calendar />Other days</button>
        </Top>
        <div className="q-g">
          <Box s={16} m={24} o={1} className="self-start">
            <div className="q-ph"><button className="q-btn q w mb-2 mt-1.5" onClick={() => setChoosing(true)}><Calendar />See other days</button></div>
            {sales === null ? (failed ? <Failed what="Sales" retry={() => void load()} /> : <Blocks rows={8} />) : all.length === 0 ? <Empty title={day === today && !many ? "No sales yet today." : "No sales in this period."}>{day === today && !many && "They show here as soon as a till rings them up."}</Empty> : (
              <>
                <div className="q-who" role="group" aria-label="Seller">
                  <button aria-pressed={!seller} onClick={() => setWho("")}><small>Everyone, {done.length}</small><span className="q-fig">{formatPrice(total(done))}</span></button>
                  {sellers.map(([id, c]) => <button key={id} aria-pressed={seller === id} onClick={() => setWho(id)}><small>{names.get(id) ?? "Staff"}, {c.n}</small><span className="q-fig">{formatPrice(c.total)}</span></button>)}
                </div>
                <table className="q-tb q-pick q-lap">
                  <thead><tr><th>Time</th><th>Items</th><th>Sold by</th><th className="hide">Paid by</th><th className="n">Total</th></tr></thead>
                  <tbody>{list.slice(0, limit).map((s) => (
                    <tr key={s.id} tabIndex={0} className={shown?.id === s.id ? "on" : ""} onClick={() => pick(s.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(s.id); } }}>
                      <td className="whitespace-nowrap">{many ? <>{dayMonth(s.created_at)}<small>{clock(s.created_at)}</small></> : clock(s.created_at)}</td>
                      <td><b>{saleItems(s)}</b></td>
                      <td className="whitespace-nowrap">{names.get(s.cashier_id) ?? "Staff"}<small>{shortStore(storeName(s.store_id))}{s.status === "refunded" && ", refunded"}</small></td>
                      <td className="hide capitalize">{paidBy(s.payments)}</td>
                      <td className={`n ${s.status === "refunded" ? "q-cut" : ""}`}>{formatPrice(s.total)}</td>
                    </tr>
                  ))}</tbody>
                </table>
                <ul className="q-rows q-ph">{list.slice(0, limit).map((s) => <Row key={s.id} icon={payIcon(s.payments)} a={saleItems(s)} b={`${when(s)}, ${first(names.get(s.cashier_id) ?? "Staff")}, ${shortStore(storeName(s.store_id))}, ${s.status === "refunded" ? "refunded" : paidBy(s.payments)}`} v={<span className={s.status === "refunded" ? "q-cut" : ""}>{formatPrice(s.total)}</span>} onClick={() => pick(s.id, true)} />)}</ul>
                {list.length > limit && <button className="q-btn q w mt-3" onClick={() => setLimit(limit + PAGE)}>Show more, {list.length - limit} left</button>}
              </>
            )}
          </Box>
          {/* Two copies would print twice, so the phone page and this column never show together. */}
          {all.length > 0 && <div className="q-col" style={{ "--s": 8, "--m": 24, "--o": 2 } as React.CSSProperties}>{shown && <Box className="li pad q-lap">{receipt(shown)}</Box>}{summary(3)}</div>}
        </div>
      </div>

      <Panel open={choosing} onClose={() => setChoosing(false)} title="Other days">
        <h3 className="mt-3">From one day to another</h3>
        <DayRange value={span ?? { from: day, to: day }} onShow={(d) => choose(d.from === d.to ? (d.to === today ? {} : { day: d.to }) : { from: d.from, to: d.to })} />
        <h3 className="mt-6">Just one day</h3>
        <div className="mt-2 flex items-end gap-2">
          <Field label="Pick a day" type="date" className="flex-1" max={today} value={many ? "" : day} onChange={(e) => e.target.value && e.target.value <= today && choose(e.target.value === today ? {} : { day: e.target.value })} />
        </div>
        {!many && <div className="q-acts !mt-2"><button className="q-btn q" onClick={() => choose({ day: shiftDay(day, -1) })}>Day before</button><button className="q-btn q" disabled={day >= today} onClick={() => { const n = shiftDay(day, 1); choose(n === today ? {} : { day: n }); }}>Day after</button></div>}
        <ul className="q-rows mt-4">
          <Row icon={Clock} a="Today" onClick={() => choose({})} />
          {(Object.keys(RANGES) as Range[]).map((r) => <Row key={r} icon={Calendar} a={RANGES[r][0]} onClick={() => choose(r === "yesterday" ? { day: shiftDay(today, -1) } : { range: r })} />)}
          <Row icon={TrendingUp} a="Day by day" b="Each day's total, side by side" to="/admin/reports#days" />
        </ul>
      </Panel>
    </>
  );
};

export default HQSales;
