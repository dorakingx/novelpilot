import assert from "node:assert/strict";
import { test } from "node:test";
import { AnnaLlmAdapter } from "../anna/adapters";
import type { AnnaRuntime } from "../anna/runtime";
import { callWithPolicy, DEFAULT_BUDGET, generateContinuation, generateReview, generateRevision } from "../ai/jobs";
import { FixtureLlmAdapter, LlmError } from "../ai/llm";
import { parseReview, validateProse } from "../ai/prompts";

const base = {
  language: "ja" as const,
  workTitle: "W",
  chapterTitle: "C",
  before: "彼は扉を開けた。",
  after: "",
  previousChapter: "",
  bible: [],
  instruction: "",
  targetLength: 200,
};

test("transient failure is retried once inside the budget, then gives up", async () => {
  let n = 0;
  const flaky = new FixtureLlmAdapter(() => {
    n++;
    throw new LlmError("network", "down");
  });
  await assert.rejects(generateContinuation(flaky, base), (e: unknown) => (e as LlmError).code === "network");
  assert.equal(n, 2, "one retry only");
});

test("auth and quota failures are never retried and never replaced by fallback text", async () => {
  for (const code of ["auth", "quota"] as const) {
    let n = 0;
    const a = new FixtureLlmAdapter(() => {
      n++;
      throw new LlmError(code, code);
    });
    await assert.rejects(generateContinuation(a, base), (e: unknown) => (e as LlmError).code === code);
    assert.equal(n, 1);
  }
});

test("empty, placeholder, wrong-language and unchanged outputs fail as bad-output", async () => {
  const cases = ["", "   ", "Lorem ipsum dolor sit amet", "This is entirely English prose for a Japanese work.", '{"text":"x"}'];
  for (const text of cases) {
    const a = new FixtureLlmAdapter(() => ({ text, stopReason: "end" }));
    await assert.rejects(generateContinuation(a, base), (e: unknown) => (e as LlmError).code === "bad-output", text);
  }
  const same = new FixtureLlmAdapter(() => ({ text: "彼は扉を開けた。", stopReason: "end" }));
  await assert.rejects(
    generateRevision(same, { language: "ja", chapterTitle: "C", selection: "彼は扉を開けた。", contextBefore: "", contextAfter: "", bible: [], instruction: "" }),
    (e: unknown) => (e as LlmError).code === "bad-output"
  );
});

test("a cut-off continuation is reported, not hidden", async () => {
  const a = new FixtureLlmAdapter(() => ({ text: "廊下は暗く、足音だけが響いていた。", stopReason: "max-tokens" }));
  const r = await generateContinuation(a, base);
  assert.equal(r.cutOff, true);
});

test("review: invented quotes are dropped and counted; broken JSON fails (no fake 'no issues')", async () => {
  const chapter = "ミナは左手に鍵を持っていた。窓の外は雨だった。";
  const raw = JSON.stringify({
    findings: [
      { kind: "contradiction", quote: "左手に鍵を持っていた", reason: "設定では右利き", entries: ["ミナ"] },
      { kind: "style", quote: "存在しない一文", reason: "x" },
      { kind: "weird", quote: "窓の外は雨だった", reason: "x" },
    ],
  });
  const r = parseReview("```json\n" + raw + "\n```", chapter);
  assert.equal(r.findings.length, 1);
  assert.equal(r.dropped, 2);

  const broken = new FixtureLlmAdapter(() => ({ text: '{"findings":[{"kind":"check"', stopReason: "end" }));
  await assert.rejects(generateReview(broken, { language: "ja", chapterTitle: "C", chapterText: chapter, bible: [], earlierSummary: "" }), (e: unknown) => (e as LlmError).code === "bad-output");
  const truncated = new FixtureLlmAdapter(() => ({ text: '{"findings":[]}', stopReason: "max-tokens" }));
  await assert.rejects(generateReview(truncated, { language: "ja", chapterTitle: "C", chapterText: chapter, bible: [], earlierSummary: "" }));
  const none = new FixtureLlmAdapter(() => ({ text: '{"findings":[]}', stopReason: "end" }));
  const ok = await generateReview(none, { language: "ja", chapterTitle: "C", chapterText: chapter, bible: [], earlierSummary: "" });
  assert.equal(ok.findings.length, 0);
});

