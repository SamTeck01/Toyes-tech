import { useEffect, useId, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/lib/format";
import { parse, selectAllOnFocus, nairaInWords, MAX_PRICE } from "@/components/MoneyInput";
import type { NetStatus } from "@/lib/supabase";
import { AlertTriangle, Cash, Check, ChevronDown, ChevronRight, CreditCard, Offline, Package, Receipt, Search, Smartphone, TrendingDown, X, type LucideIcon } from "@/components/icons";
import PickerBase, { type PickerOption } from "./Picker";

/** HQ's own parts (owner and managers). The POS keeps using ./kit, so changing these never changes the till. */

const ICONS = { Stock: Package, chev: ChevronRight, x: X, find: Search, warn: AlertTriangle, tick: Check, low: TrendingDown, off: Offline };
export type QIcon = keyof typeof ICONS;
export const Ic = ({ n, className }: { n: QIcon; className?: string }) => { const I = ICONS[n]; return <I aria-hidden="true" className={cn("q-ic", className)} />; };

export const cls = { go: "q-btn go", plain: "q-btn", quiet: "q-btn q", bad: "q-btn q bad" };
export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-NG")} ${n === 1 ? one : many}`;
/** "Lekki Store" reads as "Lekki" in lists, as people say it. */
export const shortStore = (name: string) => name.replace(/\s+store$/i, "");
export const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";
export const clock = (d: string | Date) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const dayMonth = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
/** 13,321,000 → "13.3m" for the labels above bars. */
export const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));
/** Long amounts drop a size so a price is never cut off. */
export const lenCls = (v: number) => (formatPrice(v).length > 11 ? "len" : "");

/** True while the server can't be reached. */
export const useOffline = () => {
  const [down, setDown] = useState(typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const net = (e: Event) => setDown((e as CustomEvent<NetStatus>).detail === "down");
    const off = () => setDown(true), on = () => setDown(false);
    window.addEventListener("toyes-net", net); window.addEventListener("offline", off); window.addEventListener("online", on);
    return () => { window.removeEventListener("toyes-net", net); window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, []);
  return down;
};

export const Top = ({ title, sub, back, asOf, children }: { title: ReactNode; sub?: ReactNode; back?: string; asOf?: Date | null; children?: ReactNode }) => {
  const offline = useOffline();
  const line = offline ? <span role="alert" className="q-off"><Ic n="off" />{asOf ? `Offline, as of ${clock(asOf)}` : "Offline. Check the internet."}</span> : sub;
  return (
    <header className="q-top">
      {back && <Link to={back} className="q-back" aria-label="Back"><Ic n="chev" /></Link>}
      <div className="q-tt"><h1>{title}</h1>{line && <small>{line}</small>}</div>
      {children}
    </header>
  );
};

type Span = { s?: number; m?: number; o?: number };
export const span = ({ s, m, o }: Span) => ({ ...(s ? { "--s": s } : {}), ...(m ? { "--m": m } : {}), ...(o ? { "--o": o } : {}) }) as CSSProperties;
/** `fold`: on a phone the box starts closed and opens with a tap, so long pages stay short. Laptops always show it. */
export const Box = ({ s, m, o, className, children, title, action, icon: I, fold, id }: Span & { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode; icon?: LucideIcon; fold?: ReactNode | true; id?: string }) => {
  const asked = !!id && window.location.hash === `#${id}`;
  const [open, setOpen] = useState(asked);
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (asked) box.current?.scrollIntoView({ block: "center" }); }, [asked]);
  const name = <>{I && <i className="q-ico"><I /></i>}<h2>{title}</h2></>;
  return (
    <section ref={box} id={id} className={cn("q-p", title && "li", fold && "fold", open && "open", className)} style={span({ s, m, o })}>
      {title && (
        <div className={cn("q-hd", fold && "q-lap")}><div className="q-nm">{name}</div>{action}</div>
      )}
      {fold && <button type="button" className="q-hd q-fold" aria-expanded={open} onClick={() => setOpen(!open)}><span className="q-nm">{name}</span>{fold !== true && !open && <span className="q-k">{fold}</span>}<ChevronDown className="q-ic" /></button>}
      <div className="q-bd">{fold && action && <div className="q-fact">{action}</div>}{children}</div>
    </section>
  );
};

