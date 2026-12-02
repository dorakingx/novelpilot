/**
 * NovelPilot novel-engine — bundled Anna Executa (Node 22, JSON-RPC 2.0 over stdio, protocol v2).
 *
 * Tools
 *   ping         → version / negotiated capabilities (install & connectivity check)
 *   review_work  → review several chapters as one host-managed async job (tools.invokeAsync).
 *                  Model calls: reverse sampling only (billed to the Anna user's quota by the host).
 *                  Data: APS scope "app" (the same bucket the NovelPilot window uses).
 *                  After each chapter a checkpoint is written, so a cancelled / restarted job resumes
 *                  from the first unfinished chapter instead of paying again for finished ones.
 *
 * stdout carries protocol frames only; diagnostics go to stderr and never include manuscript text.
 */
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { parseReview, reviewPrompt, systemPrompt } from "../../../../studio/ai/prompts";
import { docToPlainText, newId, sanitizeDoc } from "../../../../studio/domain/text";
import type { BibleEntry, ChapterHead, ProjectMeta, Revision, ReviewRun, StoryBibleDoc } from "../../../../studio/domain/types";
import { keys } from "../../../../studio/storage/repository";

const VERSION = "1.0.1";
const MANIFEST = {
  name: "novelpilot-novel-engine",
  display_name: "NovelPilot Engine",
  version: VERSION,
  description: "Long-running NovelPilot jobs (multi-chapter review) using Anna reverse sampling and the app's own storage.",
  author: "NovelPilot",
  tools: [
    { name: "ping", description: "Report engine version and negotiated capabilities.", parameters: [], timeout: 10 },
    {
      name: "review_work",
      description: "Review chapters of a NovelPilot work and store verified findings. Resumable by run_id.",
      parameters: [
        { name: "project_id", type: "string", description: "Work id", required: true },
        { name: "run_id", type: "string", description: "Stable id for this run (resume key)", required: true },
        { name: "chapter_ids", type: "array", items_type: "string", description: "Chapters to review (default: all)", required: false },
        { name: "max_calls", type: "integer", description: "Upper bound on model calls for this run", required: false },
      ],
      timeout: 1800,
    },
  ],
  runtime: { requires: { node: ">=22 <23" } },
};

type Json = Record<string, unknown>;
interface Pending {
  resolve(v: Json): void;
  reject(e: RpcError): void;
  timer: ReturnType<typeof setTimeout>;
}
class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: Json
  ) {
    super(message);
  }
}

const pending = new Map<string, Pending>();
let negotiated = { sampling: false, storage: false, protocol: "1.1" };

function write(frame: Json) {
  process.stdout.write(JSON.stringify(frame) + "\n");
}
const log = (...a: unknown[]) => process.stderr.write(`[novel-engine] ${a.map(String).join(" ")}\n`);

function reverse(method: string, params: Json, invokeId: string | null, timeoutMs = 90_000): Promise<Json> {
  const id = randomUUID();
  const p: Json = { ...params };
  if (invokeId) p.context = { ...(p.context as Json | undefined), invoke_id: invokeId };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pending.delete(id)) reject(new RpcError(-32005, `${method} timed out`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    write({ jsonrpc: "2.0", id, method, params: p });
  });
}

function progress(invokeId: string | null, data: Json) {
  if (!invokeId) return;
  try {
    write({ jsonrpc: "2.0", method: "executa/progress", params: { type: "progress", data, context: { invoke_id: invokeId } } });
  } catch {
    /* best effort */
  }
}

// ---------------------------------------------------------------- APS helpers (scope "app")

