/**
 * Turns the text of a supplier receipt (read from a photo on the phone, or pasted from WhatsApp) into
 * stock lines, matched to the shop's own products. Plain rules, no AI and no internet service.
 * A guess is always marked `unsure`, so the person checks it before anything is added.
 */
export interface Paper { text: string; sure: boolean }
/** `read`: the name as the paper has it. `unsure`: the numbers need checking. `guess`: the product match does. */
export interface ReadLine { text: string; read: string; name: string; productId: string | null; qty: number; cost: number; unsure: boolean; guess: boolean }
export interface ReadReceipt { supplier: string; receiptNo: string; total: number; lines: ReadLine[] }
interface Item { id: string; name: string }

const MAX_COST = 100_000_000;
const SKIP = /^(sub ?-?total|grand|total|vat\b|tax\b|discount|balance|bal\b|amount|amt\b|paid|payment|change\b|transport|delivery|way ?bill|bank\b|acc(oun)?t\b|thank|tel\b|phone ?(no|number|:)|call\b|date|time\b|invoice|receipt|customer|sold (to|by)|address|signature|goods (sold|bought)|no refund|cashier|email|www\.|s\/?n\b|qty\b|quantity|description|items?\b *(qty|desc|price|amount|name)?\b *(qty|price|rate|amount)|no of items)/i;
const PHONE = /(?:\+?234|0)[789][01]\d[ -]?\d{3}[ -]?\d{4}/;
const DATE = /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/;
const UNIT = /^(pcs?|pieces?|units?|ctns?|cartons?|packs?|pkts?|nos?|each|x|@|=|-|\*|:|\|)\.?$/i;

