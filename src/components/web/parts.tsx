import { Link } from "react-router-dom";
import type { Product } from "@/data/products";
import { formatPrice } from "@/lib/format";
import { DELIVERY_ZONES, FREE_DELIVERY_THRESHOLD } from "@/config/store";

const ICONS = {
  find: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
  bag: "M5 8h14l1 12H4zM8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5",
  menu: "M4 7h16M4 12h16M4 17h16",
  x: "M6 6l12 12M18 6 6 18",
  right: "m9 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  truck: "M3 6h11v10H3zM14 9.5h4l3 3.5v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  shield: "M12 3.5 5 6v6c0 4 3 7 7 8.5 4-1.5 7-4.5 7-8.5V6zM9 12l2 2 4-4",
  box: "m12 3.5 8 4.3v8.4l-8 4.3-8-4.3V7.8zM4 7.8l8 4.3 8-4.3M12 12.1v8.4",
  chat: "M4 20l1.3-4A8 8 0 1 1 8.5 19z",
  tick: "M4 12.5l5 5L20 6.5",
  user: "M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.6-3.9 3.6-6 7.5-6s6.9 2.1 7.5 6",
  heart: "M12 20S4 15.3 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15.3 12 20 12 20z",
  share: "M12 15V4M8 7.5 12 3.500l4 4M5 12v8h14v-8",
  star: "m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z",
};

export const Ic = ({ n, className = "" }: { n: keyof typeof ICONS; className?: string }) => (
  <svg viewBox="0 0 24 24" className={`s-ic ${className}`} aria-hidden="true"><path d={ICONS[n]} /></svg>
);

/** The six departments in the header, and where each one lives in the shop. */
export const CATS = [
  { label: "Phones", category: "Phones", type: "", image: "/images/iphone-pro.jpg" },
  { label: "Laptops", category: "Laptops", type: "", image: "/images/products/l6.jpg" },
  { label: "Audio", category: "Gadgets", type: "Audio", image: "/images/headphones-black.jpg" },
  { label: "Watches", category: "Gadgets", type: "Smartwatches", image: "/images/fitness-band.jpg" },
  { label: "Gaming", category: "Gadgets", type: "Gaming", image: "/images/game-controller.jpg" },
  { label: "Chargers", category: "Gadgets", type: "Power & Charging", image: "/images/wireless-charger.jpg" },
];
export const catLink = (c: (typeof CATS)[number]) =>
  `/shop?category=${c.category}${c.type ? `&type=${encodeURIComponent(c.type)}` : ""}`;
export const catOf = (p: Product) => CATS.find((c) => c.category === p.category && (!c.type || c.type === p.subcategory));

/** Photos shot on pure white: shown whole on the grey tile. Every other photo fills its tile. */
const CUTOUTS = new Set([
  "/images/bose-revolve.jpg", "/images/bose-speaker.jpg", "/images/bt-speaker.jpg", "/images/charger.jpg", "/images/earpods.jpg",
  "/images/game-controller.jpg", "/images/headphones-black.jpg", "/images/headphones-gold.jpg", "/images/security-cam.jpg",
]);
export const cut = (src: string) => (CUTOUTS.has(src) ? "cut" : "");

export const condition = (c?: string) => (c === "UK Used" ? "UK-used" : c ?? "");
export const soldOut = (p: Product) => !p.inStock || p.stock <= 0;

export const Pic = ({ src, alt = "" }: { src: string; alt?: string }) => (
  <span className={`s-pic ${cut(src)}`}><img src={src} alt={alt} loading="lazy" /></span>
);

export const Price = ({ now, was, className }: { now: number; was?: number; className: string }) => (
  <span className={className}>{formatPrice(now)}{was && was > now ? <s><span className="sr-only">was </span>{formatPrice(was)}</s> : null}</span>
);

export const Card = ({ p }: { p: Product }) => (
  <Link to={`/product/${p.id}`} className="s-card">
    <Pic src={p.image} />
    <b>{p.name}</b>
    <span className="s-k s-sm">{[condition(p.condition), soldOut(p) && "Out of stock"].filter(Boolean).join(", ")}</span>
    <Price now={p.price} was={p.originalPrice} className="s-pr" />
  </Link>
);

const zones = Object.values(DELIVERY_ZONES);
/** "Free" only when the basket has earned it, otherwise the lowest fee. */
export const deliveryFrom = (subtotal: number) =>
  subtotal >= FREE_DELIVERY_THRESHOLD ? "Free" : `From ${formatPrice(Math.min(...zones.map((z) => z.fee)))}`;
/** "2–4 working days" reads better as "2 to 4 working days". */
export const days = (eta: string) => eta.replace("–", " to ");
export const farDays = `${zones[1].eta.match(/\d+/)![0]} to ${zones[zones.length - 1].eta.match(/\d+(?!.*\d)/)![0]} working days`;
