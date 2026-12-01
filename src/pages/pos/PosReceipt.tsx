import type { LocalSale } from "@/pos/localdb";
import { STORE } from "@/config/store";

export type ReceiptStore = { address?: string | null; phone?: string | null };

const n = (v: number) => v.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 80mm thermal receipt. Thermal printers print thin grey text faintly, so everything is bold, black,
 * a sans-serif face and a size that stays readable: the same clarity as the shop's old POS.
 */
const PosReceipt = ({ sale, store }: { sale: LocalSale; store?: ReceiptStore }) => {
  const paid = sale.payments.reduce((t, p) => t + p.amount, 0);
  return (
    <div className="receipt mx-auto w-[300px] bg-white px-3 py-4 text-[13px] font-semibold leading-snug text-black" style={{ fontFamily: "Arial, Helvetica, sans-serif" }}>
      <div className="text-center">
        <p className="text-[22px] font-extrabold uppercase leading-tight tracking-wide">{STORE.name}</p>
        <p className="text-[15px] font-bold">{sale.store_name}</p>
        {store?.address && <p>{store.address}</p>}
        <p>{store?.phone || STORE.phoneDisplay}</p>
      </div>

      <div className="mt-3 space-y-0.5 text-center">
        <p>Receipt No: <b>{sale.receipt_no}</b></p>
        <p>Date: {new Date(sale.created_at).toLocaleString("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
        <p>Cashier: {sale.cashier_name}</p>
        <p>Customer: {sale.customer_name || "Walk-in Client"}{sale.customer_phone ? ` (${sale.customer_phone})` : ""}</p>
      </div>

      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="border-y-2 border-black text-left text-[12px] font-extrabold">
            <th className="py-1 pr-1">Description</th>
            <th className="px-1 py-1 text-center">Qty</th>
            <th className="px-1 py-1 text-right">Price</th>
            <th className="py-1 pl-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l, i) => (
            <tr key={i} className="border-b border-dashed border-black align-top">
              <td className="py-1.5 pr-1 font-bold uppercase">{l.name}</td>
              <td className="px-1 py-1.5 text-center">{l.quantity}</td>
              <td className="px-1 py-1.5 text-right tabular-nums">{n(l.unit_price)}</td>
              <td className="py-1.5 pl-1 text-right tabular-nums">{n(l.unit_price * l.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-2 space-y-1">
        <div className="flex justify-between"><span>Total</span><span className="tabular-nums">{n(sale.subtotal)}</span></div>
        {sale.discount > 0 && <div className="flex justify-between"><span>Discount</span><span className="tabular-nums">-{n(sale.discount)}</span></div>}
        <div className="flex justify-between border-y-2 border-black py-1 text-[17px] font-extrabold"><span>GRAND TOTAL</span><span className="tabular-nums">₦{n(sale.total)}</span></div>
        <div className="flex justify-between"><span>Amount paid</span><span className="tabular-nums">{n(paid)}</span></div>
        {sale.change_given > 0 && <div className="flex justify-between"><span>Change</span><span className="tabular-nums">{n(sale.change_given)}</span></div>}
      </div>

      {sale.status === "refunded" && <p className="mt-2 border-2 border-black py-1 text-center text-[15px] font-extrabold">*** REFUNDED ***</p>}

      <div className="mt-4 text-center">
        <p className="font-bold">Thank you for your patronage!</p>
        <p className="mt-1 text-[14px] font-bold">Goods bought in good condition are not refundable</p>
      </div>
    </div>
  );
};

export default PosReceipt;
