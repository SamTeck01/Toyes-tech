import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { fetchCosts, fetchStock } from "@/hq/data";
import { compressImage } from "@/hq/upload";
import { supabase } from "@/lib/supabase";
import { Camera, Edit3, Image, RotateCcw } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { GROUPS, groupOf } from "@/lib/groups";
import { Top, Box, Pick, Field, Money, Note, KV, Blocks, Empty, dayMonth, lenCls, plural } from "@/components/hq/ui";

const MAX_PHOTOS = 4;
const DRAFT = "toyes-hq-arrived";

interface Known { id: string; name: string; price: number; last: number; cost: number; qty: number }
interface Line { key: string; productId: string | null; name: string; text: string; category: string; qty: number; cost: number; price: number; last: number; unsure: boolean }
interface ReadResult { supplier: string; receipt_no: string; total: number; lines: { text: string; name: string; qty: number; cost: number; category: string; product_id: string | null; unsure: boolean }[] }
interface Draft { id: string; storeId: string; lines: Line[]; supplier: string; receiptNo: string; printed: number }

const blank = (): Line => ({ key: crypto.randomUUID(), productId: null, name: "", text: "", category: "Gadgets", qty: 0, cost: 0, price: 0, last: 0, unsure: false });
const fresh = (storeId: string): Draft => ({ id: crypto.randomUUID(), storeId, lines: [], supplier: "", receiptNo: "", printed: 0 });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Boxes that must be filled before anything is added. */
const missing = (l: Line) => [!l.name.trim(), !l.qty, !l.price, !l.last].filter(Boolean).length;
const tooHigh = (l: Line) => l.price > 0 && l.last > l.price;

const readDraft = (): Draft | null => { try { return JSON.parse(sessionStorage.getItem(DRAFT) ?? "null"); } catch { return null; } };
const keepDraft = (d: Draft) => { try { if (d.lines.length) sessionStorage.setItem(DRAFT, JSON.stringify(d)); else sessionStorage.removeItem(DRAFT); } catch { /* the page still works without it */ } };

const toBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read that photo."));
    r.readAsDataURL(b);
  });