export const Row = ({ a, b, v, to, onClick, lead, icon: I, tone }: { icon?: LucideIcon; tone?: "bad" | "low"; a: ReactNode; b?: ReactNode; v?: ReactNode; to?: string; onClick?: () => void; lead?: ReactNode }) => {
  const inner = <>{lead}{I && <i className={cn("q-ico", tone)}><I /></i>}<span className="q-l"><b>{a}</b>{b && <small>{b}</small>}</span>{v !== undefined && <span className="q-v">{v}</span>}{(to || onClick) && <Ic n="chev" />}</>;
  return <li>{to ? <Link to={to} className="q-r">{inner}</Link> : onClick ? <button type="button" onClick={onClick} className="q-r">{inner}</button> : <div className="q-r">{inner}</div>}</li>;
};
export const KV = ({ k, children, item, icon: I }: { icon?: LucideIcon; k: ReactNode; children: ReactNode; item?: boolean }) => <div className={cn("q-kv", item && "item")}>{I ? <span className="q-ki"><I />{k}</span> : <span>{k}</span>}<span>{children}</span></div>;
export const Note = ({ good, children }: { good?: boolean; children: ReactNode }) => <div className={cn("q-note", good && "y")}><Ic n={good ? "tick" : "warn"} /><div className="min-w-0">{children}</div></div>;
export const Status = ({ kind, children }: { kind: "out" | "low" | "good"; children: ReactNode }) => <span className={cn("q-st", { out: "o", low: "w", good: "y" }[kind])}><Ic n={({ out: "x", low: "low", good: "tick" } as const)[kind]} />{children}</span>;
export const StockStatus = ({ qty, low }: { qty: number; low: number }) => qty < 0 ? <Status kind="out">{qty}, needs a count</Status> : qty === 0 ? <Status kind="out">Out of stock</Status> : qty <= low ? <Status kind="low">Only {qty} left</Status> : <>{qty} left</>;

export const Seg = <T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) => (
  <div className="q-seg" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>
);

/** Dropdown. `bare` is the header version: white on a laptop, plain text on a phone. */
export const Pick = ({ bare, className, ...p }: { value: string; onChange: (v: string) => void; options: PickerOption[]; label: string; placeholder?: string; disabled?: boolean; bare?: boolean; className?: string }) => (
  <PickerBase {...p} ariaLabel={p.label} className={cn("font-medium shadow-none", bare ? "w-auto max-w-[220px] gap-3 rounded-xl border-0 px-[18px] pr-3.5 max-[899px]:max-w-[46vw] max-[899px]:bg-transparent max-[899px]:px-1.5" : "mt-1.5 h-[50px] border-[#CFCBC4] text-base font-normal", className)} />
);

export const Panel = ({ open, onClose, title, sub, children }: { open: boolean; onClose: () => void; title: ReactNode; sub?: ReactNode; children: ReactNode }) => (
  <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
    <Dialog.Portal>
      <Dialog.Overlay className="q-veil" />
      <Dialog.Content className="q-sheet" {...(sub ? {} : { "aria-describedby": undefined })}>
        <div className="q-hd"><Dialog.Title style={{ fontSize: 19 }}>{title}</Dialog.Title><Dialog.Close className="q-x" aria-label="Close"><Ic n="x" /></Dialog.Close></div>
        {sub && <Dialog.Description className="q-k">{sub}</Dialog.Description>}
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);

