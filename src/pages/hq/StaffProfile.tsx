import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useHQ } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { Clock, Edit3, Package, Receipt, TrendingUp, UserCard } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { saleItems, paidBy, ymd } from "@/hq/data";
import DayRange from "@/components/hq/DayRange";
import { dayBounds, daysLabel, tidyDays, type Days } from "@/lib/days";
import StaffForm, { canEditStaff, type StaffPerson } from "@/components/hq/StaffForm";
import { Top, Box, Row, KV, Pick, Note, Blocks, Failed, Empty, clock, dayMonth, lenCls, plural, shortStore, payIcon } from "@/components/hq/ui";

type Period = "today" | "7d" | "30d" | "all" | "custom";
type Line = { name: string; unit_price: number; unit_cost: number | null; quantity: number };
type Sale = { id: string; receipt_no: string; created_at: string; total: number; discount: number; status: string; payments: { method: string; amount: number }[]; sale_lines: Line[] };
type Bulk = { id: string; order_no: string; created_at: string; total: number; paid: number; status: string; bulk_order_lines: Line[] };

const PERIODS: { value: Period; label: string }[] = [{ value: "today", label: "Today" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "all", label: "All time" }, { value: "custom", label: "Pick dates" }];
const PAGE = 15;

const startOf = (p: Period) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (p === "7d") d.setDate(d.getDate() - 6);
  if (p === "30d") d.setDate(d.getDate() - 29);
  if (p === "all") return "2000-01-01T00:00:00Z";
  return d.toISOString();
};
const lineProfit = (lines: Line[]) => lines.reduce((s, l) => s + (Number(l.unit_price) - Number(l.unit_cost ?? l.unit_price)) * l.quantity, 0);
const missingCost = (lines: Line[]) => lines.some((l) => l.unit_cost == null);

