import { useEffect, useState } from "react";

/**
 * A computer with the wrong date/time makes every sign-in look expired, so it keeps renewing and then signs
 * people out. Compare this computer's clock with the website's clock and warn loudly if they disagree.
 */
const ClockCheck = () => {
  const [skewMin, setSkewMin] = useState(0);
  useEffect(() => {
    const check = async () => {
      try {
        const t0 = Date.now();
        const res = await fetch(`/favicon.svg?clock=${t0}`, { method: "HEAD", cache: "no-store" });
        const server = Date.parse(res.headers.get("date") ?? "");
        if (!server) return;
        const local = (t0 + Date.now()) / 2;
        setSkewMin(Math.round((local - server) / 60000));
      } catch { /* offline: can't check */ }
    };
    void check();
    const t = setInterval(check, 10 * 60_000);
    return () => clearInterval(t);
  }, []);
  if (Math.abs(skewMin) < 3) return null;
  const ahead = skewMin > 0;
  const mins = Math.abs(skewMin);
  const amount = mins >= 120 ? `${Math.round(mins / 60)} hours` : `${mins} minutes`;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white">
      <span>This computer's clock is {amount} {ahead ? "fast" : "slow"}. That makes the POS sign people out. Fix it: Windows Settings → Time &amp; language → Date &amp; time → turn on "Set time automatically", then press "Sync now".</span>
      <button onClick={() => window.location.reload()} className="shrink-0 rounded-lg bg-white/20 px-3 py-1 font-bold hover:bg-white/30">I fixed it</button>
    </div>
  );
};

export default ClockCheck;
