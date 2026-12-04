import { LlmError, type LlmAdapter, type LlmRequest, type LlmResult } from "../ai/llm";
import { StorageError, type PutCondition, type StorageAdapter, type Stored } from "../storage/adapter";
import { textHash } from "../domain/text";
import { annaErrorCode, type AnnaLlmStreamFrame, type AnnaRuntime } from "./runtime";

/**
 * Anna Host LLM. Requests are billed to the signed-in Anna user's quota by the host; this adapter has no
 * other destination. Uses `llm.stream` (65,536-token ceiling) and accumulates tokens because the final
 * frame omits text above ~48 KB.
 */
export class AnnaLlmAdapter implements LlmAdapter {
  readonly id = "anna";
  readonly label = "Anna (your Anna AI allowance)";
  constructor(private readonly anna: AnnaRuntime) {}

  async complete(req: LlmRequest): Promise<LlmResult> {
    if (req.signal?.aborted) throw new LlmError("cancelled", "cancelled");
    let text = "";
    let model: string | undefined;
    let stopReason: LlmResult["stopReason"] = "other";
    let usage: LlmResult["usage"];
    let completed = false;
    try {
      const stream = this.anna.llm.stream({
        systemPrompt: req.system,
        messages: [{ role: "user", content: req.prompt }],
        maxTokens: req.maxOutputTokens,
        temperature: req.temperature,
      });
      // The Host API has no documented cancel for llm.stream: stop reading (even if no frame arrives) and
      // discard the result.
      const it = stream[Symbol.asyncIterator]();
      const aborted = new Promise<never>((_, reject) => {
        if (req.signal?.aborted) reject(new LlmError("cancelled", "cancelled"));
        req.signal?.addEventListener("abort", () => reject(new LlmError("cancelled", "cancelled")), { once: true });
      });
      aborted.catch(() => undefined);
      for (;;) {
        let step: IteratorResult<AnnaLlmStreamFrame>;
        try {
          step = await Promise.race([it.next(), aborted]);
        } catch (e) {
          void it.return?.();
          throw e;
        }
        if (step.done) break;
        const frame = step.value;
        if (frame.event === "model_token" && frame.text) {
          text += frame.text;
          req.onToken?.(text);
        } else if (frame.event === "error") {
          const code = annaErrorCode({ code: frame.code ?? frame.message, message: frame.message });
          throw new LlmError(code === "unknown" ? "unavailable" : code, frame.message ?? "Anna stream error");
        } else if (frame.event === "complete") {
          completed = true;
          if (!text && frame.content?.text) text = frame.content.text;
          model = frame.model;
          stopReason =
            frame.stopReason === "maxTokens" ? "max-tokens" : frame.stopReason === "contentFilter" ? "filtered" : frame.stopReason === "endTurn" ? "end" : "other";
          usage = { ...frame.usage, quotaConsumed: frame._meta?.quotaConsumed };
        }
      }
    } catch (e) {
      if (e instanceof LlmError) throw e;
      const code = annaErrorCode(e);
      throw new LlmError(code, (e as Error)?.message ?? "Anna request failed");
    }
    if (!completed && !text) throw new LlmError("unavailable", "Anna returned no answer");
    if (!completed) throw new LlmError("network", "Anna's answer ended before it was complete");
    return { text, model, stopReason, usage };
  }
}

function storageCode(e: unknown): StorageError {
  const code = String((e as { code?: string })?.code ?? "").toLowerCase();
  const msg = (e as Error)?.message ?? String(e);
  if (code.includes("precondition")) return new StorageError("conflict", msg);
  if (code.includes("quota") || code.includes("too_large")) return new StorageError("quota", msg);
  if (code.includes("token") || code.includes("permission") || code.includes("not_granted")) return new StorageError("auth", msg);
  if (code.includes("not_implemented")) return new StorageError("unavailable", msg);
  if (code.includes("rate") || code.includes("upstream") || /network|fetch/i.test(msg)) return new StorageError("network", msg);
  return new StorageError("unknown", msg);
}

const KV_BLOB_LIMIT = 60_000;

/**
 * Anna APS (scope "app": the App's own bucket, shared with the bundled Executa). Small documents use KV with
 * `if_match`; revision bodies use `anna.files` objects. Under `anna-app dev` without `--storage aps`, files.*
 * is not implemented, so bodies go to KV and anything above the KV size limit fails loudly (no silent loss).
 */
export class AnnaStorage implements StorageAdapter {
  readonly kind = "anna-aps" as const;
  readonly location = "Anna";
  private blobMode: "files" | "kv" | null = null;
  /**
   * APS returns real etags and enforces `if_match`. The legacy `anna-app dev` backend (runtime_state) has no
   * etags: there we derive one from the content and compare before writing. That emulation is not atomic and
   * exists only so the development harness behaves the same; production always uses APS etags.
   */
  private nativeEtags: boolean | null = null;

  constructor(private readonly anna: AnnaRuntime) {}

  private async raw(key: string): Promise<{ exists: boolean; value: unknown; etag: string | null }> {
    const r = await this.anna.storage.get({ key, scope: "app" });
    const exists = typeof r.exists === "boolean" ? r.exists : r.value !== null && r.value !== undefined;
    if (!exists) return { exists: false, value: null, etag: null };
    return { exists: true, value: r.value, etag: r.etag ?? `local:${textHash(JSON.stringify(r.value))}` };
  }

