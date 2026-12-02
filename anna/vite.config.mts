import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Anna UI bundle: static SPA served from anna-apps/{slug}/{version}/ inside a sandboxed iframe.
// - relative asset paths, no inline scripts (bundle CSP: script-src 'self' <sdk-origin>)
// - the host SDK (/static/anna-apps/_sdk/...) stays an external runtime import
// - only studio/* and anna/src/* are reachable; provider code is excluded and checked afterwards
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  publicDir: "public",
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "bundle",
    emptyOutDir: true,
    target: "es2022",
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    sourcemap: false,
    rollupOptions: {
      external: [/^\/static\/anna-apps\//],
    },
  },
});
