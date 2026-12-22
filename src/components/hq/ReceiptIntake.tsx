import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Camera, Check, Image as ImageIcon, Plus, Trash2 } from "@/components/icons";
import { btn, field, Pill } from "@/components/hq/kit";
import { parse, selectAllOnFocus } from "@/components/MoneyInput";
import { errMsg, rpc } from "@/hq/HQContext";
import { compressImage } from "@/hq/upload";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

const CATEGORIES = ["Gadgets", "Phones", "Laptops"] as const;
const MAX_PHOTOS = 4;

interface Known { id: string; name: string; price: number; last: number; cost: number; qty: number }
interface Line { key: string; productId: string | null; name: string; text: string; category: string; qty: number; cost: number; price: number; last: number; unsure: boolean }
interface ReadResult { supplier: string; receipt_no: string; total: number; lines: { text: string; name: string; qty: number; cost: number; category: string; product_id: string | null; unsure: boolean }[] }

const blank = (): Line => ({ key: crypto.randomUUID(), productId: null, name: "", text: "", category: "Gadgets", qty: 1, cost: 0, price: 0, last: 0, unsure: false });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const toBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read that photo."));
    r.readAsDataURL(b);
  });

/** What stops a line from being saved, in plain words. */
const problem = (l: Line) =>
  !l.name.trim() ? "Enter the product name" : l.qty < 1 ? "Enter how many arrived" : l.price > 0 && l.last > l.price ? "Last price is above the selling price" : "";

const Num = ({ label, value, onChange, money = true, warn }: { label: string; value: number; onChange: (n: number) => void; money?: boolean; warn?: boolean }) => (
  <label className="min-w-0 text-[11px] font-semibold text-ink/70">
    {label}
    <input
      inputMode="numeric"
      autoComplete="off"
      placeholder={money ? "₦0" : "0"}
      value={value ? value.toLocaleString("en-NG") : ""}
      onChange={(e) => onChange(Math.min(money ? 1_000_000_000 : 100_000, parse(e.target.value)))}
      {...selectAllOnFocus}
      className={cn(field, "mt-1 px-2 py-2 text-right font-bold tabular-nums", warn && "border-amber-400 bg-amber-50")}
    />
  </label>
);

/**
 * Snap a supplier receipt → products are read and matched → quick review → one tap adds everything to stock.
 * The same review screen works by typing, for when there is no receipt or it can't be read.
 */
