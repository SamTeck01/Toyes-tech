import { useEffect, useState } from "react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { ShieldCheck } from "@/components/icons";
import { verifyCode, startSetup, finishSetup } from "@/hq/mfa";

const Slots = ({ value, onChange, onDone, disabled }: { value: string; onChange: (v: string) => void; onDone: (v: string) => void; disabled?: boolean }) => (
  <InputOTP autoFocus maxLength={6} inputMode="numeric" pattern="^[0-9]*$" value={value} disabled={disabled} onChange={(v) => { onChange(v); if (v.length === 6) onDone(v); }}>
    <InputOTPGroup className="gap-2">
      {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="h-14 w-12 rounded-xl border border-line bg-white text-2xl font-bold first:rounded-xl last:rounded-xl sm:w-14" />)}
    </InputOTPGroup>
  </InputOTP>
);

/** Step 2 of signing in: the 6-digit code from the authenticator app. */
export const CodeStep = ({ onVerified, onCancel }: { onVerified: () => void; onCancel: () => void }) => {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (v: string) => {
    setBusy(true); setError("");
    try { await verifyCode(v); onVerified(); } catch (e) { setError((e as Error).message); setCode(""); } finally { setBusy(false); }
  };
  return (
    <div>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-red-700"><ShieldCheck className="h-6 w-6" /></span>
      <h1 className="mt-4 font-display text-[26px] font-extrabold leading-tight">Enter your 6-digit code</h1>
      <p className="mt-1 text-sm text-ink/70">Open your authenticator app (e.g. Google Authenticator) and type the code for Toyes Tech.</p>
      <div className="mt-5"><Slots value={code} onChange={setCode} onDone={go} disabled={busy} /></div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button onClick={onCancel} className="mt-5 text-sm font-semibold text-ink/70 hover:text-ink">Use a different account</button>
    </div>
  );
};

/** Set up 2-step: scan the QR code, then confirm with one code. */
export const SetupStep = ({ onDone, forced }: { onDone: () => void; forced?: boolean }) => {
  const [s, setS] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { startSetup().then(setS).catch((e) => setError((e as Error).message)); }, []);
  const go = async (v: string) => {
    if (!s) return;
    setBusy(true); setError("");
    try { await finishSetup(s.factorId, v); onDone(); } catch (e) { setError((e as Error).message); setCode(""); } finally { setBusy(false); }
  };
  return (
    <div>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-red-700"><ShieldCheck className="h-6 w-6" /></span>
      <h1 className="mt-4 font-display text-[26px] font-extrabold leading-tight">{forced ? "Protect your account" : "Turn on 2-step sign-in"}</h1>
      <p className="mt-1 text-sm text-ink/70">{forced ? "Managers and the owner sign in with a password and a code from their phone. It takes 1 minute." : "After your password you'll also type a code from your phone."}</p>
      <ol className="mt-5 space-y-4 text-sm">
        <li><b>1.</b> Install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b> from the Play Store / App Store.</li>
        <li>
          <b>2.</b> In the app, tap <b>+</b> and scan this code:
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <div className="flex h-44 w-44 items-center justify-center rounded-2xl border border-line bg-white p-2">{s ? <img src={s.qr} alt="QR code to scan with the authenticator app" className="h-full w-full" /> : <span className="text-xs text-ink/60">Loading…</span>}</div>
            {s && <p className="max-w-[220px] text-xs text-ink/70">Can't scan? Choose "Enter a setup key" and type:<br /><code className="mt-1 block break-all rounded-lg bg-stone-100 px-2 py-1.5 font-mono text-[13px] font-bold text-ink">{s.secret}</code></p>}
          </div>
        </li>
        <li><b>3.</b> Type the 6-digit code the app shows:<div className="mt-3"><Slots value={code} onChange={setCode} onDone={go} disabled={busy || !s} /></div></li>
      </ol>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
};
