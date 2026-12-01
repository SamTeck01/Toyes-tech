import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { verifiedFactor, removeTwoStep, requiresTwoStep } from "@/hq/mfa";
import { SetupStep } from "@/components/hq/TwoStep";
import { Switch } from "@/components/ui/switch";
import { ShieldCheck, LogOut } from "@/components/icons";
import { confirmAction } from "@/components/Confirm";
import { Panel, btn } from "@/components/hq/kit";

const Security = () => {
  const { me, isOwner, signOut } = useHQ();
  const [on, setOn] = useState<boolean | null>(null);
  const [required, setRequired] = useState(true);
  const [settingUp, setSettingUp] = useState(false);
  const [lastIn, setLastIn] = useState<string | null>(null);
  const [maxPct, setMaxPct] = useState("10");
  const load = async () => {
    setOn(!!(await verifiedFactor()));
    setRequired(await requiresTwoStep());
    const { data } = await supabase!.auth.getUser();
    setLastIn(data.user?.last_sign_in_at ?? null);
    const { data: r } = await supabase!.rpc("pos_rules");
    if (r?.max_discount_pct != null) setMaxPct(String(r.max_discount_pct));
  };
  useEffect(() => { void load(); }, []);

  return (
    <div className="max-w-3xl space-y-5">
      <Helmet><title>Security | Toyes Tech HQ</title></Helmet>
      <div>
        <h1 className="font-display text-[28px] font-extrabold tracking-tight md:text-[32px]">Security</h1>
        <p className="text-sm text-ink/70">Keep your account safe. Signed in as <b>@{me?.username}</b>{lastIn ? ` · last sign-in ${new Date(lastIn).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}` : ""}.</p>
      </div>

      <Panel title="2-step sign-in">
        {settingUp ? (
          <SetupStep onDone={async () => { await supabase!.auth.refreshSession(); setSettingUp(false); toast.success("2-step sign-in is on"); void load(); }} />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${on ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}><ShieldCheck className="h-5 w-5" /></span>
              <div>
                <p className="font-bold">{on === null ? "Checking…" : on ? "On" : "Off"}</p>
                <p className="text-sm text-ink/70">{on ? "Signing in needs your password and a code from your authenticator app." : "Anyone with your password can sign in. Turn this on."}</p>
              </div>
            </div>
            {on ? (
              <button className={btn.secondary} onClick={async () => {
                if (required && me?.role !== "cashier") return toast.error("2-step is required for managers and the owner. You can set it up on a new phone instead.");
                if (!(await confirmAction({ title: "Turn off 2-step sign-in?", body: "Your account will only be protected by your password.", confirm: "Turn off", danger: true }))) return;
                try { await removeTwoStep(); toast.success("2-step sign-in is off"); void load(); } catch (e) { toast.error((e as Error).message); }
              }}>Turn off</button>
            ) : (
              <button className={btn.primary} onClick={() => setSettingUp(true)}>Turn on</button>
            )}
          </div>
        )}
        {on && !settingUp && (
          <p className="mt-4 rounded-xl bg-stone-50 px-4 py-3 text-xs text-ink/70">Changed phones? Ask the owner to reset your 2-step under Staff, then set it up again on the new phone.</p>
        )}
      </Panel>

      {isOwner && (
        <Panel title="Rules for the team">
          <label className="flex items-center justify-between gap-4">
            <span><span className="block text-sm font-bold">Require 2-step for managers and the owner</span><span className="block text-xs text-ink/70">They must set it up the next time they sign in. Cashiers on the POS are not affected.</span></span>
            <Switch checked={required} className="data-[state=checked]:bg-primary" onCheckedChange={async (v) => {
              try { await rpc("set_setting", { p_key: "security", p_value: { require_2fa: v } }); setRequired(v); toast.success(v ? "2-step is now required" : "2-step is now optional"); } catch (e) { toast.error((e as Error).message); }
            }} />
          </label>
          <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-5">
            <span><span className="block text-sm font-bold">Most a cashier can take off a sale</span><span className="block text-xs text-ink/70">Price cuts and discounts together. The server refuses anything above this, even from a tampered POS. Managers have no limit.</span></span>
            <form className="flex items-center gap-2" onSubmit={async (e) => {
              e.preventDefault();
              const v = Math.min(100, Math.max(0, Math.floor(Number(maxPct) || 0)));
              try { await rpc("set_setting", { p_key: "pos_rules", p_value: { max_discount_pct: v } }); setMaxPct(String(v)); toast.success(`Cashiers can now take off up to ${v}%`); } catch (err) { toast.error((err as Error).message); }
            }}>
              <div className="relative"><input inputMode="numeric" value={maxPct} onChange={(e) => setMaxPct(e.target.value.replace(/\D/g, "").slice(0, 3))} className="h-11 w-20 rounded-xl border border-line px-3 pr-7 text-right text-base font-bold outline-none focus:border-ink/40" aria-label="Maximum discount percent" /><span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-ink/70">%</span></div>
              <button className={btn.primary}>Save</button>
            </form>
          </div>
        </Panel>
      )}

      <Panel title="Sessions">
        <div className="space-y-3">
          <p className="text-sm text-ink/70">HQ signs you out by itself after 30 minutes without activity. Signing out of HQ also signs out the POS on the same browser.</p>
          <div className="flex flex-wrap gap-2">
            <button className={btn.secondary} onClick={async () => {
              if (!(await confirmAction({ title: "Sign out everywhere else?", body: "Every other phone, laptop and POS signed in with your account will be signed out. This device stays signed in.", confirm: "Sign out others" }))) return;
              const { error } = await supabase!.auth.signOut({ scope: "others" });
              if (error) toast.error(error.message); else toast.success("Signed out of all other devices");
            }}><LogOut className="h-4 w-4" /> Sign out other devices</button>
            <button className={btn.secondary} onClick={() => void signOut()}><LogOut className="h-4 w-4" /> Sign out here</button>
          </div>
        </div>
      </Panel>
    </div>
  );
};

export default Security;
