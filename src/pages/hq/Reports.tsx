import { useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useHQ } from "@/hq/HQContext";
import { fetchSales, fetchStaffNames, fetchStock, takings, ymd, type SaleRow, type StockRow } from "@/hq/data";
import { formatPrice } from "@/lib/format";
import { groupOf } from "@/lib/groups";
import { Top, Box, Row, KV, Pick, Panel, Seg, Field, Bars, Lines, Blocks, Failed, Empty, dayMonth, lenCls, plural, shortStore, type Bar } from "@/components/hq/ui";

type Preset = "today" | "yesterday" | "7d" | "30d" | "month" | "lastmonth" | "custom";
const PRESETS: { value: Preset; label: string }[] = [
  { value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" },
  { value: "month", label: "This month" }, { value: "lastmonth", label: "Last month" }, { value: "custom", label: "Pick dates" },
];
const HEAT = ["#F1EFEB", "#D9D5CE", "#A8A39A", "#5C5954", "#111114"];
const HEAT_WORDS = ["no sales", "quiet", "steady", "busy", "busiest"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hour = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;

const DAY = 86_400_000;
const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const pct = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

/** The period a preset covers, as [from, to) in local time. */
const rangeFor = (p: Preset, custom: { from: string; to: string }): [Date, Date] => {
  const today = dayStart(new Date());
  switch (p) {
    case "today": return [today, new Date(today.getTime() + DAY)];
    case "yesterday": return [new Date(today.getTime() - DAY), today];
    case "7d": return [new Date(today.getTime() - 6 * DAY), new Date(today.getTime() + DAY)];
    case "30d": return [new Date(today.getTime() - 29 * DAY), new Date(today.getTime() + DAY)];
    case "month": return [new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getTime() + DAY)];
    case "lastmonth": return [new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 1)];
    case "custom": {
      const f = custom.from ? dayStart(new Date(custom.from)) : today;
      const t = custom.to ? new Date(dayStart(new Date(custom.to)).getTime() + DAY) : new Date(today.getTime() + DAY);
      return t > f ? [f, t] : [f, new Date(f.getTime() + DAY)];
    }
  }
};

