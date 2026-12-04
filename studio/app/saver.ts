import type { ChapterHead, Id, ManuscriptDoc, Revision, RevisionKind } from "../domain/types";
import { StorageError, toStorageError } from "../storage/adapter";
import type { SaveResult, StudioRepository } from "../storage/repository";

export type SaveStatus = "saved" | "pending" | "saving" | "error" | "conflict";

export interface SaverState {
  status: SaveStatus;
  error?: StorageError;
  lastSavedAt?: string;
  headRevisionId: Id | null;
  history: ChapterHead["history"];
  /** Next automatic retry (ms epoch) when the last failure was transient. */
  retryAt?: number;
}

const RETRY_STEPS_MS = [2000, 5000, 15000, 30000];

/**
 * Saves one chapter. Guarantees:
 * - "saved" only after the storage adapter acknowledged the newest text;
 * - edits made while a save is in flight are saved right after it (nothing is dropped);
 * - a stale etag becomes a visible conflict; it is never resolved by overwriting.
 */
export class ChapterSaver {
  private latestDoc: ManuscriptDoc | null = null;
  private latestJson = "";
  private savedJson: string;
  private etag: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private firstDirtyAt = 0;
  private inFlight: Promise<void> | null = null;
  private failures = 0;
  private nextKind: { kind: RevisionKind; label?: string } | null = null;
  private disposed = false;
  state: SaverState;

  constructor(
    private readonly repo: StudioRepository,
    readonly projectId: Id,
    readonly chapterId: Id,
    head: { etag: string; value: ChapterHead },
    initialDoc: ManuscriptDoc,
    private readonly opts: {
      debounceMs?: number;
      maxWaitMs?: number;
      onState?: (s: SaverState) => void;
      onSaved?: (r: SaveResult) => void;
    } = {}
  ) {
    this.etag = head.etag;
    this.savedJson = JSON.stringify(initialDoc);
    this.latestJson = this.savedJson;
    this.latestDoc = initialDoc;
    this.state = { status: "saved", headRevisionId: head.value.headRevisionId, history: head.value.history };
  }

  get dirty(): boolean {
    return this.latestJson !== this.savedJson;
  }

  private set(patch: Partial<SaverState>) {
    this.state = { ...this.state, ...patch };
    if (!this.disposed) this.opts.onState?.(this.state);
  }

  update(doc: ManuscriptDoc) {
    this.latestDoc = doc;
    this.latestJson = JSON.stringify(doc);
    if (!this.dirty) {
      if (this.state.status === "pending") this.set({ status: "saved" });
      return;
    }
    if (this.state.status === "conflict") return; // waits for the author's decision
    if (this.state.status !== "saving" && this.state.status !== "error") this.set({ status: "pending" });
    const now = Date.now();
    if (!this.firstDirtyAt) this.firstDirtyAt = now;
    if (this.timer) clearTimeout(this.timer);
    const debounce = this.opts.debounceMs ?? 1000;
    const maxWait = this.opts.maxWaitMs ?? 5000;
    const wait = Math.max(0, Math.min(debounce, this.firstDirtyAt + maxWait - now));
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  /** Mark the next save with a revision kind (e.g. "ai-accept"). */
  markNext(kind: RevisionKind, label?: string) {
    this.nextKind = { kind, label };
  }

  /** Save now. Resolves when the newest text is stored (true) or a save failed (false). */
  async flush(): Promise<boolean> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.state.status === "conflict") return false;
    if (this.inFlight) {
      await this.inFlight;
      const st = this.state.status as SaveStatus;
      if (this.dirty && st !== "error" && st !== "conflict") return this.flush();
      return !this.dirty;
    }
    if (!this.dirty && !this.nextKind) return true;
    this.inFlight = this.loop();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
    }
    return !this.dirty && this.state.status === "saved";
  }

  private async loop() {
    while ((this.dirty || this.nextKind) && !this.disposed) {
      const json = this.latestJson;
      const doc = this.latestDoc!;
      const kind = this.nextKind;
      this.set({ status: "saving", error: undefined, retryAt: undefined });
      try {
        const r = await this.repo.saveChapter(this.projectId, this.chapterId, doc, {
          headEtag: this.etag,
          kind: kind?.kind ?? "autosave",
          label: kind?.label,
        });
        if (kind === this.nextKind) this.nextKind = null;
        this.etag = r.headEtag;
        this.savedJson = json;
        this.failures = 0;
        this.firstDirtyAt = this.dirty ? Date.now() : 0;
        this.set({ headRevisionId: r.revision.id, history: r.head.history, lastSavedAt: r.revision.createdAt });
        this.opts.onSaved?.(r);
      } catch (e) {
        const err = toStorageError(e);
        if (err.code === "conflict") {
          this.set({ status: "conflict", error: err });
          return;
        }
        this.failures++;
        const retryable = err.code === "network" || err.code === "unknown";
        const delay = RETRY_STEPS_MS[Math.min(this.failures - 1, RETRY_STEPS_MS.length - 1)];
        this.set({ status: "error", error: err, retryAt: retryable ? Date.now() + delay : undefined });
        if (retryable) {
          if (this.retryTimer) clearTimeout(this.retryTimer);
          this.retryTimer = setTimeout(() => void this.flush(), delay);
        }
        return;
      }
    }
    this.set({ status: "saved" });
  }

  /** Save the current text as an explicit, named version (also when nothing changed). */
  async snapshot(kind: RevisionKind, label?: string): Promise<boolean> {
    this.nextKind = { kind, label };
    return this.flush();
  }

  /**
   * Conflict resolution. "mine": my text becomes the newest version; theirs stays in history.
   * "theirs": their version becomes current in the editor; my text is kept in history.
   * Returns the revision to show when it changed.
   */
  async resolveConflict(choice: "mine" | "theirs"): Promise<Revision | null> {
    const loaded = await this.repo.loadChapter(this.projectId, this.chapterId);
    if (choice === "mine") {
      this.etag = loaded.head.etag;
      this.set({ status: "pending", error: undefined });
      this.nextKind = { kind: "snapshot", label: "conflict: kept this version" };
      await this.flush();
      return null;
    }
    const mine = this.latestDoc;
    let head = loaded.head;
    if (mine && this.dirty) head = await this.repo.addToHistory(this.projectId, this.chapterId, mine, "conflict: my unsaved version");
    this.etag = head.etag;
    const theirs = loaded.revision;
    this.savedJson = JSON.stringify(theirs?.doc ?? null);
    this.latestJson = this.savedJson;
    this.latestDoc = theirs?.doc ?? null;
    this.set({ status: "saved", error: undefined, headRevisionId: head.value.headRevisionId, history: head.value.history });
    return theirs;
  }

  /** Another tab saved this chapter: adopt it when we have nothing unsaved. */
  canAdoptExternal(): boolean {
    return !this.dirty && !this.inFlight && this.state.status === "saved";
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  currentDoc(): ManuscriptDoc | null {
    return this.latestDoc;
  }
}
