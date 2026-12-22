import { Link } from "react-router-dom";
import type { Product } from "@/data/products";
import { formatPrice } from "@/lib/format";
import { Check, ChevronDown, ChevronRight, Gamepad2, Headphones, Heart, Info, Lock, Mail, MapPin, Menu, Minus, Monitor, Package, Phone, Plus, Receipt, Search, Share2, ShieldCheck, ShoppingBag, Smartphone, Star, Trash2, Truck, User, Watch, Whatsapp, X, Zap } from "@/components/icons";
import { DELIVERY_ZONES, FREE_DELIVERY_THRESHOLD } from "@/config/store";

const ICONS = { zap: Zap, pin: MapPin, help: Info, lock: Lock, doc: Receipt, trash: Trash2, phone: Smartphone, laptop: Monitor, audio: Headphones, watch: Watch, game: Gamepad2, call: Phone, mail: Mail, find: Search, bag: ShoppingBag, menu: Menu, x: X, right: ChevronRight, down: ChevronDown, plus: Plus, minus: Minus, truck: Truck, shield: ShieldCheck, box: Package, chat: Whatsapp, tick: Check, user: User, heart: Heart, share: Share2, star: Star };

export const Ic = ({ n, className = "" }: { n: keyof typeof ICONS; className?: string }) => { const I = ICONS[n]; return <I aria-hidden="true" className={`s-ic ${className}`} />; };

/** The six departments in the header, and where each one lives in the shop. */
export const CATS = [
  { icon: "phone", label: "Phones", category: "Phones", type: "", image: "/images/iphone-pro.jpg" },
  { icon: "laptop", label: "Laptops", category: "Laptops", type: "", image: "/images/products/l6.jpg" },
  { icon: "audio", label: "Audio", category: "Gadgets", type: "Audio", image: "/images/headphones-black.jpg" },
  { icon: "watch", label: "Watches", category: "Gadgets", type: "Smartwatches", image: "/images/fitness-band.jpg" },
  { icon: "game", label: "Gaming", category: "Gadgets", type: "Gaming", image: "/images/game-controller.jpg" },
  { icon: "zap", label: "Chargers", category: "Gadgets", type: "Power & Charging", image: "/images/wireless-charger.jpg" },
] as const;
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
