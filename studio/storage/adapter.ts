/**
 * Storage port. Every implementation must give real acknowledgements: a resolved `put` means the value is
 * durably stored by that backend; nothing is reported as saved before that.
 */

export type StorageErrorCode =
  | "conflict" // the etag no longer matches: someone else (another tab, the AI job) saved first
  | "quota" // backend is full
  | "network" // could not reach the backend; nothing was written
  | "auth" // signed out / no permission
  | "invalid" // the stored value failed validation
  | "unavailable" // backend not usable in this environment
  | "unknown";

export class StorageError extends Error {
  constructor(
    public readonly code: StorageErrorCode,
    message: string,
    public readonly retryable = code === "network" || code === "unknown"
  ) {
    super(message);
    this.name = "StorageError";
  }
}

export interface Stored<T> {
  value: T;
  etag: string;
}

/** `ifMatch: null` means "must not exist yet". Omit for an unconditional write (only for immutable blobs). */
export interface PutCondition {
  ifMatch?: string | null;
}

export interface StorageAdapter {
  readonly kind: "indexeddb" | "memory" | "anna-aps";
  /** Human label for the save indicator, e.g. "this browser" / "Anna". */
  readonly location: string;
  get<T>(key: string): Promise<Stored<T> | null>;
  put<T>(key: string, value: T, cond: PutCondition): Promise<string>;
  list(prefix: string): Promise<string[]>;
  /** Permanently removes a small document. Removing a key that does not exist is not an error. */
  delete(key: string): Promise<void>;
  /** Immutable bodies (revisions, exports). Written once under a fresh key. */
  putBlob<T>(key: string, value: T): Promise<void>;
  getBlob<T>(key: string): Promise<T | null>;
  deleteBlob(key: string): Promise<void>;
}

export function isStorageError(e: unknown): e is StorageError {
  return e instanceof StorageError || (typeof e === "object" && e !== null && (e as { name?: string }).name === "StorageError");
}

export function toStorageError(e: unknown): StorageError {
  if (isStorageError(e)) return e;
  const name = (e as { name?: string })?.name ?? "";
  const msg = e instanceof Error ? e.message : String(e);
  if (name === "QuotaExceededError" || /quota|storage full|no space/i.test(msg)) return new StorageError("quota", msg);
  if (/network|fetch|offline|timed? ?out/i.test(msg)) return new StorageError("network", msg);
  return new StorageError("unknown", msg);
}

// ---------------------------------------------------------------- in-memory (tests, sample preview)

export class MemoryStorage implements StorageAdapter {
  readonly kind = "memory" as const;
  readonly location = "memory";
  private docs = new Map<string, Stored<unknown>>();
  private blobs = new Map<string, unknown>();
  private seq = 0;
  /** Test hook: the next N writes fail with this error. */
  failNext: { code: StorageErrorCode; count: number } | null = null;

  private maybeFail() {
    if (this.failNext && this.failNext.count > 0) {
      this.failNext.count--;
      const code = this.failNext.code;
      if (this.failNext.count === 0) this.failNext = null;
      throw new StorageError(code, `injected ${code}`);
    }
  }

  async get<T>(key: string): Promise<Stored<T> | null> {
    const v = this.docs.get(key);
    return v ? (structuredClone(v) as Stored<T>) : null;
  }

  async put<T>(key: string, value: T, cond: PutCondition): Promise<string> {
    this.maybeFail();
    const current = this.docs.get(key);
    if (cond.ifMatch === null && current) throw new StorageError("conflict", `${key} already exists`);
    if (typeof cond.ifMatch === "string" && current?.etag !== cond.ifMatch)
      throw new StorageError("conflict", `${key} changed since it was read`);
    const etag = `m${++this.seq}`;
    this.docs.set(key, { value: structuredClone(value), etag });
    return etag;
  }

  async delete(key: string): Promise<void> {
    this.maybeFail();
    this.docs.delete(key);
  }

  docCount(prefix = ""): number {
    return [...this.docs.keys()].filter((k) => k.startsWith(prefix)).length;
  }

  async list(prefix: string): Promise<string[]> {
    return [...this.docs.keys()].filter((k) => k.startsWith(prefix)).sort();
  }

  async putBlob<T>(key: string, value: T): Promise<void> {
    this.maybeFail();
    this.blobs.set(key, structuredClone(value));
  }

  async getBlob<T>(key: string): Promise<T | null> {
    return this.blobs.has(key) ? (structuredClone(this.blobs.get(key)) as T) : null;
  }

  async deleteBlob(key: string): Promise<void> {
    this.blobs.delete(key);
  }

  blobCount(prefix = ""): number {
    return [...this.blobs.keys()].filter((k) => k.startsWith(prefix)).length;
  }
}
