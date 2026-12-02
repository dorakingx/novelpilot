import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createProjectMeta } from "../domain/project";
import { docToPlainText, plainTextToDoc } from "../domain/text";
import { MemoryStorage, StorageError } from "../storage/adapter";
import { IndexedDbStorage } from "../storage/indexeddb";
import { MAX_AUTOSAVES, StudioRepository, keys } from "../storage/repository";

async function setup(storage = new MemoryStorage()) {
  const repo = new StudioRepository(storage);
  const meta = createProjectMeta({ title: "T", language: "en", chapterTitles: ["One", "Two"] });
  await repo.createProject(meta);
  return { repo, meta, storage };
}

test("save → reload restores the text and the chapter order", async () => {
  const { repo, meta } = await setup();
  const [c1] = meta.chapterOrder;
  const loaded = await repo.loadChapter(meta.id, c1);
  await repo.saveChapter(meta.id, c1, plainTextToDoc("Hello world."), { headEtag: loaded.head.etag });
  const repo2 = new StudioRepository(repo.storage);
  const again = await repo2.loadChapter(meta.id, c1);
  assert.equal(docToPlainText(again.revision!.doc), "Hello world.");
  const m = await repo2.loadMeta(meta.id);
  assert.deepEqual(m!.value.chapterOrder, meta.chapterOrder);
});

test("a stale etag is a conflict and does not overwrite the newer text (two tabs)", async () => {
  const { repo, meta } = await setup();
  const [c1] = meta.chapterOrder;
  const tabA = await repo.loadChapter(meta.id, c1);
  const tabB = await repo.loadChapter(meta.id, c1);
  await repo.saveChapter(meta.id, c1, plainTextToDoc("from tab A"), { headEtag: tabA.head.etag });
  await assert.rejects(
    repo.saveChapter(meta.id, c1, plainTextToDoc("from tab B"), { headEtag: tabB.head.etag }),
    (e: unknown) => e instanceof StorageError && e.code === "conflict"
  );
  const now = await repo.loadChapter(meta.id, c1);
  assert.equal(docToPlainText(now.revision!.doc), "from tab A");
});

test("a failed write keeps the previous revision and reports the failure", async () => {
  const { repo, meta, storage } = await setup();
  const [c1] = meta.chapterOrder;
  let h = await repo.loadChapter(meta.id, c1);
  const first = await repo.saveChapter(meta.id, c1, plainTextToDoc("v1"), { headEtag: h.head.etag });
  storage.failNext = { code: "network", count: 1 };
  await assert.rejects(repo.saveChapter(meta.id, c1, plainTextToDoc("v2"), { headEtag: first.headEtag }), (e: unknown) => e instanceof StorageError && e.code === "network");
  h = await repo.loadChapter(meta.id, c1);
  assert.equal(docToPlainText(h.revision!.doc), "v1");
  // retry succeeds with the same etag
  const ok = await repo.saveChapter(meta.id, c1, plainTextToDoc("v2"), { headEtag: h.head.etag });
  assert.equal(ok.head.headRevisionId, ok.revision.id);
});

test("quota failure on the head write deletes the orphan body and keeps the old head", async () => {
  const { repo, meta, storage } = await setup();
  const [c1] = meta.chapterOrder;
  const h = await repo.loadChapter(meta.id, c1);
  const before = storage.blobCount();
  // putBlob succeeds, head put fails
  const origPut = storage.put.bind(storage);
  storage.put = async (k, v, c) => {
    if (k === keys.head(meta.id, c1)) throw new StorageError("quota", "full");
    return origPut(k, v, c);
  };
  await assert.rejects(repo.saveChapter(meta.id, c1, plainTextToDoc("big"), { headEtag: h.head.etag }), (e: unknown) => (e as StorageError).code === "quota");
  assert.equal(storage.blobCount(), before);
});

test("autosaves coalesce; snapshots are kept; restore creates a new revision", async () => {
  const { repo, meta } = await setup();
  const [c1] = meta.chapterOrder;
  let etag = (await repo.loadChapter(meta.id, c1)).head.etag;
  for (let i = 0; i < 5; i++) etag = (await repo.saveChapter(meta.id, c1, plainTextToDoc(`draft ${i}`), { headEtag: etag })).headEtag;
  let head = (await repo.loadChapter(meta.id, c1)).head.value;
  assert.equal(head.history.filter((h) => h.kind === "autosave").length, 1, "one burst = one autosave entry");
  const snap = await repo.saveChapter(meta.id, c1, plainTextToDoc("keep me"), { headEtag: etag, kind: "snapshot", label: "before rewrite" });
  etag = (await repo.saveChapter(meta.id, c1, plainTextToDoc("rewritten"), { headEtag: snap.headEtag })).headEtag;
  const restored = await repo.restoreRevision(meta.id, c1, snap.revision.id, etag);
  assert.equal(docToPlainText(restored.revision.doc), "keep me");
  head = restored.head;
  assert.equal(head.history[0].kind, "restore");
  assert.ok(head.history.some((h) => h.kind === "autosave" && h.createdAt), "the rewritten text is still in history");
  assert.ok(head.history.some((h) => h.id === snap.revision.id));
  assert.ok(MAX_AUTOSAVES >= 10);
});

