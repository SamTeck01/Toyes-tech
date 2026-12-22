import { useEffect, useMemo, useRef, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { realPhoto } from "@/lib/realPhoto";
import { formatPrice } from "@/lib/format";
import { uploadProductPhoto } from "@/hq/upload";
import { products as websiteCatalogue } from "@/data/products";
import { GROUPS, groupOf } from "@/lib/groups";
import { PageHeader, Pill, EmptyState, btn, field } from "@/components/hq/skin";
import { Camera, ChevronDown, Image as ImageIcon, Plus, Search, Tag, Trash2 } from "@/components/icons";
import { cn } from "@/lib/utils";
import ImportProducts from "@/components/hq/ImportProducts";
import { SnapCamera } from "@/components/hq/SnapCamera";
import { confirmAction } from "@/components/Confirm";
import { Field, Money, Note, Panel, Pick } from "@/components/hq/ui";

interface P {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  subcategory: string | null;
  condition: string | null;
  base_price: number;
  last_price?: number;
  image: string | null;
  barcode: string | null;
  active: boolean;
  store_id: string | null;
}
type Form = { id?: string; store_id: string | null; name: string; price: string; cost: number; costKnown: boolean; last: number; add_qty: number; category: string; condition: string; brand: string; subcategory: string; barcode: string; image: string; active: boolean };

const SHARED = "__shared__";
const blank = (store: string | null): Form => ({ store_id: store, name: "", price: "", cost: 0, costKnown: true, last: 0, add_qty: 1, category: "Gadgets", condition: "New", brand: "", subcategory: "", barcode: "", image: "", active: true });
const toNumber = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;

const Products = () => {
  const { me, stores, isOwner } = useHQ();
  const myStores = isOwner ? stores : stores.filter((s) => s.id === me?.store_id);
  const [view, setView] = useState<string>(""); // store id, or SHARED
  const [list, setList] = useState<P[] | null>(null);
  const [stock, setStock] = useState<Map<string, number>>(new Map());
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [wrong, setWrong] = useState("");
  const [more, setMore] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();

  useEffect(() => {
    if (!view && myStores[0]) setView(myStores.find((s) => s.id === params.get("store"))?.id ?? myStores[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myStores, view]);

  // Arriving from "Add a product" on the overview opens the form straight away.
  useEffect(() => {
    if (view && params.get("new") === "1") {
      openAdd();
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const load = async () => {
    if (!view) return;
    const base = supabase!.from("products").select("*").eq("active", true).order("name");
    const { data } = view === SHARED ? await base.is("store_id", null) : await base.or(`store_id.is.null,store_id.eq.${view}`);
    setList(((data ?? []) as P[]).map((p) => ({ ...p, base_price: Number(p.base_price), last_price: Number(p.last_price ?? 0) })));
    if (view !== SHARED) {
      const { data: inv } = await supabase!.from("inventory").select("product_id,qty").eq("store_id", view);
      setStock(new Map((inv ?? []).map((i) => [i.product_id as string, i.qty as number] as const)));
    } else setStock(new Map());
  };
  useEffect(() => {
    setList(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const shown = useMemo(
    () =>
      (list ?? [])
        .filter((p) => !q || `${p.name} ${p.brand ?? ""} ${p.barcode ?? ""}`.toLowerCase().includes(q.toLowerCase()))
        // This store's own products first, then shared ones.
        .sort((a, b) => Number(a.store_id === null) - Number(b.store_id === null) || a.name.localeCompare(b.name)),
    [list, q],
  );
  const storeName = (id: string | null) => (id ? stores.find((s) => s.id === id)?.name ?? "Store" : "All stores");
  const canEdit = (p: P) => isOwner || (p.store_id !== null && p.store_id === me?.store_id);

  const openAdd = () => {
    setWrong("");
    setMore(false);
    setForm(blank(view === SHARED ? null : view));
  };
  const openEdit = (p: P) => {
    if (!canEdit(p)) return toast.message("This product is shared by all stores. Only the owner can change it.");
    setMore(Boolean(p.brand || p.barcode));
    supabase!.from("product_costs").select("cost_price").eq("product_id", p.id).maybeSingle().then(({ data }) => {
      if (data) setForm((f) => (f && f.id === p.id && !f.costKnown ? { ...f, cost: Number(data.cost_price), costKnown: true } : f));
    });
    setForm({ id: p.id, store_id: p.store_id, name: p.name, price: String(p.base_price || ""), cost: 0, costKnown: false, last: Number(p.last_price ?? 0), add_qty: 0, category: p.category, condition: p.condition ?? "New", brand: p.brand ?? "", subcategory: p.subcategory ?? "", barcode: p.barcode ?? "", image: p.image ?? "", active: p.active });
  };

  // "Photo and details" on the Stock page lands here with that product open.
  useEffect(() => {
    const id = params.get("edit");
    if (!id || !list) return;
    const p = list.find((x) => x.id === id);
    if (p) openEdit(p);
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  const [camera, setCamera] = useState(false);
  const onPhoto = async (file?: File) => {
    if (!file || !form) return;
    setUploading(true);
    try {
      const url = await uploadProductPhoto(file, form.store_id);
      setForm((f) => (f ? { ...f, image: url } : f));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const tooHigh = !!form && form.last > toNumber(form.price);
  const save = async () => {
    if (!form) return;
    if (!form.name.trim()) return setWrong("name");
    if (tooHigh) return;
    setSaving(true);
    try {
      await rpc("save_store_product", {
        p: { id: form.id ?? "", store_id: form.store_id ?? "", name: form.name, price: toNumber(form.price), cost_price: form.costKnown ? form.cost : null, last_price: form.last, add_qty: form.add_qty, category: form.category, condition: form.condition, brand: form.brand, subcategory: form.id ? form.subcategory : groupOf(form), barcode: form.barcode, image: form.image, active: form.active },
      });
      toast.success(form.id ? "Product updated" : `${form.name} added${form.add_qty ? ` with ${form.add_qty} in stock` : ""}`);
      setForm(null);
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const removeFromStore = async () => {
    if (!form?.id || !(await confirmAction({ title: `Remove ${form.name}?`, body: `It stops showing on ${storeName(form.store_id ?? null)}'s POS. Sales history is kept.`, confirm: "Remove", danger: true }))) return;
    setSaving(true);
    try {
      await rpc("save_store_product", {
        p: { id: form.id, store_id: form.store_id ?? "", name: form.name, price: toNumber(form.price), last_price: form.last, add_qty: 0, category: form.category, condition: form.condition, brand: form.brand, subcategory: form.subcategory, barcode: form.barcode, image: form.image, active: false },
      });
      toast.success(`${form.name} removed from this store`);
      setForm(null);
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const importWebsite = async () => {
    if (!(await confirmAction({ title: `Add the ${websiteCatalogue.length} website products?`, body: "They are added as shared products, available to every store.", confirm: "Add them" }))) return;
    setImporting(true);
    try {
      for (const p of websiteCatalogue) {
        await rpc("save_store_product", { p: { id: p.id, store_id: "", name: p.name, brand: p.brand, category: p.category, subcategory: p.subcategory ?? "", condition: p.condition ?? "", price: p.price, image: p.image, add_qty: 0 } });
      }
      toast.success("Website products added.");
      void load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const viewOptions = [...myStores.map((s) => ({ id: s.id, name: s.name })), ...(isOwner ? [{ id: SHARED, name: "Shared (all stores)" }] : [])];

  return (
    <div className="space-y-5">
      <Helmet><title>Products | Toyes Tech HQ</title></Helmet>
      <PageHeader
        title="Products"
        subtitle={isOwner ? "Each store has its own products. Shared products show in every store." : `Products sold at ${storeName(me?.store_id ?? null)}.`}
        actions={
          <>
            {isOwner && view === SHARED && <button disabled={importing} onClick={importWebsite} className={btn.secondary}>{importing ? "Adding…" : "Add website products"}</button>}
            {view && view !== SHARED && <ImportProducts storeId={view} storeName={storeName(view)} onDone={() => void load()} />}
            <button onClick={openAdd} disabled={!view} className={btn.primary}><Plus className="h-4 w-4" /> Add product</button>
          </>
        }
      />

      {viewOptions.length > 1 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
          {viewOptions.map((o) => (
            <button key={o.id} onClick={() => setView(o.id)} className={cn("shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold transition", view === o.id ? "border-ink bg-ink text-white" : "border-line bg-white text-ink/70 hover:border-ink/30")}>
              {o.name}
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/70" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className={cn(field, "pl-11")} />
      </div>

      {list === null ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-white" />)}
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-line bg-white">
          <EmptyState icon={Tag} title={q ? "Nothing matches your search" : "No products here yet"} action={!q && <button onClick={openAdd} className={btn.primary}><Plus className="h-4 w-4" /> Add your first product</button>}>
            {!q && "Add a product with a photo, price and how many you have. It shows on this store's POS straight away."}
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((p) => {
            const qty = view === SHARED ? undefined : stock.get(p.id) ?? 0;
            return (
              <button key={p.id} onClick={() => openEdit(p)} className={cn("group flex flex-col overflow-hidden rounded-2xl border border-line bg-white text-left shadow-[0_1px_2px_rgba(16,16,20,0.04)] transition hover:-translate-y-0.5 hover:shadow-md", !p.active && "opacity-50")}>
                <div className="relative aspect-[2/1] shrink-0 sm:aspect-square overflow-hidden bg-stone-100">
                  {realPhoto(p.image) ? <img src={realPhoto(p.image)!} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : (
                    <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-ink/70"><ImageIcon className="h-7 w-7" /><span className="text-xs font-medium">No photo</span></span>
                  )}
                  {p.store_id === null && view !== SHARED && <span className="absolute left-2 top-2"><Pill tone="info">Shared</Pill></span>}
                  {!p.active && <span className="absolute left-2 top-2"><Pill tone="neutral">Hidden</Pill></span>}
                </div>
                <div className="flex flex-1 flex-col p-3">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug">{p.name}</p>
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-x-2 pt-2">
                    <span className="font-bold tabular-nums">{formatPrice(p.base_price)}</span>
                    {qty !== undefined && <Pill tone={qty <= 0 ? "bad" : qty <= 2 ? "warn" : "good"}>{qty <= 0 ? "Out of stock" : `${qty} left`}</Pill>}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Panel open={!!form} onClose={() => setForm(null)} title={form?.id ? "Edit product" : "Add a product"} sub={form ? (form.store_id ? `For ${storeName(form.store_id)}` : "Shared by all stores") : undefined}>
        {form && (
          <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-4 space-y-4">
            <Field label="Product name" autoFocus={!form.id} value={form.name} state={wrong === "name" && "wrong"} onChange={(e) => { setWrong(""); setForm({ ...form, name: e.target.value }); }} />
            {wrong === "name" && <p className="q-err" role="alert">Type the product name.</p>}
            <div className="grid grid-cols-2 gap-3">
              <div><span className="q-label">Category</span><Pick label="Category" value={groupOf(form)} onChange={(v) => setForm({ ...form, subcategory: v })} options={GROUPS.map((v) => ({ value: v, label: v }))} /></div>
              <div><span className="q-label">Condition</span><Pick label="Condition" value={form.condition} onChange={(v) => setForm({ ...form, condition: v })} options={["New", "UK Used", "Used"].map((v) => ({ value: v, label: v }))} /></div>
              <Money label="Selling price, ₦" value={toNumber(form.price)} onChange={(n) => setForm({ ...form, price: String(n || "") })} />
              <Money label="Last price, ₦" value={form.last} state={tooHigh && "wrong"} onChange={(n) => setForm({ ...form, last: n })} />
              <Money label="Cost price, ₦" value={form.cost} onChange={(n) => setForm({ ...form, cost: n, costKnown: true })} />
              {form.store_id && <Money label={form.id ? `Add stock${stock.get(form.id) !== undefined ? `, ${stock.get(form.id)} now` : ""}` : "How many in stock"} value={form.add_qty} max={99999} onChange={(n) => setForm({ ...form, add_qty: Math.floor(n) })} />}
            </div>
            {tooHigh ? <p className="q-err" role="alert">Last price can't be higher than the selling price.</p> : <p className="q-k">Cashiers see the selling price only.</p>}
            {form.last > 0 && form.cost > form.last && <Note>The last price is below the cost, so a sale at the last price loses money.</Note>}

            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => void onPhoto(e.target.files?.[0])} />
            <div className="flex flex-wrap items-center gap-2" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onPhoto(e.dataTransfer.files?.[0]); }}>
              {realPhoto(form.image) && <img src={realPhoto(form.image)!} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />}
              <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="q-btn q flex-1"><ImageIcon />{uploading ? "Uploading photo…" : "Choose photo"}</button>
              {!uploading && <button type="button" onClick={() => setCamera(true)} className="q-btn q flex-1"><Camera />Take photo</button>}
              {realPhoto(form.image) && <button type="button" onClick={() => setForm({ ...form, image: "" })} className="q-btn q bad"><Trash2 />Remove</button>}
            </div>

            <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-[44px] w-full items-center justify-between font-medium">Brand and barcode <ChevronDown className={cn("h-4 w-4 transition", more && "rotate-180")} /></button>
            {more && (
              <div className="space-y-4">
                <Field label="Brand" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
                <Field label="Barcode. Tap here, then scan the box" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
                {form.id && <label className="flex min-h-[44px] items-center gap-3"><Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /> Show on the POS</label>}
              </div>
            )}
            <button disabled={saving || uploading} className="q-btn go w">{saving ? "Saving…" : form.id ? "Save changes" : "Add product"}</button>
            {camera && <SnapCamera title="Product photo" done="Use photo" onClose={() => setCamera(false)} onDone={(f) => { setCamera(false); void onPhoto(f[0]); }} />}
            {form.id && form.store_id && <button type="button" onClick={removeFromStore} disabled={saving} className="q-btn q bad w">Remove from this store</button>}
          </form>
        )}
      </Panel>
    </div>
  );
};

export default Products;