export const Field = ({ label, className, state, ...p }: { label: ReactNode; state?: "missing" | "wrong" | "" | false } & InputHTMLAttributes<HTMLInputElement>) => (
  <label className={cn("q-label", className)}>{label}<input {...p} aria-invalid={state === "wrong" || undefined} className={cn("q-f", state === "missing" && "m", state === "wrong" && "x")} /></label>
);
/** Naira (or a plain count) with commas while typing; accepts 5k and 2m like the till does. */
export const Money = ({ label, value, onChange, state, words, max = MAX_PRICE, placeholder, autoFocus, className }: { label: ReactNode; value: number; onChange: (n: number) => void; state?: "missing" | "wrong" | "" | false; words?: boolean; max?: number; placeholder?: string; autoFocus?: boolean; className?: string }) => {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="q-label">{label}</label>
      <input id={id} inputMode="numeric" autoComplete="off" autoFocus={autoFocus} placeholder={placeholder} aria-invalid={state === "wrong" || undefined} value={value ? value.toLocaleString("en-NG") : ""} onChange={(e) => { const v = parse(e.target.value); if (v <= max) onChange(v); }} {...selectAllOnFocus} className={cn("q-f", state === "missing" && "m", state === "wrong" && "x")} />
      {words && value > 0 && <small className="mt-1">{nairaInWords(value)}</small>}
    </div>
  );
};

export const Blocks = ({ rows = 4 }: { rows?: number }) => <div aria-busy="true" aria-label="Loading" className="py-3">{Array.from({ length: rows }, (_, i) => <span key={i} className="q-sk" style={{ height: 38, margin: "12px 0" }} />)}</div>;
export const Failed = ({ what, retry }: { what: string; retry: () => void }) => <div className="q-empty" role="alert"><b>Couldn't load {what.toLowerCase()}</b><p className="q-k">Check your internet, then try again.</p><button onClick={retry} className="q-btn q mt-4">Try again</button></div>;
export const Empty = ({ title, children }: { title: ReactNode; children?: ReactNode }) => <div className="q-empty"><b>{title}</b>{children && <p className="q-k">{children}</p>}</div>;

export type Bar = { key: string; label: string; long: string; value: number; sales?: number; now?: boolean };
/** Bars you can tap for the full amount. Today is the only red one. */
export const Bars = ({ bars, picked, onPick }: { bars: Bar[]; picked: string; onPick: (k: string) => void }) => {
  const top = Math.max(1, ...bars.map((b) => b.value));
  const many = bars.length > 14;
  const step = many ? Math.ceil(bars.length / 6) : bars.length > 8 ? 2 : 1;
  return (
    <div className={cn("q-bars", bars.length > 8 && "many")}>
      {bars.map((b, i) => (
        <button key={b.key} type="button" className={b.now ? "now" : ""} aria-pressed={picked === b.key} aria-label={`${b.long}, ${formatPrice(b.value)}`} onClick={() => onPick(picked === b.key ? "" : b.key)}>
          <span>{many ? "" : short(b.value)}</span>
          <i style={{ height: `${Math.max(1, (b.value / top) * (bars.length > 14 ? 84 : 76)).toFixed(1)}%` }} />
          <span>{b.now && !many ? "Today" : (bars.length - 1 - i) % step === 0 ? b.label : ""}</span>
        </button>
      ))}
    </div>
  );
};
export const Lines = ({ rows }: { rows: { label: string; sub?: string; value: number }[] }) => {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return <ul className="q-hb">{rows.map((r) => <li key={r.label}><div><span className="min-w-0">{r.label}{r.sub && <span className="q-k"> {r.sub}</span>}</span><span className="q-v">{formatPrice(r.value)}</span></div><i style={{ width: `${(r.value / top) * 100}%` }} /></li>)}</ul>;
};
export const PAY = [["card", "Card", "#111114"], ["cash", "Cash", "#8F8A82"], ["transfer", "Transfer", "#CFCBC4"]] as const;
/** The icon for how a sale was paid. Split payments get the receipt. */
export const payIcon = (methods: { method: string }[]): LucideIcon => {
  const all = new Set(methods.map((m) => m.method));
  if (all.size !== 1) return Receipt;
  return all.has("cash") ? Cash : all.has("card") ? CreditCard : Smartphone;
};