test("revisions from another work are refused", async () => {
  const { repo, meta } = await setup();
  const other = await setup(repo.storage as MemoryStorage);
  const h = await repo.loadChapter(other.meta.id, other.meta.chapterOrder[0]);
  const saved = await repo.saveChapter(other.meta.id, other.meta.chapterOrder[0], plainTextToDoc("secret"), { headEtag: h.head.etag });
  await assert.rejects(repo.restoreRevision(meta.id, meta.chapterOrder[0], saved.revision.id, (await repo.loadChapter(meta.id, meta.chapterOrder[0])).head.etag));
});

test("samples live in their own namespace", async () => {
  const storage = new MemoryStorage();
  const repo = new StudioRepository(storage);
  await repo.createProject(createProjectMeta({ title: "S", language: "ja", sample: true }));
  await repo.createProject(createProjectMeta({ title: "R", language: "ja" }));
  assert.equal((await storage.list("s/")).filter((k) => k.endsWith("/meta")).length, 1);
  assert.equal((await repo.listProjects(false)).length, 1);
  assert.equal((await repo.listProjects(true)).length, 2);
});

test("IndexedDB adapter: CAS inside one transaction, conflict on stale etag", async () => {
  const storage = new IndexedDbStorage(indexedDB, `test-${Math.random()}`);
  const e1 = await storage.put("k", { a: 1 }, { ifMatch: null });
  await assert.rejects(storage.put("k", { a: 2 }, { ifMatch: null }), (e: unknown) => (e as StorageError).code === "conflict");
  const e2 = await storage.put("k", { a: 2 }, { ifMatch: e1 });
  await assert.rejects(storage.put("k", { a: 3 }, { ifMatch: e1 }), (e: unknown) => (e as StorageError).code === "conflict");
  assert.deepEqual((await storage.get("k"))!.value, { a: 2 });
  assert.equal((await storage.get("k"))!.etag, e2);
  await storage.putBlob("b", { x: "本文" });
  assert.deepEqual(await storage.getBlob("b"), { x: "本文" });
  assert.deepEqual(await storage.list("k"), ["k"]);
});

test("reviewer repro: an ambiguous head-write error (committed, then timed out) never deletes the current body", async () => {
  const { repo, meta, storage } = await setup();
  const [c1] = meta.chapterOrder;
  const h = await repo.loadChapter(meta.id, c1);
  const origPut = storage.put.bind(storage);
  storage.put = async (k, v, c) => {
    const etag = await origPut(k, v, c);
    if (k === keys.head(meta.id, c1)) throw new StorageError("network", "timed out after commit");
    return etag;
  };
  const r = await repo.saveChapter(meta.id, c1, plainTextToDoc("survives"), { headEtag: h.head.etag });
  storage.put = origPut;
  const again = await repo.loadChapter(meta.id, c1);
  assert.equal(docToPlainText(again.revision!.doc), "survives");
  assert.equal(r.head.headRevisionId, again.head.value.headRevisionId);
});

test("reviewer repro: chapters removed from the order survive export → import", async () => {
  const { exportProjectFile, importProjectJson } = await import("../domain/transfer");
  const { removeChapterFromOrder } = await import("../domain/project");
  const { repo, meta } = await setup();
  const [, c2] = meta.chapterOrder;
  const h = await repo.loadChapter(meta.id, c2);
  await repo.saveChapter(meta.id, c2, plainTextToDoc("removed but kept"), { headEtag: h.head.etag });
  const m2 = removeChapterFromOrder((await repo.loadMeta(meta.id))!.value, c2);
  const bodies = await repo.loadAllBodies(m2);
  const back = importProjectJson(exportProjectFile(m2, (await repo.loadBible(meta.id)).value, bodies));
  assert.equal(back.meta.chapterOrder.length, 1);
  assert.equal(Object.keys(back.meta.chapters).length, 2);
  const removedId = Object.keys(back.meta.chapters).find((id) => !back.meta.chapterOrder.includes(id))!;
  assert.equal(docToPlainText(back.bodies[removedId]), "removed but kept");
  void h;
});
