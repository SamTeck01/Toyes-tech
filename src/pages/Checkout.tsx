import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Page from "@/components/web/Page";
import { Ic, condition, days } from "@/components/web/parts";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { useOrders } from "@/context/OrderContext";
import { useProducts } from "@/context/ProductContext";
import { NIGERIAN_STATES, PICKUP_LOCATIONS, deliveryQuote, FREE_DELIVERY_THRESHOLD } from "@/config/store";
import { formatPrice } from "@/lib/format";
import { normalisePhone } from "@/lib/phone";

type Fulfilment = "delivery" | "pickup";
type Field = "email" | "phone" | "firstName" | "lastName" | "address" | "city" | "state";

const Checkout = () => {
  const { items, totalPrice, clearCart } = useCart();
  const { addOrder } = useOrders();
  const { adjustStock } = useProducts();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [fulfilment, setFulfilment] = useState<Fulfilment>("delivery");
  const [pickupId, setPickupId] = useState(PICKUP_LOCATIONS[0].id);
  const [form, setForm] = useState<Record<Field, string>>({
    email: user?.email ?? "",
    phone: user?.phone ?? "",
    firstName: user?.name.split(" ")[0] ?? "",
    lastName: user?.name.split(" ").slice(1).join(" ") ?? "",
    address: user?.address ?? "",
    city: user?.city ?? "",
    state: user?.state ?? "",
  });
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [orderId, setOrderId] = useState("");

  useEffect(() => {
    if (items.length === 0 && !orderId) navigate("/cart");
  }, [items, orderId, navigate]);

  const quote = form.state ? deliveryQuote(form.state, totalPrice) : null;
  const deliveryFee = fulfilment === "pickup" ? 0 : quote?.fee ?? 0;
  const grandTotal = totalPrice + deliveryFee;
  const pickup = PICKUP_LOCATIONS.find((l) => l.id === pickupId)!;

  // In the order the boxes appear, so the first wrong one gets the focus.
  const errors = useMemo(() => {
    const e: Partial<Record<Field, string>> = {};
    if (!form.firstName.trim()) e.firstName = "Type your first name.";
    if (!form.lastName.trim()) e.lastName = "Type your last name.";
    if (!form.phone.trim()) e.phone = "Type your phone number.";
    else if (!normalisePhone(form.phone)) e.phone = "Check this number. It should look like 0803 123 4567.";
    if (!form.email.trim()) e.email = "Type your email.";
    else if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = "Check this email. It should look like name@email.com.";
    if (fulfilment === "delivery") {
      if (form.address.trim().length < 5) e.address = "Type your street address.";
      if (!form.city.trim()) e.city = "Type your city or town.";
      if (!form.state) e.state = "Choose your state.";
    }
    return e;
  }, [form, fulfilment]);

  const show = (f: Field) => ((touched[f] && form[f].trim()) || submitted) && errors[f];
  const set = (f: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((p) => ({ ...p, [f]: e.target.value }));
  const blur = (f: Field) => () => setTouched((t) => ({ ...t, [f]: true }));

  const pay = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const first = (Object.keys(errors) as Field[])[0];
    if (first) {
      document.getElementById(`f-${first}`)?.focus();
      return;
    }
    setIsPaying(true);
    // Simulated Paystack payment — replace with Paystack Inline once live keys are added.
    setTimeout(() => {
      const id = addOrder({
        items: items.map((i) => ({
          id: i.product.id,
          name: i.product.name,
          price: i.unitPrice || i.product.price,
          quantity: i.quantity,
          image: i.product.image,
          selectedStorage: i.selectedStorage,
        })),
        subtotal: totalPrice,
        deliveryFee,
        total: grandTotal,
        fulfilment,
        customer: {
          name: `${form.firstName.trim()} ${form.lastName.trim()}`,
          email: form.email.trim(),
          phone: normalisePhone(form.phone) ?? form.phone,
          address: fulfilment === "pickup" ? `Pickup: ${pickup.name}, ${pickup.address}` : `${form.address}, ${form.city}, ${form.state}`,
        },
      });
      items.forEach((i) => adjustStock(i.product.id, -i.quantity)); // online and in-store share one stock count
      setOrderId(id);
      clearCart();
      setIsPaying(false);
      window.scrollTo(0, 0);
    }, 1800);
  };

  if (orderId) return (
    <Page title="Order placed | Toyes Tech">
      <div className="s-empty">
        <span className="s-tick"><Ic n="tick" /></span>
        <h1>Order placed</h1>
        <p className="s-k">
          Thanks, {form.firstName.trim()}. Your order number is <b style={{ color: "var(--s-ink)" }}>{orderId}</b>.{" "}
          {fulfilment === "pickup"
            ? `Pick it up at ${pickup.name}, ${pickup.address}. Bring your order number.`
            : `It should reach ${form.city.trim()}, ${form.state} in ${days(quote?.eta ?? "")}.`}
        </p>
        <div className="s-acts"><Link to={`/track/${orderId}`} className="s-btn">Track your order</Link><Link to="/shop" className="s-btn">Keep shopping</Link></div>
      </div>
    </Page>
  );

  const fee = fulfilment === "pickup" ? "Free" : quote ? `${quote.free ? "Free" : formatPrice(quote.fee)}, ${days(quote.eta)}` : totalPrice >= FREE_DELIVERY_THRESHOLD ? "Free" : "Choose a state";
  const summary = (
    <>
      <b>Your order</b>
      <div style={{ marginTop: 12 }}>
        {items.map((i) => (
          <div key={i.cartItemId} className="s-kv item">
            <span>{i.product.name}{i.quantity > 1 ? ` × ${i.quantity}` : ""}<small>{[condition(i.condition), i.selectedStorage, i.selectedRAM && `${i.selectedRAM} RAM`, i.selectedColor].filter(Boolean).join(", ")}</small></span>
            <span>{formatPrice(i.unitPrice * i.quantity)}</span>
          </div>
        ))}
        <div className="s-kv"><span>{fulfilment === "pickup" ? "Store pickup" : "Delivery"}</span><span>{fee}</span></div>
        <div className="s-kv tot"><span>Total</span><span>{formatPrice(grandTotal)}</span></div>
      </div>
    </>
  );
  const err = (f: Field) => (show(f) ? <span id={`e-${f}`} className="s-er" role="alert">{errors[f]}</span> : null);
  const attrs = (f: Field) => ({ id: `f-${f}`, value: form[f], onChange: set(f), onBlur: blur(f), "aria-invalid": !!show(f), "aria-describedby": show(f) ? `e-${f}` : undefined, className: show(f) ? "bad" : "" });
  const input = (f: Field, label: string, autoComplete: string, type = "text", cls = "") => (
    <label className={`s-f ${cls}`}>{label}<input {...attrs(f)} type={type} autoComplete={autoComplete} />{err(f)}</label>
  );

  return (
    <Page title="Checkout | Toyes Tech" bare>
      <div className="s-tl"><h1>Checkout</h1></div>
      <div className="s-two">
        <form onSubmit={pay} noValidate>
          <fieldset>
            <legend>Your details</legend>
            {!user && <p className="s-k s-sm"><Link to="/account" className="underline underline-offset-4">Sign in</Link> to fill this in for you.</p>}
            <div className="s-ff">
              {input("firstName", "First name", "given-name")}
              {input("lastName", "Last name", "family-name")}
              {input("phone", "Phone number", "tel", "tel")}
              {input("email", "Email", "email", "email")}
            </div>
          </fieldset>
          <fieldset>
            <legend>How should you get it?</legend>
            <div className="s-way">
              {([["delivery", "Deliver to me", totalPrice >= FREE_DELIVERY_THRESHOLD ? "Free on this order" : "The fee depends on your state"], ["pickup", "Pick up in store", "Free, usually ready the same day"]] as const).map(([v, t, sub]) => (
                <label key={v} className={fulfilment === v ? "on" : ""}><input type="radio" name="way" checked={fulfilment === v} onChange={() => setFulfilment(v)} /><span><b>{t}</b><small>{sub}</small></span></label>
              ))}
            </div>
            {fulfilment === "delivery" ? (
              <div className="s-ff">
                {input("address", "Street address", "street-address", "text", "full")}
                {input("city", "City or town", "address-level2")}
                <label className="s-f">State
                  <select {...attrs("state")} autoComplete="address-level1"><option value="">Choose a state</option>{NIGERIAN_STATES.map((s) => <option key={s}>{s}</option>)}</select>{err("state")}
                </label>
              </div>
            ) : PICKUP_LOCATIONS.length > 1 ? (
              <div className="s-way" style={{ marginTop: 16 }}>
                {PICKUP_LOCATIONS.map((l) => (
                  <label key={l.id} className={pickupId === l.id ? "on" : ""}><input type="radio" name="store" checked={pickupId === l.id} onChange={() => setPickupId(l.id)} /><span><b>{l.name}</b><small>{l.address}. {days(l.hours)}</small></span></label>
                ))}
              </div>
            ) : (
              <div className="s-kv item" style={{ marginTop: 16 }}><span><b>{pickup.name}</b><small>{pickup.address}</small></span><span className="s-k s-sm">{days(pickup.hours)}</span></div>
            )}
          </fieldset>
          <div className="s-box s-only-b" style={{ marginBottom: 20 }}>{summary}</div>
          <button className="s-btn r full" disabled={isPaying}>{isPaying ? "Opening payment…" : `Pay ${formatPrice(grandTotal)}`}</button>
          <p className="s-k s-sm" style={{ marginTop: 12 }}>You finish the payment in a secure Paystack window. Card, bank transfer or USSD.</p>
        </form>
        <div className="s-box s-not-ph">{summary}</div>
      </div>
    </Page>
  );
};

export default Checkout;