const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
const download = (name: string, text: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** Sales analytics: any period, any store, compared with the period before. Everything can be downloaded. */
const Reports = ({ view = "main" }: { view?: "main" | "busy" | "days" }) => {
  const { stores, isOwner, storeId, setStoreId } = useHQ();
  const navigate = useNavigate();
  // The period lives in the address, so Busy times and Day by day show the same days as Reports.
  const [params, setParams] = useSearchParams();
  const preset = (PRESETS.some((p) => p.value === params.get("p")) ? params.get("p") : "7d") as Preset;
  const custom = { from: params.get("from") ?? ymd(new Date(Date.now() - 6 * DAY)), to: params.get("to") ?? ymd(new Date()) };
  const setPreset = (p: Preset) => setParams(p === "7d" ? {} : p === "custom" ? { p, ...custom } : { p }, { replace: true });
  const query = params.toString() ? `?${params}` : "";
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [prev, setPrev] = useState<SaleRow[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [stock, setStock] = useState<StockRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [prodView, setProdView] = useState<"top" | "qty" | "slow">("top");
  const [allGroups, setAllGroups] = useState(false);
  const [allProducts, setAllProducts] = useState(false);
  const [picked, setPicked] = useState("");
  const storeKey = stores.map((s) => s.id).join();

  const [from, to] = rangeFor(preset, custom);
  const spanDays = Math.round((to.getTime() - from.getTime()) / DAY);
  const single = spanDays === 1;

  useEffect(() => {
    let alive = true;
    setSales(null); setFailed(false); setPicked("");
    (async () => {
      try {
        const pFrom = new Date(from.getTime() - spanDays * DAY);
        const [s, pv, n] = await Promise.all([
          fetchSales({ from: from.toISOString(), to: to.toISOString(), storeId: storeId || undefined, limit: 50000 }),
          fetchSales({ from: pFrom.toISOString(), to: from.toISOString(), storeId: storeId || undefined, limit: 50000 }),
          fetchStaffNames(),
        ]);
        if (!alive) return;
        setSales(s); setPrev(pv); setNames(n); setUpdated(new Date());
      } catch { if (alive) setFailed(true); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from.getTime(), to.getTime(), storeId, again]);
  useEffect(() => {
    if (view !== "main") return;
    let alive = true;
    fetchStock(storeKey ? storeKey.split(",") : []).then((r) => { if (alive) setStock(r); }).catch(() => { if (alive) setStock([]); });
    return () => { alive = false; };
  }, [view, storeKey, again]);
  const products = useMemo(() => new Map((stock ?? []).map((p) => [p.id, p])), [stock]);

  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? "Store";
  const done = useMemo(() => (sales ?? []).filter((s) => s.status === "completed"), [sales]);
  const refunded = useMemo(() => (sales ?? []).filter((s) => s.status === "refunded"), [sales]);
  const prevDone = prev.filter((s) => s.status === "completed");

  const sum = (xs: SaleRow[], f: (s: SaleRow) => number) => xs.reduce((t, s) => t + f(s), 0);
  const revenue = sum(done, (s) => s.total);
  const prevRevenue = sum(prevDone, (s) => s.total);
  const itemsOf = (s: SaleRow) => s.sale_lines.reduce((a, l) => a + l.quantity, 0);
  const items = sum(done, itemsOf);
  const discounts = sum(done, (s) => s.discount);
  const avg = done.length ? revenue / done.length : 0;
  const pay = takings(sales ?? []);

  // One bar per hour for a single day, per day otherwise.
  const trend = useMemo<Bar[]>(() => {
    if (single) {
      const v = Array.from({ length: 24 }, () => 0);
      for (const s of done) v[new Date(s.created_at).getHours()] += s.total;
      const used = v.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
      const lo = Math.min(9, ...used), hi = Math.max(18, ...used);
      return v.slice(lo, hi + 1).map((value, i) => ({ key: String(lo + i), label: hour(lo + i), long: `${hour(lo + i)} to ${hour((lo + i + 1) % 24)}`, value }));
    }
    const today = ymd(new Date());
    const by = new Map<string, number>();
    for (const s of done) { const k = ymd(new Date(s.created_at)); by.set(k, (by.get(k) ?? 0) + s.total); }
    return Array.from({ length: spanDays }, (_, d) => {
      const dt = new Date(from); dt.setDate(dt.getDate() + d);
      const k = ymd(dt);
      return { key: k, now: k === today, label: spanDays > 8 ? dayMonth(dt) : dt.toLocaleDateString("en-GB", { weekday: "short" }), long: dt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }), value: by.get(k) ?? 0 };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  // Day by day: what each day took, how it was paid, and its receipt range (for checking the cash).
  const daily = useMemo(() => {
    const m = new Map<string, { day: string; sales: number; revenue: number; cash: number; transfer: number; card: number; refunds: number; refundValue: number; first: string; last: string }>();
    for (const s of [...(sales ?? [])].sort((a, b) => a.receipt_no.localeCompare(b.receipt_no))) {
      const k = ymd(new Date(s.created_at));
      const e = m.get(k) ?? { day: k, sales: 0, revenue: 0, cash: 0, transfer: 0, card: 0, refunds: 0, refundValue: 0, first: s.receipt_no, last: s.receipt_no };
      if (s.status === "completed") {
        e.sales++; e.revenue += s.total;
        const t = takings([s]); e.cash += t.cash; e.transfer += t.transfer; e.card += t.card;
      } else { e.refunds++; e.refundValue += s.total; }
      e.last = s.receipt_no;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.day.localeCompare(a.day));
  }, [sales]);

  const productStats = useMemo(() => {
    const m = new Map<string, { key: string; name: string; group: string; qty: number; revenue: number; sales: number }>();
    for (const s of done) for (const l of s.sale_lines) {
      const p = l.product_id ? products.get(l.product_id) : undefined;
      const key = l.product_id ?? `quick:${l.name || "Quick sale"}`;
      const e = m.get(key) ?? { key, name: l.name || "Quick sale", group: l.product_id ? groupOf(p ?? { name: l.name }) : "Quick sale", qty: 0, revenue: 0, sales: 0 };
      e.qty += l.quantity; e.revenue += l.unit_price * l.quantity; e.sales++;
      m.set(key, e);
    }
    return [...m.values()];
  }, [done, products]);

  const groups = useMemo(() => {
    const m = new Map<string, { value: number; qty: number }>();
    for (const p of productStats) { const e = m.get(p.group) ?? { value: 0, qty: 0 }; e.value += p.revenue; e.qty += p.qty; m.set(p.group, e); }
    return [...m.entries()].map(([label, x]) => ({ label, value: x.value, sub: `${x.qty} sold` })).sort((a, b) => b.value - a.value);
  }, [productStats]);

  // In stock but not sold at all in this period.
  const slow = useMemo(() => {
    const sold = new Set(productStats.map((p) => p.key));
    return (stock ?? [])
      .filter((i) => i.qty > 0 && (!storeId || i.at === storeId) && !sold.has(i.id))
      .map((i) => ({ name: i.name, store: storeName(i.at), qty: i.qty, value: i.qty * i.price }))
      .sort((a, b) => b.value - a.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock, productStats, storeId, stores]);
  const stockValue = (stock ?? []).filter((i) => i.qty > 0 && (!storeId || i.at === storeId)).reduce((t, i) => t + i.qty * i.price, 0);

  const staff = useMemo(() => {
    const m = new Map<string, { id: string; sales: number; revenue: number; items: number; discounts: number; refunds: number }>();
    for (const s of sales ?? []) {
      const e = m.get(s.cashier_id) ?? { id: s.cashier_id, sales: 0, revenue: 0, items: 0, discounts: 0, refunds: 0 };
      if (s.status === "completed") { e.sales++; e.revenue += s.total; e.items += itemsOf(s); e.discounts += s.discount; } else e.refunds++;
      m.set(s.cashier_id, e);
    }
    return [...m.values()].sort((a, b) => b.revenue - a.revenue);
  }, [sales]);

  // Busiest times: day of week × hour.
  const heat = useMemo(() => {
    const g = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
    for (const s of done) { const d = new Date(s.created_at); g[d.getDay()][d.getHours()] += s.total; }
    const hours = g[0].map((_, h) => h).filter((h) => g.some((r) => r[h] > 0));
    const lo = Math.min(8, ...hours), hi = Math.max(20, ...hours);
    return { g, hours: Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), max: Math.max(1, ...g.flat()) };
  }, [done]);

  const byStore = stores.map((st) => ({ label: shortStore(st.name), value: sum(done.filter((s) => s.store_id === st.id), (s) => s.total), sub: `${done.filter((s) => s.store_id === st.id).length} sales` })).sort((a, b) => b.value - a.value);

  const last = new Date(to.getTime() - DAY);
  const periodLabel = single ? from.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })
    : `${from.getMonth() === last.getMonth() ? from.getDate() : from.toLocaleDateString("en-GB", { day: "numeric", month: "long" })} to ${last.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`;
  const fileTag = `${ymd(from)}_to_${ymd(new Date(to.getTime() - DAY))}`;

  const exportSales = () => download(`toyes-sales_${fileTag}.csv`, csv([
    ["Date", "Time", "Receipt", "Store", "Cashier", "Item", "Group", "Qty", "Unit price", "Line total", "Sale discount", "Sale total", "Status", "Customer", "Customer phone"],
    ...[...(sales ?? [])].reverse().flatMap((s) => {
      const d = new Date(s.created_at);
      const lines = s.sale_lines.length ? s.sale_lines : [{ product_id: null, name: "", unit_price: 0, quantity: 0 }];
      return lines.map((l) => {
        const p = l.product_id ? products.get(l.product_id) : undefined;
        return [ymd(d), d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" }), s.receipt_no, storeName(s.store_id), names.get(s.cashier_id) ?? "", l.name, l.product_id ? groupOf(p ?? { name: l.name }) : "Quick sale", l.quantity, l.unit_price, l.unit_price * l.quantity, s.discount, s.total, s.status, s.customer_name ?? "", s.customer_phone ?? ""];
      });
    }),
  ]));
  const exportDaily = () => download(`toyes-daily_${fileTag}.csv`, csv([
    ["Date", "Sales", "Revenue", "Cash", "Transfer", "Card", "Refunds", "Refunded value", "First receipt", "Last receipt"],
    ...daily.map((d) => [d.day, d.sales, d.revenue, d.cash, d.transfer, d.card, d.refunds, d.refundValue, d.first, d.last]),
  ]));

  const change = pct(revenue, prevRevenue);
  const compared = change === null ? "" : `${change === 0 ? "Same as" : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}% on`} ${preset === "7d" ? "last week" : single ? "the day before" : `the ${spanDays} days before`}`;
  const prodRows = [...productStats].sort((a, b) => (prodView === "qty" ? b.qty - a.qty : b.revenue - a.revenue));
  const tapped = trend.find((b) => b.key === picked);
  const retry = () => setAgain((n) => n + 1);
  const wait = failed ? <Failed what="This report" retry={retry} /> : <Blocks rows={6} />;

  const pickers = (
    <>
      {isOwner && stores.length > 1 && <Pick bare className={view === "main" ? "" : "q-lap"} label="Store" value={storeId || "all"} onChange={(v) => setStoreId(v === "all" ? "" : v)} options={[{ value: "all", label: "All stores" }, ...stores.map((s) => ({ value: s.id, label: s.name }))]} />}
      <Pick bare label="Period" value={preset} onChange={(v) => setPreset(v as Preset)} options={PRESETS} />
    </>
  );
  const dates = preset === "custom" && (
    <div className="mt-2 flex gap-2">
      <Field label="From" type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setParams({ p: "custom", ...custom, from: e.target.value }, { replace: true })} />
      <Field label="To" type="date" value={custom.to} min={custom.from} max={ymd(new Date())} onChange={(e) => e.target.value && setParams({ p: "custom", ...custom, to: e.target.value }, { replace: true })} />
    </div>
  );

  if (view === "busy") {
    // How many shades up each hour sits: 0 is no sales, 4 is close to the busiest.
    const shade = (v: number) => (v <= 0 ? 0 : v > heat.max * 0.75 ? 4 : v > heat.max * 0.5 ? 3 : v > heat.max * 0.25 ? 2 : 1);
    const perHour = heat.hours.map((h) => ({ h, v: heat.g.reduce((t, r) => t + r[h], 0) })).sort((a, b) => b.v - a.v);
    const slots = heat.g.flatMap((r, d) => r.map((v, h) => ({ d, h, v }))).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 2);
    return (
      <>
        <Helmet><title>Busy times | Toyes Tech HQ</title></Helmet>
        <Top title="Busy times" sub={periodLabel} back={`/admin/reports${query}`} asOf={updated}>{pickers}</Top>
        {dates}
        <div className="q-g"><Box>
          {sales === null ? wait : done.length === 0 ? <Empty title="No sales in this period." /> : (
            <>
              <p className="q-k">Busiest time</p>
              <p className="q-mid">Around {hour(perHour[0].h)}</p>
              <p className="q-k">{slots.map((x) => `${WEEKDAYS[x.d]} at ${hour(x.h)}`).join(" and ")} took the most money. Keep everyone on the floor then.</p>
              <div className="q-heat" style={{ "--h": heat.hours.length } as React.CSSProperties}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => [<span key={d}>{WEEKDAYS[d].slice(0, 3)}</span>, ...heat.hours.map((h) => { const v = heat.g[d][h], c = shade(v), t = `${WEEKDAYS[d]} ${hour(h)}: ${HEAT_WORDS[c]}${v ? `, ${formatPrice(v)}` : ""}`; return <i key={`${d}-${h}`} role="img" aria-label={t} title={t} style={{ background: HEAT[c] }} />; })])}
                <span />
                {heat.hours.map((h, i) => <span key={h} className={`h ${i % 2 ? "odd" : ""}`}>{i === 0 || h === 12 || i === heat.hours.length - 1 ? hour(h) : h % 12 || 12}</span>)}
              </div>
              <p className="q-leg mt-[18px]">Quiet {HEAT.map((c) => <i key={c} style={{ background: c }} />)} Busy</p>
            </>
          )}
        </Box></div>
      </>
    );
  }

  if (view === "days") {
    const today = ymd(new Date());
    const name = (d: string) => (d === today ? "Today" : new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", ""));
    const open = (d: string) => navigate(d === today ? "/admin/sales" : `/admin/sales?day=${d}`);
    return (
      <>
        <Helmet><title>Day by day | Toyes Tech HQ</title></Helmet>
        <Top title="Day by day" sub={periodLabel} back={`/admin/reports${query}`} asOf={updated}>{pickers}<button className="q-btn go q-lap" onClick={exportDaily} disabled={!daily.length}>Download</button></Top>
        {dates}
        <div className="q-g"><Box className="li">
          {sales === null ? wait : daily.length === 0 ? <Empty title="No sales in this period." /> : (
            <>
              <table className="q-tb q-pick q-lap">
                <thead><tr><th>Day</th><th className="n">Sales</th><th className="n">Cash</th><th className="n">Transfer</th><th className="n">Card</th><th className="n">Refunds</th><th className="n">Taken</th></tr></thead>
                <tbody>{daily.map((d) => (
                  <tr key={d.day} tabIndex={0} title={`Receipts ${d.first} to ${d.last}`} onClick={() => open(d.day)} onKeyDown={(e) => { if (e.key === "Enter") open(d.day); }}>
                    <td className="whitespace-nowrap"><b>{name(d.day)}</b></td><td className="n">{d.sales}</td><td className="n">{formatPrice(d.cash)}</td><td className="n">{formatPrice(d.transfer)}</td><td className="n">{formatPrice(d.card)}</td>
                    <td className="n">{d.refunds ? `${d.refunds}, ${formatPrice(d.refundValue)}` : <span className="q-k">None</span>}</td><td className="n"><b>{formatPrice(d.revenue)}</b></td>
                  </tr>
                ))}</tbody>
              </table>
              <ul className="q-rows q-ph">{daily.map((d) => <Row key={d.day} a={name(d.day)} b={`${plural(d.sales, "sale")}${d.refunds ? `, refunds ${d.refunds}, ${formatPrice(d.refundValue)}` : ""}`} v={formatPrice(d.revenue)} onClick={() => open(d.day)} />)}</ul>
              <div className="q-ph fx pb-3"><button className="q-btn" onClick={exportDaily}>Download for Excel</button></div>
            </>
          )}
        </Box></div>
      </>
    );
  }

  return (
    <>
      <Helmet><title>Reports | Toyes Tech HQ</title></Helmet>
      <Top title="Reports" sub={periodLabel} asOf={updated}>
        {pickers}
        <button className="q-btn q-lap" onClick={() => navigate(`/admin/reports/busy${query}`)}>Busy times</button>
        <button className="q-btn q-lap" onClick={() => navigate(`/admin/reports/days${query}`)}>Day by day</button>
        <button className="q-btn go q-lap" onClick={exportSales} disabled={!sales?.length}>Download</button>
      </Top>
      {dates}
      {sales === null ? <div className="q-g"><Box s={10} m={12}>{wait}</Box>{!failed && <Box s={14} m={12}><Blocks rows={5} /></Box>}</div> : (
        <div className="q-g">
          <Box s={10} m={12} o={1} className="A">
            <p className="q-k">Taken {single ? (preset === "today" ? "today" : `on ${dayMonth(from)}`) : `in ${spanDays} days`}</p>
            <p className={`q-big rep ${lenCls(revenue)}`}>{formatPrice(revenue)}</p>
            <p className="q-k">{compared}</p>
            <div className="q-stats">
              <div><small>Sales</small><p className="q-fig">{done.length.toLocaleString("en-NG")}</p></div>
              <div><small>Average sale</small><p className="q-fig">{formatPrice(Math.round(avg))}</p></div>
              <div><small>Items sold</small><p className="q-fig">{items.toLocaleString("en-NG")}</p></div>
              <div><small>Refunds</small><p className="q-fig">{refunded.length ? formatPrice(sum(refunded, (s) => s.total)) : "None"}</p></div>
              {discounts > 0 && <div><small>Discounts given</small><p className="q-fig">{formatPrice(discounts)}</p></div>}
            </div>
            <div className="q-ph fx"><button className="q-btn" onClick={() => navigate(`/admin/reports/busy${query}`)}>Busy times</button><button className="q-btn" onClick={() => navigate(`/admin/reports/days${query}`)}>Day by day</button></div>
          </Box>
          <Box s={14} m={12} o={2}>
            <div className="q-wk"><p>Taken each {single ? "hour" : "day"}</p><p className="q-k text-right" aria-live="polite">{tapped ? <>{tapped.long}, <span className="text-[#111114]">{formatPrice(tapped.value)}</span></> : `Tap ${single ? "an hour" : "a day"} for the full amount`}</p></div>
            <Bars bars={trend} picked={picked} onPick={setPicked} />
          </Box>
          <Box s={8} m={12} o={3} className="pad" title="What sells" action={groups.length > 4 && <button className="q-lk" aria-expanded={allGroups} onClick={() => setAllGroups(!allGroups)}>{allGroups ? "Show less" : `See all ${groups.length}`}</button>}>
            {groups.length ? <Lines rows={allGroups ? groups : groups.slice(0, 4)} /> : <Empty title="No sales in this period." />}
          </Box>
          <Box s={8} m={12} o={4} title="Best products" action={<button className="q-lk" onClick={() => setAllProducts(true)}>See all</button>}>
            {productStats.length ? <ul className="q-rows">{[...productStats].sort((a, b) => b.revenue - a.revenue).slice(0, 4).map((p) => <Row key={p.key} a={p.name} b={`${p.qty.toLocaleString("en-NG")} sold`} v={formatPrice(p.revenue)} />)}</ul> : <Empty title="No sales in this period." />}
          </Box>
          <div className="q-col" style={{ "--s": 8, "--m": 24, "--o": 5 } as React.CSSProperties}>
            {isOwner && !storeId && stores.length > 1 && <Box title="Stores" className="pad"><Lines rows={byStore} /></Box>}
            <Box title="How they paid" className="pad"><KV k="Cash, after change">{formatPrice(pay.cash)}</KV><KV k="Transfer">{formatPrice(pay.transfer)}</KV><KV k="Card">{formatPrice(pay.card)}</KV></Box>
          </div>
          <Box s={16} m={24} o={6} title="Sellers">
            {staff.length ? <ul className="q-rows">{staff.map((s) => <Row key={s.id} a={names.get(s.id) ?? "Staff"} b={[plural(s.sales, "sale"), `average ${formatPrice(Math.round(s.revenue / Math.max(1, s.sales)))}`, s.discounts > 0 && `${formatPrice(s.discounts)} discount`, s.refunds > 0 && plural(s.refunds, "refund")].filter(Boolean).join(", ")} v={formatPrice(s.revenue)} to={`/admin/staff/${s.id}`} />)}</ul> : <Empty title="No sales in this period." />}
          </Box>
          <Box s={8} m={24} o={7} className="A">
            <p className="q-k">Stock on the shelf</p>
            {stock === null ? <Blocks rows={2} /> : <><p className={`q-mid ${lenCls(stockValue)}`}>{formatPrice(stockValue)}</p><p className="q-k">At selling price</p><div className="mt-auto pt-6"><ul className="q-rows border-t border-[#ECEAE6]"><Row a="Not selling" b="In stock, none sold" v={plural(slow.length, "product")} onClick={() => { setProdView("slow"); setAllProducts(true); }} /></ul></div></>}
          </Box>
          <div className="q-ph" style={{ order: 8 }}><button className="q-btn w" onClick={exportSales} disabled={!sales.length}>Download for Excel</button></div>
        </div>
      )}
      <Panel open={allProducts} onClose={() => setAllProducts(false)} title="Products" sub={periodLabel}>
        <div className="-mx-3.5 my-2 overflow-x-auto"><Seg label="Show" value={prodView} onChange={(v) => setProdView(v)} options={[{ value: "top", label: "Most money" }, { value: "qty", label: "Most sold" }, { value: "slow", label: "Not selling" }]} /></div>
        {prodView === "slow" ? (slow.length ? <ul className="q-rows">{slow.slice(0, 100).map((p, i) => <Row key={i} a={p.name} b={`${p.qty} in stock${!storeId && isOwner ? `, ${shortStore(p.store)}` : ""}`} v={formatPrice(p.value)} />)}</ul> : <Empty title="Everything in stock sold at least once." />)
          : prodRows.length ? <ul className="q-rows">{prodRows.slice(0, 100).map((p) => <Row key={p.key} a={p.name} b={`${p.qty} sold, ${formatPrice(Math.round(p.revenue / Math.max(1, p.qty)))} each`} v={formatPrice(p.revenue)} />)}</ul> : <Empty title="No sales in this period." />}
      </Panel>
    </>
  );
};

export default Reports;