async function kvGet<T>(key: string, inv: string | null): Promise<{ value: T; etag: string | null } | null> {
  const r = await reverse("storage/get", { key, scope: "app" }, inv, 30_000);
  return r.exists ? { value: r.value as T, etag: (r.etag as string) ?? null } : null;
}
async function kvSet(key: string, value: unknown, inv: string | null, ifMatch?: string | null): Promise<string | null> {
  const params: Json = { key, value, scope: "app" };
  if (ifMatch) params.if_match = ifMatch;
  const r = await reverse("storage/set", params, inv, 30_000);
  return (r.etag as string) ?? null;
}
async function blobGet<T>(key: string, inv: string | null): Promise<T | null> {
  try {
    const r = await reverse("files/download_url", { path: key, scope: "app" }, inv, 30_000);
    const res = await fetch(String(r.url));
    if (res.status === 404) return null;
    if (!res.ok) throw new RpcError(-32029, `download ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    // Development harness without object storage: the window stored bodies in KV under blob/<key>.
    const fallback = await kvGet<T>(`blob/${key}`, inv).catch(() => null);
    if (fallback) return fallback.value;
    throw e;
  }
}

// ---------------------------------------------------------------- review_work

interface JobDoc {
  runId: string;
  projectId: string;
  status: "running" | "completed" | "partial" | "failed";
  chapterIds: string[];
  done: string[];
  reviews: ReviewRun[];
  calls: number;
  maxCalls: number;
  startedAt: string;
  updatedAt: string;
  error?: { code: string; message: string };
}

const jobKey = (projectId: string, runId: string) => `${keys.meta(projectId).replace(/\/meta$/, "")}/jobs/${runId}`;

function samplingCode(e: unknown): string {
  const code = (e as RpcError)?.code;
  if (code === -32002) return "quota";
  if (code === -32001 || code === -32009) return "auth";
  if (code === -32005) return "timeout";
  if (code === -32003) return "network";
  if (code === -32010) return "model";
  return "unknown";
}

async function reviewWork(args: Json, inv: string | null): Promise<Json> {
  const projectId = String(args.project_id ?? "");
  const runId = String(args.run_id ?? "");
  if (!/^[A-Za-z0-9_]{3,80}$/.test(projectId) || !/^[A-Za-z0-9_]{3,80}$/.test(runId)) throw new RpcError(-32602, "invalid project_id or run_id");
  if (!negotiated.sampling || !negotiated.storage) throw new RpcError(-32008, "sampling/storage not negotiated");

  const metaDoc = await kvGet<ProjectMeta>(keys.meta(projectId), inv);
  if (!metaDoc) return { status: "failed", error: { code: "not-found", message: "work not found" } };
  const meta = metaDoc.value;
  const bible = (await kvGet<StoryBibleDoc>(keys.bible(projectId), inv))?.value ?? { entries: [] as BibleEntry[] };
  const requested = Array.isArray(args.chapter_ids) ? (args.chapter_ids as unknown[]).map(String) : meta.chapterOrder;
  const chapterIds = requested.filter((id) => meta.chapterOrder.includes(id));
  const maxCalls = Math.max(1, Math.min(Number(args.max_calls) || chapterIds.length + 2, chapterIds.length * 2));

  const key = jobKey(projectId, runId);
  const existing = await kvGet<JobDoc>(key, inv);
  let etag = existing?.etag ?? null;
  const job: JobDoc = existing?.value ?? {
    runId,
    projectId,
    status: "running",
    chapterIds,
    done: [],
    reviews: [],
    calls: 0,
    maxCalls,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  job.status = "running";
  etag = await kvSet(key, job, inv, etag);

  for (const [i, chapterId] of chapterIds.entries()) {
    if (job.done.includes(chapterId)) continue;
    if (job.calls >= job.maxCalls) {
      job.status = "partial";
      job.error = { code: "budget", message: "call budget reached" };
      break;
    }
    progress(inv, { step: i + 1, total: chapterIds.length, chapterId });
    const head = await kvGet<ChapterHead>(keys.head(projectId, chapterId), inv);
    const revId = head?.value.headRevisionId;
    const rev = revId ? await blobGet<Revision>(keys.rev(projectId, revId), inv) : null;
    const text = rev ? docToPlainText(sanitizeDoc(rev.doc)) : "";
    const run: ReviewRun = {
      id: newId("rv"),
      projectId,
      chapterId,
      revisionId: revId ?? "",
      status: "running",
      startedAt: new Date().toISOString(),
      findings: [],
      droppedUnverifiable: 0,
      adapter: "anna-executa",
    };
    if (!text.trim()) {
      job.done.push(chapterId);
      continue; // empty chapters are skipped, not reported as "no findings"
    }
    const refs = meta.chapters[chapterId]?.bibleRefs ?? [];
    const ctx = bible.entries.filter((e) => refs.includes(e.id));
    try {
      job.calls++;
      const r = await reverse(
        "sampling/createMessage",
        {
          messages: [{ role: "user", content: { type: "text", text: reviewPrompt({ language: meta.language, chapterTitle: meta.chapters[chapterId].title, chapterText: text, bible: ctx.length ? ctx : bible.entries.filter((e) => e.locked), earlierSummary: "" }) } }],
          systemPrompt: systemPrompt(meta.language),
          maxTokens: 3000,
          temperature: 0.2,
          includeContext: "none",
          responseFormat: { type: "json_object" },
          onUnsupported: "text",
        },
        inv
      );
      const out = String((r.content as Json | undefined)?.text ?? "");
      if (r.stopReason === "maxTokens") throw new RpcError(-32099, "truncated");
      const parsed = parseReview(out, text);
      Object.assign(run, {
        status: parsed.findings.length ? "findings" : "no-findings",
        finishedAt: new Date().toISOString(),
        droppedUnverifiable: parsed.dropped,
        model: r.model as string | undefined,
        findings: parsed.findings.map((f) => ({
          id: newId("f"),
          kind: f.kind,
          quote: f.quote,
          reason: f.reason,
          suggestion: f.suggestion,
          bibleEntryIds: bible.entries.filter((e) => f.entryNames.includes(e.name)).map((e) => e.id),
          state: "open" as const,
        })),
      });
    } catch (e) {
      const code = e instanceof RpcError && e.code === -32099 ? "bad-output" : (e as Error)?.name === "OutputError" ? "bad-output" : samplingCode(e);
      Object.assign(run, { status: "failed", finishedAt: new Date().toISOString(), error: { code, message: code, retryable: code === "network" || code === "timeout" } });
      if (code !== "network" && code !== "timeout" && code !== "bad-output") {
        // Not a transient problem: stop instead of paying for more chapters that will fail the same way.
        job.reviews.push(run);
        job.status = job.done.length ? "partial" : "failed";
        job.error = { code, message: code };
        job.updatedAt = new Date().toISOString();
        await kvSet(key, job, inv, etag).catch(() => null);
        return { status: job.status, run_id: runId, done: job.done.length, total: chapterIds.length, error: job.error };
      }
    }
    job.reviews = [...job.reviews.filter((x) => x.chapterId !== chapterId), run];
    job.done.push(chapterId);
    job.updatedAt = new Date().toISOString();
    etag = await kvSet(key, job, inv, etag); // checkpoint after every chapter
  }
  if (job.status === "running") {
    const ok = job.reviews.filter((r) => r.status === "findings" || r.status === "no-findings").length;
    const failed = job.reviews.filter((r) => r.status === "failed").length;
    job.status = failed === 0 && job.done.length === chapterIds.length ? "completed" : ok > 0 ? "partial" : "failed";
  }
  job.updatedAt = new Date().toISOString();
  await kvSet(key, job, inv, etag);
  log("review_work", job.status, `${job.done.length}/${chapterIds.length}`, `calls=${job.calls}`);
  return { status: job.status, run_id: runId, done: job.done.length, total: chapterIds.length, calls: job.calls };
}

// ---------------------------------------------------------------- dispatch

async function handle(msg: Json) {
  const { id, method, params } = msg as { id?: string | number; method: string; params?: Json };
  try {
    switch (method) {
      case "initialize": {
        const caps = ((params?.capabilities ?? {}) as Json) ?? {};
        negotiated = { sampling: Boolean(caps.sampling), storage: true, protocol: String(params?.protocolVersion ?? "2.0") };
        write({ jsonrpc: "2.0", id, result: { protocolVersion: "2.0", server_info: { name: MANIFEST.name, version: VERSION }, capabilities: { sampling: {}, storage: {} } } });
        return;
      }
      case "describe":
        write({ jsonrpc: "2.0", id, result: MANIFEST });
        return;
      case "health":
        write({ jsonrpc: "2.0", id, result: { status: "ready", version: VERSION } });
        return;
      case "shutdown":
        write({ jsonrpc: "2.0", id, result: {} });
        return;
      case "invoke": {
        const tool = String(params?.tool ?? "");
        const args = (params?.arguments ?? {}) as Json;
        const ctx = (params?.context ?? {}) as Json;
        const inv = (ctx.invoke_id as string) ?? null;
        const started = Date.now();
        try {
          const data =
            tool === "ping"
              ? { version: VERSION, protocol: negotiated.protocol, sampling: negotiated.sampling, node: process.versions.node }
              : tool === "review_work"
                ? await reviewWork(args, inv)
                : null;
          if (data === null) write({ jsonrpc: "2.0", id, result: { success: false, error: `unknown tool ${tool}` } });
          else write({ jsonrpc: "2.0", id, result: { success: true, data, duration_ms: Date.now() - started } });
        } catch (e) {
          write({ jsonrpc: "2.0", id, result: { success: false, error: e instanceof RpcError ? `${e.code}: ${e.message}` : "internal error" } });
        }
        return;
      }
      default:
        if (id !== undefined) write({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (e) {
    log("handler error", (e as Error)?.message);
    if (id !== undefined) write({ jsonrpc: "2.0", id, error: { code: -32603, message: "internal error" } });
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg: Json;
  try {
    msg = JSON.parse(line);
  } catch {
    write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  if (!("method" in msg) && msg.id != null) {
    const p = pending.get(String(msg.id));
    if (p) {
      pending.delete(String(msg.id));
      clearTimeout(p.timer);
      const err = msg.error as Json | undefined;
      if (err) p.reject(new RpcError(Number(err.code) || -32603, String(err.message ?? "error"), err.data as Json));
      else p.resolve((msg.result as Json) ?? {});
    }
    return;
  }
  void handle(msg);
});
rl.on("close", () => process.exit(0));