/** One staff member: their store, every sale they made, and gross profit (selling price − cost price), refreshing live. */
const StaffProfile = () => {
  const { id } = useParams();
  const { stores, isOwner } = useHQ();
  const [person, setPerson] = useState<StaffPerson | null>(null);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  // The period lives in the address, so opening a sale and coming back keeps it.
  const [params, setParams] = useSearchParams();
  const picked = tidyDays(params.get("from"), params.get("to"));
  const period = picked ? "custom" : ((PERIODS.some((p) => p.value === params.get("p") && p.value !== "custom") ? params.get("p") : "7d") as Period);
  const week: Days = { from: ymd(new Date(startOf("7d"))), to: ymd(new Date()) };
  const setPeriod = (p: Period) => setParams(p === "7d" ? {} : p === "custom" ? week : { p }, { replace: true });
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [bulk, setBulk] = useState<Bulk[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);

  const loadPerson = useCallback(async () => {
    const [{ data }, { data: emails }] = await Promise.all([supabase!.from("staff").select("id,full_name,role,store_id,username,active,on_shift").eq("id", id!).maybeSingle(), supabase!.rpc("staff_emails")]);
    if (data) setPerson({ ...data, email: ((emails ?? []) as { id: string; email: string | null }[]).find((e) => e.id === id)?.email ?? null } as StaffPerson);
  }, [id]);
  useEffect(() => { setPerson(null); void loadPerson(); }, [loadPerson]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { from, to } = picked ? dayBounds(picked) : { from: startOf(period), to: new Date(Date.now() + 86_400_000).toISOString() };
      const rows: Sale[] = [];
      for (let start = 0; start < 20000; start += 1000) {
        const { data, error } = await supabase!.from("sales").select("id,receipt_no,created_at,total,discount,status,payments,sale_lines(name,unit_price,unit_cost,quantity)")
          .eq("cashier_id", id!).gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).order("id").range(start, start + 999);
        if (error || !data) { if (alive) setFailed(true); return; }
        rows.push(...(data as Sale[]));
        if (data.length < 1000) break;
      }
      const { data: b } = await supabase!.from("bulk_orders").select("id,order_no,created_at,total,paid,status,bulk_order_lines(name,unit_price,unit_cost,quantity)").eq("cashier_id", id!).gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false });
      if (!alive) return;
      setSales(rows.map((s) => ({ ...s, total: Number(s.total), discount: Number(s.discount) })));
      setBulk(((b ?? []) as Bulk[]).map((o) => ({ ...o, total: Number(o.total), paid: Number(o.paid) })));
      setUpdated(new Date()); setFailed(false);
    };
    setSales(null); setFailed(false); setLimit(PAGE);
    void load();
    // Live: new sales show up within seconds of reaching the cloud (offline sales appear once the till syncs).
    const t = setInterval(() => void load(), 10_000);
    const ch = supabase!.channel(`staff-${id}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "sales", filter: `cashier_id=eq.${id}` }, () => void load()).subscribe();
    return () => { alive = false; clearInterval(t); void supabase!.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, period, picked?.from, picked?.to, again]);

  const done = (sales ?? []).filter((s) => s.status === "completed");
  const takings = done.reduce((s, x) => s + x.total, 0);
  const profit = done.reduce((s, x) => s + lineProfit(x.sale_lines) - x.discount, 0);
  const liveBulk = bulk.filter((o) => o.status === "open");
  const bulkProfit = liveBulk.reduce((s, o) => s + lineProfit(o.bulk_order_lines), 0);
  const noCost = done.some((s) => missingCost(s.sale_lines)) || liveBulk.some((o) => missingCost(o.bulk_order_lines));
  const store = shortStore(stores.find((s) => s.id === person?.store_id)?.name ?? "");
  const job = { super_admin: "Owner, all stores", manager: `Manager, ${store} Store`, cashier: `Cashier, ${store} Store` };
  const label = { today: "Sold today", "7d": "Sold in 7 days", "30d": "Sold in 30 days", all: "Sold so far", custom: picked ? `Sold ${picked.from === picked.to ? "on" : "from"} ${daysLabel(picked)}` : "" }[period];
  const today = new Date().toDateString();
  const when = (d: string) => `${new Date(d).toDateString() === today ? "Today" : dayMonth(d)}, ${clock(d)}`;

  return (
    <>
      <Helmet><title>{person?.full_name ?? "Staff"} | Toyes Tech HQ</title></Helmet>
      <Top title={person?.full_name ?? "\u00a0"} back="/admin/staff" asOf={updated} sub={person && `${job[person.role]}${!person.active ? ", no longer working here" : ""}`}>
        <Pick bare label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS} />
        {person && canEditStaff(person, isOwner) && <button className="q-btn" onClick={() => setEditing(true)}><Edit3 />Edit</button>}
      </Top>
      {picked && <DayRange row key={`${picked.from}${picked.to}`} value={picked} onShow={(d) => setParams(d, { replace: true })} />}
      <div className={`q-g ${picked ? "mt-3" : ""}`}>
        <div className="q-col" style={{ "--s": 9, "--m": 24 } as React.CSSProperties}>
          <Box>
            <p className="q-k">{label}</p>
            {sales === null ? (failed ? <Failed what="Their sales" retry={() => setAgain((n) => n + 1)} /> : <Blocks rows={3} />) : (
              <>
                <p className={`q-mid ${lenCls(takings)}`}>{formatPrice(takings)}</p>
                <p className="q-k">{plural(done.length, "sale")}</p>
                <div className="pt-6">
                  {person?.role === "cashier" && person.active && <KV icon={Clock} k="Shift">{person.on_shift ? "On shift now" : "Off shift"}</KV>}
                  <KV icon={TrendingUp} k="Profit">{formatPrice(profit)}</KV>
                  {liveBulk.length > 0 && <><KV icon={Package} k={`Bulk orders, ${liveBulk.length}`}>{formatPrice(liveBulk.reduce((s, o) => s + o.total, 0))}</KV><KV icon={TrendingUp} k="Profit on those">{formatPrice(bulkProfit)}</KV><KV icon={UserCard} k="Still owed on those">{formatPrice(liveBulk.reduce((s, o) => s + o.total - o.paid, 0))}</KV></>}
                </div>
                {noCost && <Note>Some items have no cost price, so they count as no profit. Add it in Stock.</Note>}
              </>
            )}
          </Box>
          {bulk.length > 0 && <Box icon={Package} title="Bulk orders they took"><ul className="q-rows">{bulk.map((o) => <Row key={o.id} icon={Package} a={o.order_no} b={`${dayMonth(o.created_at)}, ${o.status === "cancelled" ? "cancelled" : o.total > o.paid ? `${formatPrice(o.total - o.paid)} left` : "fully paid"}, profit ${formatPrice(lineProfit(o.bulk_order_lines))}`} v={<span className={o.status === "cancelled" ? "q-cut" : ""}>{formatPrice(o.total)}</span>} to={`/admin/customers?order=${o.id}`} />)}</ul></Box>}
        </div>
        <Box s={15} m={24} icon={Receipt} title="Recent sales">
          {sales === null ? (failed ? null : <Blocks rows={6} />) : sales.length === 0 ? <Empty title={period === "today" ? "No sales yet today." : "No sales in this period."} /> : (
            <>
              <ul className="q-rows">{sales.slice(0, limit).map((s) => { const gone = s.status === "refunded"; return <Row key={s.id} icon={payIcon(s.payments)} a={saleItems(s)} b={`${when(s.created_at)}, ${gone ? "refunded" : `${paidBy(s.payments)}, profit ${formatPrice(lineProfit(s.sale_lines) - s.discount)}`}`} v={<span className={gone ? "q-cut" : ""}>{formatPrice(s.total)}</span>} to={`/admin/sales?day=${ymd(new Date(s.created_at))}&sale=${s.id}`} />; })}</ul>
              {sales.length > limit && <button className="q-btn q w my-3" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
            </>
          )}
        </Box>
      </div>
      {editing && person && <StaffForm person={person} onClose={() => setEditing(false)} onSaved={() => void loadPerson()} />}
    </>
  );
};

export default StaffProfile;
