import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LogoMark } from "@/components/Logo";
import { useCart } from "@/context/CartContext";
import { useProducts } from "@/context/ProductContext";
import { useAuth } from "@/context/AuthContext";
import { formatPrice } from "@/lib/format";
import { POPULAR_SEARCHES, searchProducts } from "@/lib/search";
import { whatsappLink } from "@/config/store";
import { CATS, Ic, Pic, catLink } from "./parts";
import "./web.css";

const Brand = () => (
  <Link to="/" className="s-logo" aria-label="Toyes Tech home"><LogoMark className="" /><span>Toyes<i>Tech</i></span></Link>
);

const Search = ({ inputRef, onDone }: { inputRef: React.RefObject<HTMLInputElement>; onDone: () => void }) => {
  const { products } = useProducts();
  const navigate = useNavigate();
  const { search } = useLocation();
  const inUrl = new URLSearchParams(search).get("q") ?? "";
  const [q, setQ] = useState(inUrl);
  const [open, setOpen] = useState(false);
  useEffect(() => setQ(inUrl), [inUrl]);

  const go = (to: string) => { setOpen(false); inputRef.current?.blur(); onDone(); navigate(to); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (q.trim()) go(`/shop?q=${encodeURIComponent(q.trim())}`); };
  const hits = q.trim() ? searchProducts(products, q).slice(0, 5) : [];

  return (
    <div className="s-find" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); inputRef.current?.blur(); } }}>
      <form onSubmit={submit} role="search">
        <Ic n="find" />
        <input ref={inputRef} type="search" placeholder="Search" aria-label="Search products" autoComplete="off" value={q}
          onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} />
      </form>
      {open && (hits.length > 0 || !q.trim()) && (
        // Keep the box focused while a result is being tapped, so the list doesn't close under the finger.
        <div className="s-hits" onMouseDown={(e) => e.preventDefault()}>
          {hits.map((p) => (
            <button key={p.id} type="button" onClick={() => go(`/product/${p.id}`)}>
              <Pic src={p.image} /><span><span>{p.name}</span><span className="s-k s-sm">{formatPrice(p.price)}</span></span>
            </button>
          ))}
          {!q.trim() && POPULAR_SEARCHES.map((t) => (
            <button key={t} type="button" style={{ minHeight: 44 }} onClick={() => go(`/shop?q=${encodeURIComponent(t)}`)}>{t}</button>
          ))}
        </div>
      )}
    </div>
  );
};

interface Props {
  title: string;
  /** Checkout keeps only the logo and a way back. */
  bare?: boolean;
  /** Phone-only bar fixed to the bottom, for the price and the next step. */
  bar?: ReactNode;
  head?: ReactNode;
  children: ReactNode;
}

/** The frame around every shopper page: header, footer and the website's look. */
const Page = ({ title, bare, bar, head, children }: Props) => {
  const { totalItems } = useCart();
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const menu = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [finding, setFinding] = useState(false);

  useLayoutEffect(() => {
    document.body.classList.add("web");
    window.dispatchEvent(new Event("toyes-look"));
    return () => { document.body.classList.remove("web"); window.dispatchEvent(new Event("toyes-look")); };
  }, []);
  useEffect(() => { menu.current?.close?.(); }, [pathname, search]);
  useEffect(() => { if (finding) box.current?.focus(); }, [finding]);

  const on = (c: (typeof CATS)[number]) =>
    pathname === "/shop" && params.get("category") === c.category && (params.get("type") ?? "") === c.type;

  return (
    <div className={bar ? "s-bar" : undefined}>
      <Helmet><title>{title}</title></Helmet>
      {head}
      <header className={`s-head ${finding ? "open" : ""}`}>
        <div className="s-w s-row">
          {!bare && <button type="button" className="s-ib s-menu" aria-label="Menu" onClick={() => menu.current?.showModal()}><Ic n="menu" /></button>}
          <Brand />
          {bare ? <Link to="/cart" className="s-lk" style={{ marginLeft: "auto" }}>Back to cart</Link> : (
            <>
              <nav className="s-cats" aria-label="Shop">
                {CATS.map((c) => <Link key={c.label} to={catLink(c)} className={on(c) ? "on" : ""} aria-current={on(c) ? "page" : undefined}>{c.label}</Link>)}
              </nav>
              <Search inputRef={box} onDone={() => setFinding(false)} />
              <button type="button" className="s-ib s-only-ph" aria-label="Search" aria-expanded={finding} onClick={() => setFinding((v) => !v)}><Ic n={finding ? "x" : "find"} /></button>
              <Link to="/account" className="s-ib s-not-ph" aria-label="Your account"><Ic n="user" /></Link>
              <Link to="/cart" className="s-bag" aria-label={`Cart, ${totalItems} item${totalItems === 1 ? "" : "s"}`}>
                <Ic n="bag" /><span>Cart</span>{totalItems > 0 && <em>{totalItems}</em>}
              </Link>
            </>
          )}
        </div>
      </header>

      <main className="s-w s-main" key={pathname}>{children}</main>

      {!bare && (
        <footer className="s-foot">
          <div className="s-w">
            <span>© {new Date().getFullYear()} Toyes Tech</span>
            <Link to="/orders" className="s-lk"><Ic n="truck" />Track an order</Link>
            <Link to="/wishlist" className="s-lk"><Ic n="heart" />Saved items</Link>
            <Link to="/terms#delivery" className="s-lk"><Ic n="box" />Delivery and returns</Link>
            <Link to="/contact" className="s-lk"><Ic n="pin" />Our stores</Link>
            <a href={whatsappLink("Hi Toyes Tech, I have a question about a product.")} target="_blank" rel="noopener noreferrer" className="s-lk"><Ic n="chat" />WhatsApp</a>
            <Link to="/privacy" className="s-lk"><Ic n="shield" />Privacy</Link>
            <Link to="/terms" className="s-lk"><Ic n="doc" />Terms</Link>
            <Link to="/admin/login" className="s-lk"><Ic n="lock" />Admin</Link>
          </div>
        </footer>
      )}

      {bar && <div className="s-phb">{bar}</div>}

      <dialog ref={menu} className="s-dlg" aria-label="Menu" onClick={(e) => { if (e.target === e.currentTarget || (e.target as Element).closest("a")) e.currentTarget.close(); }}>
        <div className="s-hd" style={{ marginBottom: 8 }}>
          <Brand /><button type="button" className="s-ib" aria-label="Close" onClick={() => menu.current?.close()}><Ic n="x" /></button>
        </div>
        <ul>
          {CATS.map((c) => <li key={c.label}><Link to={catLink(c)}><Ic n={c.icon} />{c.label}</Link></li>)}
          <li><Link to="/shop?condition=UK%20Used"><Ic n="shield" />UK-used</Link></li>
        </ul>
        <ul>
          <li><Link to="/account"><Ic n="user" />{user ? "Your account" : "Sign in"}</Link></li>
          <li><Link to="/wishlist"><Ic n="heart" />Saved items</Link></li>
          <li><Link to="/orders"><Ic n="truck" />Track an order</Link></li>
          <li><Link to="/contact"><Ic n="help" />Help</Link></li>
          <li><Link to="/admin/login"><Ic n="lock" />Admin</Link></li>
        </ul>
      </dialog>
    </div>
  );
};

export default Page;