  async get<T>(key: string): Promise<Stored<T> | null> {
    try {
      const r = await this.raw(key);
      return r.exists ? { value: r.value as T, etag: r.etag! } : null;
    } catch (e) {
      throw storageCode(e);
    }
  }

  async put<T>(key: string, value: T, cond: PutCondition): Promise<string> {
    try {
      if (cond.ifMatch === null || (typeof cond.ifMatch === "string" && this.nativeEtags !== true)) {
        const existing = await this.raw(key);
        if (cond.ifMatch === null && existing.exists) throw new StorageError("conflict", `${key} already exists`);
        if (typeof cond.ifMatch === "string" && this.nativeEtags === false && existing.etag !== cond.ifMatch)
          throw new StorageError("conflict", `${key} changed since it was read`);
      }
      const useIfMatch = typeof cond.ifMatch === "string" && cond.ifMatch && !cond.ifMatch.startsWith("local:");
      const r = await this.anna.storage.set({ key, value, scope: "app", ...(useIfMatch ? { if_match: cond.ifMatch as string } : {}) });
      if (r.etag) {
        this.nativeEtags = true;
        return r.etag;
      }
      if (r.ok !== true && !("generation" in (r as object))) throw new StorageError("unknown", "storage did not acknowledge the write");
      this.nativeEtags = false;
      return `local:${textHash(JSON.stringify(value))}`;
    } catch (e) {
      if (e instanceof StorageError) throw e;
      throw storageCode(e);
    }
  }

  async list(prefix: string): Promise<string[]> {
    const out: string[] = [];
    let cursor: string | undefined;
    try {
      do {
        const r = await this.anna.storage.list({ prefix, cursor, limit: 100, scope: "app" });
        out.push(...r.items.map((i) => i.key));
        cursor = r.next_cursor ?? undefined;
      } while (cursor);
    } catch (e) {
      throw storageCode(e);
    }
    return out.sort();
  }

  async delete(key: string): Promise<void> {
    try {
      await this.anna.storage.delete({ key, scope: "app" });
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? "").toLowerCase();
      if (code.includes("not_found")) return;
      throw storageCode(e);
    }
  }

  private async mode(): Promise<"files" | "kv"> {
    if (this.blobMode) return this.blobMode;
    if (!this.anna.files) return (this.blobMode = "kv");
    try {
      await this.anna.files.download_url({ path: "probe/none" });
      this.blobMode = "files";
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? "").toLowerCase();
      this.blobMode = code.includes("not_implemented") ? "kv" : "files";
    }
    return this.blobMode;
  }

  async putBlob<T>(key: string, value: T): Promise<void> {
    const body = JSON.stringify(value);
    if ((await this.mode()) === "kv") {
      if (body.length > KV_BLOB_LIMIT) throw new StorageError("quota", "chapter is too large for development storage");
      await this.put(`blob/${key}`, value, {});
      return;
    }
    try {
      const bytes = new TextEncoder().encode(body);
      const init = await this.anna.files!.upload_init({ path: key, content_type: "application/json", size: bytes.byteLength });
      const res = await fetch(init.put_url, { method: "PUT", headers: init.headers, body: bytes });
      if (!res.ok) throw new StorageError(res.status >= 500 ? "network" : "unknown", `upload failed (${res.status})`);
      await this.anna.files!.upload_finalize({ path: key, size_bytes: bytes.byteLength });
    } catch (e) {
      if (e instanceof StorageError) throw e;
      throw storageCode(e);
    }
  }

  async getBlob<T>(key: string): Promise<T | null> {
    if ((await this.mode()) === "kv") return (await this.get<T>(`blob/${key}`))?.value ?? null;
    try {
      const { get_url } = await this.anna.files!.download_url({ path: key });
      const res = await fetch(get_url);
      if (res.status === 404) return null;
      if (!res.ok) throw new StorageError("network", `download failed (${res.status})`);
      return (await res.json()) as T;
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? "").toLowerCase();
      if (code.includes("not_found")) return null;
      if (e instanceof StorageError) throw e;
      throw storageCode(e);
    }
  }

  async deleteBlob(key: string): Promise<void> {
    try {
      if ((await this.mode()) === "kv") await this.anna.storage.delete({ key: `blob/${key}`, scope: "app" });
      else await this.anna.files!.delete({ path: key });
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? "").toLowerCase();
      if (code.includes("not_found")) return;
      throw storageCode(e);
    }
  }

  /** Export through the host's save dialog (files.download), the only documented download path in the iframe. */
  async downloadText(filename: string, content: string, contentType: string): Promise<void> {
    if (!this.anna.files) throw new StorageError("unavailable", "file export is not available here");
    const path = `exports/${Date.now()}-${filename.replace(/[^A-Za-z0-9_.-]/g, "_")}`;
    const bytes = new TextEncoder().encode(content);
    const init = await this.anna.files.upload_init({ path, content_type: contentType, size: bytes.byteLength });
    const res = await fetch(init.put_url, { method: "PUT", headers: init.headers, body: bytes });
    if (!res.ok) throw new StorageError("network", `upload failed (${res.status})`);
    await this.anna.files.upload_finalize({ path, size_bytes: bytes.byteLength });
    await this.anna.files.download({ path, filename });
  }
}
