import { useEffect, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Helmet } from "react-helmet-async";
import { useNavigate } from "react-router-dom";
import { useHQ } from "@/hq/HQContext";
import { fetchSales, fetchStaffNames, takings, type SaleRow } from "@/hq/data";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/format";
import { PageHeader, Panel, EmptyState, SkeletonRows, btn, field, Segmented, table } from "@/components/hq/kit";
import { TrendingUp, Upload, Package, Users, Clock, Tag } from "@/components/icons";

type Preset = "today" | "yesterday" | "7d" | "30d" | "month" | "lastmonth" | "custom";
type Product = { id: string; name: string; category: string | null; subcategory: string | null };
type Inv = { store_id: string; product_id: string; qty: number; price: number | null; products: { name: string; base_price: number } | null };

const DAY = 86_400_000;
const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const short = (v: number) => (v >= 1e6 ? `₦${(v / 1e6).toFixed(1)}m` : v >= 1000 ? `₦${Math.round(v / 1000)}k` : `₦${v}`);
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

const Bars = ({ rows, money = true }: { rows: { label: string; value: number; sub?: string }[]; money?: boolean }) => {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold">{r.label}{r.sub && <span className="ml-1.5 text-xs font-medium text-ink/60">{r.sub}</span>}</span>
            <span className="shrink-0 font-bold tabular-nums">{money ? formatPrice(r.value) : r.value.toLocaleString("en-NG")}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (r.value / top) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
};

