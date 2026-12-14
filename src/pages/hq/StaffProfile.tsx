import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useHQ } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/format";
import { PageHeader, Panel, Pill, Segmented, SkeletonRows, StatCard, table } from "@/components/hq/kit";
import { ArrowLeft } from "@/components/icons";

type Period = "today" | "7d" | "30d" | "all";
type Line = { name: string; unit_price: number; unit_cost: number | null; quantity: number };
type Sale = { id: string; receipt_no: string; created_at: string; total: number; discount: number; status: string; payments: { method: string; amount: number }[]; sale_lines: Line[] };
type Bulk = { id: string; order_no: string; created_at: string; total: number; paid: number; status: string; bulk_order_lines: Line[] };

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
  const { stores } = useHQ();
  const [person, setPerson] = useState<{ full_name: string; role: string; store_id: string | null; username: string; on_shift?: boolean } | null>(null);
  const [period, setPeriod] = useState<Period>("today");
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [bulk, setBulk] = useState<Bulk[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);

  useEffect(() => {
    supabase!.from("staff").select("full_name,role,store_id,username,on_shift").eq("id", id!).maybeSingle().then(({ data }) => setPerson(data));
  }, [id]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const from = startOf(period);
      const rows: Sale[] = [];
      for (let start = 0; start < 20000; start += 1000) {
        const { data, error } = await supabase!.from("sales").select("id,receipt_no,created_at,total,discount,status,payments,sale_lines(name,unit_price,unit_cost,quantity)")
          .eq("cashier_id", id!).gte("created_at", from).order("created_at", { ascending: false }).order("id").range(start, start + 999);
        if (error || !data) break;
        rows.push(...(data as Sale[]));
        if (data.length < 1000) break;
      }
      const { data: b } = await supabase!.from("bulk_orders").select("id,order_no,created_at,total,paid,status,bulk_order_lines(name,unit_price,unit_cost,quantity)").eq("cashier_id", id!).gte("created_at", from).order("created_at", { ascending: false });
      if (!alive) return;
      setSales(rows.map((s) => ({ ...s, total: Number(s.total), discount: Number(s.discount) })));
      setBulk(((b ?? []) as Bulk[]).map((o) => ({ ...o, total: Number(o.total), paid: Number(o.paid) })));
      setUpdated(new Date());
    };
    setSales(null);
    void load();
    // Live: new sales show up within seconds of reaching the cloud (offline sales appear once the till syncs).
    const t = setInterval(() => void load(), 10_000);
    const ch = supabase!.channel(`staff-${id}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "sales", filter: `cashier_id=eq.${id}` }, () => void load()).subscribe();
    return () => { alive = false; clearInterval(t); void supabase!.removeChannel(ch); };
  }, [id, period]);

  const done = (sales ?? []).filter((s) => s.status === "completed");
  const takings = done.reduce((s, x) => s + x.total, 0);
  const profit = done.reduce((s, x) => s + lineProfit(x.sale_lines) - x.discount, 0);
  const liveBulk = bulk.filter((o) => o.status === "open");
  const bulkProfit = liveBulk.reduce((s, o) => s + lineProfit(o.bulk_order_lines), 0);
  const noCost = done.some((s) => missingCost(s.sale_lines)) || liveBulk.some((o) => missingCost(o.bulk_order_lines));
  const storeName = stores.find((s) => s.id === person?.store_id)?.name ?? (person?.role === "super_admin" ? "All stores" : "—");

  return (
    <div className="space-y-5">
      <Helmet><title>{person?.full_name ?? "Staff"} | Toyes Tech HQ</title></Helmet>
      <Link to="/admin/staff" className="inline-flex items-center gap-1 text-sm font-semibold text-ink/70"><ArrowLeft className="h-4 w-4" /> Staff</Link>
      <PageHeader
        title={person?.full_name ?? "…"}
        subtitle={person ? <span><span className="capitalize">{person.role.replace("_", " ")}</span> · {storeName} · @{person.username} {person.role === "cashier" && <Pill tone={person.on_shift ? "good" : "neutral"}>{person.on_shift ? "On shift" : "Off shift"}</Pill>}</span> : undefined}
        actions={<Segmented<Period> value={period} onChange={setPeriod} options={[{ value: "today", label: "Today" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "all", label: "All" }]} />}
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Sales" value={formatPrice(takings)} sub={`${done.length} sales`} />
        <StatCard label="Gross profit" value={formatPrice(profit)} tone="good" sub={takings ? `${Math.round((profit / takings) * 100)}% of sales` : "Selling price − cost price"} />
        <StatCard label="Bulk orders" value={formatPrice(liveBulk.reduce((s, o) => s + o.total, 0))} sub={`${liveBulk.length} orders · profit ${formatPrice(bulkProfit)}`} />
        <StatCard label="Owed on their bulk orders" value={formatPrice(liveBulk.reduce((s, o) => s + o.total - o.paid, 0))} tone="warn" />
      </div>
      <p className="text-xs text-ink/70">Updates live{updated ? ` · last checked ${updated.toLocaleTimeString("en-NG")}` : ""}. Sales made offline appear when the till syncs.{noCost ? " Some items have no cost price yet, so they count as zero profit. Add cost prices in Products." : ""}</p>

      <Panel title="Every sale" padded={false}>
        {sales === null ? <SkeletonRows rows={5} /> : sales.length === 0 ? <p className="px-5 py-8 text-center text-sm text-ink/70">No sales in this period.</p> : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}><tr><th className={table.th}>Time</th><th className={table.th}>Receipt</th><th className={table.th}>Items</th><th className={table.th}>Paid by</th><th className={`${table.th} text-right`}>Total</th><th className={`${table.th} text-right`}>Gross profit</th></tr></thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id} className={table.tr}>
                    <td className={table.td}>{new Date(s.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td className={table.td}>{s.receipt_no} {s.status === "refunded" && <Pill tone="warn">refunded</Pill>}</td>
                    <td className={table.td}>{s.sale_lines.map((l) => `${l.name} ×${l.quantity}`).join(", ")}</td>
                    <td className={`${table.td} capitalize`}>{s.payments.map((p) => p.method).join(" + ")}</td>
                    <td className={table.num}>{formatPrice(s.total)}</td>
                    <td className={table.num}>{s.status === "completed" ? formatPrice(lineProfit(s.sale_lines) - s.discount) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {bulk.length > 0 && (
        <Panel title="Bulk orders they took" padded={false}>
          <ul className="divide-y divide-line">
            {bulk.map((o) => (
              <li key={o.id} className="flex justify-between gap-3 px-5 py-3 text-sm">
                <span><b>{o.order_no}</b> · {new Date(o.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })} {o.status === "cancelled" && <Pill tone="warn">cancelled</Pill>}</span>
                <span className="text-right">{formatPrice(o.total)} · left {formatPrice(o.total - o.paid)}<br /><span className="text-xs text-ink/70">profit {formatPrice(lineProfit(o.bulk_order_lines))}</span></span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
};

export default StaffProfile;
