import { emptyBible, now } from "../domain/project";
import { docStats, emptyDoc, newId, sanitizeDoc } from "../domain/text";
import type {
  AiState,
  ChapterHead,
  Id,
  ManuscriptDoc,
  ProjectMeta,
  Revision,
  RevisionKind,
  RevisionSummary,
  StoryBibleDoc,
} from "../domain/types";
import { StorageError, type StorageAdapter, type Stored } from "./adapter";

/** Autosaves within this window replace the previous autosave in history (one entry per writing burst). */
export const AUTOSAVE_COALESCE_MS = 10 * 60 * 1000;
/** Autosave entries kept per chapter. Snapshots, AI-accept, restore and import revisions are always kept. */
export const MAX_AUTOSAVES = 40;

const root = (projectId: Id) => (projectId.startsWith("sample_") ? `s/${projectId}` : `p/${projectId}`);
export const keys = {
  meta: (p: Id) => `${root(p)}/meta`,
  bible: (p: Id) => `${root(p)}/bible`,
  head: (p: Id, c: Id) => `${root(p)}/ch/${c}`,
  rev: (p: Id, r: Id) => `${root(p)}/rev/${r}`,
  ai: (p: Id) => `${root(p)}/ai`,
};

/** Result of a permanent delete. `leftover` counts stored pieces that could not be removed (invisible to the
 * author; running the same delete again retries them). */
export interface DeleteResult {
  leftover: number;
}

export interface LoadedChapter {
  head: Stored<ChapterHead>;
  revision: Revision | null;
}

export interface SaveResult {
  revision: Revision;
  headEtag: string;
  head: ChapterHead;
}

function summary(r: Revision): RevisionSummary {
  return { id: r.id, parentId: r.parentId, kind: r.kind, label: r.label, createdAt: r.createdAt, stats: r.stats };
}

function validateMeta(v: unknown): ProjectMeta {
  const m = v as ProjectMeta;
  if (!m || typeof m.id !== "string" || !Array.isArray(m.chapterOrder) || typeof m.chapters !== "object")
    throw new StorageError("invalid", "project metadata is malformed");
  if (m.schemaVersion !== 1) throw new StorageError("invalid", `unsupported project schema ${String(m.schemaVersion)}`);
  return m;
}

export class StudioRepository {
  constructor(readonly storage: StorageAdapter) {}

  // ------------------------------------------------------------ projects

  async listProjects(includeSamples = true): Promise<Stored<ProjectMeta>[]> {
    const prefixes = includeSamples ? ["p/", "s/"] : ["p/"];
    const keysFound = (await Promise.all(prefixes.map((p) => this.storage.list(p)))).flat().filter((k) => k.endsWith("/meta"));
    const out: Stored<ProjectMeta>[] = [];
    for (const k of keysFound) {
      const v = await this.storage.get<ProjectMeta>(k);
      if (!v) continue;
      try {
        out.push({ value: validateMeta(v.value), etag: v.etag });
      } catch {
        // A malformed record is skipped from the shelf, never deleted.
      }
    }
    return out.sort((a, b) => b.value.updatedAt.localeCompare(a.value.updatedAt));
  }

  async createProject(
    meta: ProjectMeta,
    opts: { bible?: StoryBibleDoc; bodies?: Record<Id, ManuscriptDoc>; kind?: RevisionKind } = {}
  ): Promise<Stored<ProjectMeta>> {
    // Bodies and bible first; the project only appears on the shelf once its meta is written last.
    for (const chapterId of Object.keys(meta.chapters)) {
      const body = opts.bodies?.[chapterId];
      await this.initChapter(meta, chapterId, body, opts.kind ?? "import");
    }
    await this.storage.put(keys.bible(meta.id), opts.bible ?? emptyBible(meta.id), { ifMatch: null });
    await this.storage.put<AiState>(keys.ai(meta.id), { projectId: meta.id, proposals: [], reviews: [] }, { ifMatch: null });
    const etag = await this.storage.put(keys.meta(meta.id), meta, { ifMatch: null });
    return { value: meta, etag };
  }

  async initChapter(meta: ProjectMeta, chapterId: Id, body: ManuscriptDoc | undefined, kind: RevisionKind = "import") {
    let headRevisionId: Id | null = null;
    const history: RevisionSummary[] = [];
    if (body) {
      const rev = this.makeRevision(meta.id, chapterId, null, kind, sanitizeDoc(body));
      await this.storage.putBlob(keys.rev(meta.id, rev.id), rev);
      headRevisionId = rev.id;
      history.push(summary(rev));
      meta.chapters[chapterId] = { ...meta.chapters[chapterId], stats: rev.stats };
    }
    await this.storage.put<ChapterHead>(
      keys.head(meta.id, chapterId),
      { projectId: meta.id, chapterId, headRevisionId, history },
      { ifMatch: null }
    );
  }

