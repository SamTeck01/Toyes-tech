import { useEffect, useLayoutEffect, useState } from "react";
import ErrorBoundary from "@/components/ErrorBoundary";
import { toast } from "sonner";
import PasswordInput from "@/components/PasswordInput";
import { Helmet } from "react-helmet-async";
import { useLiveQuery } from "dexie-react-hooks";
import { isCloudConfigured } from "@/lib/supabase";
import { localDb, type LocalStaff } from "@/pos/localdb";
import { configureServer, getDevice, startSync } from "@/pos/engine";
import { supabaseServer } from "@/pos/supabaseServer";
import { getMe, signIn, listStores, setupTill, setCashier, getCashier, resumeFromSession, followStore } from "@/pos/session";
import { supabase, takeDeliberateSignOut, markDeliberateSignOut } from "@/lib/supabase";
import { setMeta } from "@/pos/localdb";
import PosSell from "./PosSell";
import "./pos.css";
import { LogoMark } from "@/components/Logo";

/** One panel in the middle of the screen: sign in, or pick the store. */
const Shell = ({ children }: { children: React.ReactNode }) => (
  <main className="p-in1">
    <Helmet><title>Toyes Tech POS</title></Helmet>
    <div>
      <div className="lg"><LogoMark className="h-9 w-9" /><span>Toyes<i>Tech</i></span><span className="p-k">Point of sale</span></div>
      <div className="bx">{children}</div>
      <p className="p-k p-sm" style={{ marginTop: 18, textAlign: "center" }}>Keeps selling with no internet. Sales sync by themselves.</p>
    </div>
  </main>
);

const SignIn = () => {
  const [form, setForm] = useState({ username: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Shell>
      <h1>Sign in to the POS</h1>
      <p className="p-k" style={{ marginTop: 4 }}>Same username and password as HQ. You stay signed in on this computer.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (/\s/.test(form.username.trim())) return setError("Usernames can't have spaces. Remove the space and try again.");
          setBusy(true);
          try {
            await signIn(form.username, form.password);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="p-f">Username or email<input className="p-in" autoComplete="username" autoCapitalize="none" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /></label>
        <label className="p-f">Password<PasswordInput className="p-in mt-1.5" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
        {error && <p role="alert" className="p-er" style={{ marginTop: 6 }}>{error}</p>}
        <button disabled={busy} className="p-btn go full">{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </Shell>
  );
};

const ChooseStore = ({ role, storeId }: { role: string; storeId: string | null }) => {
  const [stores, setStores] = useState<{ id: string; code: string; name: string }[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const start = async (store: { id: string; code: string; name: string }) => {
    setChosen(store.id);
    setBusy(true);
    setError("");
    try {
      await setupTill(store, "Front counter");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    listStores()
      .then((s) => {
        const visible = role === "super_admin" ? s : s.filter((x) => x.id === storeId);
        setStores(visible);
        if (visible.length === 1) void start(visible[0]);
      })
      .catch((e) => setError((e as Error).message));
  }, [role, storeId]);
  return (
    <Shell>
      <h1>Set up this POS</h1>
      <p className="p-k" style={{ marginTop: 4 }}>Tap the store this computer sells for. You only do this once.</p>
      {stores === null && !error && <p className="p-k" style={{ marginTop: 20 }}>Loading stores…</p>}
      {stores?.length === 0 && <p className="p-low" style={{ marginTop: 20 }}>No stores yet. The owner needs to add stores in the admin first.</p>}
      {stores && stores.length > 0 && (
        <div className="p-rows" style={{ marginTop: 14 }}>
          {stores.map((s) => (
            <button key={s.id} disabled={busy} onClick={() => start(s)} className="p-row">
              <span className="p-b">{s.name}</span>
              <span className="p-k">{busy && chosen === s.id ? "Setting up…" : "Sell here"}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="p-er" style={{ marginTop: 6 }}>{error}</p>}
    </Shell>
  );
};

const PosApp = () => {
  const me = useLiveQuery(getMe, [], undefined);
  const device = useLiveQuery(getDevice, [], undefined);
  const cashier = useLiveQuery(getCashier, [], undefined);

  useLayoutEffect(() => { document.body.classList.add("pos"); return () => document.body.classList.remove("pos"); }, []);
  useEffect(() => {
    configureServer(supabaseServer);
    startSync();
  }, []);
  // The POS always follows who is signed in on this browser: sign out of HQ and the POS is signed out too;
  // sign in as someone else and the POS sells as them. No PINs.
  const [resuming, setResuming] = useState(true);
  useEffect(() => {
    if (!supabase) return;
    let moving = false;
    const follow = async () => {
      if (moving) return;
      moving = true;
      try { const store = await followStore(); if (store) toast.success(`This POS now sells for ${store}.`); } catch { /* tried again within a minute */ } finally { moving = false; }
    };
    const sync = async () => {
      const { data } = await supabase!.auth.getSession();
      const uid = data.session?.user.id;
      const current = await getMe();
      if (!uid) {
        // Only a deliberate sign-out (POS or HQ on this browser) leaves the selling screen. If the sign-in merely
        // failed to renew (no internet, wrong clock), keep selling: sales wait on this computer and the status pill
        // asks for the password to sync them.
        if (current && takeDeliberateSignOut()) { await setMeta("me", null); await setMeta("cashier", null); }
      } else if (!current || current.id !== uid) {
        await resumeFromSession();
      }
      setResuming(false);
      void follow();
    };
    // Cashiers: if the manager closes the shift, this POS signs them out within a minute.
    const shiftCheck = async () => {
      const current = await getMe();
      if (!current || current.role !== "cashier" || !navigator.onLine) return;
      const { data } = await supabase!.from("staff").select("on_shift").eq("id", current.id).maybeSingle();
      if (data && data.on_shift === false) {
        markDeliberateSignOut();
        await supabase!.auth.signOut({ scope: "local" });
        toast.error("Your shift has been closed by your manager.");
      }
    };
    const shiftTimer = setInterval(() => { void shiftCheck(); void follow(); }, 60_000);
    void sync();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => { if (event !== "TOKEN_REFRESHED") void sync(); });
    const onFocus = () => void sync();
    window.addEventListener("focus", onFocus);
    return () => { sub.subscription.unsubscribe(); window.removeEventListener("focus", onFocus); clearInterval(shiftTimer); };
  }, []);
  useEffect(() => {
    if (me && cashier !== undefined && (!cashier || cashier.id !== me.id)) void setCashier(me);
  }, [me, cashier]);

  if (!isCloudConfigured) {
    return (
      <Shell>
        <h1>Almost ready</h1>
        <p className="p-k" style={{ marginTop: 4 }}>The POS isn't connected to the Toyes Tech cloud database yet. Once it's connected, sign in here to set up this POS.</p>
      </Shell>
    );
  }
  if (me === undefined || device === undefined || cashier === undefined) return <div className="min-h-[100dvh]" />;
  if (!me) return resuming ? <div className="min-h-[100dvh]" /> : <SignIn />;
  if (!device) return <ChooseStore role={me.role} storeId={me.store_id} />;
  if (!cashier) return <div className="min-h-[100dvh]" />;
  return <ErrorBoundary where="pos"><PosSell key={device.store_id} device={device} cashier={cashier} me={me} /></ErrorBoundary>;
};

export default PosApp;
