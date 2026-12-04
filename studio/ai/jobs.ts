import { LlmError, toLlmError, type LlmAdapter, type LlmRequest, type LlmResult } from "./llm";
import {
  OutputError,
  continuePrompt,
  parseReview,
  revisePrompt,
  reviewPrompt,
  systemPrompt,
  validateProse,
  type ContinueInput,
  type ParsedFinding,
  type ReviseInput,
  type ReviewInput,
} from "./prompts";

/**
 * Budget for one author action. Retries count against it, so a single click can never turn into an
 * unbounded number of paid calls.
 */
export interface JobBudget {
  maxCalls: number;
  usedCalls: number;
  outputTokens: number;
}

export const DEFAULT_BUDGET = (): JobBudget => ({ maxCalls: 2, usedCalls: 0, outputTokens: 0 });

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new LlmError("cancelled", "cancelled"));
    });
  });

/** The only retry loop in the studio. Retries transient failures once; never auth, quota or bad output. */
export async function callWithPolicy(
  adapter: LlmAdapter,
  req: LlmRequest,
  budget: JobBudget
): Promise<{ result: LlmResult; attempts: number }> {
  let attempts = 0;
  for (;;) {
    if (req.signal?.aborted) throw new LlmError("cancelled", "cancelled");
    if (budget.usedCalls >= budget.maxCalls) throw new LlmError("unavailable", "call budget for this action is used up", false);
    attempts++;
    budget.usedCalls++;
    try {
      const result = await adapter.complete(req);
      budget.outputTokens += result.usage?.outputTokens ?? 0;
      if (req.signal?.aborted) throw new LlmError("cancelled", "cancelled");
      return { result, attempts };
    } catch (e) {
      const err = toLlmError(e);
      if (req.signal?.aborted || err.code === "cancelled") throw new LlmError("cancelled", "cancelled");
      if (!err.retryable || budget.usedCalls >= budget.maxCalls) throw err;
      await sleep(800 * attempts, req.signal);
    }
  }
}

function outputFailure(e: unknown): LlmError {
  if (e instanceof OutputError) return new LlmError("bad-output", e.message, false);
  return toLlmError(e);
}

export interface ProseOutcome {
  text: string;
  model?: string;
  attempts: number;
  cutOff: boolean;
}

export async function generateContinuation(
  adapter: LlmAdapter,
  input: ContinueInput,
  opts: { signal?: AbortSignal; onToken?: (t: string) => void; budget?: JobBudget } = {}
): Promise<ProseOutcome> {
  const maxOutputTokens = Math.min(4096, Math.max(400, Math.round(input.targetLength * (input.language === "ja" ? 1.6 : 2.0))));
  const { result, attempts } = await callWithPolicy(
    adapter,
    {
      system: systemPrompt(input.language),
      prompt: continuePrompt(input),
      maxOutputTokens,
      format: "text",
      signal: opts.signal,
      onToken: opts.onToken,
    },
    opts.budget ?? DEFAULT_BUDGET()
  );
  try {
    return {
      text: validateProse(result.text, input.language),
      model: result.model,
      attempts,
      cutOff: result.stopReason === "max-tokens",
    };
  } catch (e) {
    throw outputFailure(e);
  }
}

export async function generateRevision(
  adapter: LlmAdapter,
  input: ReviseInput,
  opts: { signal?: AbortSignal; onToken?: (t: string) => void; budget?: JobBudget } = {}
): Promise<ProseOutcome> {
  const approx = input.selection.length;
  const maxOutputTokens = Math.min(8192, Math.max(300, Math.round(approx * (input.language === "ja" ? 2.2 : 0.8))));
  const { result, attempts } = await callWithPolicy(
    adapter,
    {
      system: systemPrompt(input.language),
      prompt: revisePrompt(input),
      maxOutputTokens,
      format: "text",
      signal: opts.signal,
      onToken: opts.onToken,
    },
    opts.budget ?? DEFAULT_BUDGET()
  );
  try {
    return {
      text: validateProse(result.text, input.language, { notEqualTo: input.selection }),
      model: result.model,
      attempts,
      cutOff: result.stopReason === "max-tokens",
    };
  } catch (e) {
    throw outputFailure(e);
  }
}

export interface ReviewOutcome {
  findings: ParsedFinding[];
  dropped: number;
  model?: string;
  attempts: number;
}

export async function generateReview(
  adapter: LlmAdapter,
  input: ReviewInput,
  opts: { signal?: AbortSignal; budget?: JobBudget } = {}
): Promise<ReviewOutcome> {
  const { result, attempts } = await callWithPolicy(
    adapter,
    {
      system: systemPrompt(input.language),
      prompt: reviewPrompt(input),
      maxOutputTokens: 3000,
      format: "json",
      temperature: 0.2,
      signal: opts.signal,
    },
    opts.budget ?? DEFAULT_BUDGET()
  );
  if (result.stopReason === "max-tokens") throw new LlmError("bad-output", "truncated-json", false);
  try {
    const parsed = parseReview(result.text, input.chapterText);
    return { ...parsed, model: result.model, attempts };
  } catch (e) {
    throw outputFailure(e);
  }
}
