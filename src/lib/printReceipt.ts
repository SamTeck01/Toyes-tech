/**
 * Print ONLY the receipt, on one 80mm roll page. The receipt is copied into a hidden frame with the app's
 * styles and printed from there, so the browser never sees the rest of the page (that caused 30+ blank pages).
 */
export const printReceipt = (selector = ".print-area .receipt") => {
  const el = document.querySelector(selector);
  if (!el) return window.print();
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  // Copy the app's styles, with absolute links so they load inside the frame.
  const styles = Array.from(document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel="stylesheet"]'))
    .map((n) => (n instanceof HTMLLinkElement ? `<link rel="stylesheet" href="${n.href}">` : n.outerHTML)).join("");
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8">${styles}
    <style>
      @page { size: 80mm auto; margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      .receipt { width: 72mm !important; margin: 0 auto !important; padding: 1mm 0 4mm !important; color: #000 !important;
        -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    </style></head><body>${el.outerHTML}</body></html>`);
  doc.close();
  const go = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1500);
  };
  // Wait until the copied stylesheets (and fonts) have actually loaded, otherwise the receipt prints unstyled.
  const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  const loaded = links.map((l) => (l.sheet ? Promise.resolve() : new Promise<void>((res) => { l.onload = () => res(); l.onerror = () => res(); })));
  const timeout = new Promise<void>((res) => setTimeout(res, 3000));
  Promise.race([Promise.all(loaded), timeout])
    .then(() => (doc.fonts ? Promise.race([doc.fonts.ready, timeout]) : undefined))
    .then(() => setTimeout(go, 150));
};
