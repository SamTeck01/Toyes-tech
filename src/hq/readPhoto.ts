import type { Paper } from "@/lib/receiptText";

/** Reads printed text from photos on the phone itself. The reader's files come from our own site; the photo never leaves the phone. */

/** Grey, with shadows and creases flattened, so faint print stands out. */
const clean = async (file: File): Promise<HTMLCanvasElement> => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error("That file isn't a photo we can read. Try a JPG or PNG."); });
    const scale = Math.min(2, 2200 / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
    const make = (cw: number, ch: number) => { const c = document.createElement("canvas"); c.width = cw; c.height = ch; const x = c.getContext("2d", { willReadFrequently: true }); if (!x) throw new Error("This browser can't process photos."); x.imageSmoothingQuality = "high"; return [c, x] as const; };
    const [page, ctx] = make(w, h);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
    // A tiny copy stretched back up is the paper's own brightness at each spot.
    const [small, sx] = make(Math.max(1, Math.round(w / 40)), Math.max(1, Math.round(h / 40)));
    sx.drawImage(page, 0, 0, small.width, small.height);
    const [back, bx] = make(w, h);
    bx.drawImage(small, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h), bg = bx.getImageData(0, 0, w, h).data, d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, b = bg[i] * 0.3 + bg[i + 1] * 0.59 + bg[i + 2] * 0.11;
      d[i] = d[i + 1] = d[i + 2] = Math.min(255, (v / Math.max(40, b)) * 245);
    }
    ctx.putImageData(px, 0, 0);
    return page;
  } finally { URL.revokeObjectURL(url); }
};

export const readPhotos = async (files: File[], onProgress: (part: number) => void): Promise<Paper[]> => {
  const pages = [];
  for (const f of files) pages.push(await clean(f));
  let done = 0;
  const { createWorker, PSM } = await import("tesseract.js");
  let worker: Awaited<ReturnType<typeof createWorker>>;
  try {
    worker = await createWorker("eng", 1, {
      workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false,
      logger: (m) => { if (m.status === "recognizing text") onProgress((done + m.progress) / pages.length); },
    });
  } catch { throw new Error("Couldn't load the receipt reader. Check your internet and try again."); }
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const out: Paper[] = [];
    for (const p of pages) {
      const { data } = await worker.recognize(p, { rotateAuto: true }, { blocks: true });
      for (const b of data.blocks ?? []) for (const par of b.paragraphs) for (const l of par.lines) out.push({ text: l.text, sure: l.confidence >= 75 });
      done++;
    }
    return out;
  } finally { void worker.terminate(); }
};
