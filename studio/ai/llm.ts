import type { AiErrorCode, AiErrorInfo } from "../domain/types";

export interface LlmRequest {
  system: string;
  prompt: string;
  maxOutputTokens: number;
  /** "json" only asks for JSON in the prompt; adapters must not assume schema support. */
  format: "text" | "json";
  temperature?: number;
  signal?: AbortSignal;
  onToken?: (textSoFar: string) => void;
}

export interface LlmResult {
  text: string;
  model?: string;
  stopReason?: "end" | "max-tokens" | "filtered" | "other";
  usage?: { inputTokens?: number; outputTokens?: number; quotaConsumed?: number };
}

export interface LlmAdapter {
  /** "anna" | "web" | "fixture" — recorded on every proposal/review. */
  readonly id: string;
  /** Shown to the author: where the request goes and who pays. */
  readonly label: string;
  complete(req: LlmRequest): Promise<LlmResult>;
}

export class LlmError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly code: AiErrorCode,
    message: string,
    retryable?: boolean
  ) {
    super(message);
    this.name = "LlmError";
    this.retryable = retryable ?? (code === "network" || code === "timeout" || code === "rate-limit");
  }
  toInfo(): AiErrorInfo {
    return { code: this.code, message: this.message, retryable: this.retryable };
  }
}

export function toLlmError(e: unknown): LlmError {
  if (e instanceof LlmError) return e;
  const err = e as { name?: string; message?: string; code?: unknown };
  if (err?.name === "AbortError") return new LlmError("cancelled", "cancelled");
  return new LlmError("unknown", String(err?.message ?? e));
}

export function errorInfo(e: unknown): AiErrorInfo {
  return toLlmError(e).toInfo();
}

/**
 * Fixture adapter: deterministic responses for tests and the clearly labelled "sample preview".
 * It is never selected automatically when a live adapter fails.
 */
export class FixtureLlmAdapter implements LlmAdapter {
  readonly id = "fixture";
  readonly label = "Sample preview (no AI)";
  calls: LlmRequest[] = [];
  constructor(private readonly respond: (req: LlmRequest, n: number) => Promise<LlmResult> | LlmResult) {}
  async complete(req: LlmRequest): Promise<LlmResult> {
    this.calls.push(req);
    if (req.signal?.aborted) throw new LlmError("cancelled", "cancelled");
    const out = await this.respond(req, this.calls.length);
    if (req.signal?.aborted) throw new LlmError("cancelled", "cancelled");
    req.onToken?.(out.text);
    return out;
  }
}
