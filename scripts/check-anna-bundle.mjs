#!/usr/bin/env node
// Fails if the Anna bundle could reach a developer-owned model provider or breaks the iframe CSP.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const dirs = ["anna/bundle", "anna/executas/novel-engine/dist"];
const forbidden = [
  /openrouter/i,
  /generativelanguage\.googleapis/i,
  /GOOGLE_AI_API_KEY|OPENROUTER_API_KEY|GEMMA_API_KEY/,
  /\/api\/studio\//,
  /\/api\/generate-/,
  /WebLlmAdapter/,
  /Test fixture \(no AI/,
];
let failures = 0;
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
for (const dir of dirs) {
  let files = [];
  try {
    files = walk(dir);
  } catch {
    console.error(`missing ${dir} — build it first`);
    process.exit(2);
  }
  for (const f of files) {
    if (!/\.(js|mjs|html|css|json)$/.test(f)) continue;
    const text = readFileSync(f, "utf8");
    for (const re of forbidden) {
      if (re.test(text)) {
        console.error(`FORBIDDEN ${re} in ${f}`);
        failures++;
      }
    }
    if (f.endsWith(".html")) {
      for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (!/\bsrc=/.test(m[1]) && m[2].trim()) {
          console.error(`INLINE SCRIPT in ${f} (blocked by the Anna bundle CSP)`);
          failures++;
        }
      }
      if (/<link[^>]+href="https?:/i.test(text)) {
        console.error(`EXTERNAL STYLESHEET in ${f}`);
        failures++;
      }
    }
  }
  const total = files.reduce((n, f) => n + statSync(f).size, 0);
  console.log(`${dir}: ${files.length} files, ${(total / 1024).toFixed(0)} KiB`);
  if (dir === "anna/bundle" && (files.length > 2000 || total > 50 * 1024 * 1024)) {
    console.error("bundle exceeds Anna limits (2000 files / 50 MB)");
    failures++;
  }
}
if (failures) {
  console.error(`${failures} problem(s)`);
  process.exit(1);
}
console.log("anna bundle boundary: OK (no provider code, no inline scripts)");
