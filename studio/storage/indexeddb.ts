import { StorageError, toStorageError, type PutCondition, type StorageAdapter, type Stored } from "./adapter";

const DB_NAME = "novelpilot-studio";
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException("aborted", "AbortError"));
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Browser storage for the web build. Writes resolve only after the IndexedDB transaction commits.
 * Conditional writes compare the etag inside the same readwrite transaction, so two tabs cannot both win.
 */
export class IndexedDbStorage implements StorageAdapter {
  readonly kind = "indexeddb" as const;
  readonly location = "browser";
  private dbp: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory = globalThis.indexedDB, private readonly name = DB_NAME) {}

  static available(): boolean {
    try {
      return typeof globalThis.indexedDB !== "undefined" && globalThis.indexedDB !== null;
    } catch {
      return false;
    }
  }

  private db(): Promise<IDBDatabase> {
    if (!this.factory) return Promise.reject(new StorageError("unavailable", "IndexedDB is not available"));
    if (!this.dbp) {
      this.dbp = new Promise((resolve, reject) => {
        const open = this.factory.open(this.name, DB_VERSION);
        open.onupgradeneeded = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs");
          if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(new StorageError("unavailable", String(open.error?.message ?? "open failed")));
        open.onblocked = () => reject(new StorageError("unavailable", "database upgrade blocked by another tab"));
      });
      this.dbp.catch(() => (this.dbp = null));
    }
    return this.dbp;
  }

  async get<T>(key: string): Promise<Stored<T> | null> {
    try {
      const db = await this.db();
      const v = await req(db.transaction("docs", "readonly").objectStore("docs").get(key));
      return (v as Stored<T>) ?? null;
    } catch (e) {
      throw toStorageError(e);
    }
  }

  async put<T>(key: string, value: T, cond: PutCondition): Promise<string> {
    const db = await this.db();
    const tx = db.transaction("docs", "readwrite");
    const store = tx.objectStore("docs");
    const etag = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    let conflict: StorageError | null = null;
    try {
      const current = (await req(store.get(key))) as Stored<unknown> | undefined;
      if (cond.ifMatch === null && current) conflict = new StorageError("conflict", `${key} already exists`);
      else if (typeof cond.ifMatch === "string" && current?.etag !== cond.ifMatch)
        conflict = new StorageError("conflict", `${key} changed since it was read`);
      if (conflict) {
        tx.abort();
      } else {
        store.put({ value, etag }, key);
      }
      await done(tx);
      return etag;
    } catch (e) {
      if (conflict) throw conflict;
      throw toStorageError(e);
    }
  }

  async list(prefix: string): Promise<string[]> {
    try {
      const db = await this.db();
      const range = IDBKeyRange.bound(prefix, prefix + "￿");
      const keys = await req(db.transaction("docs", "readonly").objectStore("docs").getAllKeys(range));
      return (keys as string[]).sort();
    } catch (e) {
      throw toStorageError(e);
    }
  }

  async delete(key: string): Promise<void> {
    try {
      const db = await this.db();
      const tx = db.transaction("docs", "readwrite");
      tx.objectStore("docs").delete(key);
      await done(tx);
    } catch (e) {
      throw toStorageError(e);
    }
  }

  async putBlob<T>(key: string, value: T): Promise<void> {
    try {
      const db = await this.db();
      const tx = db.transaction("blobs", "readwrite");
      tx.objectStore("blobs").put(value, key);
      await done(tx);
    } catch (e) {
      throw toStorageError(e);
    }
  }

  async getBlob<T>(key: string): Promise<T | null> {
    try {
      const db = await this.db();
      const v = await req(db.transaction("blobs", "readonly").objectStore("blobs").get(key));
      return (v as T) ?? null;
    } catch (e) {
      throw toStorageError(e);
    }
  }

  async deleteBlob(key: string): Promise<void> {
    try {
      const db = await this.db();
      const tx = db.transaction("blobs", "readwrite");
      tx.objectStore("blobs").delete(key);
      await done(tx);
    } catch (e) {
      throw toStorageError(e);
    }
  }
}