const ReceiptIntake = ({ storeId, storeName, startOpen, onDone }: { storeId: string; storeName: string; startOpen?: boolean; onDone: () => void }) => {
  const [open, setOpen] = useState(!!startOpen);
  const [step, setStep] = useState<"start" | "reading" | "review">("start");
  const [known, setKnown] = useState<Known[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [supplier, setSupplier] = useState("");
  const [receiptNo, setReceiptNo] = useState("");
  const [printed, setPrinted] = useState(0);
  const [seenBefore, setSeenBefore] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [focus, setFocus] = useState("");
  // One id per receipt: saving twice (double tap, retry after bad network) adds the stock once.
  const receiptId = useRef(crypto.randomUUID());
  const byId = useMemo(() => new Map(known.map((k) => [k.id, k])), [known]);

  const loadKnown = async () => {
    const [p, inv, c] = await Promise.all([
      supabase!.from("products").select("id,name,base_price,last_price").eq("active", true).or(`store_id.is.null,store_id.eq.${storeId}`).order("name"),
      supabase!.from("inventory").select("product_id,qty,price").eq("store_id", storeId),
      supabase!.from("product_costs").select("product_id,cost_price"),
    ]);
    const failed = p.error ?? inv.error ?? c.error;
    if (failed) throw new Error(errMsg(failed));
    const stock = new Map((inv.data ?? []).map((i) => [i.product_id as string, i]));
    const costs = new Map((c.data ?? []).map((x) => [x.product_id as string, Number(x.cost_price)]));
    const list = (p.data ?? []).map((x) => {
      const i = stock.get(x.id);
      return { id: x.id, name: x.name, price: Number(i?.price ?? x.base_price), last: Number(x.last_price ?? 0), cost: costs.get(x.id) ?? 0, qty: i?.qty ?? 0 } as Known;
    });
    setKnown(list);
    return list;
  };

  const reset = () => {
    receiptId.current = crypto.randomUUID();
    setStep("start"); setLines([]); setSupplier(""); setReceiptNo(""); setPrinted(0); setError("");
  };

  // Same supplier receipt number already added here? Say so before the stock goes in twice.
  useEffect(() => {
    setSeenBefore("");
    const no = receiptNo.trim();
    if (step !== "review" || !no) return;
    let live = true;
    const t = setTimeout(async () => {
      const { data } = await supabase!.from("stock_receipts").select("supplier,created_at").eq("store_id", storeId).eq("receipt_no", no).order("created_at", { ascending: false }).limit(1);
      if (live && data?.[0]) setSeenBefore(`Receipt ${no}${data[0].supplier ? ` from ${data[0].supplier}` : ""} was already added on ${new Date(data[0].created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}.`);
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [receiptNo, step, storeId]);

  const read = async (files: File[]) => {
    if (!files.length) return;
    if (files.length > MAX_PHOTOS) return setError(`Choose up to ${MAX_PHOTOS} photos of one receipt.`);
    setError("");
    setStep("reading");
    try {
      const [photos, list] = await Promise.all([Promise.all(files.map(async (f) => toBase64(await compressImage(f, 2000, 0.82)))), loadKnown()]);
      const { data, error: e } = await supabase!.functions.invoke<ReadResult>("read-receipt", { body: { store_id: storeId, photos } });
      if (e || !data) {
        const detail = await (e as { context?: Response } | null)?.context?.json?.().catch(() => null);
        throw new Error(detail?.error ?? (/failed to (fetch|send)/i.test(e?.message ?? "") ? "Couldn't reach the receipt reader. Check your internet and try again." : "Couldn't read that receipt. Try again."));
      }
      const map = new Map(list.map((k) => [k.id, k]));
      setLines(data.lines.map((l) => {
        const k = l.product_id ? map.get(l.product_id) : undefined;
        return { key: crypto.randomUUID(), productId: k?.id ?? null, name: k?.name ?? l.name, text: l.text, category: l.category, qty: l.qty, cost: l.cost, price: k?.price ?? 0, last: k?.last ?? 0, unsure: l.unsure };
      }));
      setSupplier(data.supplier); setReceiptNo(data.receipt_no); setPrinted(data.total);
      setStep("review");
    } catch (err) {
      setError((err as Error).message);
      setStep("start");
    }
  };

  const typeIn = async () => {
    setError("");
    try {
      await loadKnown();
      setLines([blank()]);
      setStep("review");
    } catch (err) { setError((err as Error).message); }
  };

  const edit = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pick = (l: Line, k: Known) => { edit(l.key, { productId: k.id, name: k.name, price: k.price, last: k.last, cost: l.cost || k.cost, unsure: false }); setFocus(""); };
  const suggestions = (l: Line) => {
    const words = norm(l.name).split(" ").filter(Boolean);
    return words.length ? known.filter((k) => { const n = norm(k.name); return words.every((w) => n.includes(w)); }).slice(0, 5) : [];
  };

  const totalQty = lines.reduce((t, l) => t + l.qty, 0);
  const totalCost = lines.reduce((t, l) => t + l.qty * l.cost, 0);
  const blocked = !lines.length || lines.some(problem);
  const check = lines.filter((l) => l.unsure).length;

  const save = async () => {
    if (blocked || saving) return;
    setSaving(true);
    setError("");
    try {
      await rpc("receive_stock", {
        p: {
          id: receiptId.current, store_id: storeId, supplier, receipt_no: receiptNo,
          lines: lines.map((l) => ({ product_id: l.productId, name: l.name.trim(), category: l.category, qty: l.qty, cost_price: l.cost || null, price: l.price || null, last_price: l.last })),
        },
      });
      toast.success(`Added ${totalQty.toLocaleString("en-NG")} item${totalQty === 1 ? "" : "s"} to ${storeName}`);
      setOpen(false);
      reset();
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const photoInput = (camera: boolean) => (
    <input
      type="file" accept="image/*" className="sr-only" multiple={!camera} {...(camera ? { capture: "environment" as const } : {})}
      onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void read(f); }}
    />
  );

  return (
    <>
      <button onClick={() => setOpen(true)} className={cn(btn.primary, "h-11 flex-1 whitespace-nowrap sm:flex-none")}><Camera className="h-4 w-4" />{lines.length ? "Continue receipt" : "Snap receipt"}</button>
      <Dialog open={open} onOpenChange={(o) => !saving && setOpen(o)}>
        <DialogContent className="flex max-h-[96dvh] w-full max-w-2xl flex-col gap-0 overflow-hidden p-0">
          <div className="border-b border-line px-4 py-4 pr-12 sm:px-6">
            <DialogTitle className="font-display text-xl font-extrabold">{step === "review" ? "Check and add" : "Stock arrived"}</DialogTitle>
            <DialogDescription className="mt-1">{step === "review" ? `Going into ${storeName}. Nothing is added until you tap the red button.` : `Snap the supplier's receipt and the products fill themselves in for ${storeName}.`}</DialogDescription>
          </div>

          {step === "start" && (
            <div className="space-y-3 p-4 sm:p-6">
              {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
              <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl bg-primary px-6 py-10 text-white transition focus-within:ring-4 focus-within:ring-primary/30 hover:brightness-110">
                <Camera className="h-10 w-10" />
                <span className="text-lg font-bold">Take a photo</span>
                <span className="text-sm text-white/90">Get the whole receipt in, flat and in good light</span>
                {photoInput(true)}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className={cn(btn.secondary, "cursor-pointer py-3 focus-within:ring-4 focus-within:ring-ink/10")}><ImageIcon className="h-4 w-4" />From gallery{photoInput(false)}</label>
                <button onClick={() => void typeIn()} className={cn(btn.secondary, "py-3")}><Plus className="h-4 w-4" />Type it in</button>
              </div>
              <p className="text-center text-xs text-ink/70">Long receipt? Choose up to {MAX_PHOTOS} photos from the gallery.</p>
            </div>
          )}

          {step === "reading" && (
            <div role="status" className="flex flex-col items-center gap-4 px-6 py-16 text-center">
              <span className="h-10 w-10 animate-spin rounded-full border-4 border-stone-200 border-t-primary" />
              <div><p className="font-bold">Reading the receipt…</p><p className="mt-1 text-sm text-ink/70">Keep this page open. Long receipts take longer.</p></div>
            </div>
          )}

          {step === "review" && (
            <>
              <div className="flex-1 space-y-3 overflow-y-auto bg-stone-50 p-3 sm:p-5">
                {seenBefore && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{seenBefore} Adding it again will double the stock.</p>}
                {check > 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">Check the {check === 1 ? "line" : `${check} lines`} marked “Check this” against the paper.</p>}
                <div className="grid grid-cols-2 gap-2">
                  <input aria-label="Supplier" placeholder="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} className={field} />
                  <input aria-label="Receipt number" placeholder="Receipt no." value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} className={field} />
                </div>
                {lines.map((l) => {
                  const k = l.productId ? byId.get(l.productId) : undefined;
                  const issue = problem(l);
                  const options = focus === l.key && !k ? suggestions(l) : [];
                  return (
                    <div key={l.key} className={cn("rounded-2xl border bg-white p-3", l.unsure ? "border-amber-400" : "border-line")}>
                      <div className="flex items-start gap-2">
                        <div className="relative min-w-0 flex-1">
                          {k ? <p className="py-1.5 font-bold leading-snug">{k.name}</p> : (
                            <input
                              aria-label="Product name" placeholder="Product name" value={l.name}
                              onFocus={() => setFocus(l.key)} onBlur={() => setTimeout(() => setFocus((f) => (f === l.key ? "" : f)), 150)}
                              onChange={(e) => edit(l.key, { name: e.target.value })} className={cn(field, "font-bold")}
                            />
                          )}
                          {options.length > 0 && (
                            <ul className="mt-1 overflow-hidden rounded-xl border border-line bg-white text-sm shadow-lg">
                              {options.map((o) => (
                                <li key={o.id}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(l, o)} className="flex w-full justify-between gap-3 px-3 py-2.5 text-left hover:bg-stone-50"><span className="font-semibold">{o.name}</span><span className="shrink-0 text-ink/70">{o.qty} in stock</span></button></li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <button aria-label={`Remove ${l.name || "line"}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded-lg p-2.5 text-ink/60 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        {l.unsure && <button onClick={() => edit(l.key, { unsure: false })} className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 font-bold text-amber-900"><Check className="h-3 w-3" />Check this, tap when OK</button>}
                        {k ? (
                          <><Pill tone="good">Stock {k.qty} → {k.qty + l.qty}</Pill><button onClick={() => edit(l.key, { productId: null, name: l.text || l.name, price: 0, last: 0 })} className="py-1 font-semibold text-ink/70 underline">Not this product</button></>
                        ) : (
                          <><Pill tone="info">New product</Pill>
                            <select aria-label="Category" value={l.category} onChange={(e) => edit(l.key, { category: e.target.value })} className="rounded-lg border border-line bg-white px-2 py-1 font-semibold">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></>
                        )}
                      </div>
                      {l.text && norm(l.text) !== norm(l.name) && <p className="mt-1.5 text-xs text-ink/70">On the receipt: {l.text}</p>}
                      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-[0.7fr_1fr_1fr_1fr]">
                        <Num label="Qty" money={false} value={l.qty} onChange={(qty) => edit(l.key, { qty })} />
                        <Num label="Cost each" value={l.cost} onChange={(cost) => edit(l.key, { cost })} />
                        <Num label="Selling" value={l.price} warn={!l.price || l.price < l.cost} onChange={(price) => edit(l.key, { price })} />
                        <Num label="Last price" value={l.last} onChange={(last) => edit(l.key, { last })} />
                      </div>
                      {issue ? <p className="mt-2 text-xs font-semibold text-red-700">{issue}</p>
                        : !l.price ? <p className="mt-2 text-xs font-medium text-amber-800">No selling price. The cashier will type it when selling.</p>
                        : l.price < l.cost ? <p className="mt-2 text-xs font-medium text-amber-800">Selling below cost.</p>
                        : k && k.cost > 0 && l.cost > 0 && k.cost !== l.cost ? <p className="mt-2 text-xs text-ink/70">Cost was {formatPrice(k.cost)} last time.</p> : null}
                    </div>
                  );
                })}
                <div className="flex flex-wrap justify-between gap-2">
                  <button onClick={() => setLines((ls) => [...ls, blank()])} className={btn.secondary}><Plus className="h-4 w-4" />Add a line</button>
                  <button onClick={reset} className={btn.ghost}>Start again</button>
                </div>
              </div>
              <div className="space-y-2 border-t border-line bg-white p-3 sm:px-5">
                {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
                <div className="flex justify-between text-sm"><span className="text-ink/70">Total cost</span><span className="font-bold tabular-nums">{formatPrice(totalCost)}</span></div>
                {printed > 0 && Math.abs(printed - totalCost) >= 1 && <p className="text-xs font-medium text-amber-800">The receipt says {formatPrice(printed)}. Check quantities and costs.</p>}
                <button onClick={() => void save()} disabled={blocked || saving} className="w-full rounded-xl bg-primary py-3.5 font-bold text-white disabled:opacity-50">{saving ? "Adding…" : `Add ${totalQty.toLocaleString("en-NG")} item${totalQty === 1 ? "" : "s"} to stock`}</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ReceiptIntake;
