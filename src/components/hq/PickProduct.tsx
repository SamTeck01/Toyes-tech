import { useMemo, useState } from "react";
import { Box as BoxIcon, Check, Plus, Search } from "@/components/icons";
import { closest } from "@/lib/receiptText";
import { Panel, Row } from "@/components/hq/ui";

const MOST = 60;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Choose which product an arrived item belongs to. The closest names come first; search finds any other. */
export const PickProduct = <T extends { id: string; name: string; qty: number }>({ name, chosen, products, onPick, onNew, onClose }: { name: string; chosen: string | null; products: T[]; onPick: (p: T) => void; onNew: () => void; onClose: () => void }) => {
  const [find, setFind] = useState("");
  const near = useMemo(() => closest(name, products), [name, products]);
  const sorted = useMemo(() => [...products].sort((a, b) => a.name.localeCompare(b.name)), [products]);
  const q = norm(find).split(" ").filter(Boolean);
  const found = q.length ? sorted.filter((p) => { const n = norm(p.name); return q.every((w) => n.includes(w)); }) : sorted.filter((p) => !near.includes(p));
  const row = (p: T) => <Row key={p.id} icon={p.id === chosen ? Check : BoxIcon} a={p.name} b={p.id === chosen ? `Chosen now, ${p.qty} in stock` : `${p.qty} in stock`} onClick={() => onPick(p)} />;
  return (
    <Panel open onClose={onClose} title="Which product is this?" sub={name ? `For: ${name}` : undefined}>
      <label className="relative mt-4 block">
        <span className="sr-only">Search your products</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
        <input type="search" className="q-f !mt-0 !pl-11" placeholder="Search your products" autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
      </label>
      <button type="button" className="q-btn q w mt-3" onClick={onNew}><Plus />{chosen ? "None of these, it's a new product" : "Keep it as a new product"}</button>
      {!q.length && near.length > 0 && <><h3 className="q-k mt-5">Closest</h3><ul>{near.map(row)}</ul></>}
      {found.length > 0 && <><h3 className="q-k mt-5">{q.length ? "Found" : near.length ? "Other products" : "Your products"}</h3><ul>{found.slice(0, MOST).map(row)}</ul></>}
      {found.length > MOST && <p className="q-k mt-3">Search to see the other {found.length - MOST}.</p>}
      {q.length > 0 && !found.length && <p className="q-k mt-5" role="status">No product with that name.</p>}
    </Panel>
  );
};
