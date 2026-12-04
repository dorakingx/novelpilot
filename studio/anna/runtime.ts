/**
 * Minimal typing of the Anna App UI SDK surface we use (host-served ESM
 * `/static/anna-apps/_sdk/latest/index.js`, see docs/architecture.md). Only the members listed here are called.
 */

export interface AnnaRpcError extends Error {
  code?: string;
  details?: { jsonrpc_code?: number; retriable?: boolean; [k: string]: unknown };
}

export interface AnnaLlmStreamFrame {
  event: "model_token" | "reasoning_token" | "complete" | "error";
  text?: string;
  message?: string;
  code?: string;
  content?: { type: "text"; text: string };
  model?: string;
  stopReason?: "endTurn" | "maxTokens" | "contentFilter" | "toolUse";
  usage?: { inputTokens?: number; outputTokens?: number };
  _meta?: { quotaConsumed?: number; textOmitted?: boolean };
}

export interface AnnaRuntime {
  appId?: string;
  theme?: "light" | "dark";
  locale?: string;
  onThemeChange?(cb: (e: { theme: "light" | "dark" }) => void): () => void;
  onLocaleChange?(cb: (e: { lang: string }) => void): () => void;
  llm: {
    complete(
      req: { messages: { role: "user" | "assistant"; content: string }[]; systemPrompt?: string; maxTokens?: number; temperature?: number },
      opts?: { timeoutMs?: number }
    ): Promise<{ content: { type: "text"; text: string }; model?: string; stopReason?: string; usage?: { inputTokens?: number; outputTokens?: number }; _meta?: { quotaConsumed?: number } }>;
    stream(req: {
      messages: { role: "user" | "assistant"; content: string }[];
      systemPrompt?: string;
      maxTokens?: number;
      temperature?: number;
    }): AsyncIterable<AnnaLlmStreamFrame>;
  };
  storage: {
    get(a: { key: string; scope?: "app" }): Promise<{ value: unknown; etag?: string | null; exists: boolean }>;
    set(a: { key: string; value: unknown; if_match?: string; scope?: "app" }): Promise<{ etag?: string; ok?: boolean }>;
    delete(a: { key: string; if_match?: string; scope?: "app" }): Promise<unknown>;
    list(a: { prefix?: string; cursor?: string; limit?: number; scope?: "app" }): Promise<{ items: { key: string; etag?: string }[]; next_cursor?: string | null }>;
    quota?(): Promise<{ used_bytes: number; quota_bytes: number }>;
  };
  files?: {
    upload_init(a: { path: string; content_type: string; size: number; if_match?: string }): Promise<{ put_url: string; headers?: Record<string, string> }>;
    upload_finalize(a: { path: string; size_bytes?: number }): Promise<{ path: string; etag?: string }>;
    download_url(a: { path: string }): Promise<{ get_url: string }>;
    download(a: { path: string; filename?: string }): Promise<unknown>;
    delete(a: { path: string }): Promise<unknown>;
  };
  tools?: {
    invokeAsync(a: { tool_id: string; method?: string; args?: unknown; timeoutMs?: number; clientTag?: string }): Promise<{ jobId: string; state: string }>;
    getJob(a: { jobId: string; sinceSeq?: number }): Promise<{ jobId: string; state: string; result?: unknown; error?: { code?: string; message?: string }; progress?: unknown[] }>;
    cancelJob(a: { jobId: string; reason?: string }): Promise<unknown>;
    listJobs(a: { tool_id?: string; state?: string; clientTag?: string; limit?: number }): Promise<{ jobs: { jobId: string; state: string; clientTag?: string }[] }>;
  };
  window?: { set_title?(a: { title: string }): Promise<unknown> };
}

/** Map a Host API error to the studio's error vocabulary. */
export function annaErrorCode(e: unknown): import("../domain/types").AiErrorCode {
  const err = e as AnnaRpcError;
  const code = String(err?.code ?? "").toUpperCase();
  const json = err?.details?.jsonrpc_code;
  if (code.includes("QUOTA") || json === -32015 || json === -32002) return "quota";
  if (code.includes("NOT_GRANTED") || code === "INVALID_TOKEN" || code === "PERMISSION_DENIED" || json === -32001) return "auth";
  if (code.includes("MODEL")) return "model";
  if (code.includes("RATE_LIMIT")) return "rate-limit";
  if (code.includes("TIMEOUT")) return "timeout";
  if (code.includes("PROVIDER_ERROR") || code.includes("UPSTREAM") || code.includes("AGENT_WAKING")) return "network";
  if (code === "LLM_DISABLED" || code === "NOT_IMPLEMENTED") return "unavailable";
  if ((err as { name?: string })?.name === "AbortError") return "cancelled";
  return "unknown";
}
