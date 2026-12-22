import { Link } from "react-router-dom";
import Page from "@/components/web/Page";
import OrderRow from "@/components/web/OrderRow";
import { useOrders } from "@/context/OrderContext";

const Orders = () => {
  const { orders } = useOrders();
  return (
    <Page title="Your orders | Toyes Tech">
      {orders.length ? (
        <><div className="s-tl"><h1>Your orders</h1></div><div style={{ maxWidth: 760 }}>{orders.map((o) => <OrderRow key={o.id} o={o} />)}</div></>
      ) : (
        <div className="s-empty"><h1>No orders yet</h1><p className="s-k">Orders you place on this device show here, with where they are.</p><Link to="/shop" className="s-btn">Start shopping</Link></div>
      )}
    </Page>
  );
};

export default Orders;
