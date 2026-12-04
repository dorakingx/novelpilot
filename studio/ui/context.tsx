"use client";

import { createContext, useContext } from "react";
import type { LlmAdapter } from "../ai/llm";
import type { ResumePoint, StudioPrefs, UiLanguage } from "../domain/types";
import type { StudioRepository } from "../storage/repository";
import { STRINGS, type Strings } from "./i18n";

export interface BackgroundJobState {
  jobId: string;
  runId?: string;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled" | "unknown";
  result?: { status?: string; done?: number; total?: number; calls?: number; error?: { code: string } };
  error?: string;
}

/** Host-managed long jobs (Anna: bundled Executa via tools.invokeAsync). Absent on the web target. */
export interface BackgroundJobs {
  startWorkReview(projectId: string, runId: string, chapterIds: string[]): Promise<string>;
  get(jobId: string): Promise<BackgroundJobState>;
  cancel(jobId: string): Promise<void>;
  listActive(projectId: string): Promise<BackgroundJobState[]>;
}

export interface StudioEnv {
  platform: "web" | "anna";
  repo: StudioRepository;
  /** null = AI is not available in this environment (shown as such, never simulated). */
  llm: LlmAdapter | null;
  /** Save a file to the author's device through the platform's allowed path. */
  saveFile(filename: string, content: string, mime: string): Promise<void>;
  /** Anna not connected: sample / development preview only. */
  devPreview?: boolean;
  hostTheme?: "light" | "dark";
  hostLocale?: string;
  /** Name used in cross-tab notifications; null disables them. */
  channelName?: string | null;
  background?: BackgroundJobs;
}

export const DEFAULT_PREFS: StudioPrefs = {
  uiLanguage: "ja",
  theme: "system",
  fontSize: 18,
  lineHeight: 1.85,
  measure: "normal",
  bodyFont: "serif",
};

export interface StudioCtx {
  env: StudioEnv;
  t: Strings;
  prefs: StudioPrefs;
  setPrefs(p: Partial<StudioPrefs>): void;
  lang: UiLanguage;
}

export const Ctx = createContext<StudioCtx | null>(null);

export function useStudio(): StudioCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("StudioContext missing");
  return c;
}

export function stringsFor(lang: UiLanguage): Strings {
  return STRINGS[lang];
}

// ---------------------------------------------------------------- per-device storage (conveniences only)

function safeGet(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* storage unavailable: preference simply isn't remembered */
  }
}

export function loadPrefs(hostLocale?: string): StudioPrefs {
  const raw = safeGet("np.prefs");
  const base = { ...DEFAULT_PREFS };
  const nav = hostLocale ?? (typeof navigator !== "undefined" ? navigator.language : "ja");
  base.uiLanguage = nav?.toLowerCase().startsWith("ja") ? "ja" : "en";
  if (!raw) return base;
  try {
    const p = JSON.parse(raw) as Partial<StudioPrefs>;
    return {
      uiLanguage: p.uiLanguage === "en" || p.uiLanguage === "ja" ? p.uiLanguage : base.uiLanguage,
      theme: p.theme === "light" || p.theme === "dark" || p.theme === "system" ? p.theme : "system",
      fontSize: typeof p.fontSize === "number" ? Math.min(28, Math.max(14, p.fontSize)) : 18,
      lineHeight: typeof p.lineHeight === "number" ? Math.min(2.3, Math.max(1.4, p.lineHeight)) : 1.85,
      measure: p.measure === "narrow" || p.measure === "wide" ? p.measure : "normal",
      bodyFont: p.bodyFont === "sans" ? "sans" : "serif",
    };
  } catch {
    return base;
  }
}

export function savePrefs(p: StudioPrefs) {
  safeSet("np.prefs", JSON.stringify(p));
}

export function loadResume(projectId: string): ResumePoint | null {
  const raw = safeGet(`np.resume.${projectId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ResumePoint;
  } catch {
    return null;
  }
}

export function saveResume(projectId: string, r: ResumePoint) {
  safeSet(`np.resume.${projectId}`, JSON.stringify(r));
}

export function clearResume(projectId: string) {
  try {
    globalThis.localStorage?.removeItem(`np.resume.${projectId}`);
  } catch {
    /* nothing remembered */
  }
}
