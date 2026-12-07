/**
 * Print ONLY the receipt, on one 80mm roll page.
 * The receipt is copied into #print-root (a direct child of <body>) and, for the print only, every other part
 * of the page is switched off with display:none (see index.css). No frames, nothing to load: the page's own
 * styles and fonts are already there, so what you see is what prints.
 */
export const printReceipt = (selector = ".print-area .receipt") => {
  const el = document.querySelector(selector);
  if (!el) return window.print();
  document.getElementById("print-root")?.remove();
  const root = document.createElement("div");
  root.id = "print-root";
  root.className = "print-area";
  root.appendChild(el.cloneNode(true));
  document.body.appendChild(root);
  document.documentElement.classList.add("printing-receipt");
  const done = () => {
    document.documentElement.classList.remove("printing-receipt");
    root.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  // Let the browser lay the receipt out before opening the print window.
  requestAnimationFrame(() => setTimeout(() => window.print(), 50));
};
