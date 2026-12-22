import { Link } from "react-router-dom";
import type { Order } from "@/context/OrderContext";
import { formatPrice } from "@/lib/format";
import { Pic } from "./parts";
import { STAGES } from "./stages";

const OrderRow = ({ o }: { o: Order }) => {
  const n = o.items.reduce((s, i) => s + i.quantity, 0);
  return (
    <Link to={`/track/${o.id}`} className="s-ord">
      <Pic src={o.items[0]?.image ?? "/placeholder.svg"} />
      <span><b>{o.items[0]?.name}{o.items.length > 1 ? ` and ${o.items.length - 1} more` : ""}</b><small>{o.id}, {new Date(o.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, {n} item{n === 1 ? "" : "s"}</small></span>
      <span>{formatPrice(o.total)}<small>{STAGES.find((s) => s.status === o.status)?.label}</small></span>
    </Link>
  );
};

export default OrderRow;
