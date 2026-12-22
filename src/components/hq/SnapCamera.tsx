import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Camera, Check, Plus, RotateCcw, X, Zap } from "@/components/icons";

interface Shot { file: File; url: string }

const why = (e: unknown) => {
  const name = (e as Error)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "The camera is blocked for this site. Tap the icon beside the web address, allow Camera, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera found on this device.";
  if (name === "NotReadableError" || name === "AbortError") return "Another app is using the camera. Close it, then try again.";
  return "The camera couldn't open here.";
};

/**
 * The camera, inside the page. Opening the phone's own camera app makes weaker phones close the site
 * to free memory, and the photo is lost on the way back.
 */
export const SnapCamera = ({ title, max = 1, done, onDone, onClose }: { title: string; max?: number; done: string; onDone: (files: File[]) => void; onClose: () => void }) => {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const urls = useRef<string[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [looking, setLooking] = useState(true); // false while checking the photo just taken
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [light, setLight] = useState<boolean | null>(null); // null: this camera has no light
  const [attempt, setAttempt] = useState(0);

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setReady(false); setLight(null); }, []);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  useEffect(() => {
    if (!looking) return;
    let live = true;
    setError("");
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera support");
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
        if (!live) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        const track = s.getVideoTracks()[0];
        track.addEventListener("ended", () => { if (live) { stop(); setError("The camera stopped. Try again."); } });
        const can = track.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setLight(can?.torch ? false : null);
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
      } catch (e) { if (live) setError(why(e)); }
    })();
    return () => { live = false; stop(); };
  }, [looking, attempt, stop]);

  const snap = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    c.toBlob((b) => {
      if (!b) return setError("That photo didn't save. Try again.");
      const url = URL.createObjectURL(b);
      urls.current.push(url);
      setShots((x) => [...x, { file: new File([b], `photo-${x.length + 1}.jpg`, { type: "image/jpeg" }), url }]);
      setLooking(false);
    }, "image/jpeg", 0.92);
  };
  const again = () => { setShots((x) => x.slice(0, -1)); setLooking(true); };
  const toggleLight = async () => {
    const on = !light;
    try { await stream.current?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }); setLight(on); } catch { setLight(null); }
  };
  const last = shots[shots.length - 1];

  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined} className="q-cam">
          <div className="q-cam-top">
            <Dialog.Title>{title}</Dialog.Title>
            {looking && light !== null && <button type="button" className="q-cam-b" aria-pressed={light} onClick={() => void toggleLight()}><Zap />{light ? "Light on" : "Light"}</button>}
            <Dialog.Close className="q-cam-b" aria-label="Close camera"><X /></Dialog.Close>
          </div>
          <div className="q-cam-view">
            {looking ? <video ref={video} playsInline muted autoPlay onLoadedData={() => setReady(true)} aria-label="Camera view" /> : last && <img src={last.url} alt="The photo you took" />}
            {looking && error && <div className="q-cam-msg" role="alert"><p>{error}</p><button type="button" className="q-btn" onClick={() => setAttempt((n) => n + 1)}><RotateCcw />Try again</button></div>}
            {looking && !error && !ready && <p className="q-cam-msg" role="status">Opening the camera</p>}
          </div>
          <div className="q-cam-bar">
            {looking ? (
              <button type="button" className="q-cam-snap" aria-label="Take the photo" disabled={!ready} onClick={snap}><Camera /></button>
            ) : (
              <>
                <button type="button" className="q-btn" onClick={again}><RotateCcw />Retake</button>
                {shots.length < max && <button type="button" className="q-btn" onClick={() => setLooking(true)}><Plus />Next part</button>}
                <button type="button" className="q-btn red" onClick={() => onDone(shots.map((s) => s.file))}><Check />{done}</button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
