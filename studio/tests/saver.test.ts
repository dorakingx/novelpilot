import assert from "node:assert/strict";
import { test } from "node:test";
import { ChapterSaver } from "../app/saver";
import { createProjectMeta } from "../domain/project";
import { docToPlainText, plainTextToDoc } from "../domain/text";
import { MemoryStorage, StorageError } from "../storage/adapter";
import { StudioRepository } from "../storage/repository";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(repo: StudioRepository, projectId: string, chapterId: string, debounceMs = 20) {
  const loaded = await repo.loadChapter(projectId, chapterId);
  const states: string[] = [];
  const saver = new ChapterSaver(repo, projectId, chapterId, loaded.head, loaded.revision?.doc ?? plainTextToDoc(""), {
    debounceMs,
    maxWaitMs: 200,
    onState: (s) => states.push(s.status),
  });
  return { saver, states };
}

async function setup() {
  const storage = new MemoryStorage();
  const repo = new StudioRepository(storage);
  const meta = createProjectMeta({ title: "T", language: "ja" });
  await repo.createProject(meta);
  return { storage, repo, meta, ch: meta.chapterOrder[0] };
}

test("debounced autosave reaches 'saved' only after storage acknowledged the newest text", async () => {
  const { repo, meta, ch } = await setup();
  const { saver, states } = await open(repo, meta.id, ch);
  saver.update(plainTextToDoc("あ"));
  saver.update(plainTextToDoc("あい"));
  assert.equal(saver.state.status, "pending");
  await tick(60);
  await saver.flush();
  assert.equal(saver.state.status, "saved");
  assert.ok(states.includes("saving"));
  const again = await repo.loadChapter(meta.id, ch);
  assert.equal(docToPlainText(again.revision!.doc), "あい");
});

test("edits made during an in-flight save are saved right after it", async () => {
  const { repo, meta, ch, storage } = await setup();
  const { saver } = await open(repo, meta.id, ch);
  const origPutBlob = storage.putBlob.bind(storage);
  storage.putBlob = async (k, v) => {
    await tick(30);
    return origPutBlob(k, v);
  };
  saver.update(plainTextToDoc("one"));
  const p = saver.flush();
  await tick(5);
  saver.update(plainTextToDoc("one two")); // arrives while saving
  await p;
  await saver.flush();
  assert.equal(saver.dirty, false);
  assert.equal(docToPlainText((await repo.loadChapter(meta.id, ch)).revision!.doc), "one two");
});

test("network failure: text kept, status error, automatic retry later succeeds", async () => {
  const { repo, meta, ch, storage } = await setup();
  const { saver } = await open(repo, meta.id, ch);
  storage.failNext = { code: "network", count: 1 };
  saver.update(plainTextToDoc("大事な一文"));
  const ok = await saver.flush();
  assert.equal(ok, false);
  assert.equal(saver.state.status, "error");
  assert.ok(saver.state.retryAt);
  assert.equal(docToPlainText(saver.currentDoc()!), "大事な一文", "text kept in memory");
  assert.equal(await saver.flush(), true);
  assert.equal(saver.state.status, "saved");
  saver.dispose();
});

test("quota failure is not retried automatically", async () => {
  const { repo, meta, ch, storage } = await setup();
  const { saver } = await open(repo, meta.id, ch);
  storage.failNext = { code: "quota", count: 1 };
  saver.update(plainTextToDoc("x"));
  await saver.flush();
  assert.equal(saver.state.status, "error");
  assert.equal(saver.state.error?.code, "quota");
  assert.equal(saver.state.retryAt, undefined);
  saver.dispose();
});

test("two tabs: the second save is a conflict; 'theirs' keeps my text in history, 'mine' keeps theirs", async () => {
  const { repo, meta, ch } = await setup();
  const a = await open(repo, meta.id, ch);
  const b = await open(repo, meta.id, ch);
  a.saver.update(plainTextToDoc("A の文章"));
  await a.saver.flush();
  b.saver.update(plainTextToDoc("B の文章"));
  await b.saver.flush();
  assert.equal(b.saver.state.status, "conflict");
  assert.equal(docToPlainText((await repo.loadChapter(meta.id, ch)).revision!.doc), "A の文章", "nothing overwritten");

  const shown = await b.saver.resolveConflict("theirs");
  assert.equal(docToPlainText(shown!.doc), "A の文章");
  const head = (await repo.loadChapter(meta.id, ch)).head.value;
  const mineKept = await Promise.all(head.history.map((h) => repo.loadRevision(meta.id, h.id)));
  assert.ok(mineKept.some((r) => r && docToPlainText(r.doc) === "B の文章"), "B's text restorable from history");

  // Now A edits again on a stale etag? No: A saved last, B adopted. Make A conflict and keep mine.
  b.saver.update(plainTextToDoc("B 二回目"));
  await b.saver.flush();
  a.saver.update(plainTextToDoc("A 二回目"));
  await a.saver.flush();
  assert.equal(a.saver.state.status, "conflict");
  await a.saver.resolveConflict("mine");
  const after = await repo.loadChapter(meta.id, ch);
  assert.equal(docToPlainText(after.revision!.doc), "A 二回目");
  const all = await Promise.all(after.head.value.history.map((h) => repo.loadRevision(meta.id, h.id)));
  assert.ok(all.some((r) => r && docToPlainText(r.doc) === "B 二回目"), "B's version stays in history");
});

test("snapshot creates a named version even without changes", async () => {
  const { repo, meta, ch } = await setup();
  const { saver } = await open(repo, meta.id, ch);
  saver.update(plainTextToDoc("text"));
  await saver.flush();
  await saver.snapshot("before-ai", "AI");
  assert.equal(saver.state.history[0].kind, "before-ai");
});

test("mutateMeta re-applies the change on top of a concurrent write", async () => {
  const { repo, meta } = await setup();
  const m1 = await repo.loadMeta(meta.id);
  // another tab renames the work
  await repo.saveMeta({ ...m1!.value, title: "Renamed elsewhere" }, m1!.etag);
  const r = await repo.mutateMeta(meta.id, (m) => ({ ...m, logline: "mine" }));
  assert.equal(r.value.title, "Renamed elsewhere");
  assert.equal(r.value.logline, "mine");
  await assert.rejects(repo.saveMeta({ ...m1!.value }, m1!.etag), (e: unknown) => (e as StorageError).code === "conflict");
});
