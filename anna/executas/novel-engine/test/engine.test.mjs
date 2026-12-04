// Drives dist/main.js through a fake Anna Agent: v2 handshake, reverse sampling, APS KV, checkpoints.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../dist/main.js", import.meta.url));

function host({ sampling }) {
  const proc = spawn(process.execPath, [MAIN], { stdio: ["pipe", "pipe", "pipe"] });
  const kv = new Map();
  let seq = 0;
  const calls = { sampling: 0, sets: 0 };
  const waiters = new Map();
  const rl = createInterface({ input: proc.stdout });
  const send = (m) => proc.stdin.write(JSON.stringify(m) + "\n");
  rl.on("line", async (line) => {
    const m = JSON.parse(line); // every stdout line must be JSON
    if (m.method && m.id != null) {
      assert.ok(m.params?.context?.invoke_id, `reverse ${m.method} carries invoke_id`);
      const p = m.params;
      let result, error;
      if (m.method === "storage/get") {
        const v = kv.get(p.key);
        result = v ? { value: structuredClone(v.value), exists: true, etag: v.etag } : { value: null, exists: false, etag: null };
      } else if (m.method === "storage/set") {
        calls.sets++;
        const cur = kv.get(p.key);
        if (p.if_match && cur && cur.etag !== p.if_match) error = { code: -32023, message: "PRECONDITION_FAILED" };
        else {
          const etag = `e${++seq}`;
          kv.set(p.key, { value: structuredClone(p.value), etag });
          result = { etag, size_bytes: 1 };
        }
      } else if (m.method === "files/download_url") {
        error = { code: -32601, message: "not_implemented" }; // dev harness: bodies live in KV blob/<key>
      } else if (m.method === "sampling/createMessage") {
        calls.sampling++;
        assert.equal(p.includeContext, "none");
        assert.ok(p.maxTokens <= 8192);
        const r = await sampling(p, calls.sampling);
        if (r.error) error = r.error;
        else result = r;
      }
      send(error ? { jsonrpc: "2.0", id: m.id, error } : { jsonrpc: "2.0", id: m.id, result });
      return;
    }
    if (m.method === "executa/progress") return;
    const w = waiters.get(m.id);
    if (w) {
      waiters.delete(m.id);
      w(m);
    }
  });
  let id = 0;
  const call = (method, params) =>
    new Promise((resolve) => {
      const rid = ++id;
      waiters.set(rid, resolve);
      send({ jsonrpc: "2.0", id: rid, method, params });
    });
  return { proc, kv, calls, call, close: () => proc.stdin.end() };
}

function seed(kv) {
  const pid = "p_test1";
  const chapters = ["ch_a", "ch_b", "ch_c"];
  kv.set(`p/${pid}/meta`, {
    etag: "m1",
    value: {
      schemaVersion: 1, id: pid, title: "T", logline: "", language: "ja", createdAt: "", updatedAt: "", archivedAt: null,
      chapterOrder: chapters,
      chapters: Object.fromEntries(chapters.map((c, i) => [c, { id: c, title: `第${i + 1}章`, synopsis: "", pov: "", status: "drafting", bibleRefs: [], stats: { characters: 0, words: 0, paragraphs: 0 }, updatedAt: "" }])),
      cover: { hue: 1, pattern: "plain" }, sample: false,
    },
  });
  kv.set(`p/${pid}/bible`, { etag: "b1", value: { projectId: pid, entries: [], threads: [], needsCheck: [] } });
  chapters.forEach((c, i) => {
    kv.set(`p/${pid}/ch/${c}`, { etag: `h${i}`, value: { projectId: pid, chapterId: c, headRevisionId: `r_${c}`, history: [] } });
    kv.set(`blob/p/${pid}/rev/r_${c}`, {
      etag: `x${i}`,
      value: { id: `r_${c}`, projectId: pid, chapterId: c, parentId: null, kind: "autosave", createdAt: "", stats: {}, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `ミナは${i + 1}番目の鍵を左手に持っていた。` }] }] } },
    });
  });
  return { pid, chapters };
}

const okReview = (p) => {
  const text = p.messages[0].content.text;
  const quote = (text.match(/ミナは\d番目の鍵/) || [""])[0];
  return { role: "assistant", content: { type: "text", text: JSON.stringify({ findings: [{ kind: "check", quote, reason: "確認" }, { kind: "style", quote: "存在しない", reason: "x" }] }) }, model: "fake", stopReason: "endTurn" };
};

