import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { fetchCosts, fetchStock } from "@/hq/data";
import { readPhotos } from "@/hq/readPhoto";
import { closest, readReceipt, type Paper } from "@/lib/receiptText";
import { supabase } from "@/lib/supabase";
import { Box as BoxIcon, Camera, Edit3, Image, Plus, Receipt, RotateCcw } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { GROUPS, groupOf } from "@/lib/groups";
import { PickProduct } from "@/components/hq/PickProduct";
import { SnapCamera } from "@/components/hq/SnapCamera";
import { Top, Box, Pick, Field, Money, Note, KV, Blocks, Empty, dayMonth, lenCls, plural } from "@/components/hq/ui";

const MAX_PHOTOS = 4;
const DRAFT = "toyes-hq-arrived";

interface Known { id: string; name: string; price: number; last: number; cost: number; qty: number }
interface Line { key: string; productId: string | null; name: string; text: string; category: string; qty: number; cost: number; price: number; last: number; unsure: boolean; guess?: boolean; read?: string; paid?: number }
interface Draft { id: string; storeId: string; lines: Line[]; supplier: string; receiptNo: string; printed: number; totalOk?: number }

const blank = (): Line => ({ key: crypto.randomUUID(), productId: null, name: "", text: "", category: "Gadgets", qty: 0, cost: 0, price: 0, last: 0, unsure: false });
const fresh = (storeId: string): Draft => ({ id: crypto.randomUUID(), storeId, lines: [], supplier: "", receiptNo: "", printed: 0 });
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Boxes that must be filled before anything is added. */
const missing = (l: Line) => [!l.name.trim(), !l.qty, !l.price, !l.last].filter(Boolean).length;
const tooHigh = (l: Line) => l.price > 0 && l.last > l.price;

const readDraft = (): Draft | null => { try { return JSON.parse(sessionStorage.getItem(DRAFT) ?? "null"); } catch { return null; } };
const keepDraft = (d: Draft) => { try { if (d.lines.length) sessionStorage.setItem(DRAFT, JSON.stringify(d)); else sessionStorage.removeItem(DRAFT); } catch { /* the page still works without it */ } };

