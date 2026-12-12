import { setAppBusy, checkForUpdate } from "@/lib/autoUpdate";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { toast } from "sonner";
import { ArrowLeft, Search, Plus, Minus, Trash2, X, ShoppingCart, Clock, Check, Menu } from "@/components/icons";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { localDb, getMeta, setMeta, type LocalSale, type LocalStaff, type SaleLine, type PaymentMethod } from "@/pos/localdb";
import { recordSale, computeTotals, subscribe, syncNow, retryFailed, type Device, type SyncStatus } from "@/pos/engine";
import { signOutTill, type Me } from "@/pos/session";
import { signInStaff } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import { searchProducts } from "@/lib/search";
import { supabase } from "@/lib/supabase";
import { printReceipt } from "@/lib/printReceipt";
import ClockCheck from "@/components/ClockCheck";
import { formatPrice } from "@/lib/format";
import PosReceipt from "./PosReceipt";
import MoneyInput, { parse as parseMoney, selectAllOnFocus, MAX_PRICE } from "@/components/MoneyInput";
import { LogoMark } from "@/components/Logo";
import { confirmAction } from "@/components/Confirm";
import { Kbd } from "@/components/hq/kit";

/** Small live clock for the till header. */
const Clock24 = () => {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return <>{now.toLocaleString("en-NG", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</>;
};
import type { Product } from "@/data/products";

/** Friendlier names for the old POS's product types. */
const TYPE_NAMES: Record<string, string> = { Airpord: "Earbuds", Padwired: "Gamepads & mice", "Game Pad": "Gamepads & mice", Mouse: "Gamepads & mice", Keybord: "Keyboards", "System Charger": "Laptop chargers & accessories", "Laptop Accessory": "Laptop chargers & accessories", "Laptop Stand": "Laptop chargers & accessories", Glass: "Screen guards", "Screen Guard": "Screen guards", "Memory Card": "Flash & memory cards", Flash: "Flash & memory cards", Phone: "Phones", Laptops: "Laptops", Touch: "Torches", Guard: "Surge guards", Hanger: "Phone holders & stands", "Phone Stand": "Phone holders & stands", Earphone: "Earphones", Headset: "Headsets", Charger: "Chargers", "Car Charger": "Car chargers", Battery: "Batteries", Extension: "Extensions", "Power Bank": "Power banks", Bulb: "Bulbs", Fan: "Fans", Solar: "Solar", Watch: "Watches", Dongle: "Dongles", Mifi: "Mifi", Clipper: "Clippers", Speaker: "Speakers", Pouch: "Pouches", "Screen Lcd": "Screens", "Down Pane": "Other" };
const typeOf = (p: { subcategory: string | null; category: string }) => (p.subcategory ? TYPE_NAMES[p.subcategory] ?? p.subcategory : p.category);
const METHODS: { id: PaymentMethod; label: string }[] = [
  { id: "cash", label: "Cash" },
  { id: "transfer", label: "Transfer" },
  { id: "card", label: "Card" },
];
const toNumber = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;
type Held = { id: string; label: string; lines: SaleLine[]; at: string };

const StatusPill = ({ onReauth }: { onReauth: () => void }) => {
  const [s, setS] = useState<SyncStatus | null>(null);
  useEffect(() => {
    const off = subscribe(setS);
    return () => { off(); };
  }, []);
  if (!s) return null;
  const offline = s.problem === "offline" || !s.online;
  const tone = s.failed ? "bg-red-50 text-red-700 ring-red-200" : s.problem === "auth" || s.pending ? "bg-amber-50 text-amber-800 ring-amber-200" : offline ? "bg-stone-100 text-ink/70 ring-stone-200" : "bg-emerald-50 text-emerald-700 ring-emerald-200";
  const label = s.failed
    ? `${s.failed} sale(s) need attention`
    : s.problem === "auth"
      ? `Tap to sign in and sync · ${s.pending} waiting`
      : offline
        ? `Offline · ${s.pending} waiting · still selling`
        : s.pending
          ? s.syncing ? `Syncing ${s.pending}…` : `${s.pending} waiting to sync`
          : "Online · all synced";
  return (
    <button onClick={() => (s.problem === "auth" ? onReauth() : s.failed ? retryFailed() : (void syncNow(), void checkForUpdate()))} title={s.message} className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition hover:brightness-125 ${tone}`}>
      <span className={`h-2 w-2 rounded-full ${s.failed ? "bg-red-500" : offline ? "bg-stone-400" : s.pending || s.problem === "auth" ? "bg-amber-500" : "bg-emerald-500"} ${s.syncing ? "animate-pulse" : ""}`} />
      <span className="max-w-[220px] truncate">{label}</span>
    </button>
  );
};

const PosSell = ({ device, cashier, me }: { device: Device; cashier: LocalStaff; me: Me }) => {
  const products = useLiveQuery(() => localDb.products.toArray(), [], []);
  const inventory = useLiveQuery(() => localDb.inventory.toArray(), [], []);
  // Sales list on this till: today by default, or any day the cashier picks.
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [histDay, setHistDay] = useState(() => ymd(new Date()));
  const isToday = histDay === ymd(new Date());
  const shiftDay = (n: number) => { const d = new Date(histDay + "T12:00:00"); d.setDate(d.getDate() + n); const v = ymd(d); if (v <= ymd(new Date())) setHistDay(v); };
  const todaysSales = useLiveQuery(() => {
    const start = new Date(histDay + "T00:00:00");
    const end = new Date(start); end.setDate(end.getDate() + 1);
    return localDb.sales.where("created_at").between(start.toISOString(), end.toISOString(), true, false).reverse().toArray();
  }, [histDay], []);
  // Store address and phone for the receipt: cached so receipts print the same offline.
  const storeInfo = useLiveQuery(() => getMeta<{ address: string | null; phone: string | null } | undefined>(`store_info:${device.store_id}`, undefined), [device.store_id]);
  useEffect(() => {
    if (!navigator.onLine || !supabase) return;
    supabase.from("stores").select("address,phone").eq("id", device.store_id).maybeSingle().then(({ data }) => { if (data) void setMeta(`store_info:${device.store_id}`, data); });
  }, [device.store_id]);
  // Owner's limit on how much a cashier can take off a sale (price cuts + discount), cached for offline use.
  const rules = useLiveQuery(() => getMeta<{ max_discount_pct: number }>("pos_rules", { max_discount_pct: 10 }), [], { max_discount_pct: 10 });
  useEffect(() => {
    if (!navigator.onLine || !supabase) return;
    supabase.rpc("pos_rules").then(({ data }) => { if (data) void setMeta("pos_rules", data); });
  }, []);
  const held = useLiveQuery(() => getMeta<Held[]>("held", []), [], []);

  const [query, setQuery] = useState("");
  const [dept, setDept] = useState("All");
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [discountInput, setDiscountInput] = useState("");
  const [discountMode, setDiscountMode] = useState<"amount" | "percent">("amount");
  const [customer, setCustomer] = useState({ name: "", phone: "" });
  const [payOpen, setPayOpen] = useState(false);
  // Updates wait until the till is not in the middle of a sale.
  useEffect(() => { setAppBusy(lines.length > 0 || payOpen); return () => setAppBusy(false); }, [lines.length, payOpen]);
  const [method, setMethod] = useState<PaymentMethod | "split">("cash");
  const [tendered, setTendered] = useState("");
  const [split, setSplit] = useState<{ method: PaymentMethod; amount: string }[]>([{ method: "cash", amount: "" }, { method: "transfer", amount: "" }]);
  const [paying, setPaying] = useState(false);
  const [extrasOpen, setExtrasOpen] = useState(false);
  // The sign-in couldn't renew (no internet earlier, wrong clock…): selling continues; this re-connects it.
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthPw, setReauthPw] = useState("");
  const [reauthErr, setReauthErr] = useState("");
  const [reauthBusy, setReauthBusy] = useState(false);
  const [askPrice, setAskPrice] = useState<{ id: string; name: string; price: string } | null>(null);
  const [completed, setCompleted] = useState<LocalSale | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quick, setQuick] = useState({ name: "", price: "", qty: "1" });
  const [cartSheet, setCartSheet] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [reprint, setReprint] = useState<LocalSale | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const priceOf = (id: string) => stock.get(id)?.price ?? products.find((p) => p.id === id)?.base_price ?? 0;
  const qtyLeft = (id: string) => (stock.get(id)?.qty ?? 0) - lines.filter((l) => l.product_id === id).reduce((s, l) => s + l.quantity, 0);

  const stock = useMemo(() => new Map(inventory.map((i) => [i.product_id, i] as const)), [inventory]);
  // Best sellers first (last 500 sales on this POS): busy counters find popular items without scrolling.
  const soldCount = useLiveQuery(async () => {
    const m = new Map<string, number>();
    for (const sale of await localDb.sales.orderBy("created_at").reverse().limit(500).toArray())
      for (const l of sale.lines) if (l.product_id) m.set(l.product_id, (m.get(l.product_id) ?? 0) + l.quantity);
    return m;
  }, [], new Map<string, number>());
  const visible = useMemo(() => {
    const asProducts = products.map((p) => ({ ...p, price: p.base_price, inStock: true, stock: 0 }) as unknown as Product);
    const base = query.trim() ? searchProducts(asProducts, query).map((p) => products.find((x) => x.id === p.id)!) : products;
    const barcodeHit = products.filter((p) => p.barcode && p.barcode === query.trim());
    const list = [...barcodeHit, ...base.filter((p) => !barcodeHit.includes(p))].filter((p) => dept === "All" || typeOf(p) === dept);
    // Items this store actually has come first; when not searching, keep them in name order.
    const inStock = (id: string) => ((stock.get(id)?.qty ?? 0) > 0 ? 0 : 1);
    const sold = (id: string) => soldCount.get(id) ?? 0;
    return query.trim() ? list : [...list].sort((a, b) => inStock(a.id) - inStock(b.id) || sold(b.id) - sold(a.id) || a.name.localeCompare(b.name));
  }, [products, query, dept, stock, soldCount]);
  // Category chips come from the products themselves, biggest first.
  const depts = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of products) n.set(typeOf(p), (n.get(typeOf(p)) ?? 0) + 1);
    return ["All", ...[...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)];
  }, [products]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F4") { e.preventDefault(); setQuickOpen(true); }
      if (e.key === "F9" && lines.length) { e.preventDefault(); setPayOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lines.length]);

  const add = async (id: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    // Stock counts can be off (e.g. a delivery not yet entered). Warn, but let the sale happen.
    if (qtyLeft(id) <= 0 && !(await confirmAction({ title: `No ${p.name} left?`, body: "The system shows none in stock at this store. Sell it anyway?", confirm: "Sell anyway" }))) return;
    const inSale = lines.find((l) => l.product_id === id);
    if (!inSale && priceOf(id) <= 0) { setAskPrice({ id, name: p.name, price: "" }); return; }
    setLines((prev) => {
      const ex = prev.find((l) => l.product_id === id);
      if (ex) return prev.map((l) => (l === ex ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { product_id: id, name: p.name, unit_price: priceOf(id), quantity: 1 }];
    });
  };

  const removeOne = (id: string) => setLines((prev) => prev.flatMap((l) => (l.product_id !== id ? [l] : l.quantity > 1 ? [{ ...l, quantity: l.quantity - 1 }] : [])));
  const setQty = (i: number, q: number) => setLines((prev) => (q <= 0 ? prev.filter((_, j) => j !== i) : prev.map((l, j) => (j === i ? { ...l, quantity: q } : l))));
  const setPrice = (i: number, price: number) => setLines((prev) => prev.map((l, j) => (j === i ? { ...l, unit_price: price } : l)));

  const onSearchEnter = () => {
    const code = query.trim();
    const exact = products.find((p) => p.barcode === code || p.id.toLowerCase() === code.toLowerCase());
    const target = exact ?? visible[0];
    if (target) {
      add(target.id);
      setQuery("");
    } else if (code) {
      setQuick({ name: code, price: "", qty: "1" });
      setQuickOpen(true);
    }
  };

  // A price lowered at the POS is recorded as a discount: the receipt and HQ show the normal price and the money given off.
  const listOf = (l: SaleLine) => (l.product_id && priceOf(l.product_id) > l.unit_price ? priceOf(l.product_id) : l.unit_price);
  const recordLines = lines.map((l) => ({ ...l, unit_price: listOf(l) }));
  const subtotal = recordLines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const priceCut = lines.reduce((s, l) => s + (listOf(l) - l.unit_price) * l.quantity, 0);
  const raw = toNumber(discountInput);
  const afterCut = subtotal - priceCut;
  const manualDiscount = Math.min(afterCut, discountMode === "percent" ? Math.round((afterCut * Math.min(raw, 100)) / 100) : raw);
  const discount = priceCut + manualDiscount;
  const total = subtotal - discount;
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);
  const payments = method === "split"
    ? split.map((x) => ({ method: x.method, amount: toNumber(x.amount) })).filter((x) => x.amount > 0)
    : [{ method, amount: total }];
  const t = computeTotals(recordLines, discount, payments);
  const isCashier = cashier.role === "cashier";
  const discountCap = Math.round((subtotal * (rules.max_discount_pct ?? 10)) / 100);
  const overCap = isCashier && discount > discountCap;
  const canComplete = !overCap && lines.length > 0 && lines.every((l) => l.unit_price > 0) && t.paid >= t.total && !paying;

  const reset = () => {
    setLines([]);
    setDiscountInput("");
    setCustomer({ name: "", phone: "" });
    setTendered("");
    setSplit([{ method: "cash", amount: "" }, { method: "transfer", amount: "" }]);
    setMethod("cash");
  };

  const preview = {
    id: "preview", receipt_no: "(on payment)", created_at: new Date().toISOString(), store_name: device.store_name, cashier_name: cashier.full_name,
    customer_name: customer.name || null, customer_phone: customer.phone || null, lines: recordLines, subtotal, discount, total, payments, change_given: 0, status: "completed",
  } as unknown as LocalSale;

  const complete = async (print = true) => {
    if (!canComplete) return;
    setPaying(true);
    try {
      const sale = await recordSale({ cashier, lines: recordLines, discount, payments, customer_name: customer.name, customer_phone: customer.phone });
      setPayOpen(false);
      setCartSheet(false);
      reset();
      setExtrasOpen(false);
      toast.success(navigator.onLine ? `Sale saved · ${sale.receipt_no}` : `Sale saved offline · ${sale.receipt_no} · will sync when back online`);
      if (print) {
        setCompleted(sale);
        setTimeout(() => { printReceipt(); setCompleted(null); searchRef.current?.focus(); }, 300);
      } else searchRef.current?.focus();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setPaying(false);
    }
  };

  const holdSale = async () => {
    if (!lines.length) return;
    await setMeta("held", [{ id: crypto.randomUUID(), label: customer.name || `Sale ${held.length + 1}`, lines, at: new Date().toISOString() }, ...held]);
    reset();
    toast.success("Sale put on hold");
  };


  const cart = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line py-3 pl-4 pr-14 lg:pr-4">
        <p className="font-bold">Current sale <span className="text-ink/70">({itemCount})</span></p>
        <div className="flex gap-2">
          <button onClick={() => setHeldOpen(true)} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-bold"><Clock className="h-3.5 w-3.5" /> Held ({held.length})</button>
          {lines.length > 0 && <button onClick={async () => { if (await confirmAction({ title: "Clear this sale?", body: "All items in the current sale will be removed.", confirm: "Clear sale", danger: true })) reset(); }} className="rounded-full px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50">Clear</button>}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-center text-ink/70">
            <ShoppingCart className="h-10 w-10" />
            <p className="text-sm">Tap a product, scan a barcode, or use Quick sale for anything not listed.</p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {lines.map((l, i) => (
              <li key={`${l.product_id ?? "q"}-${i}`} className="py-2.5">
                <div className="flex items-center gap-2">
                  {l.product_id && products.find((p) => p.id === l.product_id)?.image && <img src={products.find((p) => p.id === l.product_id)!.image!} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />}
                  <p className="min-w-0 flex-1 truncate text-[15px] font-bold">{l.name}{!l.product_id && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">QUICK</span>}</p>
                  <span className="shrink-0 text-base font-extrabold tabular-nums">{formatPrice(l.unit_price * l.quantity)}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex items-center rounded-xl border border-line">
                    <button aria-label="Decrease" onClick={() => setQty(i, l.quantity - 1)} className="flex h-10 w-11 items-center justify-center"><Minus className="h-5 w-5" /></button>
                    <span className="w-7 text-center text-base font-extrabold">{l.quantity}</span>
                    <button aria-label="Increase" onClick={() => setQty(i, l.quantity + 1)} className="flex h-10 w-11 items-center justify-center"><Plus className="h-5 w-5" /></button>
                  </div>
                  <span className="text-xs text-ink/70">×</span>
                  <input aria-label={`Unit price for ${l.name}`} inputMode="numeric" value={l.unit_price.toLocaleString("en-NG")} onChange={(e) => { const v = parseMoney(e.target.value); if (v <= MAX_PRICE) setPrice(i, v); }} {...selectAllOnFocus} onBlur={() => { if (!(l.unit_price > 0) && l.product_id && priceOf(l.product_id) > 0) setPrice(i, priceOf(l.product_id)); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} enterKeyHint="done" className={`${!(l.unit_price > 0) ? "!bg-red-50 !ring-2 !ring-red-400 " : ""}w-24 rounded-lg px-2 py-2 text-right text-sm font-semibold text-ink focus:outline-none focus:ring-1 focus:ring-primary ${l.product_id && l.unit_price !== listOf(l) ? "bg-amber-50 ring-1 ring-amber-300" : l.product_id && l.unit_price < listOf(l) ? "" : "bg-stone-50"} ${l.product_id && l.unit_price < listOf(l) ? "bg-emerald-50 ring-1 ring-emerald-300" : ""}`} />
                  {l.product_id && l.unit_price < listOf(l) && <b className="truncate text-xs text-emerald-700">−{formatPrice((listOf(l) - l.unit_price) * l.quantity)}</b>}
                  <button aria-label={`Remove ${l.name}`} onClick={() => setQty(i, 0)} className="ml-auto rounded-lg p-2 text-ink/70 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2.5 border-t border-line p-3">
        <div className="flex items-center gap-2">
          <span className="text-sm text-ink/70">Discount</span>
          <div className="flex rounded-lg bg-stone-100 p-0.5 text-xs font-bold">
            {(["amount", "percent"] as const).map((m) => (
              <button key={m} onClick={() => setDiscountMode(m)} className={`rounded-md px-2.5 py-1.5 ${discountMode === m ? "bg-ink text-white" : "text-ink/70"}`}>{m === "amount" ? "₦" : "%"}</button>
            ))}
          </div>
          <input aria-label="Discount" inputMode="numeric" placeholder="0" {...selectAllOnFocus} value={discountMode === "amount" && toNumber(discountInput) ? toNumber(discountInput).toLocaleString("en-NG") : discountInput} onChange={(e) => setDiscountInput(e.target.value.replace(/[^\d.]/g, ""))} className="min-w-0 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-right text-sm font-semibold tabular-nums outline-none focus:border-ink/40" />
          <button onClick={() => setExtrasOpen((v) => !v)} className={`shrink-0 rounded-lg border px-2.5 py-2 text-xs font-bold ${extrasOpen || customer.name ? "border-ink bg-ink text-white" : "border-line text-ink/70"}`}>+ Customer</button>
        </div>
        {extrasOpen && (
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Customer name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className="rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-ink/40" />
            <input placeholder="Phone" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className="rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-ink/40" />
          </div>
        )}
        {overCap && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">Discount is more than the {rules.max_discount_pct}% you can give (max {formatPrice(discountCap)}). Ask a manager.</p>}
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold text-ink/70">Total{discount > 0 ? ` (−${formatPrice(discount)})` : ""}</span>
          <span className="font-display text-[30px] font-extrabold leading-none tracking-tight tabular-nums">{formatPrice(total)}</span>
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button onClick={holdSale} disabled={!lines.length} title="Put this sale on hold and serve the next customer" className="rounded-2xl border border-line bg-white px-4 text-sm font-bold text-ink/80 transition hover:bg-stone-50 disabled:opacity-40">Hold</button>
          <button onClick={() => { if (method === "split") setMethod("cash"); setPayOpen(true); }} disabled={!lines.length} className="flex items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-xl font-extrabold text-white shadow-lg shadow-primary/25 transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none">
            Charge {lines.length ? formatPrice(total) : ""} <span className="hidden lg:inline"><Kbd dark>F9</Kbd></span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-stone-100">
      <ClockCheck />
      <header className="flex items-center gap-3 border-b border-line bg-white px-3 py-2.5 md:px-5">
        <LogoMark className="h-8 w-8" />
        <div className="hidden leading-tight sm:block">
          <p className="text-[15px] font-bold">{device.store_name}</p>
          <p className="text-[11px] text-ink/70">POS {device.device_code} · <Clock24 /></p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {cashier.role !== "cashier" && (
            <Link to="/admin" className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink transition hover:bg-stone-50 sm:inline-flex">
              <ArrowLeft className="h-4 w-4" /> Back to HQ
            </Link>
          )}
          <StatusPill onReauth={() => { setReauthPw(""); setReauthErr(""); setReauthOpen(true); }} />
          <button onClick={() => setMenuOpen(true)} className="flex items-center gap-2 rounded-full border border-line bg-white py-1 pl-1 pr-3 text-sm font-semibold transition hover:bg-stone-50">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-white">{cashier.full_name[0]}</span>
            <span className="hidden max-w-[140px] truncate sm:inline">{cashier.full_name}</span>
            <Menu className="h-4 w-4" />
          </button>
        </div>
      </header>


      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="space-y-3 bg-white px-3 py-3 md:px-5">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink/70" />
                <input
                  ref={searchRef}
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") onSearchEnter(); if (e.key === "Escape") setQuery(""); }}
                  placeholder="Search or scan"
                  className="w-full rounded-xl border border-line bg-stone-50 py-4 pl-12 text-base pr-10 text-[15px] outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink/5 focus:bg-white"
                />
                {query && <button aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 p-1"><X className="h-4 w-4" /></button>}
              </div>
              <button onClick={() => { setQuick({ name: "", price: "", qty: "1" }); setQuickOpen(true); }} className="flex shrink-0 items-center gap-2 rounded-xl bg-ink px-5 text-base font-bold text-white transition hover:bg-ink/90">
                <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Quick sale</span><span className="sm:hidden">Quick</span> <span className="hidden lg:inline"><Kbd dark>F4</Kbd></span>
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto scrollbar-hide">
              {depts.map((d) => (
                <button key={d} onClick={() => setDept(d)} className={`shrink-0 rounded-full px-5 py-3 text-[15px] font-bold ${dept === d ? "bg-ink text-white shadow-sm" : "bg-stone-100 text-ink/65"}`}>{d}</button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 pb-24 md:p-5 lg:pb-5">
            {products.length === 0 ? (
              <div className="py-16 text-center text-ink/70">
                <p className="font-bold">No products on this POS yet</p>
                <p className="mt-1 text-sm">They download automatically when the POS is online. You can still sell with Quick sale.</p>
              </div>
            ) : (
              <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {visible.filter((p) => query.trim() || qtyLeft(p.id) > 0 || lines.some((l) => l.product_id === p.id)).map((p) => {
                  const left = qtyLeft(p.id);
                  const inCart = lines.filter((l) => l.product_id === p.id).reduce((s, l) => s + l.quantity, 0);
                  return (
                    <div key={p.id} className="relative">
                    <button onClick={() => add(p.id)} aria-label={`Add ${p.name}`} className={`group relative flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-[0_1px_2px_rgba(16,16,20,0.04)] transition hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 ${inCart > 0 ? "border-primary ring-2 ring-primary/15" : "border-line hover:border-ink/20"}`}>
                      <div className={`relative overflow-hidden bg-stone-100 ${p.image ? "aspect-[4/3]" : "h-14"}`}>
                        {p.image && <img src={p.image} alt="" loading="lazy" className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.03] ${left <= 0 ? "opacity-50 grayscale" : ""}`} />}
                        {left <= 0 && <span className="absolute left-2 top-2 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-ink/70 backdrop-blur">Not in stock here</span>}
                      </div>
                      {inCart > 0 && <span className="absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-white shadow-lg shadow-primary/30">{inCart}</span>}
                      <div className="flex flex-1 flex-col p-3">
                        <p className="line-clamp-2 text-[15px] font-bold leading-tight">{p.name}</p>
                        <p className="mt-0.5 text-[11px] text-ink/70">{[p.condition, p.barcode && !/^PRD-/i.test(p.barcode) ? p.barcode : null].filter(Boolean).join(" · ")}</p>
                        <div className="mt-auto flex items-end justify-between pt-2">
                          {priceOf(p.id) > 0 ? <span className="text-lg font-extrabold tabular-nums">{formatPrice(priceOf(p.id))}</span> : <span className="text-sm font-bold text-amber-700">Enter price</span>}
                          {left > 0 && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${left <= 3 ? "bg-amber-50 text-amber-700" : "bg-stone-100 text-ink/70"}`}>{left} left</span>}
                        </div>
                      </div>
                    </button>
                    {inCart > 0 && <button aria-label={`Remove one ${p.name}`} onClick={() => removeOne(p.id)} className="absolute left-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white text-ink shadow-md ring-1 ring-line active:scale-95"><Minus className="h-4 w-4" /></button>}
                    </div>
                  );
                })}
              </div>
              {!query.trim() && (() => {
                const out = visible.filter((p) => qtyLeft(p.id) <= 0 && !lines.some((l) => l.product_id === p.id));
                if (!out.length) return null;
                return (
                  <details className="mt-6">
                    <summary className="cursor-pointer text-sm font-bold text-ink/70">Not in stock at this store ({out.length})</summary>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {out.map((p) => (
                        <button key={p.id} onClick={() => add(p.id)} className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-white px-3 py-2.5 text-left text-sm text-ink/70 hover:border-ink/25">
                          <span className="truncate">{p.name}</span><span className="shrink-0 tabular-nums">{formatPrice(priceOf(p.id))}</span>
                        </button>
                      ))}
                    </div>
                  </details>
                );
              })()}
              </>
            )}
            {products.length > 0 && visible.length === 0 && (
              <div className="py-16 text-center">
                <p className="text-ink/70">No products match “{query}”.</p>
                <button onClick={() => { setQuick({ name: query, price: "", qty: "1" }); setQuickOpen(true); }} className="mt-3 rounded-full bg-black px-5 py-2.5 text-sm font-bold text-white">Sell “{query}” as a quick sale</button>
              </div>
            )}
          </div>
        </section>
        <aside className="hidden w-[440px] shrink-0 border-l border-line bg-white lg:block">{cart}</aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white p-3 lg:hidden">
        <button onClick={() => setCartSheet(true)} className="flex w-full items-center justify-between rounded-2xl bg-primary px-5 py-5 text-lg text-white">
          <span className="font-bold">View sale ({itemCount})</span>
          <span className="text-lg font-extrabold tabular-nums">{formatPrice(total)}</span>
        </button>
      </div>
      <Sheet open={cartSheet} onOpenChange={setCartSheet}>
        <SheetContent side="bottom" className="h-[90dvh] p-0">
          <SheetHeader className="sr-only"><SheetTitle>Current sale</SheetTitle><SheetDescription>Items in this sale</SheetDescription></SheetHeader>
          {cart}
        </SheetContent>
      </Sheet>

      <Dialog open={reauthOpen} onOpenChange={setReauthOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Sign in to sync</DialogTitle>
            <DialogDescription>Your sales are saved on this computer. Enter your password to send them.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            setReauthBusy(true); setReauthErr("");
            try {
              await signInStaff(me.username, reauthPw, "pos");
              setReauthOpen(false);
              void syncNow();
              toast.success("Signed in. Syncing your sales…");
            } catch (err) { setReauthErr((err as Error).message); } finally { setReauthBusy(false); }
          }}>
            <p className="text-sm">Signed in as <b>{me.full_name}</b> (@{me.username})</p>
            <PasswordInput autoFocus required autoComplete="current-password" placeholder="Password" value={reauthPw} onChange={(e) => setReauthPw(e.target.value)} className="w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-ink/40" />
            {reauthErr && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{reauthErr}</p>}
            <button disabled={reauthBusy} className="w-full rounded-xl bg-primary py-3.5 font-bold text-white disabled:opacity-60">{reauthBusy ? "Signing in…" : "Sign in and sync"}</button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Product with no price yet: the cashier types it */}
      <Dialog open={!!askPrice} onOpenChange={(o) => !o && setAskPrice(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Price for {askPrice?.name}</DialogTitle>
            <DialogDescription>This product has no price yet. Type what the customer is paying for one.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const price = toNumber(askPrice?.price ?? "");
              if (!askPrice || price <= 0) return;
              setLines((prev) => [...prev, { product_id: askPrice.id, name: askPrice.name, unit_price: price, quantity: 1 }]);
              setAskPrice(null);
            }}
          >
            <MoneyInput label="Price" size="lg" autoFocus value={toNumber(askPrice?.price ?? "")} onChange={(n) => askPrice && setAskPrice({ ...askPrice, price: String(n || "") })} />
            <button className="w-full rounded-xl bg-primary py-3.5 font-bold text-white">Add to sale</button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick sale */}
      <Dialog open={quickOpen} onOpenChange={setQuickOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Quick sale</DialogTitle>
            <DialogDescription>Sell something that isn't in the system. It's reported to the owner as an unlisted item.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const price = toNumber(quick.price);
              const qty = Math.max(1, Math.floor(toNumber(quick.qty)));
              if (!price) return;
              setLines((prev) => [...prev, { product_id: null, name: quick.name.trim() || "Quick sale item", unit_price: price, quantity: qty }]);
              setQuickOpen(false);
              setQuery("");
            }}
          >
            <label className="block text-sm font-semibold">What is it? <span className="font-normal text-ink/70">(optional)</span>
              <input value={quick.name} onChange={(e) => setQuick({ ...quick, name: e.target.value })} placeholder="e.g. Phone pouch" className="mt-1.5 w-full rounded-xl border border-line px-4 py-3 outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink/5" />
            </label>
            <div className="grid grid-cols-[1fr_90px] items-start gap-2">
              <MoneyInput label="Price" autoFocus value={toNumber(quick.price)} onChange={(n) => setQuick({ ...quick, price: String(n || "") })} />
              <label className="block text-sm font-semibold">Qty
                <input inputMode="numeric" value={quick.qty} onChange={(e) => setQuick({ ...quick, qty: e.target.value })} className="mt-1.5 w-full rounded-xl border border-line px-4 py-3 text-right font-bold outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink/5" />
              </label>
            </div>
            <button className="w-full rounded-xl bg-primary py-3.5 font-bold text-white">Add to sale</button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Checkout: the receipt itself, with Paid (print / don't print) or Cancel. */}
      <Dialog open={payOpen} onOpenChange={(o) => !paying && setPayOpen(o)}>
        <DialogContent className="max-w-sm gap-3 p-5">
          <DialogHeader className="sr-only">
            <DialogTitle>Receipt</DialogTitle>
            <DialogDescription>Check the receipt, then confirm payment.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between rounded-xl bg-stone-50 px-4 py-2.5">
            <span className="text-sm font-semibold text-ink/70">Total to collect</span>
            <span className="font-display text-[28px] font-extrabold tabular-nums">{formatPrice(total)}</span>
          </div>
          {/* The receipt the customer gets. Only this box scrolls on long sales; the buttons stay on screen. */}
          <div className="max-h-[42vh] overflow-y-auto rounded-xl border border-line"><PosReceipt sale={preview} store={storeInfo} /></div>
          {lines.some((l) => !(l.unit_price > 0)) && (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              Can't take payment yet: {lines.filter((l) => !(l.unit_price > 0)).map((l) => l.name).join(", ")} {lines.filter((l) => !(l.unit_price > 0)).length === 1 ? "has" : "have"} no price. Tap Cancel and type the price in the sale.
            </p>
          )}
          <button autoFocus onClick={() => complete(true)} disabled={!canComplete} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-5 text-lg font-extrabold text-white disabled:opacity-40">
            <Check className="h-6 w-6" /> {paying ? "Saving…" : "Paid · print receipt"} <span className="hidden rounded-md bg-black/20 px-1.5 py-0.5 text-xs font-semibold lg:inline">Enter</span>
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => complete(false)} disabled={!canComplete} className="rounded-2xl border border-line py-4 text-base font-bold disabled:opacity-40">Paid · don't print</button>
            <button onClick={() => setPayOpen(false)} disabled={paying} className="rounded-2xl border border-line py-4 text-base font-bold text-ink/70">Cancel</button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reprint from today's sales */}
      <Dialog open={!!reprint} onOpenChange={(o) => { if (!o) { setReprint(null); searchRef.current?.focus(); } }}>
        <DialogContent className="max-h-[92dvh] max-w-sm overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold">Receipt {reprint?.receipt_no}</DialogTitle>
            <DialogDescription>Reprint for the customer.</DialogDescription>
          </DialogHeader>
          {reprint && <div className="print-area rounded-xl border border-line"><PosReceipt sale={reprint} store={storeInfo} /></div>}
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => printReceipt()} className="rounded-xl bg-primary py-3 text-sm font-bold text-white">Print receipt</button>
            <button onClick={() => setReprint(null)} className="rounded-xl border border-line py-3 text-sm font-bold">Close</button>
          </div>
        </DialogContent>
      </Dialog>

      {/* The finished sale's receipt, only visible to the printer */}
      {completed && <div className="print-area pointer-events-none fixed -left-[9999px] top-0" aria-hidden><PosReceipt sale={completed} store={storeInfo} /></div>}

      {/* Held sales */}
      <Dialog open={heldOpen} onOpenChange={setHeldOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Held sales</DialogTitle><DialogDescription>Park a sale while a customer decides, then pick it back up.</DialogDescription></DialogHeader>
          {held.length === 0 ? <p className="py-6 text-center text-sm text-ink/70">No sales on hold.</p> : (
            <ul className="divide-y divide-line">
              {held.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-bold">{h.label}</p>
                    <p className="text-xs text-ink/70">{h.lines.reduce((s, l) => s + l.quantity, 0)} items · {formatPrice(h.lines.reduce((s, l) => s + l.unit_price * l.quantity, 0))}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setMeta("held", held.filter((x) => x.id !== h.id))} className="rounded-lg px-3 py-1.5 text-xs font-bold text-red-600">Delete</button>
                    <button
                      onClick={async () => {
                        const rest = held.filter((x) => x.id !== h.id);
                        await setMeta("held", lines.length ? [{ id: crypto.randomUUID(), label: customer.name || "Swapped sale", lines, at: new Date().toISOString() }, ...rest] : rest);
                        setLines(h.lines);
                        setHeldOpen(false);
                      }}
                      className="rounded-lg bg-black px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Resume
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      {/* Menu */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="right" className="w-full max-w-xs">
          <SheetHeader><SheetTitle>{cashier.full_name}</SheetTitle><SheetDescription>{device.store_name} · POS {device.device_code} · signed in as {me.username}</SheetDescription></SheetHeader>
          <div className="mt-6 space-y-2">
            {[
              { label: "Sales by day", on: () => { setHistDay(ymd(new Date())); setHistoryOpen(true); } },
              { label: "Sync now", on: () => { void syncNow(); void checkForUpdate(); } },
              { label: "How to sell (print the sheet)", on: () => { window.open("/how-to-sell.html", "_blank"); } },
              { label: "Sign out (switch person)", on: async () => { if (await confirmAction({ title: "Sign out of this POS?", body: "The next person signs in with their own username and password.", confirm: "Sign out" })) signOutTill().catch((e) => toast.error((e as Error).message)); } },
              ...(cashier.role !== "cashier" ? [{ label: "Back to HQ", on: () => { window.location.href = "/admin"; } }] : []),
            ].map((x) => (
              <button key={x.label} onClick={() => { setMenuOpen(false); x.on(); }} className="w-full rounded-xl border border-line px-4 py-3 text-left font-semibold hover:border-black/40">{x.label}</button>
            ))}
          </div>
          <p className="mt-6 text-xs text-ink/70">Shortcuts: F2 search · F4 quick sale · F9 charge</p>
        </SheetContent>
      </Sheet>

      {/* Today's sales on this till */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{isToday ? "Today on this POS" : new Date(histDay + "T12:00:00").toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long" })}</SheetTitle>
            <SheetDescription>{todaysSales.filter((s) => s.status === "completed").length} sales · {formatPrice(todaysSales.filter((s) => s.status === "completed").reduce((t, s) => t + s.total, 0))}</SheetDescription>
          </SheetHeader>
          {/* Pick any day, or step one day back / forward. */}
          <div className="mt-3 flex items-center gap-2">
            <button onClick={() => shiftDay(-1)} aria-label="Day before" className="rounded-lg border border-line px-3 py-2 text-sm font-bold">‹</button>
            <input type="date" value={histDay} max={ymd(new Date())} onChange={(e) => e.target.value && setHistDay(e.target.value)} aria-label="Pick a day" className="flex-1 rounded-lg border border-line px-3 py-2 text-sm font-semibold" />
            <button onClick={() => shiftDay(1)} disabled={isToday} aria-label="Next day" className="rounded-lg border border-line px-3 py-2 text-sm font-bold disabled:opacity-30">›</button>
            {!isToday && <button onClick={() => setHistDay(ymd(new Date()))} className="rounded-lg px-2 py-2 text-xs font-bold text-primary">Today</button>}
          </div>
          {(() => {
            const done = todaysSales.filter((s) => s.status === "completed");
            const cash = done.reduce((t, s) => t + s.payments.filter((p) => p.method === "cash").reduce((a, p) => a + p.amount, 0) - s.change_given, 0);
            const other = done.reduce((t, s) => t + s.payments.filter((p) => p.method !== "cash").reduce((a, p) => a + p.amount, 0), 0);
            return done.length ? (
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-stone-100 px-3 py-2"><p className="text-xs text-ink/70">Cash</p><p className="font-bold tabular-nums">{formatPrice(cash)}</p></div>
                <div className="rounded-lg bg-stone-100 px-3 py-2"><p className="text-xs text-ink/70">Transfer / card</p><p className="font-bold tabular-nums">{formatPrice(other)}</p></div>
              </div>
            ) : null;
          })()}
          <ul className="mt-4 divide-y divide-line">
            {todaysSales.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold">{s.receipt_no} · {formatPrice(s.total)}</p>
                  <p className="truncate text-xs text-ink/70">{new Date(s.created_at).toLocaleTimeString("en-NG", { timeStyle: "short" })} · {s.cashier_name} · {s.lines.map((l) => l.name).join(", ")}</p>
                  {s.sync_error && <p className="text-xs text-red-600">{s.sync_error}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${s.sync === "synced" ? "bg-green-100 text-green-800" : s.sync === "failed" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-900"}`}>{s.sync === "synced" ? "Synced" : s.sync === "failed" ? "Problem" : "Waiting"}</span>
                  <button onClick={() => { setHistoryOpen(false); setReprint(s); }} className="rounded-lg px-2 py-1 text-xs font-bold hover:bg-stone-100">Receipt</button>
                </div>
              </li>
            ))}
          </ul>
          {todaysSales.length === 0 && <p className="py-10 text-center text-sm text-ink/70">{isToday ? "No sales yet today." : "No sales on this day on this POS."}</p>}
          <p className="mt-4 text-xs text-ink/70">Refunds are done by a manager in the admin.</p>
        </SheetContent>
      </Sheet>

    </div>
  );
};

export default PosSell;
