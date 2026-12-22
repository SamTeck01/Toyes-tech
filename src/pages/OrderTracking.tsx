import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import Page from "@/components/web/Page";
import { Ic } from "@/components/web/parts";
import { STAGES } from "@/components/web/stages";
import { useOrders } from "@/context/OrderContext";
import { formatPrice } from "@/lib/format";

const OrderTracking = () => {
  const { id } = useParams<{ id: string }>();
  const { getOrderById, updateOrderStatus } = useOrders();
  const order = getOrderById(id || "");

  if (!order) return (
    <Page title="Order not found | Toyes Tech">
      <div className="s-empty"><h1>We can't find that order</h1><p className="s-k">Orders show on the device they were placed on.</p><Link to="/orders" className="s-btn">Your orders</Link></div>
    </Page>
  );

  const at = STAGES.findIndex((s) => s.status === order.status);
  const confirm = () => { updateOrderStatus(order.id, "completed"); toast("Thanks for confirming"); };

  return (
    <Page title={`Order ${order.id} | Toyes Tech`}>
      <nav className="s-bc s-sm" aria-label="Where you are"><Link to="/orders">Your orders</Link><Ic n="right" /><span>{order.id}</span></nav>
      <div className="s-tl" style={{ paddingTop: 12 }}><h1>{STAGES[at]?.label}</h1><p className="s-k">Order {order.id}, placed {new Date(order.date).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}</p></div>
      <div className="s-two">
        <ol className="s-steps">
          {STAGES.map((s, i) => {
            const done = i < at || order.status === "completed";
            const now = i === at && !done;
            return (
              <li key={s.status} className={done ? "done" : now ? "now" : ""} aria-current={now ? "step" : undefined}>
                <i>{done && <Ic n="tick" />}</i>
                <span><b>{s.label}</b><small>{done ? "Done" : now ? s.body : "Not yet"}</small>
                  {now && s.status === "reached" && <button type="button" className="s-btn" onClick={confirm}>I have it</button>}</span>
              </li>
            );
          })}
        </ol>
        <div className="s-box">
          <div className="s-kv item"><span><b>{order.customer.name}</b><small>{order.customer.address}</small></span></div>
          {order.items.map((i, n) => <div key={n} className="s-kv item"><span>{i.name}{i.quantity > 1 ? ` × ${i.quantity}` : ""}{i.selectedStorage && <small>{i.selectedStorage}</small>}</span><span>{formatPrice(i.price * i.quantity)}</span></div>)}
          {order.deliveryFee != null && <div className="s-kv"><span>{order.fulfilment === "pickup" ? "Store pickup" : "Delivery"}</span><span>{order.deliveryFee ? formatPrice(order.deliveryFee) : "Free"}</span></div>}
          <div className="s-kv tot"><span>Total</span><span>{formatPrice(order.total)}</span></div>
        </div>
      </div>
    </Page>
  );
};

export default OrderTracking;
