
import { getPrimaryProvider, getProviderConfig, isProviderConfigured, type LlmProvider } from "@/lib/llm-config";
import type { AiErrorCode } from "../domain/types";
import { systemPrompt } from "../ai/prompts";

/**
 * Web-target model call. One provider per request: no cross-provider fallback, no mock, no fallback prose.
 * Manuscript text and model output are never logged.
 */

export interface CompleteBody {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  format: "text" | "json";
  temperature?: number;
  provider?: "auto" | "google" | "openrouter";
}

export interface CompleteOk {
  ok: true;
  text: string;
  model: string;
  provider: LlmProvider;
  stopReason: "end" | "max-tokens" | "filtered" | "other";
  usage?: { inputTokens?: number; outputTokens?: number };
}

export interface CompleteErr {
  ok: false;
  error: { code: AiErrorCode; message: string; retryable: boolean };
}

const MAX_PROMPT_CHARS = 60_000;
const MAX_OUTPUT_TOKENS = 4096;
/** Only the studio's own system prompts are accepted, so the route can't be used as a general model proxy. */
const ALLOWED_SYSTEM = new Set([systemPrompt("ja"), systemPrompt("en")]);

function fail(code: AiErrorCode, message: string): CompleteErr {
  return { ok: false, error: { code, message, retryable: code === "network" || code === "timeout" || code === "rate-limit" } };
}

function codeForStatus(status: number, body: string): AiErrorCode {
  const b = body.toLowerCase();
  if (status === 401 || status === 403 || b.includes("api key")) return "auth";
  if (status === 402 || b.includes("credit") || b.includes("billing") || b.includes("quota")) return "quota";
  if (status === 429) return "rate-limit";
  if (status === 404 || b.includes("model not found") || b.includes("no such model")) return "model";
  if (status >= 500) return "network";
  return "unknown";
}

export function validateBody(raw: unknown): CompleteBody | CompleteErr {
  const b = raw as Partial<CompleteBody>;
  if (!b || typeof b.prompt !== "string" || typeof b.system !== "string") return fail("unknown", "invalid request");
  if (!ALLOWED_SYSTEM.has(b.system)) return fail("unknown", "invalid request");
  if (b.prompt.length > MAX_PROMPT_CHARS) return fail("unknown", "request too large");
  const maxOutputTokens = Math.max(64, Math.min(MAX_OUTPUT_TOKENS, Number(b.maxOutputTokens) || 1024));
  return {
    system: b.system,
    prompt: b.prompt,
    maxOutputTokens,
    format: b.format === "json" ? "json" : "text",
    temperature: typeof b.temperature === "number" ? Math.max(0, Math.min(1.5, b.temperature)) : undefined,
    provider: "auto", // the server decides; callers cannot pick a provider
  };
}

export async function completeOnServer(body: CompleteBody, signal: AbortSignal): Promise<CompleteOk | CompleteErr> {
  const provider: LlmProvider = body.provider && body.provider !== "auto" ? body.provider : getPrimaryProvider();
  if (!isProviderConfigured(provider)) return fail("unavailable", "No AI provider is configured on this server.");
  const config = getProviderConfig(provider);
  try {
    if (provider === "google") {
      const url = `${config.apiUrl}/${config.model}:generateContent?key=${config.apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: body.system }] },
          contents: [{ role: "user", parts: [{ text: body.prompt }] }],
          generationConfig: {
            maxOutputTokens: body.maxOutputTokens,
            temperature: body.temperature ?? 0.8,
            ...(body.format === "json" ? { responseMimeType: "application/json" } : {}),
          },
        }),
      });
      const text = await res.text();
      if (!res.ok) return fail(codeForStatus(res.status, text), `Google AI returned ${res.status}`);
      const data = JSON.parse(text);
      const cand = data?.candidates?.[0];
      const out = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      const finish = String(cand?.finishReason ?? "");
      return {
        ok: true,
        text: out,
        model: config.model,
        provider,
        stopReason: finish === "MAX_TOKENS" ? "max-tokens" : finish === "SAFETY" ? "filtered" : finish === "STOP" ? "end" : "other",
        usage: { inputTokens: data?.usageMetadata?.promptTokenCount, outputTokens: data?.usageMetadata?.candidatesTokenCount },
      };
    }
    const res = await fetch(config.apiUrl, {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "X-Title": process.env.OPENROUTER_APP_NAME?.trim() || "NovelPilot",
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: body.system },
          { role: "user", content: body.prompt },
        ],
        max_tokens: body.maxOutputTokens,
        temperature: body.temperature ?? 0.8,
      }),
    });
    const text = await res.text();
    if (!res.ok) return fail(codeForStatus(res.status, text), `Provider returned ${res.status}`);
    const data = JSON.parse(text);
    const choice = data?.choices?.[0];
    const finish = String(choice?.finish_reason ?? "");
    return {
      ok: true,
      text: String(choice?.message?.content ?? ""),
      model: String(data?.model ?? config.model),
      provider,
      stopReason: finish === "length" ? "max-tokens" : finish === "content_filter" ? "filtered" : finish === "stop" ? "end" : "other",
      usage: { inputTokens: data?.usage?.prompt_tokens, outputTokens: data?.usage?.completion_tokens },
    };
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "AbortError") return fail(signal.aborted ? "cancelled" : "timeout", "request aborted");
    return fail("network", "Could not reach the AI provider.");
  }
}
