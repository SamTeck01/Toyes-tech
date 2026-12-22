import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { readFileSync } from "fs";
import { VitePWA } from "vite-plugin-pwa";

// Every build gets an id. The app compares it with /version.json to know when a newer version is live.
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || String(Date.now());
const versionFile = () => ({
  name: "version-file",
  generateBundle() {
    (this as unknown as { emitFile: (f: object) => void }).emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ v: BUILD_ID }) });
  },
});

// The receipt reader's files, served from our own site and downloaded only when someone snaps a receipt.
const OCR = [
  ["worker.min.js", "tesseract.js/dist/worker.min.js"],
  ...["", "-simd", "-relaxedsimd"].map((k) => [`tesseract-core${k}-lstm.wasm.js`, `tesseract.js-core/tesseract-core${k}-lstm.wasm.js`]),
  ["eng.traineddata.gz", "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"],
];
const ocrFiles = () => ({
  name: "ocr-files",
  generateBundle() {
    for (const [to, from] of OCR) (this as unknown as { emitFile: (f: object) => void }).emitFile({ type: "asset", fileName: `ocr/${to}`, source: readFileSync(path.resolve(__dirname, "node_modules", from)) });
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    versionFile(),
    ocrFiles(),
    // Makes the site installable and lets the POS open with no internet: the app's code is stored
    // on the device; product photos are cached as they are seen; database calls are never cached.
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Toyes Tech POS",
        short_name: "Toyes POS",
        description: "Point of sale for Toyes Tech stores. Keeps selling without internet.",
        start_url: "/pos",
        scope: "/",
        display: "standalone",
        background_color: "#F4F4F5",
        theme_color: "#E11414",
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        globIgnores: ["**/images/**", "ocr/**"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /\.html$/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/images/") || /images\.(pexels|unsplash)\.com$/.test(url.hostname),
            handler: "CacheFirst",
            options: { cacheName: "product-images", expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 60 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: ({ url }) => url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "fonts", expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