test("handshake, describe and ping", async () => {
  const h = host({ sampling: okReview });
  const init = await h.call("initialize", { protocolVersion: "2.0", capabilities: { sampling: { maxTokensPerCall: 8192 } } });
  assert.equal(init.result.protocolVersion, "2.0");
  assert.ok(init.result.capabilities.sampling && init.result.capabilities.storage);
  const d = await h.call("describe", {});
  assert.deepEqual(d.result.tools.map((t) => t.name), ["ping", "review_work"]);
  assert.ok(Array.isArray(d.result.tools[1].parameters), "parameters array, not input_schema");
  const p = await h.call("invoke", { tool: "ping", arguments: {}, context: { invoke_id: "i1" } });
  assert.equal(p.result.success, true);
  h.close();
});

test("review_work: one sampling call per chapter, verified quotes, checkpoint per chapter", async () => {
  const h = host({ sampling: okReview });
  const { pid } = seed(h.kv);
  await h.call("initialize", { protocolVersion: "2.0", capabilities: { sampling: {} } });
  const r = await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_1" }, context: { invoke_id: "i2" } });
  assert.equal(r.result.success, true);
  assert.equal(r.result.data.status, "completed");
  assert.equal(h.calls.sampling, 3);
  const job = h.kv.get(`p/${pid}/jobs/run_1`).value;
  assert.equal(job.done.length, 3);
  assert.equal(job.reviews.length, 3);
  assert.ok(job.reviews.every((x) => x.findings.length === 1 && x.droppedUnverifiable === 1));
  // re-invoking the same run does not call the model again
  const again = await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_1" }, context: { invoke_id: "i3" } });
  assert.equal(again.result.data.status, "completed");
  assert.equal(h.calls.sampling, 3, "resume does not pay for finished chapters");
  h.close();
});

test("quota error stops the run, keeps finished chapters, never retries", async () => {
  const h = host({ sampling: (p, n) => (n === 2 ? { error: { code: -32002, message: "SAMPLING_QUOTA_EXCEEDED" } } : okReview(p)) });
  const { pid } = seed(h.kv);
  await h.call("initialize", { protocolVersion: "2.0", capabilities: { sampling: {} } });
  const r = await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_q" }, context: { invoke_id: "i4" } });
  assert.equal(r.result.data.status, "partial");
  assert.equal(r.result.data.error.code, "quota");
  assert.equal(h.calls.sampling, 2);
  const job = h.kv.get(`p/${pid}/jobs/run_q`).value;
  assert.equal(job.done.length, 1);
  assert.equal(job.reviews.find((x) => x.status === "failed").error.code, "quota");
  h.close();
});

test("malformed model JSON is a failed chapter, not 'no findings'", async () => {
  const h = host({ sampling: () => ({ role: "assistant", content: { type: "text", text: '{"findings":[{"kind":' }, stopReason: "endTurn" }) });
  const { pid } = seed(h.kv);
  await h.call("initialize", { protocolVersion: "2.0", capabilities: { sampling: {} } });
  await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_b", chapter_ids: ["ch_a"] }, context: { invoke_id: "i5" } });
  const job = h.kv.get(`p/${pid}/jobs/run_b`).value;
  assert.equal(job.reviews[0].status, "failed");
  assert.equal(job.reviews[0].error.code, "bad-output");
  h.close();
});

test("without the v2 handshake no reverse RPC is attempted", async () => {
  const h = host({ sampling: okReview });
  const { pid } = seed(h.kv);
  const r = await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_v1" }, context: { invoke_id: "i6" } });
  assert.equal(r.result.success, false);
  assert.equal(h.calls.sampling, 0);
  h.close();
});

test("a run where every chapter failed is 'failed', never 'completed'", async () => {
  const h = host({ sampling: () => ({ role: "assistant", content: { type: "text", text: "not json at all" }, stopReason: "endTurn" }) });
  const { pid } = seed(h.kv);
  await h.call("initialize", { protocolVersion: "2.0", capabilities: { sampling: {} } });
  const r = await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_f" }, context: { invoke_id: "i7" } });
  assert.equal(r.result.data.status, "failed");
  h.close();
});

test("a non-transient sampling error stops the run (no further paid calls)", async () => {
  const h = host({ sampling: () => ({ error: { code: -32004, message: "SAMPLING_INVALID_REQUEST" } }) });
  const { pid } = seed(h.kv);
  await h.call("initialize", { protocolVersion: "2.0", capabilities: { sampling: {} } });
  const r = await h.call("invoke", { tool: "review_work", arguments: { project_id: pid, run_id: "run_s" }, context: { invoke_id: "i8" } });
  assert.equal(r.result.data.status, "failed");
  assert.equal(h.calls.sampling, 1);
  h.close();
});
