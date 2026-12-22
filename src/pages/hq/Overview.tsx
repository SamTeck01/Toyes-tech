import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useHQ } from "@/hq/HQContext";
import { fetchSales, fetchStaffNames, fetchStock, takings, startOfDay, saleTitle, ymd, type SaleRow, type StockRow } from "@/hq/data";
import { supabase } from "@/lib/supabase";
import { realPhoto } from "@/lib/realPhoto";
import { AlertTriangle, CreditCard, Package, PackageX, Receipt, Tag, TrendingDown, TrendingUp, UserCard, Users } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { Top, Box, Row, Pick, Bars, Blocks, Failed, Empty, Ic, PAY, clock, dayMonth, first, lenCls, plural, shortStore, span, type Bar, payIcon } from "@/components/hq/ui";

type Owed = { id: string; customer: string; store_id: string; left: number; since: string };
const live = (xs: SaleRow[]) => xs.filter((s) => s.status === "completed");
const sum = (xs: SaleRow[]) => xs.reduce((t, s) => t + s.total, 0);

/** The day so far, what needs a decision, and the week. Today refreshes every 15 seconds. */
const Overview = () => {
  const { stores, isOwner, storeId, setStoreId } = useHQ();
  const [today, setToday] = useState<SaleRow[] | null>(null);
  const [past, setPast] = useState<SaleRow[] | null>(null); // the 13 days before today
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [owed, setOwed] = useState<Owed[] | null>(null);
  const [stock, setStock] = useState<StockRow[] | null>(null);
  const [bad, setBad] = useState({ today: false, past: false, needs: false });
  const [updated, setUpdated] = useState<Date | null>(null);
  const [day, setDay] = useState(ymd(new Date()));
  const [picked, setPicked] = useState("");
  const [photo, setPhoto] = useState<{ id: string; image: string | null } | null>(null);
  const storeKey = stores.map((s) => s.id).join();

  const loadToday = useCallback(async () => {
    try {
      const [s, n] = await Promise.all([fetchSales({ from: startOfDay(0), limit: 20000 }), fetchStaffNames()]);
      setToday(s); setNames(n); setUpdated(new Date()); setDay(ymd(new Date()));
      setBad((b) => ({ ...b, today: false }));
    } catch { setBad((b) => ({ ...b, today: true })); }
  }, []);
  const loadPast = useCallback(async () => {
    try {
      setPast(await fetchSales({ from: startOfDay(13), to: startOfDay(0), limit: 20000 }));
      setBad((b) => ({ ...b, past: false }));
    } catch { setBad((b) => ({ ...b, past: true })); }
  }, []);
  const loadNeeds = useCallback(async () => {
    try {
      const [o, c, st] = await Promise.all([
        supabase!.from("bulk_orders").select("id,customer_id,store_id,total,paid,created_at").eq("status", "open").order("created_at").limit(1000),
        supabase!.from("customers").select("id,name"),
        fetchStock(storeKey ? storeKey.split(",") : []),
      ]);
      if (o.error || c.error) throw o.error ?? c.error;
      const who = new Map((c.data ?? []).map((x) => [x.id as string, x.name as string]));
      setOwed((o.data ?? []).map((x) => ({ id: x.id, customer: who.get(x.customer_id) ?? "Customer", store_id: x.store_id, left: Number(x.total) - Number(x.paid), since: x.created_at })).filter((x) => x.left > 0));
      setStock(st);
      setBad((b) => ({ ...b, needs: false }));
    } catch { setBad((b) => ({ ...b, needs: true })); }
  }, [storeKey]);

  useEffect(() => { void loadToday(); const t = setInterval(() => void loadToday(), 15_000); return () => clearInterval(t); }, [loadToday]);
  // Earlier days hardly change: every five minutes, and when a new day starts.
  useEffect(() => { void loadPast(); const t = setInterval(() => void loadPast(), 300_000); return () => clearInterval(t); }, [loadPast, day]);
  useEffect(() => { void loadNeeds(); const t = setInterval(() => void loadNeeds(), 120_000); return () => clearInterval(t); }, [loadNeeds]);

  const mine = useCallback((s: { store_id: string }) => !storeId || s.store_id === storeId, [storeId]);
  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? "Store";
  const now = useMemo(() => (today ?? []).filter(mine), [today, mine]);
  const old = useMemo(() => live((past ?? []).filter(mine)), [past, mine]);
  const taken = sum(live(now));
  const pay = takings(now);
  const count = live(now).length;

  const week = useMemo<Bar[]>(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfDay(6 - i));
    const k = ymd(d);
    const list = i === 6 ? live(now) : old.filter((s) => ymd(new Date(s.created_at)) === k);
    return { key: k, now: i === 6, label: d.toLocaleDateString("en-GB", { weekday: "short" }), long: d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }), value: sum(list) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [now, old, day]);
  const weekTotal = week.reduce((t, b) => t + b.value, 0);
  const before = sum(old.filter((s) => s.created_at < startOfDay(6)));
  const change = before > 0 ? Math.round(((weekTotal - before) / before) * 100) : null;
  const yesterday = week[5].value;
  const tapped = week.find((b) => b.key === picked);

  const best = useMemo(() => {
    const m = new Map<string, { id: string; name: string; qty: number; value: number }>();
    for (const s of [...live(now), ...old.filter((x) => x.created_at >= startOfDay(6))]) for (const l of s.sale_lines) {
      if (!l.product_id) continue;
      const e = m.get(l.product_id) ?? { id: l.product_id, name: l.name, qty: 0, value: 0 };
      e.qty += l.quantity; e.value += l.quantity * l.unit_price; m.set(l.product_id, e);
    }
    return [...m.values()].sort((a, b) => b.value - a.value)[0];
  }, [now, old]);
  useEffect(() => {
    if (!best?.id) return;
    let on = true;
    void supabase!.from("products").select("id,image").eq("id", best.id).maybeSingle().then(({ data }) => { if (on) setPhoto({ id: best.id, image: data?.image ?? null }); });
    return () => { on = false; };
  }, [best?.id]);

  const debts = (owed ?? []).filter(mine).sort((a, b) => b.left - a.left);
  const here = (stock ?? []).filter((r) => !storeId || r.at === storeId);
  const out = here.filter((r) => r.qty <= 0), low = here.filter((r) => r.qty > 0 && r.qty <= r.low);
  const where = (rows: StockRow[]) => { const ids = new Set(rows.map((r) => r.at)); return ids.size === 1 ? storeName([...ids][0]) : `${ids.size} stores`; };
  const stockLink = (rows: StockRow[], f: string) => {
    const by = new Map<string, number>(); rows.forEach((r) => by.set(r.at, (by.get(r.at) ?? 0) + 1));
    return `/admin/inventory?show=${f}&store=${[...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""}`;
  };
  const debtRows = debts.slice(0, 4 - Number(out.length > 0) - Number(low.length > 0));
  const image = photo && photo.id === best?.id ? realPhoto(photo.image) : null;

  return (
    <>
      <Helmet><title>Home | Toyes Tech HQ</title></Helmet>
      <Top title={new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} asOf={updated}>
        {isOwner && stores.length > 1 && <Pick bare label="Store" value={storeId || "all"} onChange={(v) => setStoreId(v === "all" ? "" : v)} options={[{ value: "all", label: "All stores" }, ...stores.map((s) => ({ value: s.id, label: s.name }))]} />}
      </Top>


      {isOwner && stores.length === 0 && <Box className="mt-4"><h2>Set up your stores</h2><p className="q-k">Add a store, then its stock and staff. Then sign in on each store's laptop at /pos.</p><Link to="/admin/stores" className="q-btn go mt-4">Add your first store</Link></Box>}

      <div className="q-g">
        <nav aria-label="What do you want to do?" className="q-home" style={span({ o: 2 })}>
          {([
            ["/pos", CreditCard, "Open POS", "Sell to a customer"],
            ["/admin/inventory/arrived", Package, "Stock arrived", "Add new deliveries"],
            ["/admin/products?new=1", Tag, "Add a product", "Photo, price and stock"],
            ["/admin/sales", Receipt, "Today's sales", "Receipts and refunds"],
            ["/admin/reports", TrendingUp, "Reports", "Any day, week or month"],
            ["/admin/customers", UserCard, "Who owes you", "Bulk orders and debts"],
            ["/admin/staff", Users, "Staff", "Sales and shifts"],
          ] as const).map(([to, I, a, b]) => <Link key={to} to={to} className={to === "/pos" ? "q-lap" : to === "/admin/staff" ? "q-phx" : ""}><i><I /></i><span><b>{a}</b><small>{b}</small></span></Link>)}
        </nav>
        <Box s={10} m={12} o={1} className="A">
          <p className="q-k">Taken today</p>
          {today === null ? (bad.today ? <Failed what="Today's sales" retry={() => void loadToday()} /> : <Blocks rows={3} />) : (
            <>
              <p className={`q-big ${lenCls(taken)}`}>{formatPrice(taken)}</p>
              <p className="q-k">{count === 0 ? "No sales yet today." : `${plural(count, "sale")} so far${storeId ? ` at ${shortStore(storeName(storeId))}` : ""}.`}{past && yesterday > 0 ? ` Yesterday closed at ${formatPrice(yesterday)}` : ""}</p>
              <div className="q-pay">
                <div className="q-split" aria-hidden="true">{taken > 0 ? PAY.map(([k, , c]) => pay[k] > 0 && <i key={k} style={{ background: c, flexGrow: pay[k] }} />) : <i style={{ background: "#ECEAE6", flexGrow: 1 }} />}</div>
                <ul>{PAY.map(([k, label, c]) => <li key={k}><small style={{ "--c": c } as React.CSSProperties}>{label}</small>{formatPrice(pay[k])}</li>)}</ul>
              </div>
            </>
          )}
        </Box>

        <Box s={14} m={12} o={3}>
          <div className="q-wk">
            <div><p className="q-k">{tapped ? tapped.long : "Last 7 days"}</p><p className="q-fig">{today && past ? formatPrice(tapped ? tapped.value : weekTotal) : "\u00a0"}</p></div>
            <p className="q-k" aria-live="polite">{!tapped && today && past && change !== null ? (change === 0 ? "Same as last week" : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}% on last week`) : ""}</p>
          </div>
          {today && past ? <Bars bars={week} picked={picked} onPick={setPicked} /> : bad.past || bad.today ? <Failed what="The last 7 days" retry={() => { void loadPast(); void loadToday(); }} /> : <Blocks rows={4} />}
        </Box>

        <Box s={9} m={12} o={2} icon={AlertTriangle} title="Needs you" action={debts.length > debtRows.length && <Link to="/admin/customers" className="q-lk inline-flex items-center">See all</Link>}>
          {owed === null || stock === null ? (bad.needs ? <Failed what="This list" retry={() => void loadNeeds()} /> : <Blocks />) : !debts.length && !out.length && !low.length ? <Empty title="Nothing needs you right now.">Unpaid orders and low stock show here.</Empty> : (
            <ul className="q-rows">
              {debtRows.map((o) => <Row key={o.id} a={o.customer} b={`Owes since ${dayMonth(o.since)}, ${shortStore(storeName(o.store_id))}`} icon={UserCard} v={formatPrice(o.left)} to={`/admin/customers?order=${o.id}`} />)}
              {out.length > 0 && <Row icon={PackageX} tone="bad" a="Out of stock" b={where(out)} v={plural(out.length, "product")} to={stockLink(out, "out")} />}
              {low.length > 0 && <Row icon={TrendingDown} tone="low" a="Running low" b={where(low)} v={plural(low.length, "product")} to={stockLink(low, "low")} />}
            </ul>
          )}
        </Box>

        <Box s={9} m={12} o={4} icon={Receipt} title="Latest sales" action={<Link to="/admin/sales" className="q-lk inline-flex items-center">See all</Link>}>
          {today === null ? (bad.today ? <Failed what="Latest sales" retry={() => void loadToday()} /> : <Blocks />) : now.length === 0 ? <Empty title="No sales yet today.">They show here as soon as a till rings them up.</Empty> : (
            <ul className="q-rows q-last">{now.slice(0, 4).map((s) => <Row key={s.id} icon={payIcon(s.payments)} a={saleTitle(s)} b={`${clock(s.created_at)}, ${first(names.get(s.cashier_id) ?? "Staff")}, ${shortStore(storeName(s.store_id))}${s.status === "refunded" ? ", refunded" : ""}`} v={<span className={s.status === "refunded" ? "q-cut" : ""}>{formatPrice(s.total)}</span>} to={`/admin/sales?sale=${s.id}`} />)}</ul>
          )}
        </Box>

        <section className="q-p q-best" style={span({ s: 6, m: 24, o: 5 })}>
          {image ? <img src={image} alt="" className="pic" /> : <div className="pic grid place-items-center bg-[#ECEAE6] text-[#A19D96]"><Ic n="Stock" /></div>}
          <div><small>Best seller this week</small>{best ? <><b className="line-clamp-2">{best.name}</b><p className="q-v">{formatPrice(best.value)}</p><small>{best.qty.toLocaleString("en-NG")} sold</small></> : <b>{past ? "No sales yet" : "\u00a0"}</b>}</div>
        </section>
      </div>
    </>
  );
};

export default Overview;
