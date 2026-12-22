import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import Page from "@/components/web/Page";
import { CATS, Card, Ic, condition as conditionName } from "@/components/web/parts";
import { useProducts } from "@/context/ProductContext";
import { whatsappLink } from "@/config/store";
import { PRICE_RANGES } from "@/lib/budgets";
import { searchProducts } from "@/lib/search";

const SORTS = [["", "Popular first"], ["price-asc", "Cheapest first"], ["price-desc", "Dearest first"], ["name", "Name, A to Z"]];

const Shop = () => {
  const { products } = useProducts();
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) || "";
  const query = get("q"), category = get("category"), condition = get("condition"), brand = get("brand"), type = get("type"), price = get("price"), sort = get("sort");
  const inStockOnly = get("stock") === "1";

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  // "Used" (used in Nigeria) is not UK-used, so it gets its own choice when the shop has any.
  const conditions = ["New", "UK Used", "Used"].filter((c) => products.some((p) => p.condition === c));

  const list = useMemo(() => {
    const range = PRICE_RANGES.find((r) => r.id === price) ?? PRICE_RANGES[0];
    // With a search term, start from relevance-ranked matches (typo-tolerant, understands synonyms).
    const base = query.trim() ? searchProducts(products, query) : products;
    const found = base.filter((p) =>
      (!category || p.category === category) && (!condition || p.condition === condition) && (!brand || p.brand === brand) &&
      (!type || p.subcategory === type) && p.price >= range.min && p.price < range.max && (!inStockOnly || (p.inStock && p.stock > 0)));
    if (sort === "price-asc") found.sort((a, b) => a.price - b.price);
    if (sort === "price-desc") found.sort((a, b) => b.price - a.price);
    if (sort === "name") found.sort((a, b) => a.name.localeCompare(b.name));
    return found;
  }, [query, category, condition, brand, type, price, inStockOnly, sort, products]);

  const department = CATS.find((c) => c.category === category && c.type === type)?.label || type || category;
  const title = query ? `“${query}”` : department || brand || (condition === "UK Used" ? "UK-used" : "Everything");
  // Filters that only come from links still show, so nobody wonders why the list is short.
  const extra = [
    query && department && { key: type ? "type" : "category", label: department },
    brand && title !== brand && { key: "brand", label: brand },
    inStockOnly && { key: "stock", label: "In stock" },
  ].filter(Boolean) as { key: string; label: string }[];

  return (
    <Page title={`${title} | Toyes Tech`}>
      <div className="s-tl"><h1>{title}</h1><p className="s-k" role="status">{list.length} product{list.length === 1 ? "" : "s"}</p></div>
      <div className="s-fl">
        {["", ...conditions].map((c) => (
          <button key={c} type="button" className="s-chip" aria-pressed={condition === c} onClick={() => set("condition", c)}>{c ? conditionName(c) : "All"}</button>
        ))}
        {extra.map((f) => <button key={f.key} type="button" className="s-chip" aria-label={`Remove ${f.label}`} onClick={() => set(f.key, "")}>{f.label}<Ic n="x" /></button>)}
        <span className="s-sel first">
          <select aria-label="Budget" value={price} onChange={(e) => set("price", e.target.value)}>{PRICE_RANGES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select><Ic n="down" />
        </span>
        <span className="s-sel">
          <select aria-label="Sort" value={sort} onChange={(e) => set("sort", e.target.value)}>{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select><Ic n="down" />
        </span>
      </div>
      {list.length ? <div className="s-grid">{list.map((p) => <Card key={p.id} p={p} />)}</div> : (
        <div className="s-empty">
          <h2>Nothing matches that</h2>
          <p className="s-k">Try another budget, or ask us on WhatsApp and we'll look for it.</p>
          <div className="s-acts">
            <button type="button" className="s-btn" onClick={() => setParams({}, { replace: true })}>Clear filters</button>
            <a className="s-btn" href={whatsappLink(`Hi Toyes Tech, do you have ${query || "something I can't find on the site"}?`)} target="_blank" rel="noopener noreferrer"><Ic n="chat" />Ask on WhatsApp</a>
          </div>
        </div>
      )}
    </Page>
  );
};

export default Shop;
