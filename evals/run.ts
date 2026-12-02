/**
 * Runs the frozen eval set (evals/cases.json) through the same studio job code the app uses.
 * Model: the web target's configured provider (server-side key from .env; nothing else).
 *   node --env-file=.env --import tsx evals/run.ts [--k 3] [--only id1,id2]
 * Writes evals/results/<timestamp>.json with every output, check result, latency and token usage.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { generateContinuation, generateReview, generateRevision } from "../studio/ai/jobs";
import { LlmError, type LlmAdapter, type LlmRequest, type LlmResult } from "../studio/ai/llm";
import type { BibleEntry } from "../studio/domain/types";
import { completeOnServer } from "../studio/server/providers";
import { check, type Case, type Outcome } from "./checks";

const usage = { calls: 0, inputTokens: 0, outputTokens: 0 };
class ServerAdapter implements LlmAdapter {
  readonly id = "web-eval";
  readonly label = "web provider (eval)";
  async complete(req: LlmRequest): Promise<LlmResult> {
    usage.calls++;
    const r = await completeOnServer(
      { system: req.system, prompt: req.prompt, maxOutputTokens: req.maxOutputTokens, format: req.format, temperature: req.temperature },
      AbortSignal.timeout(60_000)
    );
    if (!r.ok) throw new LlmError(r.error.code, r.error.message, r.error.retryable);
    usage.inputTokens += r.usage?.inputTokens ?? 0;
    usage.outputTokens += r.usage?.outputTokens ?? 0;
    return { text: r.text, model: r.model, stopReason: r.stopReason, usage: r.usage };
  }
}

/** Anna model via the official CLI and a dev-only Executa (reverse sampling, billed to the signed-in Anna user). */
class AnnaCliAdapter implements LlmAdapter {
  readonly id = "anna-eval";
  readonly label = "Anna reverse sampling (eval)";
  async complete(req: LlmRequest): Promise<LlmResult> {
    usage.calls++;
    const { execFileSync } = await import("node:child_process");
    const argsJson = JSON.stringify({ system: req.system, prompt: req.prompt, max_tokens: req.maxOutputTokens, json: req.format === "json", temperature: req.temperature });
    let out = "";
    try {
      out = execFileSync("npx", ["anna-app", "executa", "dev", "--dir", "../evals/anna-runner", "--invoke", "sample", "--args", argsJson, "--app-slug", "anna", "--json"], {
        cwd: `${__dirname}/../anna`,
        encoding: "utf8",
        timeout: 150_000,
        maxBuffer: 8 * 1024 * 1024,
      });
    } catch (e) {
      throw new LlmError("network", `cli failed: ${String((e as Error).message).slice(0, 200)}`);
    }
    const line = out.trim().split("\n").filter((l) => l.startsWith("{")).pop() ?? "{}";
    const r = JSON.parse(line) as { success?: boolean; error?: string; data?: { text: string; model?: string; stopReason?: string; usage?: { inputTokens?: number; outputTokens?: number } } };
    if (!r.success || !r.data) {
      const msg = r.error ?? "failed";
      throw new LlmError(/-32002/.test(msg) ? "quota" : /-32001|-32009/.test(msg) ? "auth" : "unknown", msg);
    }
    usage.inputTokens += r.data.usage?.inputTokens ?? 0;
    usage.outputTokens += r.data.usage?.outputTokens ?? 0;
    const sr = r.data.stopReason;
    return { text: r.data.text, model: r.data.model, stopReason: sr === "maxTokens" ? "max-tokens" : sr === "endTurn" ? "end" : "other", usage: r.data.usage };
  }
}

const args = process.argv.slice(2);
const k = Number(args[args.indexOf("--k") + 1]) || 1;
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const file = JSON.parse(readFileSync(`${__dirname}/cases.json`, "utf8"));
const cases: Case[] = file.cases.filter((c: Case) => !only || only.includes(c.id));
const adapter: LlmAdapter = args.includes("--anna") ? new AnnaCliAdapter() : new ServerAdapter();
const entries = (c: Case): BibleEntry[] =>
  c.bible.map((b, i) => ({ id: `b${i}`, kind: b.kind as BibleEntry["kind"], name: b.name, summary: b.summary, details: "", origin: "author", locked: b.locked, updatedAt: "" }));

async function runOnce(c: Case): Promise<{ outcome: Outcome; ms: number; model?: string }> {
  const t0 = Date.now();
  try {
    if (c.task === "continue") {
      const r = await generateContinuation(adapter, {
        language: c.language, workTitle: "Eval", chapterTitle: "Eval", before: c.before ?? "", after: "", previousChapter: "", bible: entries(c), instruction: "", targetLength: c.target ?? 200,
      });
      return { outcome: { ok: true, text: r.text }, ms: Date.now() - t0, model: r.model };
    }
    if (c.task === "revise") {
      const r = await generateRevision(adapter, {
        language: c.language, chapterTitle: "Eval", selection: c.selection ?? "", contextBefore: "", contextAfter: "", bible: entries(c), instruction: c.instruction ?? "",
      });
      return { outcome: { ok: true, text: r.text }, ms: Date.now() - t0, model: r.model };
    }
    const r = await generateReview(adapter, { language: c.language, chapterTitle: "Eval", chapterText: c.chapter ?? "", bible: entries(c), earlierSummary: "" });
    return { outcome: { ok: true, findings: r.findings, dropped: r.dropped }, ms: Date.now() - t0, model: r.model };
  } catch (e) {
    return { outcome: { ok: false, error: (e as Error).message }, ms: Date.now() - t0 };
  }
}

async function main() {
const results = [];
for (const c of cases) {
  const runs = [];
  for (let i = 0; i < k; i++) {
    const r = await runOnce(c);
    runs.push({ ...r, check: check(c, r.outcome) });
  }
  const passes = runs.filter((r) => r.check.pass).length;
  results.push({ id: c.id, task: c.task, language: c.language, passes, runs: k, allPass: passes === k, results: runs });
  console.log(`${c.id.padEnd(14)} ${passes}/${k} ${runs.map((r) => (r.check.pass ? "✓" : "✗ " + r.check.failures.join("; "))).join(" | ")}`);
}
const summary = {
  when: new Date().toISOString(),
  k,
  cases: results.length,
  passAt1: results.reduce((n, r) => n + (r.results[0].check.pass ? 1 : 0), 0),
  passHatK: results.filter((r) => r.allPass).length,
  model: results.flatMap((r) => r.results.map((x) => x.model)).find(Boolean) ?? null,
  adapter: adapter.id,
  usage,
};
console.log(JSON.stringify(summary));
mkdirSync(`${__dirname}/results/`, { recursive: true });
writeFileSync(`${__dirname}/results/${summary.when.replace(/[:.]/g, "-")}.json`, JSON.stringify({ summary, results }, null, 2));
}
void main();
