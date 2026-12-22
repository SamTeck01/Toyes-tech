import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { toast } from "sonner";
import { useHQ, rpc } from "@/hq/HQContext";
import { supabase } from "@/lib/supabase";
import { requiresTwoStep } from "@/hq/mfa";
import { Switch } from "@/components/ui/switch";
import { ShieldCheck, LogOut } from "@/components/icons";
import { confirmAction } from "@/components/Confirm";
import { Panel, btn } from "@/components/hq/skin";

const Security = () => {
  const { me, isOwner, signOut } = useHQ();
  const [myEmail, setMyEmail] = useState<string | null | undefined>(undefined);
  const [required, setRequired] = useState(true);
  const [lastIn, setLastIn] = useState<string | null>(null);
  const load = async () => {
    const { data: em } = await supabase!.rpc("staff_emails");
    setMyEmail(((em ?? []) as { id: string; email: string | null }[]).find((x) => x.id === me?.id)?.email ?? null);
    setRequired(await requiresTwoStep());
    const { data } = await supabase!.auth.getUser();
    setLastIn(data.user?.last_sign_in_at ?? null);
  };
  useEffect(() => { void load(); }, []);

  return (
    <div className="max-w-3xl space-y-5">
      <Helmet><title>Security | Toyes Tech HQ</title></Helmet>
      <div>
        <h1 className="font-display text-[28px] font-extrabold tracking-tight md:text-[32px]">Security</h1>
        <p className="text-sm text-ink/70">Keep your account safe. Signed in as <b>@{me?.username}</b>{lastIn ? ` · last sign-in ${new Date(lastIn).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}` : ""}.</p>
      </div>

      <Panel title="Email code at sign-in">
        <div className="flex items-start gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${myEmail ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}><ShieldCheck className="h-5 w-5" /></span>
          <div className="text-sm">
            {myEmail === undefined ? <p className="text-ink/70">Checking…</p> : myEmail ? (
              <>
                <p className="font-bold">Codes go to {myEmail}</p>
                <p className="text-ink/70">When you sign in to HQ, we email you a 6-digit code to type after your password. The POS never asks for a code.</p>
              </>
            ) : (
              <>
                <p className="font-bold">No email on your account</p>
                <p className="text-ink/70">Add your email under Staff → your name → Edit, so sign-in codes can reach you.</p>
              </>
            )}
            <p className="mt-2 text-xs text-ink/70">Paused for now: this switches on after the shop's domain and email are set up. Until then, sign in with your password only.</p>
          </div>
        </div>
      </Panel>

      {isOwner && (
        <Panel title="Rules for the team">
          <label className="flex items-center justify-between gap-4">
            <span><span className="block text-sm font-bold">Email a sign-in code to managers and the owner</span><span className="block text-xs text-ink/70">Asked when signing in to HQ only. Cashiers and the POS are never asked.</span></span>
            <Switch checked={required} className="data-[state=checked]:bg-primary" onCheckedChange={async (v) => {
              try { await rpc("set_setting", { p_key: "security", p_value: { require_2fa: v } }); setRequired(v); toast.success(v ? "Sign-in codes are on" : "Sign-in codes are off"); } catch (e) { toast.error((e as Error).message); }
            }} />
          </label>
          <p className="mt-5 border-t border-line pt-5 text-xs text-ink/70">Price limits: each product has a <b>last price</b> (set in Products). Nobody, including managers, can sell below it.</p>
        </Panel>
      )}

      <Panel title="Sessions">
        <div className="space-y-3">
          <p className="text-sm text-ink/70">You stay signed in until you sign out. Signing out of HQ also signs out the POS on the same browser.</p>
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