  async loadMeta(projectId: Id): Promise<Stored<ProjectMeta> | null> {
    const v = await this.storage.get<ProjectMeta>(keys.meta(projectId));
    return v ? { value: validateMeta(v.value), etag: v.etag } : null;
  }

  /** Conditional write. Throws StorageError("conflict") when another writer saved first. */
  async saveMeta(meta: ProjectMeta, etag: string): Promise<string> {
    return this.storage.put(keys.meta(meta.id), meta, { ifMatch: etag });
  }

  async loadBible(projectId: Id): Promise<Stored<StoryBibleDoc>> {
    return (await this.storage.get<StoryBibleDoc>(keys.bible(projectId))) ?? { value: emptyBible(projectId), etag: "" };
  }

  async saveBible(bible: StoryBibleDoc, etag: string): Promise<string> {
    return this.storage.put(keys.bible(bible.projectId), bible, etag ? { ifMatch: etag } : { ifMatch: null });
  }

  async loadAi(projectId: Id): Promise<Stored<AiState>> {
    return (
      (await this.storage.get<AiState>(keys.ai(projectId))) ?? {
        value: { projectId, proposals: [], reviews: [] },
        etag: "",
      }
    );
  }

  async saveAi(state: AiState, etag: string): Promise<string> {
    return this.storage.put(keys.ai(state.projectId), state, etag ? { ifMatch: etag } : { ifMatch: null });
  }