/** Snap a supplier receipt (or type it in), check each item against the paper, then one tap adds it all to stock. */
const StockArrived = () => {
  const { me, stores, isOwner, storeId: homeStore } = useHQ();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mine = isOwner ? stores : stores.filter((s) => s.id === me?.store_id);
  // The draft carries one id per receipt: saving twice (double tap, bad network) adds the stock once.
  const [d, setD] = useState<Draft>(() => readDraft() ?? fresh(""));
  const [known, setKnown] = useState<Known[] | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [seen, setSeen] = useState("");
  const [saving, setSaving] = useState(false);
  const [focus, setFocus] = useState("");
  const page = useRef<HTMLDivElement>(null);
  const review = d.lines.length > 0;
  const chosen = mine.find((s) => s.id === params.get("store")) ?? mine.find((s) => s.id === homeStore) ?? mine[0];
  const store = (review && mine.find((s) => s.id === d.storeId)) || chosen;
  const byId = useMemo(() => new Map((known ?? []).map((k) => [k.id, k])), [known]);

  useEffect(() => keepDraft(d), [d]);
  // A draft for a store this person can't use (someone else signed in on this device) is dropped.
  useEffect(() => { if (review && mine.length && !mine.some((s) => s.id === d.storeId)) setD(fresh("")); }, [mine, review, d.storeId]);

  const loadKnown = async (id: string) => {
    const [s, c] = await Promise.all([fetchStock([id]), fetchCosts()]);
    const list = s.map((r) => ({ id: r.id, name: r.name, price: r.price, last: r.last_price, cost: c.get(r.id) ?? 0, qty: r.qty }));
    setKnown(list);
    return list;
  };
  // Coming back to an unfinished receipt: bring the product list back for matching.
  useEffect(() => { if (review && known === null && store) loadKnown(store.id).catch((e) => setError((e as Error).message)); }, [store?.id, review]); // eslint-disable-line react-hooks/exhaustive-deps

  // Same supplier receipt number already added here? Say so before the stock goes in twice.
  useEffect(() => {
    setSeen("");
    const no = d.receiptNo.trim();
    if (!review || !no || !store) return;
    let live = true;
    const t = setTimeout(async () => {
      const { data } = await supabase!.from("stock_receipts").select("supplier,created_at").eq("store_id", store.id).eq("receipt_no", no).order("created_at", { ascending: false }).limit(1);
      if (live && data?.[0]) setSeen(`Receipt ${no}${data[0].supplier ? ` from ${data[0].supplier}` : ""} was already added on ${dayMonth(data[0].created_at)}. Adding it again doubles the stock.`);
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [d.receiptNo, review, store]);

  const read = async (files: File[]) => {
    if (!files.length || !store) return;
    if (files.length > MAX_PHOTOS) return setError(`Choose up to ${MAX_PHOTOS} photos of one receipt.`);
    setError(""); setReading(true);
    try {
      const [photos, list] = await Promise.all([Promise.all(files.map(async (f) => toBase64(await compressImage(f, 2000, 0.82)))), loadKnown(store.id)]);
      const { data, error: e } = await supabase!.functions.invoke<ReadResult>("read-receipt", { body: { store_id: store.id, photos } });
      if (e || !data) {
        const detail = await (e as { context?: Response } | null)?.context?.json?.().catch(() => null);
        throw new Error(detail?.error ?? (/failed to (fetch|send)/i.test(e?.message ?? "") ? "Couldn't reach the receipt reader. Check your internet and try again." : "Couldn't read that receipt. Try again."));
      }
      const map = new Map(list.map((k) => [k.id, k]));
      if (!data.lines.length) throw new Error("No products found on that photo. Try again closer, or type it in.");
      setD({
        ...fresh(store.id), supplier: data.supplier, receiptNo: data.receipt_no, printed: data.total,
        lines: data.lines.map((l) => {
          const k = l.product_id ? map.get(l.product_id) : undefined;
          return { key: crypto.randomUUID(), productId: k?.id ?? null, name: k?.name ?? l.name, text: l.text, category: l.category, qty: l.qty, cost: l.cost, price: k?.price ?? 0, last: k?.last ?? 0, unsure: l.unsure };
        }),
      });
    } catch (err) { setError((err as Error).message); } finally { setReading(false); }
  };
  const typeIn = async () => {
    if (!store) return;
    setError("");
    try { await loadKnown(store.id); setD({ ...fresh(store.id), lines: [blank()] }); } catch (err) { setError((err as Error).message); }
  };

  const edit = (key: string, patch: Partial<Line>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const pick = (l: Line, k: Known) => { edit(l.key, { productId: k.id, name: k.name, price: k.price, last: k.last, cost: l.cost || k.cost, unsure: false }); setFocus(""); };
  const suggestions = (l: Line) => {
    const words = norm(l.name).split(" ").filter(Boolean);
    return words.length ? (known ?? []).filter((k) => { const n = norm(k.name); return words.every((w) => n.includes(w)); }).slice(0, 5) : [];
  };
  const startAgain = () => { setD(fresh("")); setError(""); };

  const items = d.lines.reduce((t, l) => t + l.qty, 0);
  const cost = d.lines.reduce((t, l) => t + l.qty * l.cost, 0);
  const gaps = d.lines.reduce((t, l) => t + missing(l), 0);
  const wrong = d.lines.filter(tooHigh).length;
  const diff = cost - d.printed;

  const save = async () => {
    if (saving || !store) return;
    if (gaps || wrong) {
      const box = page.current?.querySelector<HTMLInputElement>(wrong && !gaps ? "input.q-f.x" : "input.q-f.m");
      box?.focus(); box?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setSaving(true); setError("");
    try {
      await rpc("receive_stock", {
        p: {
          id: d.id, store_id: store.id, supplier: d.supplier, receipt_no: d.receiptNo,
          lines: d.lines.map((l) => ({ product_id: l.productId, name: l.name.trim(), category: groupOf(l), qty: l.qty, cost_price: l.cost || null, price: l.price || null, last_price: l.last })),
        },
      });
      toast.success(`Added ${plural(items, "item")} to ${store.name}.`);
      const added = d.lines.map((l) => l.productId ?? l.name.trim().toLowerCase());
      setD(fresh(""));
      try { sessionStorage.removeItem(DRAFT); } catch { /* nothing to clear */ }
      navigate(`/admin/inventory?store=${store.id}`, { state: { added } });
    } catch (err) { setError((err as Error).message); } finally { setSaving(false); }
  };

  const photoInput = (camera: boolean) => (
    <input type="file" accept="image/*" className="sr-only" multiple={!camera} {...(camera ? { capture: "environment" as const } : {})}
      onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void read(f); }} />
  );
  const focusRing = "cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#E11414]";

  const note = (l: Line, k?: Known) => {
    if (tooHigh(l)) return <Note>The last price is higher than the selling price.</Note>;
    if (l.unsure) return <Note>This one was hard to read. Check it against the paper. <button type="button" className="font-medium underline" onClick={() => edit(l.key, { unsure: false })}>It's right</button></Note>;
    if (k && k.cost > 0 && l.cost > 0 && (l.cost < k.cost * 0.6 || l.cost > k.cost * 1.6)) return <Note>Cost was {formatPrice(k.cost)} last time. Is {formatPrice(l.cost)} right?</Note>;
    const need = [!l.name.trim() && "a name", !l.qty && "how many came", !l.price && "a selling price", !l.last && "a last price"].filter(Boolean) as string[];
    if (need.length) return <Note>It needs {need.length > 1 ? `${need.slice(0, -1).join(", ")} and ${need[need.length - 1]}` : need[0]}.</Note>;
    if (l.cost > l.last) return <Note>The last price is below cost, so a sale at that price loses money.</Note>;
    if (!l.cost) return <Note>No cost price, so this item won't count in your profit.</Note>;
    return <Note good>Ready to add.{k && k.cost > 0 && k.cost !== l.cost ? ` Cost was ${formatPrice(k.cost)} last time.` : ""}</Note>;
  };

  return (
    <div ref={page}>
      <Helmet><title>Stock arrived | Toyes Tech HQ</title></Helmet>
      <Top title="Stock arrived" sub={store && `Going into ${store.name}`} back={`/admin/inventory${store ? `?store=${store.id}` : ""}`}>
        {!review && mine.length > 1 && store && <Pick bare label="Store" value={store.id} onChange={(v) => setParams({ store: v }, { replace: true })} options={mine.map((s) => ({ value: s.id, label: s.name }))} />}
        {review && <button className="q-btn" onClick={startAgain}><RotateCcw />Start again</button>}
      </Top>
      {!store ? <div className="q-g"><Box><Empty title="Add a store first." /></Box></div> : !review ? (
        <div className="q-g">
          <Box s={16} m={24}>
            {reading ? <div role="status"><h2>Reading the receipt</h2><p className="q-k">Keep this page open. Long receipts take longer.</p><Blocks rows={4} /></div> : (
              <>
                <h2>Snap the supplier's receipt</h2>
                <p className="q-k">The products and costs fill themselves in. You check them before anything is added.</p>
                {error && <Note><span role="alert">{error}</span></Note>}
                <div className="mt-6 flex flex-wrap gap-2">
                  <label className={`q-btn go min-h-[48px] max-[899px]:w-full ${focusRing}`}><Camera />Take a photo{photoInput(true)}</label>
                  <label className={`q-btn q min-h-[48px] max-[899px]:flex-1 ${focusRing}`}><Image />Choose photos{photoInput(false)}</label>
                  <button onClick={() => void typeIn()} className="q-btn q min-h-[48px] max-[899px]:flex-1"><Edit3 />Type it in</button>
                </div>
              </>
            )}
          </Box>
          <Box s={8} m={24}><h2>For a clear read</h2><p className="q-k mt-1">Lay the receipt flat, in good light, with every line in the picture.</p><p className="q-k mt-3">Long receipt? Choose up to {MAX_PHOTOS} photos of it.</p></Box>
        </div>
      ) : (
        <div className="q-g">
          <div className="q-col" style={{ "--s": 16, "--m": 24 } as React.CSSProperties}>
            <p className="q-k px-2">Check each item against the paper receipt.</p>
            {d.lines.map((l) => {
              const k = l.productId ? byId.get(l.productId) : undefined;
              const options = focus === l.key && !l.productId ? suggestions(l) : [];
              return (
                <Box key={l.key}>
                  <div className="q-wk"><h2 className="min-w-0 break-words">{l.name || "New item"}</h2><span className="q-k whitespace-nowrap">{l.productId ? (k ? `${k.qty} in stock now` : "") : "New product"}</span></div>
                  {l.text && <p className="q-k break-words">Paper says: {l.text}</p>}
                  {!l.productId && (
                    <div className="mt-4 grid gap-3 min-[600px]:grid-cols-[1fr_220px]">
                      <div className="relative">
                        <Field label="Product name" value={l.name} state={!l.name.trim() && "missing"} autoComplete="off" onFocus={() => setFocus(l.key)} onBlur={() => setTimeout(() => setFocus((f) => (f === l.key ? "" : f)), 150)} onChange={(e) => edit(l.key, { name: e.target.value })} />
                        {options.length > 0 && (
                          <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl bg-white shadow-[0_8px_30px_rgba(17,17,20,.16)]">
                            <li className="q-k px-3.5 pt-2.5 text-sm">You already sell these</li>
                            {options.map((o) => <li key={o.id}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(l, o)} className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3.5 text-left hover:bg-[#F5F4F1]"><span>{o.name}</span><span className="q-k shrink-0">{o.qty} left</span></button></li>)}
                          </ul>
                        )}
                      </div>
                      <div><p className="q-label">Category</p><Pick label="Category" value={groupOf(l)} onChange={(category) => edit(l.key, { category })} options={GROUPS.map((c) => ({ value: c, label: c }))} /></div>
                    </div>
                  )}
                  <div className="q-fs">
                    <Money label="How many" placeholder="Type it" max={100_000} value={l.qty} state={!l.qty && "missing"} onChange={(qty) => edit(l.key, { qty })} />
                    <Money label="Cost each, ₦" placeholder="Type it" value={l.cost} onChange={(c) => edit(l.key, { cost: c })} />
                    <Money label="Selling price, ₦" placeholder="Type it" value={l.price} state={!l.price && "missing"} onChange={(price) => edit(l.key, { price })} />
                    <Money label="Last price, ₦" placeholder="Type it" value={l.last} state={!l.last ? "missing" : tooHigh(l) && "wrong"} onChange={(last) => edit(l.key, { last })} />
                  </div>
                  {note(l, k)}
                  <div className="-mb-3 mt-1 flex justify-end gap-5">
                    {l.productId && <button className="q-lk" onClick={() => edit(l.key, { productId: null, name: l.text || l.name, price: 0, last: 0 })}>Not this product</button>}
                    <button className="q-lk" aria-label={`Remove ${l.name || "item"}`} onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}>Remove</button>
                  </div>
                </Box>
              );
            })}
            <button className="q-btn w" onClick={() => setD((x) => ({ ...x, lines: [...x.lines, blank()] }))}>Add another item</button>
          </div>
          <Box s={8} m={24} className="q-stick">
            <p className="q-k">Total cost</p>
            <p className={`q-mid ${lenCls(cost)}`}>{formatPrice(cost)}</p>
            <div className="grid grid-cols-2 gap-3 pb-3 pt-2">
              <Field label="Supplier" value={d.supplier} onChange={(e) => setD({ ...d, supplier: e.target.value })} />
              <Field label="Receipt number" value={d.receiptNo} onChange={(e) => setD({ ...d, receiptNo: e.target.value })} />
            </div>
            {d.printed > 0 && <KV k="Total on the paper">{formatPrice(d.printed)}</KV>}
            {d.printed > 0 && <Note good={Math.abs(diff) < 1}>{Math.abs(diff) < 1 ? "Matches the paper." : `${formatPrice(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than the paper.`}</Note>}
            {seen && <Note><span role="alert">{seen}</span></Note>}
            {error && <Note><span role="alert">{error}</span></Note>}
            <button className={`q-btn go w mt-4 ${gaps || wrong ? "off" : ""}`} onClick={() => void save()} disabled={saving}>{saving ? "Adding" : gaps ? `Fill in ${plural(gaps, "missing box", "missing boxes")}` : wrong ? `Fix ${plural(wrong, "last price")}` : `Add ${plural(items, "item")} to stock`}</button>
          </Box>
        </div>
      )}
    </div>
  );
};

export default StockArrived;
