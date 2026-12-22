import { useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import Page from "@/components/web/Page";
import { Card, Ic, Price, catLink, catOf, condition, cut, deliveryFrom, soldOut } from "@/components/web/parts";
import { useCart } from "@/context/CartContext";
import { useProducts } from "@/context/ProductContext";
import { useReviews } from "@/context/ReviewContext";
import { useWishlist } from "@/context/WishlistContext";
import { FREE_DELIVERY_THRESHOLD, whatsappLink } from "@/config/store";
import { formatPrice } from "@/lib/format";
import { addRecentlyViewed } from "@/lib/recentlyViewed";
import type { Product } from "@/data/products";

const Stars = ({ n }: { n: number }) => (
  <span className="s-stars" role="img" aria-label={`${n} out of 5`}>{[1, 2, 3, 4, 5].map((i) => <Ic key={i} n="star" className={i <= n ? "on" : ""} />)}</span>
);

const Reviews = ({ product }: { product: Product }) => {
  const { getReviewsByProduct, addReview } = useReviews();
  const reviews = getReviewsByProduct(product.id);
  const pop = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState({ rating: 5, name: "", comment: "" });
  const [error, setError] = useState("");

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.comment.trim()) { setError("Type your name and your review."); return; }
    addReview({ productId: product.id, userName: form.name.trim(), rating: form.rating, comment: form.comment.trim() });
    setForm({ rating: 5, name: "", comment: "" });
    setError("");
    pop.current?.close();
    toast("Thanks, your review is in");
  };

  return (
    <section className="s-sec s-narrow">
      <div className="s-hd"><h2>Reviews</h2><button type="button" className="s-lk" onClick={() => pop.current?.showModal()}>Write a review</button></div>
      {reviews.length === 0 ? <p>No reviews yet. If you own one, tell others what it's like.</p> : reviews.map((r) => (
        <div key={r.id} className="s-rev">
          <Stars n={r.rating} />
          <p style={{ margin: "6px 0 2px" }}>{r.comment}</p>
          <p className="s-k s-sm">{r.userName}, {new Date(r.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p>
        </div>
      ))}
      <dialog ref={pop} className="s-pop" aria-label="Write a review" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <form onSubmit={send} noValidate>
          <h2 className="s-h3">Review the {product.name}</h2>
          <div className="s-stars" role="group" aria-label="Your rating">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} type="button" className={`s-ib ${i <= form.rating ? "on" : ""}`} aria-label={`${i} star${i === 1 ? "" : "s"}`} aria-pressed={i === form.rating} onClick={() => setForm({ ...form, rating: i })}><Ic n="star" /></button>
            ))}
          </div>
          <label className="s-f">Your name<input value={form.name} autoComplete="name" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="s-f">Your review<textarea value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} /></label>
          {error && <span className="s-er" role="alert">{error}</span>}
          <div className="s-acts"><button type="button" className="s-btn" onClick={() => pop.current?.close()}>Cancel</button><button className="s-btn wh" style={{ background: "var(--s-ink)", color: "#fff" }}>Post review</button></div>
        </form>
      </dialog>
    </section>
  );
};