  /** Read-modify-write with one retry on conflict (AI state is append-mostly and merges cleanly). */
  async updateAi(projectId: Id, fn: (s: AiState) => AiState): Promise<Stored<AiState>> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await this.loadAi(projectId);
      const next = fn(structuredClone(cur.value));
      try {
        const etag = await this.saveAi(next, cur.etag);
        return { value: next, etag };
      } catch (e) {
        if (!(e instanceof StorageError && e.code === "conflict") || attempt === 2) throw e;
      }
    }
    throw new StorageError("conflict", "AI state kept changing");
  }

  // ------------------------------------------------------------ chapters & revisions

  async loadChapter(projectId: Id, chapterId: Id): Promise<LoadedChapter> {
    let head = await this.storage.get<ChapterHead>(keys.head(projectId, chapterId));
    if (!head) {
      const etag = await this.storage.put<ChapterHead>(
        keys.head(projectId, chapterId),
        { projectId, chapterId, headRevisionId: null, history: [] },
        { ifMatch: null }
      );
      head = { value: { projectId, chapterId, headRevisionId: null, history: [] }, etag };
    }
    const revision = head.value.headRevisionId ? await this.loadRevision(projectId, head.value.headRevisionId) : null;
    if (head.value.headRevisionId && !revision)
      throw new StorageError("invalid", "the chapter's current revision is missing");
    return { head, revision };
  }

  async loadRevision(projectId: Id, revisionId: Id): Promise<Revision | null> {
    const r = await this.storage.getBlob<Revision>(keys.rev(projectId, revisionId));
    if (!r) return null;
    if (r.projectId !== projectId) throw new StorageError("invalid", "revision belongs to another work");
    return { ...r, doc: sanitizeDoc(r.doc) };
  }

  private makeRevision(projectId: Id, chapterId: Id, parentId: Id | null, kind: RevisionKind, doc: ManuscriptDoc, label?: string): Revision {
    return { id: newId("r"), projectId, chapterId, parentId, kind, label, createdAt: now(), doc, stats: docStats(doc) };
  }

  /**
   * Save a chapter body: (1) write an immutable revision object, (2) conditionally move the chapter head
   * to it. If (2) fails nothing the author had is lost: the previous head still points at its revision.
   */
  async saveChapter(
    projectId: Id,
    chapterId: Id,
    doc: ManuscriptDoc,
    opts: { headEtag: string; kind?: RevisionKind; label?: string; expectedHeadRevisionId?: Id | null }
  ): Promise<SaveResult> {
    const kind = opts.kind ?? "autosave";
    const headStored = await this.storage.get<ChapterHead>(keys.head(projectId, chapterId));
    if (!headStored) throw new StorageError("invalid", "chapter head missing");
    if (headStored.etag !== opts.headEtag) throw new StorageError("conflict", "chapter changed elsewhere");
    const head = headStored.value;
    const rev = this.makeRevision(projectId, chapterId, head.headRevisionId, kind, sanitizeDoc(doc), opts.label);
    await this.storage.putBlob(keys.rev(projectId, rev.id), rev);

    let history = [summary(rev), ...head.history];
    let dropped: RevisionSummary[] = [];
    const prev = head.history[0];
    if (
      kind === "autosave" &&
      prev?.kind === "autosave" &&
      prev.id === head.headRevisionId &&
      Date.parse(rev.createdAt) - Date.parse(prev.createdAt) < AUTOSAVE_COALESCE_MS
    ) {
      // Same writing burst: keep the history short by replacing the previous autosave entry.
      history = [summary(rev), ...head.history.slice(1)];
      dropped = [prev];
      rev.parentId = prev.parentId;
    }
    const autosaves = history.filter((h) => h.kind === "autosave");
    if (autosaves.length > MAX_AUTOSAVES) {
      const extra = new Set(autosaves.slice(MAX_AUTOSAVES).map((h) => h.id));
      dropped.push(...history.filter((h) => extra.has(h.id)));
      history = history.filter((h) => !extra.has(h.id));
    }
    const nextHead: ChapterHead = { ...head, headRevisionId: rev.id, history };
    let headEtag: string;
    try {
      headEtag = await this.storage.put(keys.head(projectId, chapterId), nextHead, { ifMatch: opts.headEtag });
    } catch (e) {
      if (e instanceof StorageError && e.code === "conflict") {
        await this.storage.deleteBlob(keys.rev(projectId, rev.id)).catch(() => undefined);
        throw e;
      }
      // Ambiguous failure (timeout, network): the head may have been written. Re-read before cleaning up,
      // so the body the head points at is never deleted.
      const now = await this.storage.get<ChapterHead>(keys.head(projectId, chapterId)).catch(() => null);
      if (now?.value.headRevisionId === rev.id) {
        headEtag = now.etag;
        for (const d of dropped) await this.storage.deleteBlob(keys.rev(projectId, d.id)).catch(() => undefined);
        return { revision: rev, headEtag, head: now.value };
      }
      if (now) await this.storage.deleteBlob(keys.rev(projectId, rev.id)).catch(() => undefined);
      throw e;
    }
    for (const d of dropped) await this.storage.deleteBlob(keys.rev(projectId, d.id)).catch(() => undefined);
    return { revision: rev, headEtag, head: nextHead };
  }

  /**
   * Keep a body in history without making it current (used when the author opens the other side of a
   * conflict: their own unsaved text stays restorable).
   */
  async addToHistory(projectId: Id, chapterId: Id, doc: ManuscriptDoc, label: string): Promise<Stored<ChapterHead>> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const head = await this.storage.get<ChapterHead>(keys.head(projectId, chapterId));
      if (!head) throw new StorageError("invalid", "chapter head missing");
      const rev = this.makeRevision(projectId, chapterId, head.value.headRevisionId, "snapshot", sanitizeDoc(doc), label);
      await this.storage.putBlob(keys.rev(projectId, rev.id), rev);
      const history = [...head.value.history];
      history.splice(history.length ? 1 : 0, 0, summary(rev));
      const next: ChapterHead = { ...head.value, history };
      try {
        const etag = await this.storage.put(keys.head(projectId, chapterId), next, { ifMatch: head.etag });
        return { value: next, etag };
      } catch (e) {
        await this.storage.deleteBlob(keys.rev(projectId, rev.id)).catch(() => undefined);
        if (!(e instanceof StorageError && e.code === "conflict") || attempt === 2) throw e;
      }
    }
    throw new StorageError("conflict", "chapter kept changing");
  }

  /** Read-modify-write of project metadata; `fn` is re-applied to the newest version on conflict. */
  async mutateMeta(projectId: Id, fn: (m: ProjectMeta) => ProjectMeta): Promise<Stored<ProjectMeta>> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = await this.loadMeta(projectId);
      if (!cur) throw new StorageError("invalid", "work not found");
      const next = fn(structuredClone(cur.value));
      if (next === cur.value) return cur;
      try {
        const etag = await this.saveMeta(next, cur.etag);
        return { value: next, etag };
      } catch (e) {
        if (!(e instanceof StorageError && e.code === "conflict") || attempt === 3) throw e;
      }
    }
    throw new StorageError("conflict", "work kept changing");
  }

  async mutateBible(projectId: Id, fn: (b: StoryBibleDoc) => StoryBibleDoc): Promise<Stored<StoryBibleDoc>> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = await this.loadBible(projectId);
      const next = fn(structuredClone(cur.value));
      try {
        const etag = await this.saveBible(next, cur.etag);
        return { value: next, etag };
      } catch (e) {
        if (!(e instanceof StorageError && e.code === "conflict") || attempt === 3) throw e;
      }
    }
    throw new StorageError("conflict", "bible kept changing");
  }

  /** Restoring is a new revision whose body is the old one; nothing after it is lost. */
  async restoreRevision(projectId: Id, chapterId: Id, revisionId: Id, headEtag: string): Promise<SaveResult> {
    const old = await this.loadRevision(projectId, revisionId);
    if (!old || old.chapterId !== chapterId) throw new StorageError("invalid", "revision not found for this chapter");
    return this.saveChapter(projectId, chapterId, old.doc, {
      headEtag,
      kind: "restore",
      label: old.createdAt,
    });
  }

  /** Every chapter body at its head (including chapters removed from the order) — for export and backups. */
  async loadAllBodies(meta: ProjectMeta): Promise<Record<Id, ManuscriptDoc>> {
    const out: Record<Id, ManuscriptDoc> = {};
    for (const id of [...meta.chapterOrder, ...Object.keys(meta.chapters).filter((c) => !meta.chapterOrder.includes(c))]) {
      const { revision } = await this.loadChapter(meta.id, id);
      out[id] = revision?.doc ?? emptyDoc();
    }
    return out;
  }
  // ------------------------------------------------------------ permanent delete (cannot be undone)

  /** Revision ids a chapter head points at (current + history). */
  private async revisionIdsOf(headKey: string): Promise<Id[]> {
    const head = await this.storage.get<ChapterHead>(headKey);
    if (!head) return [];
    const ids = new Set(head.value.history.map((h) => h.id));
    if (head.value.headRevisionId) ids.add(head.value.headRevisionId);
    return [...ids];
  }

  /**
   * Permanently deletes one chapter that was already removed from the chapter order: its text, its whole
   * history, and the AI suggestions, reviews and story-bible thread marks that point at it. The chapter
   * disappears from the work first, so a failure later only leaves invisible pieces behind.
   */
  async deleteChapter(projectId: Id, chapterId: Id): Promise<DeleteResult> {
    const meta = await this.loadMeta(projectId);
    if (!meta) throw new StorageError("invalid", "work not found");
    if (meta.value.chapterOrder.includes(chapterId))
      throw new StorageError("invalid", "remove the chapter from the order before deleting it");
    const headKey = keys.head(projectId, chapterId);
    const revIds = await this.revisionIdsOf(headKey);
    await this.mutateMeta(projectId, (m) => {
      if (!m.chapters[chapterId]) return m;
      const chapters = { ...m.chapters };
      delete chapters[chapterId];
      return { ...m, chapters, updatedAt: now() };
    });
    let leftover = 0;
    const attempt = async (f: () => Promise<unknown>) => {
      try {
        await f();
      } catch {
        leftover++;
      }
    };
    await attempt(() =>
      this.mutateBible(projectId, (b) => ({
        ...b,
        threads: b.threads.filter((t) => t.chapterId !== chapterId),
        needsCheck: b.needsCheck.filter((c) => c !== chapterId),
      }))
    );
    await attempt(() =>
      this.updateAi(projectId, (a) => ({
        ...a,
        proposals: a.proposals.filter((x) => x.target.chapterId !== chapterId),
        reviews: a.reviews.filter((r) => r.chapterId !== chapterId),
      }))
    );
    for (const r of revIds) await attempt(() => this.storage.deleteBlob(keys.rev(projectId, r)));
    await attempt(() => this.storage.delete(headKey));
    return { leftover };
  }

  /**
   * Permanently deletes a whole work: every chapter and its history, the story bible, AI suggestions and
   * reviews, background-job records. Works from what is stored (not only the metadata), so it can be run
   * again to finish a delete that was interrupted.
   */
  async deleteProject(projectId: Id): Promise<DeleteResult> {
    const prefix = `${root(projectId)}/`;
    const docKeys = await this.storage.list(prefix);
    const revIds = new Set<Id>();
    for (const k of docKeys.filter((k) => k.startsWith(`${prefix}ch/`))) for (const r of await this.revisionIdsOf(k)) revIds.add(r);
    // The work leaves the shelf first; if this fails nothing has been removed.
    await this.storage.delete(keys.meta(projectId));
    let leftover = 0;
    for (const r of revIds) {
      try {
        await this.storage.deleteBlob(keys.rev(projectId, r));
      } catch {
        leftover++;
      }
    }
    for (const k of docKeys.filter((k) => k !== keys.meta(projectId))) {
      try {
        await this.storage.delete(k);
      } catch {
        leftover++;
      }
    }
    return { leftover };
  }
}
