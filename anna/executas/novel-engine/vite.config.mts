import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// Single-file Node 22 ESM bundle for the Executa (dist/main.js). No dependencies at run time.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  build: {
    ssr: "src/main.ts",
    outDir: "dist",
    emptyOutDir: true,
    target: "node22",
    minify: false,
    rollupOptions: { output: { entryFileNames: "main.js", format: "es" } },
  },
  ssr: { noExternal: true, target: "node" },
});
