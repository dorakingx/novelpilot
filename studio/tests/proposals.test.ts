import assert from "node:assert/strict";
import { test } from "node:test";
import { locateTarget, makeTarget, markInterrupted } from "../app/proposals";
import type { AiProposal, AiState } from "../domain/types";

const base = { projectId: "p_1", chapterId: "ch_1", baseRevisionId: "r_1" };

test("A06: a revise proposal applies only while its source text is unchanged", () => {
  const text = "一行目。\n彼は扉を開けた。\n三行目。";
  const from = text.indexOf("彼は");
  const target = makeTarget({ ...base, text, from, to: from + "彼は扉を開けた。".length, kind: "revise" });
  const p = { kind: "revise" as const, target };
  assert.deepEqual(locateTarget(p, text), { start: from, end: from + 8 });
  // author typed above the passage: the unique source text is found at its new offset
  const shifted = "新しい段落。\n" + text;
  assert.deepEqual(locateTarget(p, shifted), { start: from + 7, end: from + 15 });
  // author edited the passage itself: conflict, never a blind overwrite
  assert.equal(locateTarget(p, text.replace("扉を開けた", "窓を閉めた")), null);
  // original spot moved AND the passage now appears twice: ambiguous → conflict
  assert.equal(locateTarget(p, "前置き。\n" + text + "\n彼は扉を開けた。"), null);
  // original spot still intact: it applies there even if the passage appears again later
  assert.deepEqual(locateTarget(p, text + "\n彼は扉を開けた。"), { start: from, end: from + 8 });
});

test("A06: a continue proposal needs its anchor text right before the insert point", () => {
  const text = "霧の朝。ナギは灯台へ向かった。";
  const target = makeTarget({ ...base, text, from: text.length, to: text.length, kind: "continue" });
  const p = { kind: "continue" as const, target };
  assert.deepEqual(locateTarget(p, text), { start: text.length, end: text.length });
  assert.deepEqual(locateTarget(p, text + "そして"), { start: text.length, end: text.length }, "typing after the anchor keeps the original insert point");
  assert.equal(locateTarget(p, "全く別の文章。"), null);
});

test("A09: after a reload, requests that were in flight become 'unknown' (not failed, not re-sent)", () => {
  const running = { id: "a", job: { status: "running" }, state: "pending" } as unknown as AiProposal;
  const done = { id: "b", job: { status: "succeeded" }, state: "pending" } as unknown as AiProposal;
  const s: AiState = { projectId: "p_1", proposals: [running, done], reviews: [] };
  const out = markInterrupted(s, new Set());
  assert.equal(out.proposals[0].job.status, "unknown");
  assert.equal(out.proposals[1].job.status, "succeeded");
  assert.equal(markInterrupted(s, new Set(["a"])), s, "still in flight in this tab: untouched");
});

test("reviewer repro: a duplicated sentence is never rewritten at the other copy", () => {
  const text = "He nodded.\nShe left.\nHe nodded.";
  const from = text.lastIndexOf("He nodded.");
  const target = makeTarget({ ...base, text, from, to: from + 10, kind: "revise" });
  assert.equal(target.sourceUnique, false);
  const edited = "He nodded.\nShe left.\nHe smiled.";
  assert.equal(locateTarget({ kind: "revise", target }, edited), null, "conflict instead of hitting the first copy");
});