test("cancel stops the job; a late result is discarded", async () => {
  const ctrl = new AbortController();
  const slow = new FixtureLlmAdapter(async () => {
    await new Promise((r) => setTimeout(r, 30));
    return { text: "遅れて届いた本文です。", stopReason: "end" };
  });
  const p = generateContinuation(slow, base, { signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(p, (e: unknown) => (e as LlmError).code === "cancelled");
});

test("budget caps total calls across retries", async () => {
  const budget = { ...DEFAULT_BUDGET(), maxCalls: 1 };
  const a = new FixtureLlmAdapter(() => {
    throw new LlmError("timeout", "t");
  });
  await assert.rejects(callWithPolicy(a, { system: "", prompt: "", maxOutputTokens: 10, format: "text" }, budget));
  assert.equal(a.calls.length, 1);
});

test("validateProse strips fences and wrapping quotes only", () => {
  assert.equal(validateProse("```\n雨が降っていた。\n```", "ja"), "雨が降っていた。");
  assert.equal(validateProse("「雨が降っていた。」", "ja"), "雨が降っていた。");
});

test("Anna adapter: accumulates streamed tokens, maps quota and auth errors", async () => {
  const frames = [
    { event: "model_token", text: "雨が" },
    { event: "model_token", text: "降った。" },
    { event: "complete", content: { type: "text", text: "" }, model: "m", stopReason: "endTurn", usage: { outputTokens: 5 }, _meta: { textOmitted: true } },
  ];
  const fake = (mode: "ok" | "quota" | "auth") =>
    ({
      llm: {
        complete: async () => {
          throw new Error("not used");
        },
        stream: async function* () {
          if (mode === "quota") throw Object.assign(new Error("q"), { code: "APP_QUOTA_EXCEEDED", details: { jsonrpc_code: -32015 } });
          if (mode === "auth") throw Object.assign(new Error("a"), { code: "APP_NOT_GRANTED" });
          for (const f of frames) yield f;
        },
      },
      storage: {} as AnnaRuntime["storage"],
    }) as unknown as AnnaRuntime;
  const r = await new AnnaLlmAdapter(fake("ok")).complete({ system: "s", prompt: "p", maxOutputTokens: 100, format: "text" });
  assert.equal(r.text, "雨が降った。");
  assert.equal(r.stopReason, "end");
  await assert.rejects(new AnnaLlmAdapter(fake("quota")).complete({ system: "s", prompt: "p", maxOutputTokens: 100, format: "text" }), (e: unknown) => (e as LlmError).code === "quota");
  await assert.rejects(new AnnaLlmAdapter(fake("auth")).complete({ system: "s", prompt: "p", maxOutputTokens: 100, format: "text" }), (e: unknown) => (e as LlmError).code === "auth");
  const errFrame = {
    llm: { stream: async function* () { yield { event: "error", code: "llm_disabled", message: "LLM disabled" }; } },
    storage: {},
  } as unknown as AnnaRuntime;
  await assert.rejects(new AnnaLlmAdapter(errFrame).complete({ system: "s", prompt: "p", maxOutputTokens: 10, format: "text" }), (e: unknown) => (e as LlmError).code === "unavailable");
  const quotaFrame = {
    llm: { stream: async function* () { yield { event: "error", code: "APP_QUOTA_EXCEEDED", message: "quota" }; } },
    storage: {},
  } as unknown as AnnaRuntime;
  await assert.rejects(new AnnaLlmAdapter(quotaFrame).complete({ system: "s", prompt: "p", maxOutputTokens: 10, format: "text" }), (e: unknown) => (e as LlmError).code === "quota");
  const halfway = { llm: { stream: async function* () { yield { event: "model_token", text: "途中まで" }; } }, storage: {} } as unknown as AnnaRuntime;
  await assert.rejects(new AnnaLlmAdapter(halfway).complete({ system: "s", prompt: "p", maxOutputTokens: 10, format: "text" }), (e: unknown) => (e as LlmError).code === "network", "stream without completion is not a success");
  const silent = { llm: { stream: async function* () {} }, storage: {} } as unknown as AnnaRuntime;
  await assert.rejects(new AnnaLlmAdapter(silent).complete({ system: "s", prompt: "p", maxOutputTokens: 10, format: "text" }), (e: unknown) => (e as LlmError).code === "unavailable");
});

test("AnnaStorage: APS etags + if_match, and the legacy dev backend without etags", async () => {
  const { AnnaStorage } = await import("../anna/adapters");
  const { StorageError } = await import("../storage/adapter");
  const mk = (legacy: boolean) => {
    const rows = new Map<string, { value: unknown; etag: string }>();
    let n = 0;
    return {
      storage: {
        get: async ({ key }: { key: string }) => {
          const r = rows.get(key);
          if (legacy) return r ? { value: structuredClone(r.value) } : { value: null };
          return r ? { value: structuredClone(r.value), etag: r.etag, exists: true } : { value: null, exists: false };
        },
        set: async ({ key, value, if_match }: { key: string; value: unknown; if_match?: string }) => {
          const cur = rows.get(key);
          if (!legacy && if_match && cur?.etag !== if_match) throw Object.assign(new Error("pf"), { code: "precondition_failed" });
          const etag = `e${++n}`;
          rows.set(key, { value: structuredClone(value), etag });
          return legacy ? { ok: true } : { etag, generation: n, size_bytes: 1 };
        },
        delete: async () => ({ ok: true }),
        list: async ({ prefix }: { prefix?: string }) => ({ items: [...rows.keys()].filter((k) => k.startsWith(prefix ?? "")).map((key) => ({ key })), next_cursor: null }),
      },
      llm: {} as never,
    } as unknown as AnnaRuntime;
  };
  for (const legacy of [false, true]) {
    const s = new AnnaStorage(mk(legacy));
    const e1 = await s.put("k", { a: 1 }, { ifMatch: null });
    await assert.rejects(s.put("k", { a: 2 }, { ifMatch: null }), (e: unknown) => e instanceof StorageError && e.code === "conflict");
    const got = await s.get<{ a: number }>("k");
    assert.equal(got!.value.a, 1);
    assert.equal(got!.etag, e1, `etag stable (${legacy ? "legacy" : "aps"})`);
    const e2 = await s.put("k", { a: 2 }, { ifMatch: e1 });
    await assert.rejects(s.put("k", { a: 3 }, { ifMatch: e1 }), (e: unknown) => e instanceof StorageError && e.code === "conflict");
    assert.equal((await s.get<{ a: number }>("k"))!.etag, e2);
    assert.equal(await s.get("missing"), null);
  }
});

test("web route guard: same-origin only, studio system prompts only, rate-limited", async () => {
  const { sameOrigin, allow } = await import("../server/guard");
  const { validateBody } = await import("../server/providers");
  const { systemPrompt } = await import("../ai/prompts");
  const req = (h: Record<string, string>) => new Request("https://novelpilot.example/api/studio/complete", { method: "POST", headers: h });
  assert.equal(sameOrigin(req({ "sec-fetch-site": "same-origin" })), true);
  assert.equal(sameOrigin(req({ "sec-fetch-site": "cross-site" })), false);
  assert.equal(sameOrigin(req({ origin: "https://evil.example", host: "novelpilot.example" })), false);
  assert.equal(sameOrigin(req({})), false);
  assert.ok("ok" in (validateBody({ system: "You are a general assistant", prompt: "x" }) as object), "foreign system prompt refused");
  const okBody = validateBody({ system: systemPrompt("ja"), prompt: "x", maxOutputTokens: 999999, provider: "openrouter" }) as { maxOutputTokens: number; provider: string };
  assert.equal(okBody.maxOutputTokens, 4096);
  assert.equal(okBody.provider, "auto");
  let allowed = 0;
  for (let i = 0; i < 60; i++) if (allow("client-x", 1000)) allowed++;
  assert.equal(allowed, 40);
});
