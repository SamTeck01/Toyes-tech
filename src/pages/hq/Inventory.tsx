import { useEffect, useMemo, useState } from "react";
import { SkeletonRows } from "@/components/hq/kit";
import Picker from "@/components/hq/Picker";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useHQ, rpc } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/format";
import MoneyInput from "@/components/MoneyInput";
import ReceiptIntake from "@/components/hq/ReceiptIntake";
import { useSearchParams } from "react-router-dom";

interface Row { id: string; name: string; category: string; base_price: number; barcode: string | null; qty: number; price: number | null; low: number }
type Action = { kind: "receive" | "count" | "price" | "transfer"; row: Row };
const toNumber = (v: string) => Number(v.replace(/[^\d.-]/g, "")) || 0;
const input = "w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink/5";

const Inventory = () => {
  const { me, stores, isOwner } = useHQ();
  const myStores = isOwner ? stores : stores.filter((s) => s.id === me?.store_id);
  const [params] = useSearchParams();
  const [storeId, setStoreId] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "low" | "out">("all");
  const [action, setAction] = useState<Action | null>(null);
  const [a, setA] = useState({ qty: "", price: "", low: "", note: "", to: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!storeId && myStores[0]) setStoreId(myStores[0].id);
  }, [myStores, storeId]);

  const load = async () => {
    if (!storeId) return;
    const [p, inv] = await Promise.all([
      supabase!.from("products").select("id,name,category,base_price,barcode").eq("active", true).order("name"),
      supabase!.from("inventory").select("product_id,qty,price,low_stock_at").eq("store_id", storeId),
    ]);
    const map = new Map((inv.data ?? []).map((i) => [i.product_id as string, i] as const));
    setRows((p.data ?? []).map((x) => {
      const i = map.get(x.id);
      return { ...x, base_price: Number(x.base_price), qty: i?.qty ?? 0, price: i?.price == null ? null : Number(i.price), low: i?.low_stock_at ?? 2 } as Row;
    }));
  };
  useEffect(() => {
    setRows(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  const shown = useMemo(() => (rows ?? []).filter((r) =>
    (!q || `${r.name} ${r.barcode ?? ""} ${r.id}`.toLowerCase().includes(q.toLowerCase())) &&
    (filter === "all" || (filter === "low" ? r.qty <= r.low && r.qty > 0 : r.qty <= 0))), [rows, q, filter]);
  const counts = useMemo(() => ({ low: (rows ?? []).filter((r) => r.qty <= r.low && r.qty > 0).length, out: (rows ?? []).filter((r) => r.qty <= 0).length }), [rows]);
  const value = (rows ?? []).reduce((t, r) => t + Math.max(0, r.qty) * (r.price ?? r.base_price), 0);

  const open = (kind: Action["kind"], row: Row) => {
    setAction({ kind, row });
    setA({ qty: kind === "count" ? String(row.qty) : "", price: String(row.price ?? row.base_price), low: String(row.low), note: "", to: "" });
  };

  const save = async () => {
    if (!action) return;
    const { kind, row } = action;
    setBusy(true);
    try {
      if (kind === "receive") {
        const n = Math.floor(toNumber(a.qty));
        if (n <= 0) throw new Error("Enter how many arrived.");
        await rpc("adjust_stock", { p_store: storeId, p_product: row.id, p_delta: n, p_reason: "receive", p_note: a.note || null });
        toast.success(`Added ${n} ${row.name}`);
      } else if (kind === "count") {
        const counted = Math.floor(toNumber(a.qty));
        const delta = counted - row.qty;
        if (delta !== 0) await rpc("adjust_stock", { p_store: storeId, p_product: row.id, p_delta: delta, p_reason: "adjust", p_note: a.note || "Stock count" });
        toast.success(delta === 0 ? "Count matches" : `Stock set to ${counted}`);
      } else if (kind === "price") {
        await rpc("set_store_price", { p_store: storeId, p_product: row.id, p_price: toNumber(a.price), p_low_stock_at: Math.max(0, Math.floor(toNumber(a.low))) });
        toast.success("Price saved");
      } else {
        const n = Math.floor(toNumber(a.qty));
        if (n <= 0 || !a.to) throw new Error("Choose a store and quantity.");
        await rpc("transfer_stock", { p_from: storeId, p_to: a.to, p_product: row.id, p_qty: n, p_note: a.note || null });
        toast.success(`Moved ${n} ${row.name}`);
      }
      setAction(null);
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Helmet><title>Inventory | Toyes Tech HQ</title></Helmet>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-extrabold tracking-tight md:text-[32px]">Inventory</h1>
          <p className="text-sm text-ink/70">Each store has its own stock. Stock value: {formatPrice(value)}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Picker ariaLabel="Store" className="min-w-[180px] flex-1 sm:w-auto" value={storeId} onChange={setStoreId} options={myStores.map((s) => ({ value: s.id, label: s.name }))} />
          {storeId && <ReceiptIntake key={storeId} storeId={storeId} storeName={myStores.find((s) => s.id === storeId)?.name ?? ""} startOpen={params.get("snap") === "1"} onDone={() => void load()} />}
        </div>
      </div>
      <div className="space-y-2 md:flex md:gap-2 md:space-y-0">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or barcode" className="w-full md:min-w-[220px] md:flex-1 rounded-full bg-white px-4 py-2.5 text-sm outline-none ring-1 ring-black/10 focus:ring-primary" />
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 scrollbar-hide">
        {(["all", "low", "out"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold ${filter === f ? "bg-ink text-white shadow-sm" : "border border-line bg-white"}`}>{f === "all" ? "All" : f === "low" ? `Running low (${counts.low})` : `Out of stock (${counts.out})`}</button>
        ))}
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(16,16,20,0.04)]">
        {rows === null ? (myStores.length ? <SkeletonRows rows={6} /> : <p className="p-6 text-sm text-ink/70">Add a store first.</p>) : (
          <>
          <ul className="divide-y divide-line md:hidden">
            {shown.map((r) => (
              <li key={r.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="font-semibold">{r.name}</p><p className="text-xs text-ink/70">{r.category} · {formatPrice(r.price ?? r.base_price)}</p></div>
                  <div className="text-right"><p className={`text-xl font-extrabold tabular-nums ${r.qty < 0 ? "text-red-600" : r.qty <= r.low ? "text-amber-600" : ""}`}>{r.qty}</p><p className="text-[11px] text-ink/70">in stock</p></div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button onClick={() => open("receive", r)} className="rounded-lg bg-primary/10 py-2 text-xs font-bold text-red-700">+ Stock in</button>
                  <button onClick={() => open("count", r)} className="rounded-lg border border-line py-2 text-xs font-bold">Count</button>
                  <button onClick={() => open("price", r)} className="rounded-lg border border-line py-2 text-xs font-bold">Price</button>
                  {isOwner && stores.length > 1 && <button onClick={() => open("transfer", r)} className="col-span-3 rounded-lg border border-line py-2 text-xs font-bold">Move to another store</button>}
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 text-xs font-semibold text-ink/70"><tr><th className="px-4 py-3">Product</th><th className="px-4 py-3 text-right">In stock</th><th className="px-4 py-3 text-right">Price here</th><th className="px-4 py-3" /></tr></thead>
              <tbody className="divide-y divide-line">
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3"><p className="font-semibold">{r.name}</p><p className="text-xs text-ink/70">{r.category}{r.barcode ? ` · ${r.barcode}` : ""}</p></td>
                    <td className={`px-4 py-3 text-right font-extrabold ${r.qty < 0 ? "text-red-600" : r.qty <= r.low ? "text-amber-600" : ""}`}>{r.qty}</td>
                    <td className="px-4 py-3 text-right">{formatPrice(r.price ?? r.base_price)}{r.price != null && r.price !== r.base_price && <span className="block text-[11px] text-ink/70">store price</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button onClick={() => open("receive", r)} className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-bold text-red-700">+ Stock in</button>
                      <button onClick={() => open("count", r)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold hover:bg-stone-100">Count</button>
                      <button onClick={() => open("price", r)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold hover:bg-stone-100">Price</button>
                      {isOwner && stores.length > 1 && <button onClick={() => open("transfer", r)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold hover:bg-stone-100">Move</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length === 0 && <p className="p-8 text-center text-sm text-ink/70">{rows.length ? "Nothing matches." : "No products yet. Add them under Products."}</p>}
          </>
        )}
      </section>

      <Dialog open={!!action} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{action?.kind === "receive" ? "Stock in" : action?.kind === "count" ? "Stock count" : action?.kind === "price" ? "Price at this store" : "Move to another store"}</DialogTitle>
            <DialogDescription>{action?.row.name} · now {action?.row.qty} in stock</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            {action?.kind === "price" ? (
              <>
                <MoneyInput label="Selling price" autoFocus value={toNumber(a.price)} onChange={(n) => setA({ ...a, price: String(n || "") })} />
                <label className="block text-sm font-semibold">Warn me when stock is at or below<input inputMode="numeric" className={`${input} mt-1.5`} value={a.low} onChange={(e) => setA({ ...a, low: e.target.value })} /></label>
              </>
            ) : (
              <>
                {action?.kind === "transfer" && (
                  <label className="block text-sm font-semibold">To store
                    <div className="mt-1.5"><Picker ariaLabel="Move to store" placeholder="Choose a store" value={a.to} onChange={(v) => setA({ ...a, to: v })} options={stores.filter((s) => s.id !== storeId).map((s) => ({ value: s.id, label: s.name }))} /></div>
                  </label>
                )}
                <label className="block text-sm font-semibold">{action?.kind === "count" ? "How many are actually on the shelf?" : "Quantity"}
                  <input autoFocus required inputMode="numeric" className={`${input} mt-1.5 text-right text-lg font-bold`} value={a.qty} onChange={(e) => setA({ ...a, qty: e.target.value })} />
                </label>
                <input className={input} placeholder={action?.kind === "receive" ? "Supplier / note (optional)" : "Note (optional)"} value={a.note} onChange={(e) => setA({ ...a, note: e.target.value })} />
              </>
            )}
            <button disabled={busy} className="w-full rounded-xl bg-primary py-3.5 font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Inventory;
