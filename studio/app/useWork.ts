"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { docStats } from "../domain/text";
import type { AiState, Id, ManuscriptDoc, ProjectMeta, StoryBibleDoc } from "../domain/types";
import { toStorageError, type StorageError, type Stored } from "../storage/adapter";
import type { StudioRepository } from "../storage/repository";
import { markInterrupted } from "./proposals";
import { ChapterSaver, type SaverState } from "./saver";

export interface OpenChapter {
  id: Id;
  /** Editor remount key: changes when the body is replaced from storage (load, restore, conflict). */
  key: string;
  initial: ManuscriptDoc;
}

type Msg = { type: "saved"; projectId: Id; chapterId: Id; revisionId: Id; from: string } | { type: "meta"; projectId: Id; from: string };

const TAB_ID = Math.random().toString(36).slice(2);

export function useWork(repo: StudioRepository, projectId: Id, channelName: string | null | undefined, inFlight: ReadonlySet<Id>) {
  const [meta, setMeta] = useState<Stored<ProjectMeta> | null>(null);
  const [bible, setBible] = useState<StoryBibleDoc | null>(null);
  const [ai, setAi] = useState<AiState | null>(null);
  const [chapter, setChapter] = useState<OpenChapter | null>(null);
  const [saverState, setSaverState] = useState<SaverState | null>(null);
  const [loadError, setLoadError] = useState<StorageError | null>(null);
  const [metaError, setMetaError] = useState<StorageError | null>(null);
  const saver = useRef<ChapterSaver | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const statsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingStats = useRef<Map<Id, ManuscriptDoc>>(new Map());
  const inFlightRef = useRef(inFlight);
  useEffect(() => {
    inFlightRef.current = inFlight;
  }, [inFlight]);

  const flushStats = useCallback(async () => {
    const entries = [...pendingStats.current.entries()];
    pendingStats.current.clear();
    if (!entries.length) return;
    try {
      const r = await repo.mutateMeta(projectId, (m) => {
        const now = new Date().toISOString();
        for (const [cid, doc] of entries) {
          if (m.chapters[cid]) m.chapters[cid] = { ...m.chapters[cid], stats: docStats(doc), updatedAt: now };
        }
        return { ...m, updatedAt: now };
      });
      setMeta(r);
      setMetaError(null);
    } catch (e) {
      setMetaError(toStorageError(e));
    }
  }, [repo, projectId]);

  const makeSaver = useCallback(
    (chapterId: Id, head: Awaited<ReturnType<StudioRepository["loadChapter"]>>["head"], doc: ManuscriptDoc) => {
      const prev = saver.current;
      // Typing that arrived while the next body was loading belongs to the previous saver's chapter:
      // save it before letting that saver go.
      if (prev?.dirty) void prev.flush().finally(() => prev.dispose());
      else prev?.dispose();
      const s = new ChapterSaver(repo, projectId, chapterId, head, doc, {
        onState: (st) => setSaverState(st),
        onSaved: (r) => {
          pendingStats.current.set(chapterId, r.revision.doc);
          if (statsTimer.current) clearTimeout(statsTimer.current);
          statsTimer.current = setTimeout(() => void flushStats(), 1500);
          channel.current?.postMessage({ type: "saved", projectId, chapterId, revisionId: r.revision.id, from: TAB_ID } satisfies Msg);
        },
      });
      saver.current = s;
      setSaverState(s.state);
      return s;
    },
    [repo, projectId, flushStats]
  );

  const loadChapter = useCallback(
    async (chapterId: Id, opts: { onlyIfClean?: boolean } = {}) => {
      const loaded = await repo.loadChapter(projectId, chapterId);
      if (opts.onlyIfClean && saver.current && !saver.current.canAdoptExternal()) return; // author typed meanwhile
      const doc = loaded.revision?.doc ?? { type: "doc" as const, content: [{ type: "paragraph" as const }] };
      makeSaver(chapterId, loaded.head, doc);
      setChapter({ id: chapterId, key: `${chapterId}:${loaded.head.value.headRevisionId ?? "empty"}:${Date.now()}`, initial: doc });
    },
    [repo, projectId, makeSaver]
  );

  // initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const m = await repo.loadMeta(projectId);
        if (!m) throw toStorageError(new Error("work not found"));
        const b = await repo.loadBible(projectId);
        const a = await repo.loadAi(projectId);
        if (cancelled) return;
        setMeta(m);
        setBible(b.value);
        const fixed = markInterrupted(a.value, inFlightRef.current);
        if (fixed !== a.value) {
          const saved = await repo.updateAi(projectId, (s) => markInterrupted(s, inFlightRef.current));
          setAi(saved.value);
        } else setAi(a.value);
      } catch (e) {
        if (!cancelled) setLoadError(toStorageError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [repo, projectId]);

  // cross-tab notifications (same browser). Other devices are covered by etag conflicts.
  useEffect(() => {
    if (!channelName || typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(channelName);
    channel.current = ch;
    ch.onmessage = async (ev: MessageEvent<Msg>) => {
      const msg = ev.data;
      if (!msg || msg.from === TAB_ID || msg.projectId !== projectId) return;
      if (msg.type === "saved" && saver.current?.chapterId === msg.chapterId && msg.revisionId !== saver.current.state.headRevisionId) {
        if (saver.current.canAdoptExternal()) await loadChapter(msg.chapterId, { onlyIfClean: true });
        // otherwise our next save will surface a conflict
      }
      if (msg.type === "meta") {
        const m = await repo.loadMeta(projectId);
        if (m) setMeta(m);
        setBible((await repo.loadBible(projectId)).value);
      }
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, [channelName, projectId, repo, loadChapter]);

  // flush on hide / unload (in addition to the debounce; never the only save path)
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void saver.current?.flush();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saver.current?.dirty || saver.current?.state.status === "error" || saver.current?.state.status === "conflict") {
        void saver.current?.flush();
        e.preventDefault();
      }
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  useEffect(
    () => () => {
      void saver.current?.flush();
      if (statsTimer.current) {
        clearTimeout(statsTimer.current);
        void flushStats();
      }
    },
    [flushStats]
  );

  /** Switch chapter only after the current one is safely stored. */
  const openChapter = useCallback(
    async (chapterId: Id): Promise<boolean> => {
      if (saver.current && saver.current.chapterId !== chapterId) {
        const ok = await saver.current.flush();
        if (!ok) return false;
      }
      try {
        await loadChapter(chapterId);
        return true;
      } catch (e) {
        setLoadError(toStorageError(e));
        return false;
      }
    },
    [loadChapter]
  );

  const mutateMeta = useCallback(
    async (fn: (m: ProjectMeta) => ProjectMeta) => {
      try {
        const r = await repo.mutateMeta(projectId, fn);
        setMeta(r);
        setMetaError(null);
        channel.current?.postMessage({ type: "meta", projectId, from: TAB_ID } satisfies Msg);
        return r.value;
      } catch (e) {
        setMetaError(toStorageError(e));
        return null;
      }
    },
    [repo, projectId]
  );

  const mutateBible = useCallback(
    async (fn: (b: StoryBibleDoc) => StoryBibleDoc) => {
      try {
        const r = await repo.mutateBible(projectId, fn);
        setBible(r.value);
        setMetaError(null);
        channel.current?.postMessage({ type: "meta", projectId, from: TAB_ID } satisfies Msg);
        return r.value;
      } catch (e) {
        setMetaError(toStorageError(e));
        return null;
      }
    },
    [repo, projectId]
  );

  /** Permanent delete of a chapter already removed from the order; reloads meta, bible and AI state. */
  const deleteChapter = useCallback(
    async (chapterId: Id) => {
      const r = await repo.deleteChapter(projectId, chapterId);
      const m = await repo.loadMeta(projectId);
      if (m) setMeta(m);
      setBible((await repo.loadBible(projectId)).value);
      setAi((await repo.loadAi(projectId)).value);
      setMetaError(null);
      channel.current?.postMessage({ type: "meta", projectId, from: TAB_ID } satisfies Msg);
      return r;
    },
    [repo, projectId]
  );

  const replaceChapterBody = useCallback((chapterId: Id, doc: ManuscriptDoc, revisionId: Id | null) => {
    setChapter({ id: chapterId, key: `${chapterId}:${revisionId ?? "x"}:${Date.now()}`, initial: doc });
  }, []);

  return {
    meta: meta?.value ?? null,
    bible,
    ai,
    setAi,
    chapter,
    saver,
    saverState,
    loadError,
    metaError,
    setMetaError,
    openChapter,
    loadChapter,
    mutateMeta,
    mutateBible,
    deleteChapter,
    replaceChapterBody,
    flushStats,
  };
}