/** "₦1,200.00", "45k", "x10", "10pcs" → a number; anything else → null. */
const num = (raw: string): number | null => {
  let t = raw.replace(/^[₦#=@x*(]+/i, "").replace(/^N(?=\d)/, "").replace(/(pcs?|pieces?|units?|x|\/=|=|-|\)|\|)+\.?$/i, "").replace(/[.,;:]+$/, "");
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
  t = t.replace(/^(\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2}$/, "$1");
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
  if (/^\d+$/.test(t)) return Number(t);
  const k = /^(\d+(?:\.\d+)?)([km])$/i.exec(t);
  return k ? Math.round(Number(k[1]) * (k[2].toLowerCase() === "k" ? 1000 : 1_000_000)) : null;
};

const tidy = (s: string) => s
  .replace(/[“”"‘’`´~_{}[\]\\]+/g, " ").replace(/\|/g, " ")
  .replace(/(\d)\s?([,.])\s?(?=\d{3}(?!\d))/g, "$1$2") // "1, 200" is one number
  .replace(/([₦#@])\s+(?=\d)/g, "$1").replace(/\bN\s+(?=\d)/g, "N").replace(/\bNGN\s*/gi, "₦")
  .replace(/(\d)\s+(mah|gb|tb|mb|watts?|w|mm|cm|inch(?:es)?|way|ports?|in 1)\b/gi, "$1$2") // sizes stay with the name
  .replace(/(\d)w+\b/gi, "$1W")
  .replace(/\s+/g, " ").trim();

/** Different ways of writing the same thing, in this shop's list and on receipts. Only true equals belong here. */
const words = (s: string) => s.toLowerCase()
  .replace(/(\d),(?=\d{3})/g, "$1").replace(/(\d)@ms\b/g, "$1000mah")
  .replace(/(\d)\s*(?:watts?|wt|w)\b/g, "$1w").replace(/(\d)\s+(mah|gb|tb|mb|mm|way)\b/g, "$1$2")
  .replace(/\bpower\s+bank/g, "powerbank").replace(/\btype\s*-?\s*c\b/g, "type c").replace(/\bandriod\b/g, "android").replace(/\biph\b/g, "iphone")
  .replace(/\+/g, " plus ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

/** For near matches, "Powr bnk" should still find "Powerbank". */
const loose = (s: string) => words(s).flatMap((w) => (w === "powerbank" ? ["power", "bank"] : [w]));

/** How alike two words are, 0 to 1 (edit distance). */
const alike = (a: string, b: string) => {
  if (a === b) return 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[b.length] / Math.max(a.length, b.length);
};
const overlap = (a: string[], b: string[]) => {
  const left = [...b];
  let hit = 0;
  for (const w of a) {
    let best = 0, at = -1;
    left.forEach((x, i) => { const s = alike(w, x); if (s > best) { best = s; at = i; } });
    if (best >= 0.65) { hit += best * (w.length + left[at].length); left.splice(at, 1); }
  }
  return hit / Math.max(1, a.join("").length + b.join("").length);
};

const compare = (a: string[], b: string[]) => {
  // Sizes and model numbers must agree exactly: a 32GB flash is not a 64GB flash.
  const digits = (w: string[]) => w.filter((x) => /\d/.test(x)).sort().join(" ");
  return digits(a) === digits(b) ? overlap(a, b) : 0;
};

/** The shop's products most like this name, best first: what to offer when someone picks by hand. */
export const closest = <T extends { name: string }>(name: string, list: T[], most = 6, least = 0.3): T[] => {
  const a = loose(name);
  return list.map((p) => ({ p, s: overlap(a, loose(p.name)) })).filter((x) => x.s >= least).sort((x, y) => y.s - x.s).slice(0, most).map((x) => x.p);
};

/**
 * `exact`: the paper and the shop's list have the same words, and no other product does.
 * Anything less is only a suggestion, and the person is asked. Real lists hold names as close as
 * "Flash 4GB" and "Flash 8GB", so a near match must never pass as certain.
 */
export const matchProduct = <T extends Item>(name: string, list: T[]): { item: T; score: number; exact: boolean } | null => {
  const a = words(name), key = [...a].sort().join(" ");
  if (!a.length) return null;
  const same = list.filter((p) => words(p.name).sort().join(" ") === key);
  if (same.length) {
    const inOrder = same.find((p) => words(p.name).join(" ") === a.join(" ")); // "5W Itel" and "Itel 5W" can be two products
    return { item: inOrder ?? same[0], score: 1, exact: !!inOrder && same.length === 1 };
  }
  const b = loose(name);
  let best: T | null = null, score = 0;
  for (const p of list) { const s = compare(b, loose(p.name)); if (s > score) { best = p; score = s; } }
  return best && score >= 0.78 ? { item: best, score, exact: false } : null;
};

/** One line of goods: its name, how many, and what one cost. */
const goods = (tokens: string[], numbered: boolean): { name: string; qty: number; cost: number; sure: boolean; proved?: boolean } | null => {
  const t = tokens.filter((x, i) => !(UNIT.test(x) && i > 0));
  // Specks at the paper's edge read as stray letters after the price, and a smudged amount ("g,000") can't be trusted.
  let smudged = false;
  while (t.length > 2 && num(t[t.length - 1]) === null && (num(t[t.length - 2]) ?? 0) >= 50) {
    const last = t[t.length - 1];
    if (/^\S{1,3}[.,]\d{3}$/.test(last)) smudged = true; else if (last.length > 2) break;
    t.pop();
  }
  // Dirt before the name: a lone letter, or a letter stuck to a number.
  while (t.length > 2 && num(t[0]) === null && /^([^\d]|[^\d\s]\d)$/.test(t[0])) t.shift();
  let start = 0, end = t.length;
  while (start < end && num(t[start]) !== null && start < 2) start++;
  while (end > start && num(t[end - 1]) !== null) end--;
  let front = t.slice(0, start).map((x) => num(x)!);
  if (numbered) front = front.slice(1);
  const back = t.slice(end).map((x) => num(x)!);
  const name = (keep: number) => [...t.slice(start, end), ...t.slice(end, end + keep)].join(" ").replace(/^[^a-z0-9]+|[^a-z0-9)]+$/gi, "");
  const n = back.length, f = front[front.length - 1];
  if (!/[a-z]{2}/i.test(name(0))) return null;

  // Quantity × cost = amount proves the reading, whichever side the quantity is on.
  // Goods cost more naira each than the number bought, so the smaller one is the quantity.
  if (n >= 3 && back[n - 3] > 0 && back[n - 3] * back[n - 2] === back[n - 1]) {
    const [qty, cost] = [back[n - 3], back[n - 2]].sort((x, y) => x - y);
    return { name: name(n - 3), qty, cost, sure: true, proved: true };
  }
  if (n >= 2 && f > 0 && f * back[n - 2] === back[n - 1]) return { name: name(n - 2), qty: f, cost: back[n - 2], sure: true, proved: true };
  // Cost then amount: the amount says how many, even when dirt on the paper hides the number at the start.
  if (n === 2 && back[0] >= 200 && back[1] % back[0] === 0 && back[1] / back[0] <= 1000) {
    const qty = back[1] / back[0], at = t.slice(0, 3).findIndex((x) => num(x) === qty);
    if (at >= 0 || f === undefined) return { name: (at >= 0 ? t.slice(at + 1, end) : t.slice(start, end)).join(" "), qty, cost: back[0], sure: at >= 0, proved: at >= 0 };
  }
  if (n >= 3 && f === undefined) return { name: name(n - 3), qty: back[n - 3], cost: back[n - 2], sure: false };
  if (n >= 2 && f === undefined) {
    const [a, b] = [back[n - 2], back[n - 1]];
    return a <= b ? { name: name(n - 2), qty: a, cost: b, sure: a < 1000 && b >= 50 && a !== b } : { name: name(n - 2), qty: b, cost: a, sure: b > 0 && b < 1000 && a >= 50 };
  }
  if (f !== undefined && n) return { name: name(n - 1), qty: f, cost: back[n - 1], sure: n === 1 && back[n - 1] >= 50 && !smudged };
  if (n === 1) return back[0] < 100 ? { name: name(0), qty: back[0], cost: 0, sure: true } : { name: name(0), qty: 1, cost: back[0], sure: false };
  return { name: name(0), qty: f ?? 0, cost: 0, sure: f !== undefined };
};

/** `photo`: read by the camera, where a line with no price is almost always a heading or an address. */
export const readReceipt = (paper: Paper[], list: Item[], photo: boolean): ReadReceipt => {
  const rows = paper.map((p) => ({ raw: p.text.trim(), sure: p.sure, text: tidy(p.text) })).filter((r) => /[a-z0-9]/i.test(r.text));
  const out: ReadReceipt = { supplier: "", receiptNo: "", total: 0, lines: [] };

  // Drop "1." / "2)" item numbers, and bare ones when the rows count up 1, 2, 3.
  const lead = rows.map((r) => (SKIP.test(r.text) ? NaN : Number(/^(\d{1,3})[.)]?\s+\S*[a-z]/i.exec(r.text)?.[1] ?? (/^(\d{1,3})\s+\d+\s+[a-z]/i.exec(r.text)?.[1] ?? NaN)))).filter((x) => !Number.isNaN(x));
  const counting = lead.length >= 2 && lead.every((x, i) => x === i + 1);

  let grand = false, ended = false;
  for (const r of rows) {
    const no = /\b(?:receipt|invoice|inv|rcpt)\b\s*(?:no|number|num|#)?[\s.:#]*([a-z]{0,5}[-/]?\d[\w/-]*)/i.exec(r.text);
    if (no && !DATE.test(no[1])) { out.receiptNo ||= no[1]; continue; }
    if (/\btotal\b|amount due/i.test(r.text) && !/sub ?-?total|total (qty|items?|quantity)/i.test(r.text)) {
      const last = r.text.split(" ").map(num).filter((x): x is number => x !== null).pop();
      const g = /grand|net|due/i.test(r.text);
      if (last && (!grand || g)) { out.total = last; grand = g; }
      if (last) ended = true;
      if (last || SKIP.test(r.text)) continue;
    }
    if (SKIP.test(r.text) || PHONE.test(r.text) || DATE.test(r.text)) continue;
    const dotted = /^\d{1,3}[.)]\s*(?=[a-z])/i.test(r.text);
    const text = dotted ? r.text.replace(/^\d{1,3}[.)]\s*/, "") : r.text.replace(/^[-•*>]+\s*/, "");
    const g = goods(text.split(" "), counting && !dotted);
    if (!g || g.qty > 100_000 || g.cost > MAX_COST) continue;
    if (photo && g.cost < 50) {
      // The first plain line at the top is the seller's name.
      if (!out.lines.length && !out.supplier && /[a-z]{3}/i.test(g.name) && !/receipt|invoice/i.test(r.text)) out.supplier = r.text.slice(0, 80);
      // Between the first item and the total, a line with a number may be goods: show it to be checked, never drop it silently.
      if (!out.lines.length || ended || !/\d/.test(r.text)) continue;
      g.sure = false;
    }
    const m = matchProduct(g.name, list);
    out.lines.push({
      text: r.raw.replace(/\s+/g, " "), read: g.name, name: m?.item.name ?? g.name, productId: m?.item.id ?? null,
      qty: g.qty, cost: g.cost, unsure: photo ? !g.proved : !g.sure, guess: !!m && !m.exact,
    });
  }
  // Every line adds up to the total on the paper: that proves the numbers too.
  if (out.total > 0 && out.lines.reduce((t, l) => t + l.qty * l.cost, 0) === out.total && out.lines.every((l) => l.qty && l.cost)) out.lines.forEach((l) => { l.unsure = false; });
  return out;
};
