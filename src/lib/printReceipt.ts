/**
 * Print ONLY the receipt, on one 80mm roll page. The receipt is copied into a hidden frame with the app's
 * styles and printed from there, so the browser never sees the rest of the page (that caused 30+ blank pages).
 */
export const printReceipt = (selector = ".print-area .receipt") => {
  const el = document.querySelector(selector);
  if (!el) return window.print();
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  // A real receipt-sized frame, parked off screen. (A 0x0 frame prints blank in Chrome.)
  Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: "80mm", height: "297mm", border: "0", visibility: "visible", opacity: "1" });
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  // Copy the app's CSS rules as text (no network, nothing to wait for), so the receipt always prints styled.
  const css = Array.from(document.styleSheets).map((sheet) => {
    try { return Array.from(sheet.cssRules).map((r) => r.cssText).join("\n"); } catch { return ""; } // cross-site sheets (fonts) are skipped
  }).join("\n");
  const styles = `<style>${css}</style>`;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8">${styles}
    <style>
      @page { size: 80mm auto; margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      /* The app's whole-page print rule hides everything outside .print-area: never hide the receipt here. */
      .print-area, .print-area * { visibility: visible !important; }
      .print-area { position: static !important; }
      .receipt { width: 72mm !important; margin: 0 auto !important; padding: 1mm 0 4mm !important; color: #000 !important;
        -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    </style></head><body><div class="print-area">${el.outerHTML}</div></body></html>`);
  doc.close();
  const go = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1500);
  };
  // Styles are inline, so the frame is ready as soon as it is written.
  setTimeout(go, 200);
};
