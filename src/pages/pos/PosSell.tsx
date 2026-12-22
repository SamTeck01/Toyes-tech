import { setAppBusy, checkForUpdate } from "@/lib/autoUpdate";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { toast } from "sonner";
import { Search, Plus, Minus, Trash2, X, Menu, ChevronDown } from "@/components/icons";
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
import PosCustomers from "./PosCustomers";
import MoneyInput, { parse as parseMoney, selectAllOnFocus, MAX_PRICE } from "@/components/MoneyInput";
import { LogoMark } from "@/components/Logo";
import { confirmAction } from "@/components/Confirm";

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
  const waiting = `${s.pending} sale${s.pending === 1 ? "" : "s"} waiting`;
  const tone = s.failed ? "bad" : s.problem === "auth" || s.pending ? "wait" : offline ? "off" : "";
  const label = s.failed
    ? `${s.failed} sale${s.failed === 1 ? " needs" : "s need"} attention`
    : s.problem === "auth"
      ? `Sign in to sync, ${waiting}`
      : offline
        ? s.pending ? `Offline, ${waiting}` : "Offline, keep selling"
        : s.pending
          ? s.syncing ? `Syncing ${s.pending}…` : `${waiting} to sync`
          : "All synced";
  return (
    <button onClick={() => (s.problem === "auth" ? onReauth() : s.failed ? retryFailed() : (void syncNow(), void checkForUpdate()))} title={s.message} className={`p-sync ${tone}`}>
      <i /><span role="status">{label}</span>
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
  const held = useLiveQuery(() => getMeta<Held[]>("held", []), [], []);

  const [query, setQuery] = useState("");
  const [dept, setDept] = useState("All");
  const [lines, setLines] = useState<SaleLine[]>([]);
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
  const [customersOpen, setCustomersOpen] = useState(false);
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
      if (e.key === "F9" && lines.length) { e.preventDefault(); setMethod("cash"); setPayOpen(true); }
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

  // Prices can be lowered at the till, but never below the product's last price (the server enforces it too).
  const floorOf = (id: string | null) => (id ? products.find((p) => p.id === id)?.last_price ?? 0 : 0);
  const belowFloor = lines.filter((l) => l.product_id && floorOf(l.product_id) > 0 && l.unit_price < floorOf(l.product_id));
  const recordLines = lines;
  const subtotal = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
  const discount = 0;
  const total = subtotal;
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);
  const payments = method === "split"
    ? split.map((x) => ({ method: x.method, amount: toNumber(x.amount) })).filter((x) => x.amount > 0)
    : [{ method, amount: total }];
  const t = computeTotals(recordLines, discount, payments);
  const isCashier = cashier.role === "cashier";
  const canComplete = belowFloor.length === 0 && lines.length > 0 && lines.every((l) => l.unit_price > 0) && t.paid >= t.total && !paying;

  const reset = () => {
    setLines([]);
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
    <div className="p-side">
      <div className="hd">
        <h2>Current sale{itemCount > 0 && <span className="p-k p-n"> ({itemCount})</span>}</h2>
        {lines.length > 0 && <button onClick={async () => { if (await confirmAction({ title: "Clear this sale?", body: "All items in the current sale will be removed.", confirm: "Clear sale", danger: true })) reset(); }} className="p-lk bad">Clear</button>}
        <button onClick={() => setHeldOpen(true)} className="p-lk">Held{held.length > 0 && ` (${held.length})`}</button>
      </div>
      <div className="ls">
        {lines.length === 0 ? (
          <div className="p-none"><b>Nothing here yet</b><p className="p-k">Tap a product or scan it. Use Quick sale for anything not listed.</p></div>
        ) : (
          <ul>
            {lines.map((l, i) => {
              const floor = floorOf(l.product_id);
              const low = !!l.product_id && floor > 0 && l.unit_price < floor;
              const bad = low || !(l.unit_price > 0);
              return (
                <li key={`${l.product_id ?? "q"}-${i}`}>
                  <div className="p-l1">
                    <span>{l.name}{!l.product_id && <> <span className="p-tag">Quick sale</span></>}</span>
                    <span className="p-n">{formatPrice(l.unit_price * l.quantity)}</span>
                  </div>
                  <div className="p-l2">
                    <div className="p-q">
                      <button aria-label={`One fewer ${l.name}`} onClick={() => setQty(i, l.quantity - 1)}><Minus /></button>
                      <span>{l.quantity}</span>
                      <button aria-label={`One more ${l.name}`} onClick={() => setQty(i, l.quantity + 1)}><Plus /></button>
                    </div>
                    <span className="p-k" aria-hidden>×</span>
                    <input aria-label={`Unit price for ${l.name}`} aria-invalid={bad} inputMode="numeric" value={l.unit_price.toLocaleString("en-NG")} onChange={(e) => { const v = parseMoney(e.target.value); if (v <= MAX_PRICE) setPrice(i, v); }} {...selectAllOnFocus} onBlur={() => { if (!(l.unit_price > 0) && l.product_id && priceOf(l.product_id) > 0) setPrice(i, priceOf(l.product_id)); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} enterKeyHint="done" className={`p-up ${bad ? "bad" : l.product_id && l.unit_price !== priceOf(l.product_id) ? "ch" : ""}`} />
                    <button aria-label={`Remove ${l.name}`} onClick={() => setQty(i, 0)} className="p-ib ml-auto"><Trash2 /></button>
                  </div>
                  {low && <p role="alert" className="p-er" style={{ marginTop: 6 }}>{isCashier ? "This price is too low. Raise it, or ask your manager." : `Too low. The lowest is ${formatPrice(floor)}.`}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="ft">
        {lines.length > 0 && (extrasOpen ? (
          <div className="p-two">
            <input placeholder="Customer name" aria-label="Customer name" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
            <input placeholder="Phone" aria-label="Customer phone" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
          </div>
        ) : (
          <div className="flex justify-between" style={{ margin: "-6px -10px -8px" }}>
            <button onClick={() => setExtrasOpen(true)} className="p-lk">{customer.name || "Add customer"}</button>
            <button onClick={holdSale} title="Put this sale on hold and serve the next customer" className="p-lk">Hold sale</button>
          </div>
        ))}
        <div className="p-tot"><span className="p-k">Total</span><b className="p-n">{formatPrice(total)}</b></div>
        <div className="p-pay">
          {(["cash", "card", "transfer"] as const).map((m) => (
            <button key={m} onClick={() => { setMethod(m); setPayOpen(true); }} disabled={!lines.length} className={`p-btn big ${m === "cash" ? "r" : "go"}`}>
              {m === "cash" ? "Cash" : m === "card" ? "Card" : "Transfer"}
              {m === "cash" && <span className="p-key hidden lg:inline">F9</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden">
      <ClockCheck />
      <header className="p-top">
        <LogoMark className="h-9 w-9 shrink-0" />
        <div className="st hidden sm:block"><b>{device.store_name}</b><span className="p-k p-sm">POS {device.device_code}, <Clock24 /></span></div>
        <div className="rt">
          <StatusPill onReauth={() => { setReauthPw(""); setReauthErr(""); setReauthOpen(true); }} />
          {!isCashier && <Link to="/admin" className="p-btn w hidden sm:inline-flex" style={{ minHeight: 44 }}>Back to HQ</Link>}
          <button onClick={() => setMenuOpen(true)} aria-label={`Menu, ${cashier.full_name}`} className="p-btn w" style={{ minHeight: 44, padding: "0 13px" }}>
            <span className="hidden max-w-[160px] truncate sm:inline">{cashier.full_name}</span><Menu />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="space-y-3 px-4 pb-3 pt-1 sm:px-5">
            <div className="flex gap-2">
              <div className="p-find">
                <Search />
                <input
                  ref={searchRef}
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") onSearchEnter(); if (e.key === "Escape") setQuery(""); }}
                  placeholder="Search or scan"
                  aria-label="Search or scan"
                  className="p-in"
                />
                {query && <button aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }} className="p-ib"><X /></button>}
              </div>
              <button onClick={() => { setQuick({ name: "", price: "", qty: "1" }); setQuickOpen(true); }} className="p-btn go" style={{ minHeight: 56, borderRadius: 14 }}>
                <Plus /> <span className="hidden sm:inline">Quick sale</span><span className="sm:hidden">Quick</span> <span className="p-key hidden lg:inline">F4</span>
              </button>
            </div>
            <div className="p-chips">
              {depts.map((d) => <button key={d} aria-pressed={dept === d} onClick={() => setDept(d)} className="p-chip">{d}</button>)}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-28 sm:px-5 lg:pb-5">
            {products.length === 0 ? (
              <div className="p-none"><b>No products on this POS yet</b><p className="p-k">They download by themselves when the POS is online. You can still sell with Quick sale.</p></div>
            ) : (
              <>
              <div className="p-grid">
                {visible.filter((p) => query.trim() || qtyLeft(p.id) > 0 || lines.some((l) => l.product_id === p.id)).map((p) => {
                  const left = qtyLeft(p.id);
                  const inCart = lines.filter((l) => l.product_id === p.id).reduce((s, l) => s + l.quantity, 0);
                  const code = p.barcode && !/^PRD-/i.test(p.barcode) ? p.barcode : null;
                  const info = [p.condition === "UK Used" ? "UK-used" : p.condition, code].filter(Boolean).join(", ");
                  return (
                    <div key={p.id} className={`p-card ${inCart > 0 ? "on" : ""} ${p.image ? "im" : ""}`}>
                      <button onClick={() => add(p.id)} aria-label={`Add ${p.name}`}>
                        {p.image && <img src={p.image} alt="" loading="lazy" />}
                        <span className="tx">
                          <span className="nm">{p.name}</span>
                          {info && <span className="p-k p-sm">{info}</span>}
                          <span className="pr">
                            {priceOf(p.id) > 0 ? <b className="p-n">{formatPrice(priceOf(p.id))}</b> : <span className="p-low">Type a price</span>}
                            <span className={`p-sm p-n ${left <= 3 ? "p-low" : "p-k"}`}>{left > 0 ? `${left} left` : "None left"}</span>
                          </span>
                        </span>
                      </button>
                      {inCart > 0 && <div className="p-got"><button aria-label={`Remove one ${p.name}`} onClick={() => removeOne(p.id)}><Minus /></button><span aria-label={`${inCart} in this sale`}>{inCart}</span></div>}
                    </div>
                  );
                })}
              </div>
              {!query.trim() && (() => {
                const out = visible.filter((p) => qtyLeft(p.id) <= 0 && !lines.some((l) => l.product_id === p.id));
                if (!out.length) return null;
                return (
                  <details className="p-out mt-5">
                    <summary>Not in stock at this store ({out.length}) <ChevronDown /></summary>
                    <div className="p-rows mt-2">
                      {out.map((p) => <button key={p.id} onClick={() => add(p.id)} className="p-row"><span>{p.name}</span><span className="p-k p-n">{formatPrice(priceOf(p.id))}</span></button>)}
                    </div>
                  </details>
                );
              })()}
              </>
            )}
            {products.length > 0 && visible.length === 0 && (
              <div className="p-none">
                <b>Nothing matches “{query}”</b><p className="p-k">You can still sell it.</p>
                <button onClick={() => { setQuick({ name: query, price: "", qty: "1" }); setQuickOpen(true); }} className="p-btn go mt-3">Sell as a quick sale</button>
              </div>
            )}
          </div>
        </section>
        <aside className="hidden w-[420px] shrink-0 overflow-hidden rounded-tl-[20px] bg-white lg:block">{cart}</aside>
      </div>

      <div className="p-bar lg:hidden">
        <button onClick={() => setCartSheet(true)} className="p-btn go big full"><span>{itemCount ? `View sale (${itemCount})` : "View sale"}</span><span className="p-n">{formatPrice(total)}</span></button>
      </div>
      <Sheet open={cartSheet} onOpenChange={setCartSheet}>
        <SheetContent side="bottom" className="p-low-sheet p-0">
          <SheetHeader className="sr-only"><SheetTitle>Current sale</SheetTitle><SheetDescription>Items in this sale</SheetDescription></SheetHeader>
          {cart}
        </SheetContent>
      </Sheet>

      <Dialog open={reauthOpen} onOpenChange={setReauthOpen}>
        <DialogContent className="p-pop max-w-md">
          <DialogHeader>
            <DialogTitle>Sign in to sync</DialogTitle>
            <DialogDescription>Your sales are saved on this computer. Enter your password to send them.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault();
            setReauthBusy(true); setReauthErr("");
            try {
              await signInStaff(me.username, reauthPw, "pos");
              setReauthOpen(false);
              void syncNow();
              toast.success("Signed in. Syncing your sales…");
            } catch (err) { setReauthErr((err as Error).message); } finally { setReauthBusy(false); }
          }}>
            <label className="p-f">Password for {me.full_name} ({me.username})
              <PasswordInput autoFocus required autoComplete="current-password" value={reauthPw} onChange={(e) => setReauthPw(e.target.value)} className="mt-1.5" />
            </label>
            {reauthErr && <p role="alert" className="p-er">{reauthErr}</p>}
            <button disabled={reauthBusy} className="p-btn go full">{reauthBusy ? "Signing in…" : "Sign in and sync"}</button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Product with no price yet: the cashier types it */}
      <Dialog open={!!askPrice} onOpenChange={(o) => !o && setAskPrice(null)}>
        <DialogContent className="p-pop max-w-md">
          <DialogHeader>
            <DialogTitle>Price for {askPrice?.name}</DialogTitle>
            <DialogDescription>This product has no price yet. Type what the customer is paying for one.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const price = toNumber(askPrice?.price ?? "");
              if (!askPrice || price <= 0) return;
              setLines((prev) => [...prev, { product_id: askPrice.id, name: askPrice.name, unit_price: price, quantity: 1 }]);
              setAskPrice(null);
            }}
          >
            <MoneyInput label="Price" size="lg" autoFocus value={toNumber(askPrice?.price ?? "")} onChange={(n) => askPrice && setAskPrice({ ...askPrice, price: String(n || "") })} />
            <button className="p-btn go full">Add to sale</button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick sale */}
      <Dialog open={quickOpen} onOpenChange={setQuickOpen}>
        <DialogContent className="p-pop max-w-md">
          <DialogHeader>
            <DialogTitle>Quick sale</DialogTitle>
            <DialogDescription>For something that isn't in the system. The owner is told about it.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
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
            <label className="p-f">What is it? (you can leave this empty)
              <input value={quick.name} onChange={(e) => setQuick({ ...quick, name: e.target.value })} />
            </label>
            <div className="grid grid-cols-[1fr_96px] items-start gap-3">
              <MoneyInput label="Price" autoFocus value={toNumber(quick.price)} onChange={(n) => setQuick({ ...quick, price: String(n || "") })} />
              <label className="p-f">How many
                <input inputMode="numeric" value={quick.qty} onChange={(e) => setQuick({ ...quick, qty: e.target.value })} style={{ textAlign: "right" }} />
              </label>
            </div>
            <button className="p-btn go full">Add to sale</button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Checkout: the receipt itself, with Paid (print / don't print) or Cancel. */}
      <Dialog open={payOpen} onOpenChange={(o) => !paying && setPayOpen(o)}>
        <DialogContent className="p-pop max-w-md">
          <DialogHeader>
            <DialogTitle>Collect by {method === "cash" ? "cash" : method === "card" ? "card" : method === "transfer" ? "transfer" : "split"}</DialogTitle>
            <DialogDescription className="sr-only">Check the receipt, then confirm payment.</DialogDescription>
          </DialogHeader>
          <div className="p-tot" style={{ marginTop: -10 }}><b className="p-n">{formatPrice(total)}</b></div>
          {/* The receipt the customer gets. Only this box scrolls on long sales; the buttons stay on screen. */}
          <div className="max-h-[38vh] overflow-y-auto rounded-2xl bg-[#F5F4F1] p-3"><PosReceipt sale={preview} store={storeInfo} /></div>
          {lines.some((l) => !(l.unit_price > 0)) && (
            <p role="alert" className="p-er">
              Can't take payment yet: {lines.filter((l) => !(l.unit_price > 0)).map((l) => l.name).join(", ")} {lines.filter((l) => !(l.unit_price > 0)).length === 1 ? "has" : "have"} no price. Press Cancel and type the price in the sale.
            </p>
          )}
          {belowFloor.length > 0 && <p role="alert" className="p-er">Can't take payment yet: the price of {belowFloor.map((l) => l.name).join(", ")} is too low. Press Cancel and raise it.</p>}
          <div className="grid gap-2">
            <button autoFocus onClick={() => complete(true)} disabled={!canComplete} className="p-btn r big full">{paying ? "Saving…" : "Paid, print receipt"} <span className="p-key hidden lg:inline">Enter</span></button>
            <div className="p-two">
              <button onClick={() => setPayOpen(false)} disabled={paying} className="p-btn" style={{ minHeight: 56 }}>Cancel</button>
              <button onClick={() => complete(false)} disabled={!canComplete} className="p-btn" style={{ minHeight: 56 }}>Paid, don't print</button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reprint from today's sales */}
      <Dialog open={!!reprint} onOpenChange={(o) => { if (!o) { setReprint(null); searchRef.current?.focus(); } }}>
        <DialogContent className="p-pop max-w-md">
          <DialogHeader>
            <DialogTitle>Receipt {reprint?.receipt_no}</DialogTitle>
            <DialogDescription>Reprint for the customer.</DialogDescription>
          </DialogHeader>
          {reprint && <div className="max-h-[56vh] overflow-y-auto rounded-2xl bg-[#F5F4F1] p-3 print:max-h-none"><div className="print-area"><PosReceipt sale={reprint} store={storeInfo} /></div></div>}
          <div className="p-two">
            <button onClick={() => setReprint(null)} className="p-btn">Close</button>
            <button onClick={() => printReceipt()} className="p-btn go">Print receipt</button>
          </div>
        </DialogContent>
      </Dialog>

      {/* The finished sale's receipt, only visible to the printer */}
      {completed && <div className="print-area pointer-events-none fixed -left-[9999px] top-0" aria-hidden><PosReceipt sale={completed} store={storeInfo} /></div>}

      {/* Held sales */}
      <Dialog open={heldOpen} onOpenChange={setHeldOpen}>
        <DialogContent className="p-pop max-w-md">
          <DialogHeader><DialogTitle>Held sales</DialogTitle><DialogDescription>Park a sale while a customer decides, then pick it back up.</DialogDescription></DialogHeader>
          {held.length === 0 ? <p className="py-6 text-center p-k">No sales on hold.</p> : (
            <ul className="p-rows">
              {held.map((h) => (
                <li key={h.id} className="p-row">
                  <span><span className="p-b">{h.label}</span><span className="p-k p-sm block">{h.lines.reduce((s, l) => s + l.quantity, 0)} items, {formatPrice(h.lines.reduce((s, l) => s + l.unit_price * l.quantity, 0))}</span></span>
                  <span className="flex shrink-0 gap-1">
                    <button onClick={() => setMeta("held", held.filter((x) => x.id !== h.id))} className="p-lk bad">Delete</button>
                    <button
                      onClick={async () => {
                        const rest = held.filter((x) => x.id !== h.id);
                        await setMeta("held", lines.length ? [{ id: crypto.randomUUID(), label: customer.name || "Swapped sale", lines, at: new Date().toISOString() }, ...rest] : rest);
                        setLines(h.lines);
                        setHeldOpen(false);
                      }}
                      className="p-btn"
                    >
                      Resume
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <PosCustomers open={customersOpen} onOpenChange={setCustomersOpen} storeId={device.store_id} products={products} priceOf={priceOf} showFloor={!isCashier} />

      {/* Menu */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="right" className="p-sheet sm:max-w-none">
          <SheetHeader><SheetTitle>{cashier.full_name}</SheetTitle><SheetDescription>{device.store_name}, POS {device.device_code}. Signed in as {me.username}.</SheetDescription></SheetHeader>
          <div className="p-rows mt-5">
            {[
              { label: isCashier ? "Today's sales" : "Sales by day", on: () => { setHistDay(ymd(new Date())); setHistoryOpen(true); } },
              { label: "Customers and bulk orders", on: () => setCustomersOpen(true) },
              { label: "Sync now", on: () => { void syncNow(); void checkForUpdate(); } },
              { label: "How to sell (print the sheet)", on: () => { window.open("/how-to-sell.html", "_blank"); } },
              ...(!isCashier ? [{ label: "Back to HQ", on: () => { window.location.href = "/admin"; } }] : []),
              { label: "Sign out, or switch person", on: async () => { if (await confirmAction({ title: "Sign out of this POS?", body: "The next person signs in with their own username and password.", confirm: "Sign out" })) signOutTill().catch((e) => toast.error((e as Error).message)); } },
            ].map((x) => <button key={x.label} onClick={() => { setMenuOpen(false); x.on(); }} className="p-row">{x.label}</button>)}
          </div>
          <p className="p-k p-sm mt-6 hidden lg:block">Keys: F2 search, F4 quick sale, F9 cash</p>
        </SheetContent>
      </Sheet>

      {/* Today's sales on this till */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="p-sheet sm:max-w-none">
          <SheetHeader>
            <SheetTitle>{isToday ? "Today on this POS" : new Date(histDay + "T12:00:00").toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long" })}</SheetTitle>
            <SheetDescription>{todaysSales.filter((s) => s.status === "completed").length} sale{todaysSales.filter((s) => s.status === "completed").length === 1 ? "" : "s"}{isCashier ? "" : `, ${formatPrice(todaysSales.filter((s) => s.status === "completed").reduce((t, s) => t + s.total, 0))}`}</SheetDescription>
          </SheetHeader>
          {/* Pick any day, or step one day back / forward. */}
          {!isCashier && <div className="mt-4 flex items-center gap-2">
            <button onClick={() => shiftDay(-1)} aria-label="Day before" className="p-btn" style={{ padding: "0 14px" }}><ChevronDown className="rotate-90" /></button>
            <input type="date" value={histDay} max={ymd(new Date())} onChange={(e) => e.target.value && setHistDay(e.target.value)} aria-label="Pick a day" className="flex-1" />
            <button onClick={() => shiftDay(1)} disabled={isToday} aria-label="Next day" className="p-btn" style={{ padding: "0 14px" }}><ChevronDown className="-rotate-90" /></button>
            {!isToday && <button onClick={() => setHistDay(ymd(new Date()))} className="p-lk">Today</button>}
          </div>}
          {(() => {
            const done = todaysSales.filter((s) => s.status === "completed");
            const cash = done.reduce((t, s) => t + s.payments.filter((p) => p.method === "cash").reduce((a, p) => a + p.amount, 0) - s.change_given, 0);
            const other = done.reduce((t, s) => t + s.payments.filter((p) => p.method !== "cash").reduce((a, p) => a + p.amount, 0), 0);
            return done.length && !isCashier ? (
              <div className="p-two mt-3">
                <div className="p-box" style={{ gap: 0, padding: "12px 14px" }}><span className="p-k p-sm">Cash</span><span className="p-b p-n">{formatPrice(cash)}</span></div>
                <div className="p-box" style={{ gap: 0, padding: "12px 14px" }}><span className="p-k p-sm">Transfer and card</span><span className="p-b p-n">{formatPrice(other)}</span></div>
              </div>
            ) : null;
          })()}
          <ul className="p-rows mt-3">
            {todaysSales.map((s) => (
              <li key={s.id} style={{ padding: "12px 0" }}>
                <div className="p-l1"><span className="p-b">{s.receipt_no}{s.status === "refunded" ? ", refunded" : ""}</span>{!isCashier && <span className="p-n">{formatPrice(s.total)}</span>}</div>
                <p className="p-k p-sm">{s.lines.map((l) => (l.quantity > 1 || isCashier ? `${l.name} × ${l.quantity}` : l.name)).join(", ")}</p>
                {s.sync_error && <p className="p-er">{s.sync_error}</p>}
                <div className="flex items-center justify-between gap-2">
                  <span className="p-k p-sm">{new Date(s.created_at).toLocaleTimeString("en-NG", { timeStyle: "short" })}, {s.cashier_name}</span>
                  <span className="flex items-center gap-1">
                    <span className={`p-st ${s.sync === "synced" ? "" : s.sync === "failed" ? "b" : "w"}`}>{s.sync === "synced" ? "Synced" : s.sync === "failed" ? "Problem" : "Waiting to sync"}</span>
                    {!isCashier && <button onClick={() => { setHistoryOpen(false); setReprint(s); }} className="p-lk" style={{ marginRight: -10 }}>Receipt</button>}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {todaysSales.length === 0 && <p className="p-none p-k">{isToday ? "No sales yet today." : "No sales on this day on this POS."}</p>}
          <p className="p-k p-sm mt-4">A manager does refunds in HQ.</p>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default PosSell;
