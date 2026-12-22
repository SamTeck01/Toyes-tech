import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { confirmAction } from "@/components/Confirm";
import { Switch } from "@/components/ui/switch";
import { useHQ, staffAdmin, type Role } from "@/hq/HQContext";
import { fetchSales, startOfDay, type SaleRow } from "@/hq/data";
import { supabase } from "@/lib/supabase";
import { Plus } from "@/components/icons";
import { formatPrice } from "@/lib/format";
import StaffForm, { type StaffPerson } from "@/components/hq/StaffForm";
import { Top, Box, Row, Blocks, Failed, Empty, plural, shortStore } from "@/components/hq/ui";

const JOB: Record<Role, string> = { super_admin: "Owner", manager: "Manager", cashier: "Cashier" };
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

const Staff = () => {
  const { stores } = useHQ();
  const [list, setList] = useState<StaffPerson[] | null>(null);
  const [sales, setSales] = useState<SaleRow[] | null>(null);
  const [failed, setFailed] = useState({ list: false, sales: false });
  const [adding, setAdding] = useState(false);
  const [switching, setSwitching] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);
  const [params, setParams] = useSearchParams();

  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("staff").select("id,full_name,username,role,store_id,active,on_shift").order("full_name");
    setFailed((f) => ({ ...f, list: !!error }));
    if (!error) setList((data ?? []) as StaffPerson[]);
  }, []);
  const loadSales = useCallback(async () => {
    try { setSales(await fetchSales({ from: startOfDay(6), limit: 20000 })); setUpdated(new Date()); setFailed((f) => ({ ...f, sales: false })); } catch { setFailed((f) => ({ ...f, sales: true })); }
  }, []);
  useEffect(() => { void load(); void loadSales(); }, [load, loadSales]);
  useEffect(() => { if (params.get("new") === "1" && stores.length) { setAdding(true); setParams({}, { replace: true }); } }, [params, setParams, stores.length]);

  const sold = useMemo(() => {
    const m = new Map<string, { n: number; v: number }>();
    for (const s of sales ?? []) if (s.status === "completed") { const e = m.get(s.cashier_id) ?? { n: 0, v: 0 }; e.n++; e.v += s.total; m.set(s.cashier_id, e); }
    return m;
  }, [sales]);
  const of = (id: string) => sold.get(id) ?? { n: 0, v: 0 };
  const top = Math.max(1, ...[...sold.values()].map((x) => x.v));
  const working = (list ?? []).filter((s) => s.active).sort((a, b) => of(b.id).v - of(a.id).v || a.full_name.localeCompare(b.full_name));
  const gone = (list ?? []).filter((s) => !s.active);
  const cashiers = working.filter((s) => s.role === "cashier").sort((a, b) => a.full_name.localeCompare(b.full_name));
  const storeOf = (id: string | null) => (id ? shortStore(stores.find((s) => s.id === id)?.name ?? "Store") : "All stores");

  const setShift = async (s: StaffPerson, on: boolean) => {
    if (!on && !(await confirmAction({ title: `Close ${s.full_name}'s shift?`, body: "They are signed out of the POS and can't sign in until you open their next shift.", confirm: "Close shift" }))) return;
    setSwitching(s.id);
    try {
      await staffAdmin({ action: "set_shift", id: s.id, on });
      toast.success(on ? `${s.full_name} can use the POS now.` : `${s.full_name}'s shift is closed.`);
      await load();
    } catch (e) { toast.error((e as Error).message); } finally { setSwitching(""); }
  };

  return (
    <>
      <Helmet><title>Staff | Toyes Tech HQ</title></Helmet>
      <Top title="Staff" sub="Last 7 days" asOf={updated}><button onClick={() => setAdding(true)} disabled={!stores.length} className="q-btn go"><Plus />Add staff</button></Top>
      <div className="q-g">
        <Box s={16} m={24} className="li">
          {list === null || (sales === null && !failed.sales) ? (failed.list ? <Failed what="Staff" retry={() => void load()} /> : <Blocks rows={6} />) : working.length === 0 ? <Empty title="No staff yet.">Add a cashier so they can sign in to the POS.</Empty> : (
            <>
              {failed.sales && <Failed what="Their sales" retry={() => void loadSales()} />}
              <ul className="q-rows">{working.map((s) => {
                const x = of(s.id);
                return <Row key={s.id} to={`/admin/staff/${s.id}`} lead={<span className="q-av mr-1">{initials(s.full_name)}</span>} a={s.full_name}
                  b={<>{[s.role !== "cashier" && JOB[s.role], storeOf(s.store_id), x.n ? plural(x.n, "sale") : s.role === "cashier" && "no sales yet"].filter(Boolean).join(", ")}{x.v > 0 && <span className="q-prog !mb-1 !mt-2.5 max-w-[420px]"><i style={{ width: `${(x.v / top) * 100}%` }} /></span>}</>}
                  v={x.v ? <span className="q-fig">{formatPrice(x.v)}</span> : ""} />;
              })}</ul>
            </>
          )}
        </Box>
        <div className="q-col" style={{ "--s": 8, "--m": 24 } as React.CSSProperties}>
          {cashiers.length > 0 && (
            <Box title="Shifts" className="pad">
              <p className="q-k pb-2">Off shift, a cashier can't sign in to the POS.</p>
              <ul className="q-rows">{cashiers.map((s) => <li key={s.id}><label className="q-r cursor-pointer"><span className="q-l"><b>{s.full_name}</b><small>{s.on_shift ? "On shift" : "Off shift"}, {storeOf(s.store_id)}</small></span><Switch aria-label={`${s.full_name} on shift`} disabled={switching === s.id} checked={!!s.on_shift} onCheckedChange={(v) => void setShift(s, v)} className="data-[state=checked]:bg-[#0B6B45]" /></label></li>)}</ul>
            </Box>
          )}
          {gone.length > 0 && <Box title="No longer working here"><ul className="q-rows">{gone.map((s) => <Row key={s.id} a={s.full_name} b={`${JOB[s.role]}, ${storeOf(s.store_id)}`} to={`/admin/staff/${s.id}`} />)}</ul></Box>}
        </div>
      </div>
      {adding && <StaffForm onClose={() => setAdding(false)} onSaved={() => void load()} />}
    </>
  );
};

export default Staff;