/** Sales analytics: any period, any store, compared with the period before. Everything can be downloaded. */
const Reports = () => {
  const { stores, isOwner } = useHQ();
  const navigate = useNavigate();
  const [preset, setPreset] = useState<Preset>("7d");
  const [custom, setCustom] = useState({ from: ymd(new Date(Date.now() - 6 * DAY)), to: ymd(new Date()) });
  const [storeId, setStoreId] = useState("");
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [prev, setPrev] = useState<SaleRow[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [products, setProducts] = useState<Map<string, Product>>(new Map());
  const [inv, setInv] = useState<Inv[]>([]);
  const [error, setError] = useState("");
  const [prodView, setProdView] = useState<"top" | "qty" | "slow">("top");

  const [from, to] = rangeFor(preset, custom);
  const spanDays = Math.round((to.getTime() - from.getTime()) / DAY);
  const single = spanDays === 1;

  useEffect(() => {
    let alive = true;
    setSales(null);
    (async () => {
      try {
        const pFrom = new Date(from.getTime() - spanDays * DAY);
        const [s, pv, n, pr, iv] = await Promise.all([
          fetchSales({ from: from.toISOString(), to: to.toISOString(), storeId: storeId || undefined, limit: 50000 }),
          fetchSales({ from: pFrom.toISOString(), to: from.toISOString(), storeId: storeId || undefined, limit: 50000 }),
          fetchStaffNames(),
          supabase!.from("products").select("id,name,category,subcategory"),
          supabase!.from("inventory").select("store_id,product_id,qty,price,products(name,base_price)"),
        ]);
        if (!alive) return;
        setSales(s);
        setPrev(pv);
        setNames(n);
        setProducts(new Map(((pr.data ?? []) as Product[]).map((p) => [p.id, p])));
        setInv((iv.data ?? []) as unknown as Inv[]);
        setError("");
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from.getTime(), to.getTime(), storeId]);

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
  const prevAvg = prevDone.length ? prevRevenue / prevDone.length : 0;
  const pay = takings(sales ?? []);

  // Trend: per hour for one day, per day otherwise; the previous period sits behind as a line.
  const trend = useMemo(() => {
    const b: { label: string; revenue: number; previous: number; sales: number }[] = [];
    if (single) {
      for (let h = 0; h < 24; h++) b.push({ label: `${h % 12 || 12}${h < 12 ? "am" : "pm"}`, revenue: 0, previous: 0, sales: 0 });
      for (const s of done) { const x = b[new Date(s.created_at).getHours()]; x.revenue += s.total; x.sales++; }
      for (const s of prevDone) b[new Date(s.created_at).getHours()].previous += s.total;
      const used = b.map((x, i) => (x.revenue || x.previous ? i : -1)).filter((i) => i >= 0);
      const lo = Math.min(8, ...used), hi = Math.max(20, ...used);
      return b.slice(lo, hi + 1);
    }
    for (let d = 0; d < spanDays; d++) {
      const dt = new Date(from.getTime() + d * DAY);
      b.push({ label: dt.toLocaleDateString("en-NG", spanDays > 10 ? { day: "numeric", month: "short" } : { weekday: "short", day: "numeric" }), revenue: 0, previous: 0, sales: 0 });
    }
    const idx = (iso: string, base: number) => Math.floor((dayStart(new Date(iso)).getTime() - base) / DAY);
    for (const s of done) { const x = b[idx(s.created_at, from.getTime())]; if (x) { x.revenue += s.total; x.sales++; } }
    for (const s of prevDone) { const x = b[idx(s.created_at, from.getTime() - spanDays * DAY)]; if (x) x.previous += s.total; }
    return b;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales, prev]);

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
      const e = m.get(key) ?? { key, name: l.name || "Quick sale", group: l.product_id ? p?.subcategory || p?.category || "Other" : "Quick sale", qty: 0, revenue: 0, sales: 0 };
      e.qty += l.quantity; e.revenue += l.unit_price * l.quantity; e.sales++;
      m.set(key, e);
    }
    return [...m.values()];
  }, [done, products]);

  const groups = useMemo(() => {
    const m = new Map<string, { value: number; qty: number }>();
    for (const p of productStats) { const e = m.get(p.group) ?? { value: 0, qty: 0 }; e.value += p.revenue; e.qty += p.qty; m.set(p.group, e); }
    const total = [...m.values()].reduce((t, x) => t + x.value, 0) || 1;
    return [...m.entries()].map(([label, x]) => ({ label, value: x.value, sub: `${Math.round((x.value / total) * 100)}% · ${x.qty} sold` })).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [productStats]);

  // In stock but not sold at all in this period.
  const slow = useMemo(() => {
    const sold = new Set(productStats.map((p) => p.key));
    return inv
      .filter((i) => i.qty > 0 && (!storeId || i.store_id === storeId) && !sold.has(i.product_id))
      .map((i) => ({ name: i.products?.name ?? i.product_id, store: storeName(i.store_id), qty: i.qty, value: i.qty * Number(i.price ?? i.products?.base_price ?? 0) }))
      .sort((a, b) => b.value - a.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inv, productStats, storeId, stores]);
  const stockValue = inv.filter((i) => i.qty > 0 && (!storeId || i.store_id === storeId)).reduce((t, i) => t + i.qty * Number(i.price ?? i.products?.base_price ?? 0), 0);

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

  const byStore = stores.map((st) => ({ label: st.name, value: sum(done.filter((s) => s.store_id === st.id), (s) => s.total), sub: `${done.filter((s) => s.store_id === st.id).length} sales` })).sort((a, b) => b.value - a.value);

  const periodLabel = single ? from.toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long" }) : `${from.toLocaleDateString("en-NG", { day: "numeric", month: "short" })} – ${new Date(to.getTime() - DAY).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}`;
  const fileTag = `${ymd(from)}_to_${ymd(new Date(to.getTime() - DAY))}`;

  const exportSales = () => download(`toyes-sales_${fileTag}.csv`, csv([
    ["Date", "Time", "Receipt", "Store", "Cashier", "Item", "Group", "Qty", "Unit price", "Line total", "Sale discount", "Sale total", "Status", "Customer", "Customer phone"],
    ...[...(sales ?? [])].reverse().flatMap((s) => {
      const d = new Date(s.created_at);
      const lines = s.sale_lines.length ? s.sale_lines : [{ product_id: null, name: "", unit_price: 0, quantity: 0 }];
      return lines.map((l) => {
        const p = l.product_id ? products.get(l.product_id) : undefined;
        return [ymd(d), d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" }), s.receipt_no, storeName(s.store_id), names.get(s.cashier_id) ?? "", l.name, l.product_id ? p?.subcategory || p?.category || "" : "Quick sale", l.quantity, l.unit_price, l.unit_price * l.quantity, s.discount, s.total, s.status, s.customer_name ?? "", s.customer_phone ?? ""];
      });
    }),
  ]));
  const exportDaily = () => download(`toyes-daily_${fileTag}.csv`, csv([
    ["Date", "Sales", "Revenue", "Cash", "Transfer", "Card", "Refunds", "Refunded value", "First receipt", "Last receipt"],
    ...daily.map((d) => [d.day, d.sales, d.revenue, d.cash, d.transfer, d.card, d.refunds, d.refundValue, d.first, d.last]),
  ]));

  const kpis = [
    { label: "Revenue", value: formatPrice(revenue), delta: pct(revenue, prevRevenue), hero: true },
    { label: "Sales", value: done.length.toLocaleString("en-NG"), delta: pct(done.length, prevDone.length) },
    { label: "Average sale", value: formatPrice(Math.round(avg)), delta: pct(avg, prevAvg) },
    { label: "Items sold", value: items.toLocaleString("en-NG"), delta: pct(items, sum(prevDone, itemsOf)) },
    { label: "Discounts given", value: formatPrice(discounts), sub: revenue ? `${((discounts / (revenue + discounts)) * 100).toFixed(1)}% of sales` : "—" },
    { label: "Refunds", value: refunded.length.toLocaleString("en-NG"), sub: refunded.length ? formatPrice(sum(refunded, (s) => s.total)) : "None" },
  ];

  const prodRows = prodView === "top" ? [...productStats].sort((a, b) => b.revenue - a.revenue) : [...productStats].sort((a, b) => b.qty - a.qty);

  return (
    <div className="space-y-6">
      <Helmet><title>Reports | Toyes Tech HQ</title></Helmet>
      <PageHeader
        title="Reports"
        subtitle={<>{periodLabel}{storeId ? ` · ${storeName(storeId)}` : isOwner ? " · all stores" : ""}</>}
        actions={<button onClick={exportSales} disabled={!sales?.length} className={btn.secondary}><Upload className="h-4 w-4" /> Download sales (Excel)</button>}
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="max-w-full overflow-x-auto [&_button]:whitespace-nowrap">
          <Segmented value={preset} onChange={(v) => setPreset(v as Preset)} options={[
            { value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" },
            { value: "month", label: "This month" }, { value: "lastmonth", label: "Last month" }, { value: "custom", label: "Pick dates" },
          ]} />
        </div>
        {preset === "custom" && (
          <div className="flex items-center gap-2">
            <input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className={`${field} w-auto py-2`} aria-label="From" />
            <span className="text-sm text-ink/60">to</span>
            <input type="date" value={custom.to} min={custom.from} max={ymd(new Date())} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className={`${field} w-auto py-2`} aria-label="To" />
          </div>
        )}
        {isOwner && stores.length > 1 && (
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={`${field} !w-auto py-2`} aria-label="Store">
            <option value="">All stores</option>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <div key={k.label} className={`rounded-2xl border p-4 shadow-[0_1px_2px_rgba(16,16,20,0.04)] ${k.hero ? "border-transparent bg-gradient-to-br from-[#E11414] to-[#9F0E0E] text-white" : "border-line bg-white"}`}>
            <p className={`text-[13px] font-medium ${k.hero ? "text-white/75" : "text-ink/70"}`}>{k.label}</p>
            <p className="mt-2 font-display text-[24px] font-extrabold leading-none tracking-tight tabular-nums">{sales === null ? "…" : k.value}</p>
            <p className={`mt-2 text-xs font-semibold ${k.hero ? "text-white/80" : "text-ink/70"}`}>
              {"delta" in k ? (k.delta === null ? "Nothing to compare" : <><span className={k.hero ? "" : k.delta >= 0 ? "text-emerald-700" : "text-red-600"}>{k.delta >= 0 ? "▲" : "▼"} {Math.abs(k.delta)}%</span> vs before</>) : k.sub}
            </p>
          </div>
        ))}
      </div>

      <Panel title={single ? "Revenue by hour" : "Revenue by day"} action={<span className="flex items-center gap-3 text-xs text-ink/70"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary" />This period</span><span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-ink/40" />Period before</span></span>}>
        {sales === null ? <SkeletonRows rows={5} /> : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap="25%">
                <CartesianGrid vertical={false} stroke="#EEECEA" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#6B6B70" }} interval="preserveStartEnd" minTickGap={8} />
                <YAxis tickLine={false} axisLine={false} width={56} tick={{ fontSize: 11, fill: "#6B6B70" }} tickFormatter={short} />
                <Tooltip cursor={{ fill: "rgba(17,17,20,0.04)" }} content={({ active, payload }) => active && payload?.length ? (
                  <div className="rounded-xl border border-line bg-white px-3 py-2 text-xs shadow-lg">
                    <p className="font-bold">{payload[0].payload.label}</p>
                    <p className="tabular-nums">{formatPrice(payload[0].payload.revenue)} · {payload[0].payload.sales} sale{payload[0].payload.sales === 1 ? "" : "s"}</p>
                    <p className="tabular-nums text-ink/60">Before: {formatPrice(payload[0].payload.previous)}</p>
                  </div>
                ) : null} />
                <Bar dataKey="revenue" fill="#E11414" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Line dataKey="previous" stroke="#111114" strokeOpacity={0.35} strokeWidth={2} dot={false} type="monotone" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="How customers paid">
          <Bars rows={[{ label: "Cash", value: pay.cash }, { label: "Transfer", value: pay.transfer }, { label: "Card / POS", value: pay.card }]} />
          <p className="mt-4 text-xs text-ink/60">Cash is after change given.</p>
        </Panel>
        <Panel title="What sells" action={<span className="text-xs text-ink/70">by type</span>}>
          {groups.length ? <Bars rows={groups} /> : <p className="text-sm text-ink/70">No sales in this period.</p>}
        </Panel>
        {isOwner && !storeId && stores.length > 1 ? (
          <Panel title="By store"><Bars rows={byStore} /></Panel>
        ) : (
          <Panel title="Stock on hand">
            <p className="font-display text-[28px] font-extrabold tabular-nums">{formatPrice(stockValue)}</p>
            <p className="mt-1 text-sm text-ink/70">Value of items in stock at selling price.</p>
            <p className="mt-4 text-sm"><span className="font-bold">{slow.length}</span> <span className="text-ink/70">products in stock didn't sell at all in this period.</span></p>
          </Panel>
        )}
      </div>

      <Panel title="Products" padded={false} action={<div className="[&_button]:whitespace-nowrap"><Segmented value={prodView} onChange={(v) => setProdView(v as typeof prodView)} options={[{ value: "top", label: "Top earners" }, { value: "qty", label: "Most sold" }, { value: "slow", label: "Not selling" }]} /></div>}>
        {sales === null ? <SkeletonRows rows={6} /> : prodView === "slow" ? (
          slow.length === 0 ? <EmptyState icon={Package} title="Everything in stock sold at least once">Nice.</EmptyState> : (
            <div className={`${table.wrap} max-h-[28rem]`}>
              <table className={`${table.table} whitespace-nowrap`}>
                <thead className={table.thead}><tr><th className={table.th}>Product</th>{(!storeId && isOwner) && <th className={table.th}>Store</th>}<th className={`${table.th} text-right`}>In stock</th><th className={`${table.th} text-right`}>Value sitting</th></tr></thead>
                <tbody>{slow.slice(0, 100).map((p, i) => (
                  <tr key={i} className={table.tr}><td className={table.td}>{p.name}</td>{(!storeId && isOwner) && <td className={`${table.td} text-ink/70`}>{p.store}</td>}<td className={table.num}>{p.qty}</td><td className={table.num}>{formatPrice(p.value)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )
        ) : prodRows.length === 0 ? <EmptyState icon={Tag} title="No sales in this period" /> : (
          <div className={`${table.wrap} max-h-[28rem]`}>
            <table className={`${table.table} whitespace-nowrap`}>
              <thead className={table.thead}><tr><th className={table.th}>#</th><th className={table.th}>Product</th><th className={table.th}>Type</th><th className={`${table.th} text-right`}>Sold</th><th className={`${table.th} text-right`}>Avg price</th><th className={`${table.th} text-right`}>Revenue</th><th className={`${table.th} text-right`}>Share</th></tr></thead>
              <tbody>{prodRows.slice(0, 100).map((p, i) => (
                <tr key={p.key} className={table.tr}>
                  <td className={`${table.td} text-ink/50`}>{i + 1}</td>
                  <td className={`${table.td} font-semibold`}>{p.name}</td>
                  <td className={`${table.td} text-ink/70`}>{p.group}</td>
                  <td className={table.num}>{p.qty}</td>
                  <td className={table.num}>{formatPrice(Math.round(p.revenue / Math.max(1, p.qty)))}</td>
                  <td className={table.num}>{formatPrice(p.revenue)}</td>
                  <td className={table.num}>{revenue ? `${((p.revenue / (revenue + discounts)) * 100).toFixed(1)}%` : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Staff" padded={false} action={<Users className="h-4 w-4 text-ink/50" />}>
          {staff.length === 0 ? <EmptyState icon={Users} title="No sales in this period" /> : (
            <div className={table.wrap}>
              <table className={`${table.table} whitespace-nowrap`}>
                <thead className={table.thead}><tr><th className={table.th}>Name</th><th className={`${table.th} text-right`}>Sales</th><th className={`${table.th} text-right`}>Revenue</th><th className={`${table.th} text-right`}>Avg</th><th className={`${table.th} text-right`}>Discounts</th><th className={`${table.th} text-right`}>Refunds</th></tr></thead>
                <tbody>{staff.map((s) => (
                  <tr key={s.id} className={table.tr}>
                    <td className={`${table.td} font-semibold`}>{names.get(s.id) ?? "Staff"}</td>
                    <td className={table.num}>{s.sales}</td>
                    <td className={table.num}>{formatPrice(s.revenue)}</td>
                    <td className={table.num}>{formatPrice(Math.round(s.revenue / Math.max(1, s.sales)))}</td>
                    <td className={`${table.num} ${s.discounts > 0 ? "text-amber-700" : ""}`}>{formatPrice(s.discounts)}</td>
                    <td className={`${table.num} ${s.refunds > 0 ? "text-red-600" : ""}`}>{s.refunds}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Busiest times" action={<Clock className="h-4 w-4 text-ink/50" />}>
          {done.length === 0 ? <p className="text-sm text-ink/70">No sales in this period.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-[3px] text-[10px]">
                <thead><tr><th />{heat.hours.map((h) => <th key={h} className="font-semibold text-ink/50">{h % 12 || 12}{h < 12 ? "a" : "p"}</th>)}</tr></thead>
                <tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <tr key={d}>
                    <td className="pr-1 font-semibold text-ink/60">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]}</td>
                    {heat.hours.map((h) => { const v = heat.g[d][h]; return (
                      <td key={h} title={`${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]} ${h % 12 || 12}${h < 12 ? "am" : "pm"}: ${formatPrice(v)}`} className="h-6 min-w-[18px] rounded" style={{ background: v ? `rgba(225,20,20,${0.12 + 0.88 * (v / heat.max)})` : "#F4F3F2" }} />
                    ); })}
                  </tr>
                ))}</tbody>
              </table>
              <p className="mt-3 text-xs text-ink/60">Darker = more money taken. Use it to plan staff and breaks.</p>
            </div>
          )}
        </Panel>
      </div>

      <Panel title={<>Day by day <span className="ml-1 text-xs font-medium text-ink/60">tap a day to see its receipts</span></>} padded={false} action={<button onClick={exportDaily} disabled={!daily.length} className={btn.ghost}><Upload className="h-3.5 w-3.5" /> Download</button>}>
        {daily.length === 0 ? <EmptyState icon={TrendingUp} title="No sales in this period" /> : (
          <div className={table.wrap}>
            <table className={`${table.table} whitespace-nowrap`}>
              <thead className={table.thead}><tr><th className={table.th}>Day</th><th className={`${table.th} text-right`}>Sales</th><th className={`${table.th} text-right`}>Revenue</th><th className={`${table.th} text-right`}>Cash</th><th className={`${table.th} text-right`}>Transfer</th><th className={`${table.th} text-right`}>Card</th><th className={`${table.th} text-right`}>Refunds</th><th className={table.th}>Receipts</th></tr></thead>
              <tbody>{daily.map((d) => (
                <tr key={d.day} className={`${table.tr} cursor-pointer`} onClick={() => navigate(`/admin/sales?day=${d.day}`)} title="See every receipt for this day">
                  <td className={`${table.td} font-semibold`}>{new Date(d.day + "T12:00:00").toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" })}</td>
                  <td className={table.num}>{d.sales}</td>
                  <td className={table.num}>{formatPrice(d.revenue)}</td>
                  <td className={table.num}>{formatPrice(d.cash)}</td>
                  <td className={table.num}>{formatPrice(d.transfer)}</td>
                  <td className={table.num}>{formatPrice(d.card)}</td>
                  <td className={`${table.num} ${d.refunds ? "text-red-600" : ""}`}>{d.refunds ? `${d.refunds} · ${formatPrice(d.refundValue)}` : "—"}</td>
                  <td className={`${table.td} whitespace-nowrap text-xs text-ink/60`}>{d.first === d.last ? d.first : `${d.first} → ${d.last.split("-").pop()}`}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};

export default Reports;
