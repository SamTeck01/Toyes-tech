import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { fetchCosts, fetchStock, type StockRow } from "@/hq/data";
import { AlertTriangle, Edit3, Image, Package, Plus, Truck } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import { groupOf, groupsIn } from "@/lib/groups";
import { Top, Box, Row, Pick, Panel, Seg, Field, Money, Note, Status, StockStatus, Blocks, Failed, Empty, Ic, plural, shortStore } from "@/components/hq/ui";

type Mode = "prices" | "receive" | "count" | "move" | "low";
const PAGE = 30;

/** One product at one store: its prices, and everything that changes how many there are. */
const ProductPanel = ({ row, cost, storeName, onClose, onSaved }: { row: StockRow; cost: number | null; storeName: string; onClose: () => void; onSaved: () => void }) => {
  const { stores, isOwner } = useHQ();
  const [mode, setMode] = useState<Mode>("prices");
  const [f, setF] = useState({ price: row.price, last: row.last_price, cost: cost ?? 0, qty: 0, counted: String(row.qty), low: String(row.low), to: "", note: "" });
  const [busy, setBusy] = useState(false);
  const shared = row.store_id === null;
  // A shared product's last price and cost belong to every store, so only the owner may change them.
  const allPrices = !shared || isOwner;
  const place = shortStore(storeName);
  const wrong = !f.price ? "Type the selling price." : f.last > f.price ? "The last price is higher than the selling price." : "";
  const counted = f.counted.trim() === "" ? null : Math.floor(Number(f.counted.replace(/[^\d]/g, "")));

  const run = async (work: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    try { await work(); toast.success(done); onSaved(); onClose(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const product = (price: number) => ({ id: row.id, store_id: row.store_id ?? "", name: row.name, brand: row.brand ?? "", category: row.category, subcategory: row.subcategory ?? "", condition: row.condition ?? "", barcode: row.barcode ?? "", image: row.image ?? "", active: true, add_qty: 0, price, last_price: f.last, cost_price: f.cost || "" });
  const savePrices = () => run(async () => {
    if (!shared) return rpc("save_store_product", { p: product(f.price) });
    // Shared products keep one catalogue price; the selling price typed here is for this store only.
    if (allPrices && (f.last !== row.last_price || f.cost !== (cost ?? 0))) await rpc("save_store_product", { p: product(row.base_price) });
    if (f.price !== row.price) await rpc("set_store_price", { p_store: row.at, p_product: row.id, p_price: f.price, p_low_stock_at: row.low });
  }, "Prices saved. Tills get them when they next sync.");

  const forms: Record<Exclude<Mode, "prices">, { title: string; body: JSX.Element; button: string; off: boolean; save: () => void }> = {
    receive: {
      title: "Stock came in", button: f.qty ? `Add ${f.qty} to ${place}` : "Add to stock", off: f.qty < 1,
      body: <Money label="How many came in" max={100_000} autoFocus value={f.qty} onChange={(qty) => setF({ ...f, qty })} />,
      save: () => void run(() => rpc("adjust_stock", { p_store: row.at, p_product: row.id, p_delta: f.qty, p_reason: "receive", p_note: f.note || null }), `Added ${f.qty}. ${place} now has ${row.qty + f.qty}.`),
    },
    count: {
      title: "Count the shelf", button: counted === null ? "Save count" : counted === row.qty ? "It matches" : `Set stock to ${counted}`, off: counted === null,
      body: <Field label="How many are on the shelf now?" inputMode="numeric" autoFocus value={f.counted} onChange={(e) => setF({ ...f, counted: e.target.value })} />,
      save: () => void run(async () => { const d = counted! - row.qty; if (d) await rpc("adjust_stock", { p_store: row.at, p_product: row.id, p_delta: d, p_reason: "adjust", p_note: f.note || "Stock count" }); }, counted === row.qty ? "The count matches." : `Stock set to ${counted}.`),
    },
    move: {
      title: "Move to another store", button: f.qty ? `Move ${f.qty}` : "Move stock", off: f.qty < 1 || !f.to,
      body: <><div><p className="q-label">To which store?</p><Pick label="To store" placeholder="Choose a store" value={f.to} onChange={(to) => setF({ ...f, to })} options={stores.filter((s) => s.id !== row.at).map((s) => ({ value: s.id, label: s.name }))} /></div><Money label="How many" max={100_000} value={f.qty} onChange={(qty) => setF({ ...f, qty })} />{f.qty > row.qty && <Note>{place} only has {row.qty}.</Note>}</>,
      save: () => void run(() => rpc("transfer_stock", { p_from: row.at, p_to: f.to, p_product: row.id, p_qty: f.qty, p_note: f.note || null }), `Moved ${f.qty} to ${shortStore(stores.find((s) => s.id === f.to)?.name ?? "")}.`),
    },
    low: {
      title: "Low stock warning", button: "Save", off: f.low.trim() === "",
      body: <Field label="Warn me when this many or fewer are left" inputMode="numeric" autoFocus value={f.low} onChange={(e) => setF({ ...f, low: e.target.value.replace(/\D/g, "") })} />,
      save: () => void run(() => rpc("set_store_price", { p_store: row.at, p_product: row.id, p_price: row.price, p_low_stock_at: Number(f.low) }), "Saved."),
    },
  };
  const form = mode === "prices" ? null : forms[mode];

  return (
    <Panel open onClose={onClose} title={form ? form.title : row.name} sub={form ? `${row.name}, ${row.qty} in stock at ${place}` : `${groupOf(row)}, ${row.qty} in stock at ${place}${shared ? ". Sold in every store" : ""}`}>
      {form ? (
        <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (!form.off) form.save(); }}>
          {form.body}
          {mode !== "low" && <Field label="Note, if you want one" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}
          <button className="q-btn go w" disabled={busy || form.off}>{busy ? "Saving" : form.button}</button>
          <button type="button" className="q-btn q w !mt-2" onClick={() => setMode("prices")}>Back</button>
        </form>
      ) : (
        <>
          <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (!wrong) void savePrices(); }}>
            <Money label={`Selling price${shared ? ` at ${place}` : ""}, ₦`} value={f.price} onChange={(price) => setF({ ...f, price })} state={!f.price && "missing"} />
            {allPrices ? (
              <>
                <Money label="Last price, ₦. Cashiers can't go below this" value={f.last} onChange={(last) => setF({ ...f, last })} state={f.last > f.price && f.price > 0 && "wrong"} />
                <Money label="Cost price, ₦. Only you and managers see this" value={f.cost} onChange={(c) => setF({ ...f, cost: c })} />
              </>
            ) : <p className="q-k">Last price {f.last ? formatPrice(f.last) : "not set"}. The owner sets it, because every store sells this product.</p>}
            {wrong ? <p role="alert" className="q-err">{wrong}</p> : f.last > 0 && f.cost > f.last ? <Note>The last price is below cost, so a sale at that price loses money.</Note> : null}
            <button className="q-btn go w" disabled={busy || !!wrong}>{busy ? "Saving" : "Save prices"}</button>
          </form>
          <ul className="q-rows mt-4 border-t border-[#ECEAE6]">
            <Row icon={Package} a="Stock came in" onClick={() => setMode("receive")} />
            <Row icon={Edit3} a="Count the shelf" b="Fix the number if it's wrong" onClick={() => setMode("count")} />
            {isOwner && stores.length > 1 && <Row icon={Truck} a="Move to another store" onClick={() => setMode("move")} />}
            <Row icon={AlertTriangle} a="Low stock warning" v={`${row.low} or fewer`} onClick={() => setMode("low")} />
            {allPrices && <Row icon={Image} a="Photo and details" to={`/admin/products?edit=${encodeURIComponent(row.id)}&store=${row.at}`} />}
          </ul>
        </>
      )}
    </Panel>
  );
};

