import { useState } from "react";
import { toast } from "sonner";
import { confirmAction } from "@/components/Confirm";
import { Switch } from "@/components/ui/switch";
import PasswordInput from "@/components/PasswordInput";
import { useHQ, staffAdmin, type Role, type Staff } from "@/hq/HQContext";
import { Field, Note, Panel, Pick } from "./ui";

/** A readable random password: no look-alike letters, 10 characters. */
const makePassword = () => {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => chars[n % chars.length]).join("");
};
const ROLES: { value: Role; label: string; hint: string }[] = [
  { value: "cashier", label: "Cashier", hint: "Sells on the POS only" },
  { value: "manager", label: "Manager", hint: "The POS, and HQ for their store" },
  { value: "super_admin", label: "Owner", hint: "Everything, in all stores" },
];
export type StaffPerson = Staff & { email?: string | null; on_shift?: boolean };
/** Owners edit anyone but other owners; managers edit their cashiers. */
export const canEditStaff = (s: StaffPerson, isOwner: boolean) => s.role !== "super_admin" && (isOwner || s.role === "cashier");

const StaffForm = ({ person, onClose, onSaved }: { person?: StaffPerson; onClose: () => void; onSaved: () => void }) => {
  const { me, stores, isOwner } = useHQ();
  const mine = isOwner ? stores : stores.filter((s) => s.id === me?.store_id);
  const [form, setForm] = useState({ full_name: person?.full_name ?? "", username: person?.username ?? "", email: person?.email ?? "", password: "", role: person?.role ?? ("cashier" as Role), store_id: person?.store_id ?? mine[0]?.id ?? "", pin: "", active: person?.active ?? true });
  const [busy, setBusy] = useState(false);
  const self = !!person && person.id === me?.id;

  const save = async () => {
    if ((!person && /\s/.test(form.username.trim())) || /\s/.test(form.email.trim())) return toast.error("Usernames and emails can't have spaces. Remove the space and try again.");
    setBusy(true);
    try {
      if (person) await staffAdmin({ action: "update_staff", id: person.id, full_name: form.full_name, email: form.email.trim(), role: form.role, store_id: form.store_id, active: form.active, password: form.password || undefined });
      else await staffAdmin({ action: "create_staff", ...form });
      toast.success(person ? "Saved." : `${form.full_name} added. They sign in with their username or email.`);
      onSaved(); onClose();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const resetTwoStep = async () => {
    if (!person || !(await confirmAction({ title: `Reset 2-step for ${person.full_name}?`, body: "Use this if they lost or changed their phone. They set it up again at their next sign-in.", confirm: "Reset" }))) return;
    try { await staffAdmin({ action: "reset_two_step", id: person.id }); toast.success("2-step reset. They set it up at their next sign-in."); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Panel open onClose={onClose} title={person ? `Edit ${person.full_name}` : "Add staff"} sub={person ? "Leave the password empty to keep it." : "They can sign in as soon as you save."}>
      <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Full name" autoFocus required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        {!self && (
          <>
            <div><p className="q-label">Job</p><Pick label="Job" value={form.role} onChange={(v) => setForm({ ...form, role: v as Role })} options={ROLES.filter((r) => r.value === "cashier" || (isOwner && (r.value === "manager" || !person)))} /></div>
            {form.role !== "super_admin" && <div><p className="q-label">Store</p><Pick label="Store" disabled={!isOwner} value={form.store_id} onChange={(store_id) => setForm({ ...form, store_id })} options={mine.map((s) => ({ value: s.id, label: s.name }))} /></div>}
          </>
        )}
        {person ? <p className="q-k">Username: <span className="text-[#111114]">{person.username}</span></p> : <Field label="Username, no spaces" required autoCapitalize="none" autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />}
        <Field label="Email, if they have one" type="email" autoCapitalize="none" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <div>
          <div className="flex items-center justify-between gap-3"><label htmlFor="staff-pass" className="q-label">{person ? "New password" : "Password"}, 8 or more characters</label><button type="button" className="q-lk -my-3 underline" onClick={() => setForm({ ...form, password: makePassword() })}>Make one</button></div>
          <PasswordInput id="staff-pass" minLength={8} autoComplete="new-password" className="q-f" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={!person} />
        </div>
        {form.password && <Note>Send them the password now. It can't be shown again, but you can always set a new one.</Note>}
        {person && !self && <label className="flex min-h-[44px] items-center justify-between gap-3"><span>Works here<small>Switch off when someone leaves. They are signed out at once.</small></span><Switch checked={form.active} onCheckedChange={(active) => setForm({ ...form, active })} className="data-[state=checked]:bg-[#111114]" /></label>}
        <button disabled={busy} className="q-btn go w">{busy ? "Saving" : person ? "Save" : "Add staff"}</button>
        {person && !self && isOwner && <button type="button" onClick={() => void resetTwoStep()} className="q-btn q w !mt-2">Reset 2-step sign-in</button>}
      </form>
    </Panel>
  );
};

export default StaffForm;
