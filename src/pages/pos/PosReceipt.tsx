import type { LocalSale } from "@/pos/localdb";
import { STORE } from "@/config/store";

export type ReceiptStore = { address?: string | null; phone?: string | null };

const n = (v: number) => v.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3">
    <span className="text-black/85">{label}</span>
    <span className={`text-right tabular-nums ${strong ? "font-extrabold" : "font-semibold"}`}>{value}</span>
  </div>
);

const Rule = ({ dashed }: { dashed?: boolean }) => <div className={`my-2 border-t border-black ${dashed ? "border-dashed" : ""}`} />;

/**
 * 80mm thermal receipt. Thermal printers print black only, so the design comes from layout: a logo mark,
 * clean two-column details, items with quantities under their names, and a solid black total bar.
 */
const PosReceipt = ({ sale, store }: { sale: LocalSale; store?: ReceiptStore }) => {
  const paid = sale.payments.reduce((t, p) => t + p.amount, 0);
  const items = sale.lines.reduce((t, l) => t + l.quantity, 0);
  const d = new Date(sale.created_at);
  return (
    <div className="receipt mx-auto w-[280px] bg-white px-3 py-3 text-[11px] font-medium leading-snug text-black" style={{ fontFamily: "'Plus Jakarta Sans', Arial, Helvetica, sans-serif" }}>
      {/* Brand */}
      <div className="flex flex-col items-center text-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-black text-[18px] font-extrabold text-white">T.</div>
        <p className="mt-1.5 text-[16px] font-extrabold uppercase tracking-[0.18em]">{STORE.name}</p>
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-black/85">{sale.store_name}</p>
        {store?.address && <p className="mt-1 text-[10px] text-black/90">{store.address}</p>}
        <p className="text-[10px] text-black/90">{store?.phone || "08107945177, 08052783138, 07034987995"}</p>
      </div>

      <Rule dashed />

      {/* Details */}
      <div className="space-y-0.5 text-[10.5px]">
        <Row label="Receipt" value={sale.receipt_no} strong />
        <Row label="Date" value={d.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })} />
        <Row label="Time" value={d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })} />
        <Row label="Cashier" value={sale.cashier_name} />
        <Row label="Customer" value={`${sale.customer_name || "Walk-in"}${sale.customer_phone ? ` · ${sale.customer_phone}` : ""}`} />
      </div>

      <Rule dashed />

      {/* Items */}
      <div className="space-y-1.5">
        {sale.lines.map((l, i) => (
          <div key={i}>
            <p className="font-bold uppercase leading-tight">{l.name}</p>
            <div className="flex justify-between tabular-nums text-black/90">
              <span>{l.quantity} × {n(l.unit_price)}</span>
              <span className="font-bold text-black">{n(l.unit_price * l.quantity)}</span>
            </div>
          </div>
        ))}
      </div>

      <Rule dashed />

      {/* Totals */}
      <div className="space-y-0.5">
        <Row label={`Subtotal · ${items} item${items === 1 ? "" : "s"}`} value={n(sale.subtotal)} />
        {sale.discount > 0 && <Row label="Discount" value={`-${n(sale.discount)}`} />}
      </div>
      <div className="mt-1.5 flex items-center justify-between rounded-md bg-black px-2.5 py-1.5 text-white">
        <span className="text-[11px] font-bold uppercase tracking-[0.15em]">Total</span>
        <span className="text-[16px] font-extrabold tabular-nums">₦{n(sale.total)}</span>
      </div>
      <div className="mt-1.5 space-y-0.5">
        <Row label="Paid" value={n(paid)} />
        {sale.change_given > 0 && <Row label="Change" value={n(sale.change_given)} />}
      </div>

      {sale.status === "refunded" && <p className="mt-2 rounded-md border-2 border-black py-1 text-center text-[12px] font-extrabold tracking-[0.2em]">REFUNDED</p>}

      <Rule />

      {/* Footer */}
      <div className="text-center">
        <p className="text-[11px] font-bold">Thank you for your patronage!</p>
        <p className="mt-0.5 text-[10px] text-black/90">Goods bought in good condition are not refundable.</p>
        <p className="mt-2 text-[9px] font-semibold uppercase tracking-[0.25em] text-black/90">{sale.receipt_no}</p>
      </div>
    </div>
  );
};

export default PosReceipt;
