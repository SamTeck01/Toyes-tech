import { useEffect, useId, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/lib/format";
import { parse, selectAllOnFocus, nairaInWords, MAX_PRICE } from "@/components/MoneyInput";
import type { NetStatus } from "@/lib/supabase";
import PickerBase, { type PickerOption } from "./Picker";

/** HQ's own parts (owner and managers). The POS keeps using ./kit, so changing these never changes the till. */

const PATHS = {
  Home: "M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z",
  Sales: "M6 3.5h12v17l-3-2-3 2-3-2-3 2zM9.5 8.5h5M9.5 12.5h5",
  Reports: "M5 20V11M12 20V4M19 20v-6",
  Stock: "m12 3.5 8 4.3v8.4l-8 4.3-8-4.3V7.8zM4 7.8l8 4.3 8-4.3M12 12.1v8.4",
  Customers: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.8 3.7-5.5 7.5-5.5s6.7 1.7 7.5 5.5",
  Staff: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 16.5c.6-1.7 2-2.2 4-2.2s3.4.5 4 2.2",
  More: "M4 7h16M4 12h16M4 17h16",
  chev: "m9 6 6 6-6 6",
  x: "M6 6l12 12M18 6 6 18",
  find: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
  warn: "M12 4 2.5 20h19zM12 10v4M12 17v.01",
  tick: "M4 12.5l5 5L20 6.5",
  low: "M4 7l6 6 4-4 6 7M20 11v5h-5",
  off: "M4 4l16 16M12 19h.01M8.500 15.500a5 5 0 0 1 5.500-1M5 12a10 10 0 0 1 4-2.400M12.500 9a10 10 0 0 1 6.500 3M2.500 8.500A14 14 0 0 1 6 6.200M10 5.100a14 14 0 0 1 11.500 3.400",
  pos: "M5.5 5h13a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8.5 20h7M12 16.5V20",
};
export type QIcon = keyof typeof PATHS;
export const Ic = ({ n, className }: { n: QIcon; className?: string }) => <svg aria-hidden="true" viewBox="0 0 24 24" className={cn("q-ic", className)}><path d={PATHS[n]} /></svg>;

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
export const Box = ({ s, m, o, className, children, title, action }: Span & { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode }) => (
  <section className={cn("q-p", title && "li", className)} style={span({ s, m, o })}>
    {title && <div className="q-hd"><h2>{title}</h2>{action}</div>}
    {children}
  </section>
);

export const Row = ({ a, b, v, to, onClick, lead }: { a: ReactNode; b?: ReactNode; v?: ReactNode; to?: string; onClick?: () => void; lead?: ReactNode }) => {
  const inner = <>{lead}<span className="q-l"><b>{a}</b>{b && <small>{b}</small>}</span>{v !== undefined && <span className="q-v">{v}</span>}{(to || onClick) && <Ic n="chev" />}</>;
  return <li>{to ? <Link to={to} className="q-r">{inner}</Link> : onClick ? <button type="button" onClick={onClick} className="q-r">{inner}</button> : <div className="q-r">{inner}</div>}</li>;
};
export const KV = ({ k, children, item }: { k: ReactNode; children: ReactNode; item?: boolean }) => <div className={cn("q-kv", item && "item")}><span>{k}</span><span>{children}</span></div>;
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
