import { useMemo } from "react";
import { Link } from "react-router-dom";
import Page from "@/components/web/Page";
import { Card, Ic, Pic, condition, deliveryFrom } from "@/components/web/parts";
import { useCart } from "@/context/CartContext";
import { useProducts } from "@/context/ProductContext";
import { formatPrice } from "@/lib/format";

const Cart = () => {
  const { items, updateQuantity, removeFromCart, totalPrice, totalItems } = useCart();
  const { products } = useProducts();
  // Cheap gadgets that pair with what's in the cart and aren't already in it.
  const extras = useMemo(() => {
    const has = new Set(items.map((i) => i.product.id));
    return products.filter((p) => p.category === "Gadgets" && p.price <= 60000 && p.inStock && !has.has(p.id)).sort((a, b) => a.price - b.price).slice(0, 3);
  }, [items, products]);

  if (!items.length) return (
    <Page title="Your cart | Toyes Tech">
      <div className="s-empty"><h1>Your cart is empty</h1><p className="s-k">Anything you add will wait here for you.</p><Link to="/shop" className="s-btn r">Start shopping</Link></div>
    </Page>
  );

  return (
    <Page title="Your cart | Toyes Tech" bar={<><div>{formatPrice(totalPrice)}</div><Link to="/checkout" className="s-btn r">Checkout</Link></>}>
      <div className="s-tl"><h1>Your cart</h1></div>
      <div className="s-two">
        <div>
          {items.map((i) => (
            <div key={i.cartItemId} className="s-it">
              <Link to={`/product/${i.product.id}`} aria-label={i.product.name}><Pic src={i.product.image} /></Link>
              <div className="m">
                <b>{i.product.name}</b>
                <p className="s-k s-sm">{[condition(i.condition), i.selectedStorage, i.selectedRAM && `${i.selectedRAM} RAM`, i.selectedColor].filter(Boolean).join(", ")}</p>
                <div className="s-q">
                  <button type="button" aria-label={`One fewer ${i.product.name}`} onClick={() => updateQuantity(i.cartItemId, i.quantity - 1)}><Ic n="minus" /></button>
                  <span>{i.quantity}</span>
                  <button type="button" aria-label={`One more ${i.product.name}`} onClick={() => updateQuantity(i.cartItemId, i.quantity + 1)}><Ic n="plus" /></button>
                </div>
              </div>
              <div className="rt"><span>{formatPrice(i.unitPrice * i.quantity)}</span><button type="button" aria-label={`Remove ${i.product.name}`} onClick={() => removeFromCart(i.cartItemId)}><Ic n="trash" />Remove</button></div>
            </div>
          ))}
          {extras.length > 0 && (
            <section style={{ paddingTop: 40 }}>
              <h2 className="s-h3" style={{ paddingBottom: 14 }}>Goes well with it</h2>
              <div className="s-grid three">{extras.map((p) => <Card key={p.id} p={p} />)}</div>
            </section>
          )}
        </div>
        <div className="s-box">
          <div className="s-kv"><span>{totalItems} item{totalItems === 1 ? "" : "s"}</span><span>{formatPrice(totalPrice)}</span></div>
          <div className="s-kv"><span>Delivery</span><span>{deliveryFrom(totalPrice)}</span></div>
          <div className="s-kv tot"><span>Total so far</span><span>{formatPrice(totalPrice)}</span></div>
          <Link to="/checkout" className="s-btn r full s-not-ph" style={{ marginTop: 8 }}>Checkout</Link>
          <p className="s-k s-sm" style={{ marginTop: 14 }}>Card, bank transfer or USSD, through Paystack.</p>
        </div>
      </div>
    </Page>
  );
};

export default Cart;