const Inventory = () => {
  const { me, stores, isOwner, storeId: homeStore } = useHQ();
  const navigate = useNavigate();
  const added = (useLocation().state as { added?: string[] } | null)?.added ?? [];
  const mine = isOwner ? stores : stores.filter((s) => s.id === me?.store_id);
  const [params, setParams] = useSearchParams();
  const asked = params.get("store");
  const storeId = mine.find((s) => s.id === asked)?.id ?? mine.find((s) => s.id === homeStore)?.id ?? mine[0]?.id ?? "";
  const show = (["out", "low"].includes(params.get("show") ?? "") ? params.get("show") : "all") as "all" | "out" | "low";
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [costs, setCosts] = useState<Map<string, number>>(new Map());
  const [failed, setFailed] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [group, setGroup] = useState("");
  const [picked, setPicked] = useState("");
  const storeName = stores.find((s) => s.id === storeId)?.name ?? "";

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      const [s, c] = await Promise.all([fetchStock([storeId]), fetchCosts()]);
      setRows(s); setCosts(c); setUpdated(new Date()); setFailed(false);
    } catch { setFailed(true); }
  }, [storeId]);
  useEffect(() => { setRows(null); setLimit(PAGE); void load(); }, [load]);

  const go = (next: { show?: string; store?: string }) => {
    const p = { show, store: storeId, ...next };
    setParams({ store: p.store, ...(p.show !== "all" ? { show: p.show } : {}) }, { replace: true });
  };
  const every = useMemo(() => rows ?? [], [rows]);
  const groups = useMemo(() => groupsIn(every), [every]);
  const cat = groups.find((g) => g === group);
  const all = useMemo(() => (cat ? every.filter((r) => groupOf(r) === cat) : every), [every, cat]);
  const isOut = (r: StockRow) => r.qty <= 0, isLow = (r: StockRow) => r.qty > 0 && r.qty <= r.low;
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((r) => (show === "all" || (show === "out" ? isOut(r) : isLow(r))) && words.every((w) => `${r.name} ${r.brand ?? ""} ${r.barcode ?? ""}`.toLowerCase().includes(w)));
  const worth = all.reduce((t, r) => t + Math.max(0, r.qty) * r.price, 0);
  const row = every.find((r) => r.id === picked);
  const status = (r: StockRow) => (added.includes(r.id) || added.includes(r.name.toLowerCase()) ? <Status kind="good">{r.qty} left, just added</Status> : <StockStatus qty={r.qty} low={r.low} />);

  if (params.get("snap") === "1") return <Navigate to="/admin/inventory/arrived" replace />;

  return (
    <>
      <Helmet><title>Stock | Toyes Tech HQ</title></Helmet>
      <Top title="Inventory" sub={[mine.length === 1 && storeName, rows && plural(rows.length, "product")].filter(Boolean).join(", ")} asOf={updated}>
        {mine.length > 1 && <Pick bare label="Store" value={storeId} onChange={(store) => go({ store })} options={mine.map((s) => ({ value: s.id, label: s.name }))} />}
        <Link to="/admin/products?new=1" className="q-btn q-lap"><Plus />Add a product</Link>
        <button className="q-btn go" onClick={() => navigate(`/admin/inventory/arrived?store=${storeId}`)} disabled={!storeId}><Package />Stock arrived</button>
      </Top>
      <div className="q-g">
        <Box className="li">
          <div className="q-bar1">
            <div className="q-find"><Ic n="find" /><input type="search" placeholder="Search products" aria-label="Search products" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} /></div>
            <Pick className="mt-0 min-[900px]:w-[210px] min-[900px]:shrink-0" label="Category" value={cat ?? "all"} onChange={(v) => { setGroup(v); setLimit(PAGE); }} options={[{ value: "all", label: "All categories" }, ...groups.map((g) => ({ value: g, label: g }))]} />
            <Seg label="Show" value={show} onChange={(v) => go({ show: v })} options={[{ value: "all", label: "All" }, { value: "out", label: `Out of stock ${all.filter(isOut).length}` }, { value: "low", label: `Running low ${all.filter(isLow).length}` }]} />
          </div>
          {!storeId ? <Empty title="Add a store first." /> : rows === null ? (failed ? <Failed what="Stock" retry={() => void load()} /> : <Blocks rows={8} />) : list.length === 0 ? (
            q ? <Empty title={`No product called "${q.trim()}"`}>Check the spelling, or add it as a new product.</Empty> : show === "all" ? <Empty title="No products yet.">Add one, or put in a supplier's receipt with Stock arrived.</Empty> : <Empty title="Nothing here">Everything is stocked up.</Empty>
          ) : (
            <>
              <table className="q-tb q-pick q-lap">
                <thead><tr><th>Product</th><th>Category</th><th>In stock</th><th className="n">Selling price</th></tr></thead>
                <tbody>{list.slice(0, limit).map((r) => (
                  <tr key={r.id} tabIndex={0} onClick={() => setPicked(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPicked(r.id); } }}>
                    <td><b>{r.name}</b></td><td className="q-k">{groupOf(r)}</td><td>{status(r)}</td><td className="n">{r.price ? formatPrice(r.price) : <span className="q-k">No price</span>}</td>
                  </tr>
                ))}</tbody>
              </table>
              <ul className="q-rows q-ph">{list.slice(0, limit).map((r) => <Row key={r.id} a={r.name} b={status(r)} v={r.price ? formatPrice(r.price) : "No price"} onClick={() => setPicked(r.id)} />)}</ul>
              {list.length > limit && <button className="q-btn q w mt-3" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
              {show === "all" && !q && <p className="q-k pb-2.5 pt-3.5">Showing {Math.min(limit, list.length)} of {all.length}. Worth {formatPrice(worth)} at selling price.</p>}
            </>
          )}
        </Box>
        <div className="q-ph"><Link to="/admin/products?new=1" className="q-btn w"><Plus />Add a product</Link></div>
      </div>
      {row && <ProductPanel key={row.at + row.id} row={row} cost={costs.get(row.id) ?? null} storeName={storeName} onClose={() => setPicked("")} onSaved={() => void load()} />}
    </>
  );
};

export default Inventory;