const Detail = ({ product }: { product: Product }) => {
  const { products } = useProducts();
  const { addToCart } = useCart();
  const { toggleWishlist, isInWishlist } = useWishlist();
  const { getReviewsByProduct } = useReviews();
  const navigate = useNavigate();
  const [storage, setStorage] = useState(product.storageOptions?.[0]);
  const [ram, setRam] = useState(product.ramOptions?.[0]);
  const [color, setColor] = useState(product.colors?.[0]);
  const [shot, setShot] = useState(0);

  useEffect(() => addRecentlyViewed(product.id), [product.id]);

  const photos = product.images?.length ? product.images : [product.image];
  const photo = photos[shot] ?? photos[0];
  const unitPrice = product.price + (storage?.priceModifier || 0) + (ram?.priceModifier || 0);
  const was = product.originalPrice ? product.originalPrice + (unitPrice - product.price) : undefined;
  const out = soldOut(product);
  const saved = isInWishlist(product.id);
  const cat = catOf(product);
  const state = condition(product.condition);
  const reviews = getReviewsByProduct(product.id);
  const related = useMemo(() => {
    const others = products.filter((p) => p.id !== product.id && p.category === product.category);
    return [...others.filter((p) => p.subcategory === product.subcategory), ...others.filter((p) => p.subcategory !== product.subcategory)].slice(0, 4);
  }, [product, products]);

  const add = () => {
    addToCart({ ...product, price: unitPrice }, 1, unitPrice, product.condition, color?.name, storage?.capacity, ram?.capacity);
    toast("Added to your cart", { action: { label: "View cart", onClick: () => navigate("/cart") } });
  };
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: product.name, url });
      else { await navigator.clipboard.writeText(url); toast("Link copied"); }
    } catch { /* share cancelled */ }
  };

  const specs = [
    ...(product.specs ?? []),
    ...(product.category !== "Gadgets" ? [{ label: "In the box", value: `The ${product.category === "Phones" ? "phone" : "laptop"}, a charging cable and our inspection report` }] : []),
  ];
  const schema = {
    "@context": "https://schema.org", "@type": "Product", name: product.name, image: product.image,
    description: product.description || `Buy ${product.name} at Toyes Tech.`,
    brand: { "@type": "Brand", name: product.brand },
    offers: {
      "@type": "Offer", url: window.location.href, priceCurrency: "NGN", price: unitPrice,
      availability: out ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
      itemCondition: product.condition === "New" ? "https://schema.org/NewCondition" : "https://schema.org/UsedCondition",
    },
    ...(reviews.length ? { aggregateRating: { "@type": "AggregateRating", ratingValue: (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1), reviewCount: reviews.length } } : {}),
  };

  const addButton = (cls: string) => <button type="button" className={`s-btn r ${cls}`} disabled={out} onClick={add}>{out ? "Out of stock" : "Add to cart"}</button>;
  const Options = ({ label, list, picked, pick }: { label: string; list?: { capacity: string; priceModifier: number }[]; picked?: { capacity: string }; pick: (o: { capacity: string; priceModifier: number }) => void }) =>
    !list?.length ? null : (
      <div className="s-opt"><p>{label}</p><div>
        {list.map((o) => <button key={o.capacity} type="button" className="s-o" aria-pressed={picked?.capacity === o.capacity} onClick={() => pick(o)}>{o.capacity}</button>)}
      </div></div>
    );

  return (
    <Page title={`${product.name} | Toyes Tech`} bar={<><div>{formatPrice(unitPrice)}</div>{addButton("")}</>}
      head={<Helmet><meta name="description" content={schema.description} /><script type="application/ld+json">{JSON.stringify(schema)}</script></Helmet>}>
      <nav className="s-bc s-sm" aria-label="Where you are">
        <Link to={cat ? catLink(cat) : `/shop?category=${product.category}${product.subcategory ? `&type=${encodeURIComponent(product.subcategory)}` : ""}`}>{cat?.label ?? product.subcategory ?? product.category}</Link>
        <Ic n="right" /><span>{product.name}</span>
      </nav>
      <div className="s-pd">
        <div className="s-gal">
          <div className={`s-big ${cut(photo)}`}><img src={photo} alt={product.name} /></div>
          {photos.length > 1 && (
            <div className="s-th">{photos.map((src, i) => <button key={src} type="button" aria-label={`Photo ${i + 1}`} aria-pressed={i === shot} onClick={() => setShot(i)}><img src={src} alt="" /></button>)}</div>
          )}
        </div>
        <div className="s-buy">
          <p className="s-k">{[product.brand, state].filter(Boolean).join(", ")}</p>
          <h1>{product.name}</h1>
          <p><Price now={unitPrice} was={was} className="s-price block" /></p>
          {product.colors && product.colors.length > 0 && (
            <div className="s-opt"><p>Colour: <b>{color?.name}</b></p><div>
              {product.colors.map((c) => <button key={c.name} type="button" className="s-o" aria-label={c.name} aria-pressed={color?.name === c.name} onClick={() => setColor(c)}><span className="s-dot" style={{ background: c.hex }} />{c.name.split(" ")[0]}</button>)}
            </div></div>
          )}
          {Options({ label: "Memory", list: product.ramOptions, picked: ram, pick: setRam })}
          {Options({ label: "Storage", list: product.storageOptions, picked: storage, pick: setStorage })}
          <div className="s-a2">
            {addButton("full s-not-ph")}
            <a className="s-btn full" target="_blank" rel="noopener noreferrer" href={whatsappLink(`Hi Toyes Tech, is the ${product.name} (${state || "New"}, ${formatPrice(unitPrice)}) available? ${window.location.href}`)}><Ic n="chat" />Ask on WhatsApp</a>
            <div className="s-pair">
              <button type="button" className="s-lk" aria-pressed={saved} onClick={() => toggleWishlist(product)}><Ic n="heart" className={saved ? "fill-current" : ""} />{saved ? "Saved" : "Save"}</button>
              <button type="button" className="s-lk" onClick={share}><Ic n="share" />Share</button>
            </div>
          </div>
          <ul className="s-inf">
            <li><Ic n="box" /><span><b>{out ? "Out of stock" : product.stock <= 5 ? `Only ${product.stock} left` : "In stock"}</b><small>{out ? "Ask us on WhatsApp when it's back." : "Pick up in store, usually ready the same day."}</small></span></li>
            <li><Ic n="truck" /><span><b>Delivery across Nigeria</b><small>{unitPrice >= FREE_DELIVERY_THRESHOLD ? "Free on this one" : deliveryFrom(unitPrice)}. You see the date before you pay.</small></span></li>
            <li><Ic n="shield" /><span><b>{product.condition === "New" ? "Manufacturer warranty" : "Toyes Tech warranty"}</b><small>Plus 7 days to return it if it isn't right.</small></span></li>
          </ul>
        </div>
      </div>

      {(specs.length > 0 || product.description) && (
        <section className="s-sec s-narrow">
          <h2 className="s-h2">Details</h2>
          {product.description && <p>{product.description}</p>}
          {specs.map((s) => <div key={s.label} className="s-kv"><span>{s.label}</span><span>{s.value}</span></div>)}
        </section>
      )}
      <Reviews product={product} />
      {related.length > 0 && (
        <section className="s-sec"><div className="s-hd"><h2>You may also like</h2></div><div className="s-grid">{related.map((p) => <Card key={p.id} p={p} />)}</div></section>
      )}
    </Page>
  );
};

const ProductDetail = () => {
  const { id } = useParams();
  const { products } = useProducts();
  const product = products.find((p) => p.id === id);
  if (!product) return (
    <Page title="Not found | Toyes Tech">
      <div className="s-empty"><h1>We can't find that product</h1><p className="s-k">It may have been sold or removed.</p><Link to="/shop" className="s-btn">See everything</Link></div>
    </Page>
  );
  // A new product starts fresh, so the last one's colour and storage never carry over.
  return <Detail key={product.id} product={product} />;
};

export default ProductDetail;
