import { useEffect, useState } from "react";
import type { NetStatus } from "@/lib/supabase";

/** Red bar at the top when the server can't be reached, so an empty page never looks like "no data". */
const NetBanner = () => {
  const [down, setDown] = useState(typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const onNet = (e: Event) => setDown((e as CustomEvent<NetStatus>).detail === "down");
    const off = () => setDown(true);
    const on = () => setDown(false);
    window.addEventListener("toyes-net", onNet);
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("toyes-net", onNet); window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, []);
  if (!down) return null;
  return (
    <div role="alert" className="flex items-center justify-between gap-3 bg-red-600 px-4 py-2.5 text-sm font-semibold text-white">
      <span>Can't reach the server. Check the internet. Figures may be out of date.</span>
      <button onClick={() => window.location.reload()} className="shrink-0 rounded-lg bg-white/20 px-3 py-1 font-bold hover:bg-white/30">Retry</button>
    </div>
  );
};

export default NetBanner;
