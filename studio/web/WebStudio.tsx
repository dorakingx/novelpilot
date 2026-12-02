"use client";

import { useEffect, useState } from "react";
import { WebLlmAdapter } from "../ai/web-adapter";
import type { LlmAdapter } from "../ai/llm";
import { MemoryStorage } from "../storage/adapter";
import { IndexedDbStorage } from "../storage/indexeddb";
import { StudioRepository } from "../storage/repository";
import type { StudioEnv } from "../ui/context";
import { StudioApp } from "../ui/StudioApp";

function downloadInBrowser(filename: string, content: string, mime: string): Promise<void> {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return Promise.resolve();
}

/** Web target: IndexedDB storage + this site's /api/studio/complete (only if the server has a provider). */
export default function WebStudio() {
  const [env, setEnv] = useState<StudioEnv | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const storage = IndexedDbStorage.available() ? new IndexedDbStorage() : new MemoryStorage();
      let llm: LlmAdapter | null = null;
      // Test fixture only in development or in an explicit E2E build (NEXT_PUBLIC_STUDIO_E2E=1); never on Vercel.
      const fixture =
        (process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_STUDIO_E2E === "1") && new URLSearchParams(location.search).has("fixture");
      if (fixture) {
        const { createFixtureAdapter } = await import("../testing/fixture-llm");
        llm = createFixtureAdapter();
      } else try {
        const r = await fetch("/api/studio/complete", { method: "GET" });
        const s = (await r.json()) as { available?: boolean; model?: string };
        if (s.available) llm = new WebLlmAdapter("/api/studio/complete", `NovelPilot server${s.model ? ` (${s.model})` : ""}`);
      } catch {
        llm = null;
      }
      if (!cancelled)
        setEnv({ platform: "web", repo: new StudioRepository(storage), llm, saveFile: downloadInBrowser, channelName: "novelpilot-studio" });
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  if (!env) return null;
  return <StudioApp env={env} />;
}
