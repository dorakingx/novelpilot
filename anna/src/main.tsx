import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { AnnaLlmAdapter, AnnaStorage } from "../../studio/anna/adapters";
import type { AnnaRuntime } from "../../studio/anna/runtime";
import { MemoryStorage } from "../../studio/storage/adapter";
import { StudioRepository } from "../../studio/storage/repository";
import type { StudioEnv } from "../../studio/ui/context";
import { StudioApp } from "../../studio/ui/StudioApp";
import { annaBackgroundJobs } from "./jobs";

/**
 * Whole-work background review (bundled Executa via tools.invokeAsync) is off on Anna for now:
 * Anna does not auto-install optional Executas, and making it required would block the window while the
 * Cloud Agent wakes (decision D4, 2026-12-03). Per-chapter review works through the host LLM.
 */
const ANNA_BACKGROUND_REVIEW = false;

// Host-served SDK. Kept external by the bundler; never fetched from anywhere else.
const SDK_URL = "/static/anna-apps/_sdk/latest/index.js";

async function connect(): Promise<AnnaRuntime | null> {
  const params = new URLSearchParams(location.search);
  if (!params.get("wid")) return null; // not running inside an Anna window
  const mod = (await import(/* @vite-ignore */ SDK_URL)) as { AnnaAppRuntime: { connect(): Promise<AnnaRuntime> } };
  return mod.AnnaAppRuntime.connect();
}

function previewDownload(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return Promise.resolve();
}

function App() {
  const [env, setEnv] = useState<StudioEnv | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    connect()
      .then((anna) => {
        if (!anna) {
          // Development preview outside Anna: no AI at all, memory-only storage, clearly labelled.
          setEnv({ platform: "anna", repo: new StudioRepository(new MemoryStorage()), llm: null, saveFile: previewDownload, devPreview: true, channelName: null });
          return;
        }
        const storage = new AnnaStorage(anna);
        setEnv({
          platform: "anna",
          repo: new StudioRepository(storage),
          llm: new AnnaLlmAdapter(anna),
          saveFile: (name, content, mime) => storage.downloadText(name, content, mime),
          hostTheme: anna.theme,
          hostLocale: anna.locale,
          channelName: null,
          background: ANNA_BACKGROUND_REVIEW ? annaBackgroundJobs(anna) : undefined,
        });
        anna.onThemeChange?.(({ theme }) => setEnv((e) => (e ? { ...e, hostTheme: theme } : e)));
      })
      .catch((e: unknown) => setError(String((e as Error)?.message ?? e)));
  }, []);
  if (error)
    return (
      <div style={{ padding: 24, fontFamily: "system-ui" }} role="alert">
        <h1 style={{ fontSize: 18 }}>NovelPilot could not connect to Anna</h1>
        <p>{error}</p>
        <p>Your works are stored in Anna and were not changed. Close and reopen the window to retry.</p>
      </div>
    );
  return env ? <StudioApp env={env} /> : null;
}

createRoot(document.getElementById("root")!).render(<App />);
