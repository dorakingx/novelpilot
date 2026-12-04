import { defineConfig } from "@playwright/test";

// E2E against a production build with the labelled test fixture enabled (NEXT_PUBLIC_STUDIO_E2E=1).
// Uses the installed Google Chrome; no live AI provider is called (all AI goes through ?fixture=1).
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["json", { outputFile: "artifacts/e2e/results.json" }]],
  use: { baseURL: "http://localhost:3300", channel: "chrome", headless: true, viewport: { width: 1280, height: 800 } },
  webServer: {
    command: "NEXT_PUBLIC_STUDIO_E2E=1 GOOGLE_AI_API_KEY= OPENROUTER_API_KEY= GEMMA_API_KEY= npx next build >/dev/null && NEXT_PUBLIC_STUDIO_E2E=1 GOOGLE_AI_API_KEY= OPENROUTER_API_KEY= npx next start -p 3300",
    url: "http://localhost:3300",
    timeout: 300_000,
    reuseExistingServer: false,
  },
});
