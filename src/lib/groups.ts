/**
 * The shop's categories. The old POS left 38 messy types ("Airpord", "Padwired"), some of them wrong
 * (a keyboard filed under laptop chargers), so each product is sorted by its name first, then its old type.
 * A category picked by hand in HQ is saved as the product's type and always wins.
 */
export const GROUPS = [
  "Phones", "Chargers & cords", "Power banks", "Earphones & audio", "Phone parts & cases", "Laptops & computer",
  "Laptop chargers", "Flash & memory", "Gaming", "Light & power", "Other",
] as const;
export type Group = (typeof GROUPS)[number];

/** Names that say plainly what the item is, whatever type it was filed under. */
const SURE: [RegExp, Group][] = [
  [/power ?bank|power pulse|\d{5} ?mah/, "Power banks"],
  [/(laptop|labtop|system).*(cord|charger|adapt[eo]r)|(cord|charger|adapt[eo]r).*(laptop|labtop|system)/, "Laptop chargers"],
  [/mouse|key ?board|dongle|chromo? ?cast|external case|usb (port|hub)|(laptop|labtop) ?(stand|skin|bag)|cooler pad/, "Laptops & computer"],
  [/game ?pad|\bps ?[2-5]\b|xbox|controller/, "Gaming"],
  [/phone (pad|stand|hanger|holder)/, "Phone parts & cases"],
];

/** The old POS's types, and the website's. */
const TYPES: Record<string, Group> = {
  phone: "Phones", charger: "Chargers & cords", "car charger": "Chargers & cords", "power & charging": "Chargers & cords", "power bank": "Power banks",
  earphone: "Earphones & audio", airpord: "Earphones & audio", headset: "Earphones & audio", audio: "Earphones & audio", speaker: "Earphones & audio",
  battery: "Phone parts & cases", glass: "Phone parts & cases", "screen guard": "Phone parts & cases", "screen lcd": "Phone parts & cases", "down pane": "Phone parts & cases", pouch: "Phone parts & cases", hanger: "Phone parts & cases", "phone stand": "Phone parts & cases",
  laptops: "Laptops & computer", "laptop accessory": "Laptops & computer", "laptop stand": "Laptops & computer", keybord: "Laptops & computer", mouse: "Laptops & computer", dongle: "Laptops & computer", "computer accessories": "Laptops & computer",
  "system charger": "Laptop chargers", flash: "Flash & memory", "memory card": "Flash & memory", padwired: "Gaming", "game pad": "Gaming", gaming: "Gaming",
  bulb: "Light & power", touch: "Light & power", solar: "Light & power", extension: "Light & power", guard: "Light & power", fan: "Light & power",
  watch: "Other", smartwatches: "Other", clipper: "Other", mifi: "Other", repairs: "Other", "smart home": "Other",
};

/** For a product with no type yet: the best guess from its name. */
const GUESS: [RegExp, Group][] = [
  [/watch|clipper|mi-?fi|router|repair/, "Other"],
  [/ear ?(phone?|piece|pod|bud)|air ?pod|\bbuds?\b|spacebud|head ?(set|phone)|speaker|jbl/, "Earphones & audio"],
  [/flash|\bsd\b|memory|card reader|hard ?(disk|drive)|\bssd\b/, "Flash & memory"],
  [/bulb|torch|lamp|solar|extension|socket|\bfan\b|tv guard|surge/, "Light & power"],
  [/battery|glass|pouch|\bcase\b|screen|\blcd\b|holder|\bstand\b|privacy/, "Phone parts & cases"],
  [/charger|cord|cable|\botg\b|adapt[eo]r|type ?c\b/, "Chargers & cords"],
  [/laptop|elitebook|probook|latt?itude|think ?pad|macbook|inspiron|pavilion|ideapad/, "Laptops & computer"],
  [/iphone|samsung|galaxy|tecno|infinix|itel|redmi|nokia|pixel|oppo|vivo/, "Phones"],
];

export const groupOf = (p: { name: string; category?: string | null; subcategory?: string | null }): Group => {
  const picked = GROUPS.find((g) => g === p.subcategory) ?? GROUPS.find((g) => g === p.category);
  if (picked) return picked;
  if (p.category === "Phones") return "Phones";
  if (p.category === "Laptops") return "Laptops & computer";
  const name = p.name.toLowerCase();
  const type = (p.subcategory ?? "").trim().toLowerCase();
  const sure = SURE.find(([r]) => r.test(name));
  if (sure) return sure[1];
  if (type === "battery" && /charger/.test(name)) return "Chargers & cords";
  if (type === "computer accessories" && /charger|adapt[eo]r/.test(name)) return "Laptop chargers";
  return TYPES[type] ?? GUESS.find(([r]) => r.test(name))?.[1] ?? "Other";
};

/** The categories these products fall in, always in the same order so people learn where each one is. */
export const groupsIn = (list: Parameters<typeof groupOf>[0][]) => {
  const has = new Set(list.map(groupOf));
  return GROUPS.filter((g) => has.has(g));
};
