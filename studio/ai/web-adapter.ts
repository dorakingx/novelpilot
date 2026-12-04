import { LlmError, type LlmAdapter, type LlmRequest, type LlmResult } from "./llm";
import type { AiErrorCode } from "../domain/types";

/** Web target only. Calls this site's /api/studio/complete. Never bundled into the Anna build. */
export class WebLlmAdapter implements LlmAdapter {
  readonly id = "web";
  readonly label: string;
  constructor(private readonly endpoint = "/api/studio/complete", label = "NovelPilot server") {
    this.label = label;
  }

  async complete(req: LlmRequest): Promise<LlmResult> {
    let res: Response;
    try {
      res = await fetch(this.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: req.signal,
        body: JSON.stringify({
          system: req.system,
          prompt: req.prompt,
          maxOutputTokens: req.maxOutputTokens,
          format: req.format,
          temperature: req.temperature,
        }),
      });
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") throw new LlmError("cancelled", "cancelled");
      throw new LlmError("network", "Could not reach the server.");
    }
    let data: { ok?: boolean; text?: string; model?: string; stopReason?: LlmResult["stopReason"]; usage?: LlmResult["usage"]; error?: { code?: AiErrorCode; message?: string; retryable?: boolean } };
    try {
      data = await res.json();
    } catch {
      throw new LlmError(res.status >= 500 ? "network" : "unknown", `Server returned ${res.status}`);
    }
    if (!data.ok) {
      const code = data.error?.code ?? "unknown";
      throw new LlmError(code, data.error?.message ?? "Request failed", data.error?.retryable);
    }
    const text = String(data.text ?? "");
    req.onToken?.(text);
    return { text, model: data.model, stopReason: data.stopReason, usage: data.usage };
  }
}
