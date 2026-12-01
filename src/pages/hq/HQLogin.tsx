import { useState } from "react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import Spinner from "@/components/Spinner";
import PasswordInput from "@/components/PasswordInput";
import { Navigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { supabase, signInStaff, verifyLoginCode, isCloudConfigured } from "@/lib/supabase";
import { useHQ, staffAdmin, errMsg } from "@/hq/HQContext";
import { LogoMark } from "@/components/Logo";

const input = "w-full rounded-xl border border-line px-4 py-3 text-[15px] outline-none focus:border-ink/40 focus:ring-4 focus:ring-ink/5";

const HQLogin = () => {
  const { me, loading } = useHQ();
  const [mode, setMode] = useState<"signin" | "owner">("signin");
  const [f, setF] = useState({ full_name: "", username: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ ticket: string; sentTo: string } | null>(null);
  const [code, setCode] = useState("");

  if (!loading && me) return <Navigate to="/admin" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (/\s/.test(f.username.trim())) return setError("Usernames can't have spaces. Remove the space and try again.");
    if (mode === "owner" && f.password !== f.confirm) return setError("Passwords don't match.");
    setBusy(true);
    try {
      if (mode === "owner") await staffAdmin({ action: "bootstrap_owner", full_name: f.full_name, username: f.username, password: f.password });
      const r = await signInStaff(f.username, f.password, "hq");
      if ("needsCode" in r) { setPending({ ticket: r.ticket, sentTo: r.sentTo }); setCode(""); return; }
      await checkAccess();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (value: string) => {
    if (!pending) return;
    setError("");
    setBusy(true);
    try {
      await verifyLoginCode(pending.ticket, value);
      await checkAccess();
    } catch (err) {
      setError(errMsg(err));
      setCode("");
      if (/expired|sign in again/i.test(errMsg(err))) setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const checkAccess = async () => {
    {
      const { data: u } = await supabase!.auth.getUser();
      const { data: staff } = await supabase!.from("staff").select("role,active").eq("id", u.user!.id).maybeSingle();
      if (!staff || !staff.active) {
        await supabase!.auth.signOut();
        throw new Error("This account doesn't have admin access.");
      }
      if (staff.role === "cashier") {
        await supabase!.auth.signOut();
        throw new Error("Cashiers sell from the POS. Ask a manager for admin access.");
      }
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-stone-100 p-4">
      <Helmet><title>Admin sign in | Toyes Tech</title></Helmet>
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5 md:p-8">
        <div className="mb-6 flex items-center gap-2.5"><LogoMark /><span className="text-xl font-extrabold">Toyes<span className="text-primary">Tech</span> <span className="text-sm font-semibold text-ink/70">HQ</span></span></div>
        {!isCloudConfigured ? (
          <p className="text-sm text-ink/70">The admin isn't connected to the cloud database yet.</p>
        ) : pending ? (
          <div>
            <h1 className="text-2xl font-extrabold">Check your email</h1>
            <p className="mt-1 text-sm text-ink/70">We sent a 6-digit code to <b>{pending.sentTo}</b>. It expires in 10 minutes.</p>
            <div className="mt-6">
              <InputOTP autoFocus maxLength={6} inputMode="numeric" pattern="^[0-9]*$" value={code} disabled={busy} onChange={(v) => { setCode(v); if (v.length === 6) void submitCode(v); }}>
                <InputOTPGroup className="gap-2">
                  {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="h-14 w-12 rounded-xl border border-line bg-white text-2xl font-bold first:rounded-xl last:rounded-xl sm:w-14" />)}
                </InputOTPGroup>
              </InputOTP>
            </div>
            {busy && <p className="mt-3 flex items-center gap-2 text-sm text-ink/70"><Spinner /> Checking the code…</p>}
            {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <p className="mt-5 text-sm text-ink/70">No email? Check spam, or <button type="button" onClick={() => { setPending(null); setError(""); }} className="font-bold text-red-700 hover:underline">sign in again</button> to get a new code.</p>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-extrabold">{mode === "signin" ? "Sign in" : "Create the owner account"}</h1>
            <p className="mt-1 text-sm text-ink/70">{mode === "signin" ? "For the owner and store managers." : "One time only: this account controls all stores."}</p>
            <form onSubmit={submit} className="mt-6 space-y-3">
              {mode === "owner" && <input className={input} placeholder="Your full name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required />}
              <input className={input} placeholder={mode === "owner" ? "Username (no spaces)" : "Username or email"} autoComplete="username" autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required />
              <PasswordInput className={input} placeholder="Password" autoComplete={mode === "owner" ? "new-password" : "current-password"} minLength={mode === "owner" ? 8 : undefined} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
              {mode === "owner" && <PasswordInput className={input} placeholder="Confirm password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />}
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <button disabled={busy} className="w-full rounded-xl bg-primary py-3.5 font-bold text-white disabled:opacity-60">{busy ? <span className="inline-flex items-center gap-2"><Spinner light /> Signing in…</span> : mode === "signin" ? "Sign in" : "Create owner account"}</button>
            </form>
            {(mode === "owner" || new URLSearchParams(window.location.search).has("setup")) && <button onClick={() => { setMode(mode === "signin" ? "owner" : "signin"); setError(""); }} className="mt-4 w-full text-center text-sm font-semibold text-ink/70 hover:text-black">
              {mode === "signin" ? "First time setting up? Create the owner account" : "Back to sign in"}
            </button>}
          </>
        )}
      </div>
    </div>
  );
};

export default HQLogin;
