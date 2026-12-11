import { useSearchParams } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { printReceipt } from "@/lib/printReceipt";
import { SkeletonRows } from "@/components/hq/kit";
import Picker from "@/components/hq/Picker";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useHQ, rpc } from "@/hq/HQContext";
import { fetchSales, fetchStaffNames, startOfDay, asReceipt, takings, type SaleRow } from "@/hq/data";
import { formatPrice } from "@/lib/format";
import PosReceipt from "@/pages/pos/PosReceipt";
import { Pill } from "@/components/hq/kit";

const RANGES = { today: ["Today", 0], yesterday: ["Yesterday", 1], week: ["Last 7 days", 6], month: ["Last 30 days", 29] } as const;
type Range = keyof typeof RANGES | "day";
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const shiftDay = (v: string, n: number) => { const d = new Date(v + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const card = "rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(16,16,20,0.04)] p-5";

const HQSales = () => {
  const { stores, canManage, isOwner } = useHQ();
  const [params, setParams] = useSearchParams();
  const urlDay = params.get("day");
  const [range, setRangeState] = useState<Range>(urlDay ? "day" : "today");
  const [day, setDayState] = useState(urlDay ?? ymd(new Date()));
  const setRange = (r: Range) => { setRangeState(r); if (r !== "day") setParams({}, { replace: true }); else setParams({ day }, { replace: true }); };
  const setDay = (v: string) => { if (!v || v > ymd(new Date())) return; setDayState(v); setRangeState("day"); setParams({ day: v }, { replace: true }); };
  const [storeId, setStoreId] = useState("");
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [viewing, setViewing] = useState<SaleRow | null>(null);
  const [refunding, setRefunding] = useState<SaleRow | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const dayFrom = new Date(day + "T00:00:00");
      const dayTo = new Date(dayFrom); dayTo.setDate(dayTo.getDate() + 1);
      const from = range === "day" ? dayFrom.toISOString() : startOfDay(RANGES[range][1]);
      const to = range === "day" ? dayTo.toISOString() : range === "yesterday" ? startOfDay(0) : undefined;
      const [s, n] = await Promise.all([
        fetchSales({ from, to, storeId: storeId || undefined, limit: 20000 }),
        fetchStaffNames(),
      ]);
      setSales(s);
      setNames(n);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    setSales(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, storeId, day]);

  const done = (sales ?? []).filter((s) => s.status === "completed");
  const revenue = done.reduce((t, s) => t + s.total, 0);
  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? "Store";

  const byCashier = useMemo(() => {
    const map = new Map<string, { n: number; total: number }>();
    done.forEach((s) => {
      const c = map.get(s.cashier_id) ?? { n: 0, total: 0 };
      map.set(s.cashier_id, { n: c.n + 1, total: c.total + s.total });
    });
    return [...map.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [done]);

  const quickItems = useMemo(() => done.flatMap((s) => s.sale_lines.filter((l) => !l.product_id).map((l) => ({ ...l, store: s.store_id, at: s.created_at }))), [done]);

  const exportCsv = () => {
    const rows = [["Receipt", "Date", "Store", "Cashier", "Items", "Subtotal", "Discount", "Total", "Status", "Made offline"],
      ...(sales ?? []).map((s) => [s.receipt_no, new Date(s.created_at).toLocaleString("en-NG"), storeName(s.store_id), names.get(s.cashier_id) ?? "", s.sale_lines.map((l) => `${l.quantity}x ${l.name}${l.product_id ? "" : " (quick)"}`).join("; "), s.subtotal, s.discount, s.total, s.status, s.offline ? "yes" : "no"])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = `toyes-sales-${range === "day" ? day : range}.csv`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <Helmet><title>Sales | Toyes Tech HQ</title></Helmet>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-[28px] font-extrabold tracking-tight md:text-[32px]">Sales</h1>{range === "day" && <p className="text-sm text-ink/70">{new Date(day + "T12:00:00").toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>}</div>
        <div className="flex gap-2">
          <button onClick={() => window.print()} className="hidden md:inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink shadow-[0_1px_2px_rgba(16,16,20,0.04)] transition hover:border-ink/25 hover:bg-stone-50 disabled:opacity-40">Print</button>
          <button onClick={exportCsv} disabled={!sales?.length} className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink shadow-[0_1px_2px_rgba(16,16,20,0.04)] transition hover:border-ink/25 hover:bg-stone-50 disabled:opacity-40 disabled:opacity-40"><span className="md:hidden">Export</span><span className="hidden md:inline">Export to Excel (CSV)</span></button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((r) => (
          <button key={r} onClick={() => setRange(r)} className={`rounded-full px-4 py-2 text-sm font-bold ${range === r ? "bg-ink text-white shadow-sm" : "border border-line bg-white"}`}>{RANGES[r][0]}</button>
        ))}
        {/* Any single day: pick it, or step a day back / forward. */}
        <div className={`flex items-center overflow-hidden rounded-full ${range === "day" ? "bg-ink text-white shadow-sm" : "border border-line bg-white"}`}>
          <button onClick={() => setDay(shiftDay(day, -1))} aria-label="Day before" className="px-3 py-2 text-sm font-bold">‹</button>
          <input type="date" value={day} max={ymd(new Date())} onChange={(e) => setDay(e.target.value)} onFocus={() => range !== "day" && setDay(day)} aria-label="Pick a day" className={`bg-transparent py-2 text-sm font-bold outline-none ${range === "day" ? "[color-scheme:dark]" : ""}`} />
          <button onClick={() => setDay(shiftDay(day, 1))} disabled={day >= ymd(new Date())} aria-label="Next day" className="px-3 py-2 text-sm font-bold disabled:opacity-30">›</button>
        </div>
        {isOwner && (
          <Picker ariaLabel="Store" className="h-10 w-auto min-w-[160px] rounded-full" value={storeId || "all"} onChange={(v) => setStoreId(v === "all" ? "" : v)} options={[{ value: "all", label: "All stores" }, ...stores.map((s) => ({ value: s.id, label: s.name }))]} />
        )}
      </div>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="print-area space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className={card}><p className="text-sm text-ink/70">Revenue</p><p className="mt-1 text-2xl font-extrabold tabular-nums">{formatPrice(revenue)}</p><p className="text-xs text-ink/70">{done.length} sales</p></div>
          <div className={card}><p className="text-sm text-ink/70">Discounts given</p><p className="mt-1 text-xl font-extrabold tabular-nums">{formatPrice((sales ?? []).filter((s) => s.status === "completed").reduce((t, s) => t + s.discount, 0))}</p></div>
          <div className={card}><p className="text-sm text-ink/70">Cash</p><p className="mt-1 text-xl font-extrabold tabular-nums">{formatPrice(takings(sales ?? []).cash)}</p><p className="text-xs text-ink/70">after change</p></div>
          <div className={card}><p className="text-sm text-ink/70">Transfer / card</p><p className="mt-1 text-xl font-extrabold tabular-nums">{formatPrice(takings(sales ?? []).transfer + takings(sales ?? []).card)}</p></div>
          <div className={card}><p className="text-sm text-ink/70">Refunds</p><p className="mt-1 text-xl font-extrabold">{(sales ?? []).filter((s) => s.status === "refunded").length}</p></div>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <section className={card}>
            <h2 className="mb-2 font-bold">By cashier</h2>
            {byCashier.length === 0 ? <p className="text-sm text-ink/70">No sales.</p> : byCashier.map(([id, c]) => (
              <div key={id} className="flex justify-between border-t border-line py-2 text-sm"><span>{names.get(id) ?? "Staff"} <span className="text-ink/70">({c.n})</span></span><b>{formatPrice(c.total)}</b></div>
            ))}
          </section>
          <section className={card}>
            <h2 className="mb-2 font-bold">Unlisted items sold (quick sale)</h2>
            {quickItems.length === 0 ? <p className="text-sm text-ink/70">None.</p> : quickItems.slice(0, 12).map((q, i) => (
              <div key={i} className="flex justify-between gap-2 border-t border-line py-2 text-sm"><span className="truncate">{q.quantity}× {q.name} <span className="text-ink/70">· {storeName(q.store)}</span></span><b>{formatPrice(q.unit_price * q.quantity)}</b></div>
            ))}
          </section>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(16,16,20,0.04)]">
        {sales === null ? <SkeletonRows rows={6} /> : sales.length === 0 ? <p className="p-10 text-center text-sm text-ink/70">No sales in this period.</p> : (
          <>
          <ul className="divide-y divide-line md:hidden">
            {sales.map((s) => (
              <li key={s.id} className={`p-4 ${s.status === "refunded" ? "text-ink/70" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold">{s.receipt_no}</p>
                    <p className="text-xs text-ink/70">{new Date(s.created_at).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {names.get(s.cashier_id)} · {storeName(s.store_id)}</p>
                  </div>
                  <p className="shrink-0 text-base font-extrabold tabular-nums">{formatPrice(s.total)}</p>
                </div>
                <p className="mt-1 truncate text-sm text-ink/70">{s.sale_lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {s.status === "refunded" && <Pill tone="bad">Refunded</Pill>}
                  <span className="ml-auto" />
                  <button onClick={() => setViewing(s)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold">Receipt</button>
                  {canManage && s.status === "completed" && <button onClick={() => { setRefunding(s); setReason(""); }} className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-600 ring-1 ring-red-200">Refund</button>}
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-ink/70"><tr><th className="px-4 py-3">Receipt</th><th className="px-4 py-3">Time</th><th className="px-4 py-3">Cashier</th><th className="px-4 py-3">Items</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3" /></tr></thead>
              <tbody className="divide-y divide-line">
                {sales.map((s) => (
                  <tr key={s.id} className={s.status === "refunded" ? "text-ink/70" : ""}>
                    <td className="whitespace-nowrap px-4 py-3 font-bold">{s.receipt_no}<span className="ml-2 inline-flex gap-1 align-middle">{s.status === "refunded" && <Pill tone="bad">Refunded</Pill>}</span></td>
                    <td className="whitespace-nowrap px-4 py-3">{new Date(s.created_at).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="whitespace-nowrap px-4 py-3">{names.get(s.cashier_id)}<span className="block text-xs text-ink/70">{storeName(s.store_id)}</span></td>
                    <td className="max-w-[220px] truncate px-4 py-3">{s.sale_lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-extrabold tabular-nums">{formatPrice(s.total)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button onClick={() => setViewing(s)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold hover:bg-stone-100">Receipt</button>
                      {canManage && s.status === "completed" && <button onClick={() => { setRefunding(s); setReason(""); }} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50">Refund</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-h-[92dvh] max-w-sm overflow-y-auto">
          <DialogHeader><DialogTitle>Receipt {viewing?.receipt_no}</DialogTitle><DialogDescription>Reprint for the customer.</DialogDescription></DialogHeader>
          {viewing && <div className="print-area rounded-xl border border-line"><PosReceipt sale={asReceipt(viewing, storeName(viewing.store_id), names.get(viewing.cashier_id) ?? "")} store={stores.find((x) => x.id === viewing.store_id)} /></div>}
          <button onClick={() => printReceipt()} className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-white">Print receipt</button>
        </DialogContent>
      </Dialog>

      <Dialog open={!!refunding} onOpenChange={(o) => !o && setRefunding(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Refund {refunding?.receipt_no}?</DialogTitle>
            <DialogDescription>Give back {refunding && formatPrice(refunding.total)}. Listed items go back into stock. The owner gets an email. This can't be undone.</DialogDescription>
          </DialogHeader>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (e.g. faulty, changed mind)" className="w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink/5" />
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setRefunding(null)} className="rounded-xl border border-line py-3 text-sm font-bold">Cancel</button>
            <button
              disabled={!reason.trim()}
              onClick={async () => {
                try {
                  await rpc("refund_sale", { p_sale: refunding!.id, p_reason: reason.trim() });
                  toast.success(`Refunded ${refunding!.receipt_no}`);
                  setRefunding(null);
                  void load();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
              className="rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-40"
            >
              Refund
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default HQSales;