/** Snap a printed receipt, paste a list or type it in, check it against the paper, then one tap adds it all to stock. */
const StockArrived = () => {
  const { me, stores, isOwner, storeId: homeStore } = useHQ();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const mine = isOwner ? stores : stores.filter((s) => s.id === me?.store_id);
  // The draft carries one id per receipt: saving twice (double tap, bad network) adds the stock once.
  const [d, setD] = useState<Draft>(() => readDraft() ?? fresh(""));
  const [known, setKnown] = useState<Known[] | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const [picking, setPicking] = useState("");
  const [camera, setCamera] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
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

  const fill = (paper: Paper[], list: Known[], photo: boolean) => {
    const got = readReceipt(paper, list, photo);
    if (!store || !got.lines.length) throw new Error(photo ? "Couldn't find any products on that photo. Try again closer and flatter, or type it in." : "Couldn't find any products in that list. Put one product on each line.");
    const map = new Map(list.map((k) => [k.id, k]));
    setD({
      ...fresh(store.id), supplier: got.supplier, receiptNo: got.receiptNo, printed: got.total,
      lines: got.lines.map((l) => {
        const k = l.productId ? map.get(l.productId) : undefined;
        return { ...blank(), productId: k?.id ?? null, name: l.name, text: l.text, category: "", qty: l.qty, cost: l.cost, price: k?.price ?? 0, last: k?.last ?? 0, unsure: l.unsure, guess: l.guess, read: l.read, paid: l.cost };
      }),
    });
    setPasting(false); setPasted("");
  };
  const snap = async (files: File[]) => {
    if (!files.length || !store) return;
    if (files.length > MAX_PHOTOS) return setError(`Choose up to ${MAX_PHOTOS} photos of one receipt.`);
    setError(""); setReading(0);
    try {
      const [paper, list] = await Promise.all([readPhotos(files, setReading), loadKnown(store.id)]);
      fill(paper, list, true);
    } catch (err) { setError((err as Error).message); } finally { setReading(null); }
  };
  const paste = async () => {
    if (!store || !pasted.trim()) return;
    setError("");
    try { fill(pasted.split(/\r?\n/).map((text) => ({ text, sure: true })), await loadKnown(store.id), false); } catch (err) { setError((err as Error).message); }
  };
  const typeIn = async () => {
    if (!store) return;
    setError("");
    try { await loadKnown(store.id); setD({ ...fresh(store.id), lines: [blank()] }); } catch (err) { setError((err as Error).message); }
  };

  const edit = (key: string, patch: Partial<Line>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  /** The cost to keep when the product changes: not one that was only filled in from the last product picked. */
  const ownCost = (l: Line) => { const was = l.productId ? byId.get(l.productId) : undefined; return was && l.cost === was.cost && l.cost !== l.paid ? 0 : l.cost; };
  const pick = (l: Line, k: Known) => {
    if (k.id === l.productId) edit(l.key, { guess: false });
    else edit(l.key, { productId: k.id, name: k.name, read: l.read ?? l.name, price: k.price, last: k.last, cost: ownCost(l) || k.cost, guess: false });
    setFocus(""); setPicking("");
  };
  const makeNew = (l: Line) => { if (l.productId) edit(l.key, { productId: null, name: l.read || l.name, price: 0, last: 0, cost: ownCost(l), guess: false }); setPicking(""); };
  const suggestions = (l: Line) => {
    const words = norm(l.name).split(" ").filter(Boolean);
    return words.length ? (known ?? []).filter((k) => { const n = norm(k.name); return words.every((w) => n.includes(w)); }).slice(0, 5) : [];
  };
  const startAgain = () => { setD(fresh("")); setError(""); };

  const changing = d.lines.find((l) => l.key === picking);
  const items = d.lines.reduce((t, l) => t + l.qty, 0);
  const cost = d.lines.reduce((t, l) => t + l.qty * l.cost, 0);
  const gaps = d.lines.reduce((t, l) => t + missing(l), 0);
  const wrong = d.lines.filter(tooHigh).length;
  const doubts = d.lines.filter((l) => l.unsure || l.guess).length;
  // Off from the paper's total: a line may be missing. Saying it's right holds until the sum changes again.
  const totalOff = d.printed > 0 && Math.abs(cost - d.printed) >= 1 && d.totalOk !== cost;
  const diff = cost - d.printed;

  const save = async () => {
    if (saving || !store) return;
    if (gaps || wrong) {
      const box = page.current?.querySelector<HTMLInputElement>(wrong && !gaps ? "input.q-f.x" : "input.q-f.m");
      box?.focus(); box?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (doubts || totalOff) {
      const b = page.current?.querySelector<HTMLButtonElement>("[data-doubt]");
      b?.focus(); b?.scrollIntoView({ block: "center", behavior: "smooth" });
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

  const tap = "min-h-[48px] cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#E11414]";

  const note = (l: Line, k?: Known) => {
    if (tooHigh(l)) return <Note>The last price is higher than the selling price.</Note>;
    if (l.guess) return <Note>Is {l.name} the right product?<span className="mt-2 flex gap-2"><button type="button" data-doubt className="q-btn" onClick={() => edit(l.key, { guess: false })}>Yes</button><button type="button" className="q-btn" onClick={() => setPicking(l.key)}>No, change it</button></span></Note>;
    if (l.unsure) return <Note>Check how many and the cost against the paper. <button type="button" data-doubt className="font-medium underline" onClick={() => edit(l.key, { unsure: false })}>It's right</button></Note>;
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
            {reading !== null ? (
              <div role="status"><h2>Reading the receipt</h2><p className="q-k">{reading > 0 ? `${Math.round(reading * 100)}% done.` : "Getting ready. The first time takes longer."} Keep this page open.</p><Blocks rows={4} /></div>
            ) : pasting ? (
              <>
                <label className="block"><h2>Paste the list</h2><span className="q-k">One product on each line, with how many and the cost of one. Like: 10 type c cord 800</span>
                  <textarea autoFocus value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} className="q-f mt-3 !h-auto w-full py-3" /></label>
                {error && <Note><span role="alert">{error}</span></Note>}
                <div className="mt-4 flex gap-2"><button className="q-btn q min-h-[48px]" onClick={() => { setPasting(false); setError(""); }}>Back</button><button className="q-btn go min-h-[48px] flex-1" onClick={() => void paste()} disabled={!pasted.trim()}>Read the list</button></div>
              </>
            ) : (
              <>
                <h2>Snap the supplier's receipt</h2>
                <p className="q-k">It fills in the products, how many and the cost. You check them before anything is added.</p>
                {error && <Note><span role="alert">{error}</span></Note>}
                <div className="mt-5 grid gap-2 min-[600px]:grid-cols-2">
                  <button onClick={() => { setError(""); setCamera(true); }} className={`q-btn go ${tap}`}><Camera />Take a photo</button>
                  <label className={`q-btn q ${tap}`}><Image />Choose photos<input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void snap(f); }} /></label>
                  <button onClick={() => { setError(""); setPasting(true); }} className={`q-btn q ${tap}`}><Receipt />Paste a list</button>
                  <button onClick={() => void typeIn()} className={`q-btn q ${tap}`}><Edit3 />Type it in</button>
                </div>
              </>
            )}
          </Box>
          {reading === null && !pasting && <Box s={8} m={24}><h2>For a clear read</h2><p className="q-k mt-1">Printed receipts only. It can't read handwriting. Lay the paper flat in good light and fill the picture with it.</p><p className="q-k mt-3">Long receipt? Choose up to {MAX_PHOTOS} photos, each showing a different part.</p></Box>}
        </div>
      ) : (
        <div className="q-g">
          <div className="q-col" style={{ "--s": 16, "--m": 24 } as React.CSSProperties}>
            <p className="q-k px-2">Check each item against the paper receipt.</p>
            {d.lines.map((l) => {
              const k = l.productId ? byId.get(l.productId) : undefined;
              const near = !l.productId && l.name ? closest(l.name, known ?? [], 1, 0.6)[0] : undefined;
              const options = focus === l.key && !l.productId ? suggestions(l) : [];
              return (
                <Box key={l.key}>
                  {l.text && <p className="q-k mb-2 break-words">Paper says: {l.text}</p>}
                  <button type="button" className="q-own" onClick={() => setPicking(l.key)}>
                    {l.productId ? <BoxIcon /> : <Plus />}
                    <span className="min-w-0 flex-1"><b>{l.productId ? l.name : "New product"}</b><small>{l.productId ? (k ? `${k.qty} in stock now` : "In your products") : near ? `Or is it ${near.name}?` : "Already sell it? Pick it"}</small></span>
                    <span className="q-own-go">{l.productId ? "Change" : "Pick"}</span>
                  </button>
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
                    <Money label="How many" placeholder="Type it" max={100_000} value={l.qty} state={!l.qty && "missing"} onChange={(qty) => edit(l.key, { qty, unsure: false })} />
                    <Money label="Cost each, ₦" placeholder="Type it" value={l.cost} onChange={(c) => edit(l.key, { cost: c, unsure: false })} />
                    <Money label="Selling price, ₦" placeholder="Type it" value={l.price} state={!l.price && "missing"} onChange={(price) => edit(l.key, { price })} />
                    <Money label="Last price, ₦" placeholder="Type it" value={l.last} state={!l.last ? "missing" : tooHigh(l) && "wrong"} onChange={(last) => edit(l.key, { last })} />
                  </div>
                  {note(l, k)}
                  <div className="-mb-3 mt-1 flex justify-end gap-5">
                    <button className="q-lk" aria-label={`Remove ${l.name || "item"}`} onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}>Remove</button>
                  </div>
                </Box>
              );
            })}
            <button className="q-btn w" onClick={() => setD((x) => ({ ...x, lines: [...x.lines, blank()] }))}><Plus />Add another item</button>
          </div>
          <Box s={8} m={24} className="q-stick">
            <p className="q-k">Total cost</p>
            <p className={`q-mid ${lenCls(cost)}`}>{formatPrice(cost)}</p>
            <div className="grid grid-cols-2 gap-3 pb-3 pt-2">
              <Field label="Supplier" value={d.supplier} onChange={(e) => setD({ ...d, supplier: e.target.value })} />
              <Field label="Receipt number" value={d.receiptNo} onChange={(e) => setD({ ...d, receiptNo: e.target.value })} />
            </div>
            {d.printed > 0 && <KV k="Total on the paper">{formatPrice(d.printed)}</KV>}
            {d.printed > 0 && <Note good={Math.abs(diff) < 1}>{Math.abs(diff) < 1 ? "Matches the paper." : `${formatPrice(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than the paper.${totalOff ? " An item may be missing or wrong. If it's transport or a discount, that's fine." : ""}`}{totalOff && <span className="mt-2 block"><button type="button" data-doubt className="q-btn" onClick={() => setD({ ...d, totalOk: cost })}>It's fine</button></span>}</Note>}
            {seen && <Note><span role="alert">{seen}</span></Note>}
            {error && <Note><span role="alert">{error}</span></Note>}
            <button className={`q-btn go w mt-4 ${gaps || wrong || doubts || totalOff ? "off" : ""}`} onClick={() => void save()} disabled={saving}>{saving ? "Adding" : gaps ? `Fill in ${plural(gaps, "missing box", "missing boxes")}` : wrong ? `Fix ${plural(wrong, "last price")}` : doubts ? `Check ${plural(doubts, "item")} first` : totalOff ? "Check the total first" : `Add ${plural(items, "item")} to stock`}</button>
          </Box>
        </div>
      )}
      {changing && <PickProduct key={changing.key} name={changing.read ?? changing.name} chosen={changing.productId} products={known ?? []} onPick={(k) => pick(changing, k)} onNew={() => makeNew(changing)} onClose={() => setPicking("")} />}
      {camera && <SnapCamera title="Snap the receipt" max={MAX_PHOTOS} done="Read it" onClose={() => setCamera(false)} onDone={(f) => { setCamera(false); void snap(f); }} />}
    </div>
  );
};

export default StockArrived;
