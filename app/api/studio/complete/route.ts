import { allow, clientKey, sameOrigin } from "@/studio/server/guard";
import { completeOnServer, validateBody } from "@/studio/server/providers";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return Response.json({ ok: false, error: { code: "auth", message: "forbidden", retryable: false } }, { status: 403 });
  }
  if (!allow(clientKey(request))) {
    return Response.json({ ok: false, error: { code: "rate-limit", message: "Too many requests. Try again in a few minutes.", retryable: true } }, { status: 429 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: { code: "unknown", message: "invalid JSON", retryable: false } }, { status: 400 });
  }
  const body = validateBody(raw);
  if ("ok" in body) return Response.json(body, { status: 400 });
  const timeout = AbortSignal.timeout(55_000);
  const signal = AbortSignal.any([request.signal, timeout]);
  const result = await completeOnServer(body, signal);
  return Response.json(result, { status: result.ok ? 200 : 502 });
}

export async function GET() {
  const { getLlmStatus } = await import("@/lib/llm-config");
  const s = getLlmStatus();
  // Only whether live AI is available and which model answers — never key material.
  return Response.json({ available: !s.mockMode, provider: s.primaryProvider, model: s.activeModel });
}
