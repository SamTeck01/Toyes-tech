import { useMemo } from "react";
import { Link } from "react-router-dom";
import Page from "@/components/web/Page";
import { CATS, Card, Ic, catLink, cut, days, farDays } from "@/components/web/parts";
import { useProducts } from "@/context/ProductContext";
import { DELIVERY_ZONES, FREE_DELIVERY_THRESHOLD, whatsappLink } from "@/config/store";
import { PRICE_RANGES } from "@/lib/budgets";
import { formatPrice } from "@/lib/format";
import { getRecentlyViewed } from "@/lib/recentlyViewed";
import type { Product } from "@/data/products";

const CHECKS = [
  ["truck", "Sourced", "From trusted UK suppliers, never unknown sellers."],
  ["find", "Tested", "Screen, cameras, speakers, Face ID or fingerprint, ports and network."],
  ["zap", "Battery checked", "Shown on the product page. Below 80% is not sold."],
  ["shield", "Covered", "A Toyes Tech warranty, and 7 days to return it."],
] as const;

const FAQS = [
  ["How long does delivery take?", `${days(DELIVERY_ZONES.local.eta)} in Ilorin and the rest of Kwara, and ${farDays} in other states. Delivery starts at ${formatPrice(DELIVERY_ZONES.local.fee)} and is free from ${formatPrice(FREE_DELIVERY_THRESHOLD)}.`],
  ["What does UK-used mean?", "The device was owned in the UK before. We test every one and show its battery health on the product page."],
  ["How can I pay?", "Card, bank transfer or USSD, through Paystack."],
  ["Can I return something?", "Yes. You have 7 days from delivery to return an item that isn't right."],
];

const Index = () => {
  const { products } = useProducts();

  // One phone, one gadget, one laptop, and round again, so no department takes over.
  const popular = useMemo(() => {
    const gadgets = products.filter((p) => p.category === "Gadgets" && (p.badge || p.originalPrice));
    const lists = [products.filter((p) => p.category === "Phones"), gadgets, products.filter((p) => p.category === "Laptops")];
    const out: Product[] = [];
    for (let i = 0; i < 8; i++) lists.forEach((l) => l[i] && out.push(l[i]));
    return out.slice(0, 8);
  }, [products]);
  const recent = useMemo(
    () => getRecentlyViewed().map((id) => products.find((p) => p.id === id)).filter(Boolean).slice(0, 4) as Product[],
    [products],
  );

  return (
    <Page title="Toyes Tech | Gadgets, Phones & Laptops">
      <div className="s-hero">
        <div>
          <h1>New phones, and UK‑used ones we test first.</h1>
          <p>Phones, laptops and gadgets, delivered across Nigeria or ready to pick up in store.</p>
          <Link to="/shop?category=Phones" className="s-btn wh">Shop phones</Link>
        </div>
        <div className="s-shot"><img src="/images/products/hero-phones.jpg" alt="A hand holding up a grey Samsung phone" /></div>
      </div>

      <section className="s-sec" aria-label="Departments">
        <div className="s-tiles">
          {CATS.map((c) => <Link key={c.label} to={catLink(c)}><img src={c.image} alt="" className={cut(c.image)} /><b>{c.label}</b></Link>)}
        </div>
      </section>

      <section className="s-sec">
        <div className="s-hd"><h2>Popular right now</h2><Link to="/shop" className="s-lk">See everything</Link></div>
        <div className="s-grid s-four">{popular.map((p) => <Card key={p.id} p={p} />)}</div>
      </section>

      <section className="s-check">
        <div>
          <h2 className="s-h2">How we check every UK-used device</h2>
          <p className="s-k">UK-used should mean nearly new.</p>
          <Link to="/shop?condition=UK%20Used" className="s-btn wh">Shop UK-used</Link>
        </div>
        <ul>{CHECKS.map(([i, a, b]) => <li key={a}><Ic n={i} /><b>{a}</b><p className="s-k">{b}</p></li>)}</ul>
      </section>

      <section className="s-sec">
        <div className="s-hd"><h2>Shop by budget</h2></div>
        <div className="s-bud">
          {PRICE_RANGES.filter((r) => r.id).map((r) => {
            const n = products.filter((p) => p.price >= r.min && p.price < r.max).length;
            return <Link key={r.id} to={`/shop?price=${r.id}&sort=price-asc`}><b>{r.label}</b><span className="s-k s-sm">{n} product{n === 1 ? "" : "s"}</span></Link>;
          })}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="s-sec">
          <div className="s-hd"><h2>You looked at these</h2></div>
          <div className="s-grid">{recent.map((p) => <Card key={p.id} p={p} />)}</div>
        </section>
      )}

      <section className="s-sec s-faq">
        <div>
          <h2 className="s-h2">Questions, answered</h2>
          <a className="s-btn" href={whatsappLink("Hi Toyes Tech, I have a question.")} target="_blank" rel="noopener noreferrer"><Ic n="chat" />Chat on WhatsApp</a>
        </div>
        <div>{FAQS.map(([q, a]) => <details key={q}><summary>{q}<Ic n="plus" /></summary><p>{a}</p></details>)}</div>
      </section>
    </Page>
  );
};

export default Index;
