"use client";

import {
  ArrowLeft,

  Bold,
  Download,
  Heading2,
  History,
  Italic,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  Search,
  Settings2,
  Asterisk,
  Undo2,
  X,
  Check,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { generateContinuation, generateReview, generateRevision } from "../ai/jobs";
import { CONTEXT_LIMITS } from "../ai/prompts";
import { errorInfo } from "../ai/llm";
import { finishJob, locateTarget, makeTarget, patchProposal, recordProposal, recordReview } from "../app/proposals";
import { useWork } from "../app/useWork";
import { useBackgroundReview } from "../app/useBackgroundReview";
import { addChapter } from "../domain/project";
import { continuationLead, docStats, docToPlainText, newId } from "../domain/text";
import type { AiProposal, BibleEntry, Id, ManuscriptDoc, ReviewRun } from "../domain/types";
import { AiPanel, composeForAccept } from "./AiPanel";
import { changeIds, diffSegments } from "../domain/diff";
import { loadResume, saveResume, useStudio } from "./context";
import { ManuscriptEditor, type EditorApi } from "./editor/ManuscriptEditor";
import { formatCount } from "./i18n";
import { SettingsDialog } from "./SettingsDialog";
import { BibleView, ExportDialog, HistoryDialog, ReaderView, ReviewView, StructureView } from "./Views";

type Tab = "manuscript" | "structure" | "bible" | "review" | "read";

export function Room({ projectId, onBack }: { projectId: Id; onBack(): void }) {
  const { env, t, lang, prefs } = useStudio();
  const inFlight = useRef<Map<Id, AbortController>>(new Map());
  const [inFlightIds, setInFlightIds] = useState<ReadonlySet<Id>>(new Set());
  const w = useWork(env.repo, projectId, env.channelName === undefined ? "novelpilot-studio" : env.channelName, inFlightIds);
  const editor = useRef<EditorApi>(null);
  const setAiState = w.setAi;
  const bgReview = useBackgroundReview(env.repo, projectId, env.background, useCallback((s) => setAiState(s), [setAiState]));
  const [tab, setTab] = useState<Tab>("manuscript");
  const wide = () => typeof window === "undefined" || window.innerWidth >= 1080;
  const [left, setLeft] = useState(wide);
  const [right, setRight] = useState(wide);
  const [dialog, setDialog] = useState<null | "history" | "export" | "settings">(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [streaming, setStreaming] = useState<Record<string, string>>({});
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findState, setFindState] = useState({ current: 0, total: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [undoable, setUndoable] = useState<Record<string, string>>({}); // proposalId -> doc JSON right after apply
  // Which numbered changes of each suggestion are included (shared by the inline marks and the panel).
  const [historyText, setHistoryText] = useState<string | undefined>(undefined);
  const [acceptedMap, setAcceptedMap] = useState<Record<string, number[]>>({});
  const [inlinePlaced, setInlinePlaced] = useState(true);
  /** Bumped when an edit removed the inline suggestion, so placement is re-checked against the new text. */
  const [placeTick, setPlaceTick] = useState(0);
  const lastShown = useRef<string | null>(null);
  const [pendingApply, setPendingApply] = useState<{ p: AiProposal; accepted: ReadonlySet<number> | null } | null>(null);
  const [liveCounts, setLiveCounts] = useState<{ key: string; characters: number; words: number } | null>(null);
  const countTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const meta = w.meta;
  const chapterId = w.chapter?.id ?? null;
  const chapterMeta = meta && chapterId ? meta.chapters[chapterId] : null;
  const chapterIndex = meta && chapterId ? meta.chapterOrder.indexOf(chapterId) : -1;

  // first chapter: resume point or first in order
  useEffect(() => {
    if (!meta || w.chapter) return;
    const r = loadResume(meta.id);
    const target = r && meta.chapterOrder.includes(r.chapterId) ? r.chapterId : meta.chapterOrder[0];
    void w.openChapter(target);
  }, [meta, w]);

  // per-device resume point
  useEffect(() => {
    if (meta && chapterId) saveResume(meta.id, { chapterId, at: new Date().toISOString() });
  }, [meta, chapterId]);

  const entries = useMemo(() => w.bible?.entries ?? [], [w.bible]);
  const contextEntries = useCallback(
    (cid: Id): BibleEntry[] => {
      const refs = meta?.chapters[cid]?.bibleRefs ?? [];
      const chosen = entries.filter((e) => refs.includes(e.id));
      return chosen.length ? chosen : entries.filter((e) => e.locked).slice(0, 12);
    },
    [entries, meta]
  );

  const chapterKey = w.chapter?.key ?? "";
  const updateCounts = useCallback(
    (doc: ManuscriptDoc) => {
      if (countTimer.current) clearTimeout(countTimer.current);
      // counting runs after the author pauses, never on every keystroke; same rule as stored stats
      countTimer.current = setTimeout(() => {
        const s = docStats(doc);
        setLiveCounts({ key: chapterKey, characters: s.characters, words: s.words });
      }, 300);
    },
    [chapterKey]
  );
  // The loaded chapter's count is known immediately; live typing replaces it.
  const initialCounts = useMemo(() => (w.chapter ? docStats(w.chapter.initial) : { characters: 0, words: 0 }), [w.chapter]);
  const counts = liveCounts && liveCounts.key === chapterKey ? liveCounts : initialCounts;

  const switchChapter = useCallback(
    async (id: Id) => {
      if (id === chapterId) return true;
      const ok = await w.openChapter(id);
      if (!ok) setNotice(t.saveFailed);
      else setNotice(null);
      return ok;
    },
    [chapterId, w, t]
  );

  // ------------------------------------------------------------ AI actions

  const ensureBaseRevision = async (): Promise<string | null> => {
    const s = w.saver.current;
    if (!s) return null;
    if (!s.state.headRevisionId) s.markNext("autosave");
    const ok = await s.flush();
    return ok ? s.state.headRevisionId : null;
  };

  const track = (id: Id, ctrl: AbortController | null) => {
    if (ctrl) inFlight.current.set(id, ctrl);
    else inFlight.current.delete(id);
    setInFlightIds(new Set(inFlight.current.keys()));
  };

  const runProposal = useCallback(
    async (kind: "continue" | "revise", instruction: string, length: number) => {
      if (!env.llm || !meta || !chapterId || !editor.current) return;
      const base = await ensureBaseRevision();
      if (!base) {
        setNotice(t.saveFailed);
        return;
      }
      const sel = editor.current.selection();
      const text = editor.current.getText();
      if (kind === "revise" && !sel.text.trim()) return;
      const from = kind === "continue" ? sel.endOffset : sel.startOffset;
      const to = kind === "continue" ? sel.endOffset : sel.endOffset;
      const ctx = contextEntries(chapterId);
      const target = makeTarget({ projectId: meta.id, chapterId, baseRevisionId: base, text, from, to, kind });
      const proposal = await recordProposal(env.repo, {
        kind,
        target,
        instruction,
        contextEntryIds: ctx.map((e) => e.id),
        job: { status: "running", startedAt: new Date().toISOString(), attempts: 0, adapter: env.llm.id },
      });
      w.setAi((s) => (s ? { ...s, proposals: [proposal, ...s.proposals] } : s));
      const ctrl = new AbortController();
      track(proposal.id, ctrl);
      // the request is pinned to its text; drop the selection highlight so the inline marks read clearly
      if (kind === "revise") editor.current?.selectOffsets(sel.endOffset, sel.endOffset);
      const onToken = (tx: string) => setStreaming((m) => ({ ...m, [proposal.id]: tx }));
      let finished: AiProposal;
      try {
        const prevIdx = meta.chapterOrder.indexOf(chapterId) - 1;
        let previousChapter = "";
        if (kind === "continue" && prevIdx >= 0) {
          const prev = await env.repo.loadChapter(meta.id, meta.chapterOrder[prevIdx]).catch(() => null);
          previousChapter = prev?.revision ? docToPlainText(prev.revision.doc) : "";
        }
        const r =
          kind === "continue"
            ? await generateContinuation(
                env.llm,
                {
                  language: meta.language,
                  workTitle: meta.title,
                  chapterTitle: meta.chapters[chapterId].title,
                  before: text.slice(0, from),
                  after: text.slice(from),
                  previousChapter,
                  bible: ctx,
                  instruction,
                  targetLength: length,
                },
                { signal: ctrl.signal, onToken }
              )
            : await generateRevision(
                env.llm,
                {
                  language: meta.language,
                  chapterTitle: meta.chapters[chapterId].title,
                  selection: sel.text,
                  contextBefore: sel.before,
                  contextAfter: sel.after,
                  bible: ctx,
                  instruction,
                },
                { signal: ctrl.signal, onToken }
              );
        finished = finishJob(proposal, { text: r.text, model: r.model, attempts: r.attempts, cutOff: r.cutOff });
      } catch (e) {
        finished = finishJob(proposal, { error: errorInfo(e), attempts: 1 });
      } finally {
        track(proposal.id, null);
        setStreaming((m) => {
          const n = { ...m };
          delete n[proposal.id];
          return n;
        });
      }
      const saved = await patchProposal(env.repo, meta.id, proposal.id, () => finished).catch(() => finished);
      w.setAi((s) => (s ? { ...s, proposals: s.proposals.map((p) => (p.id === proposal.id ? (saved ?? finished) : p)) } : s));
    },
    [env, meta, chapterId, ensureBaseRevision, contextEntries, t, w]
  );

  const cancel = useCallback(
    async (id: Id) => {
      inFlight.current.get(id)?.abort();
      if (!meta) return;
      w.setAi((s) =>
        s ? { ...s, proposals: s.proposals.map((p) => (p.id === id && p.job.status === "running" ? { ...p, job: { ...p.job, status: "cancel-requested" } } : p)) } : s
      );
    },
    [meta, w]
  );

  const setProposal = useCallback(
    async (id: Id, fn: (p: AiProposal) => AiProposal) => {
      if (!meta) return;
      const saved = await patchProposal(env.repo, meta.id, id, fn).catch(() => null);
      w.setAi((s) => (s ? { ...s, proposals: s.proposals.map((p) => (p.id === id ? (saved ?? fn(p)) : p)) } : s));
    },
    [env.repo, meta, w]
  );

  const accept = async (p: AiProposal, accepted: ReadonlySet<number> | null) => {
      if (!meta || !p.proposedText) return;
      // Always apply to the proposal's own chapter.
      if (p.target.chapterId !== chapterId) {
        const ok = await switchChapter(p.target.chapterId);
        if (ok) setPendingApply({ p, accepted });
        return;
      }
      const ed = editor.current;
      const s = w.saver.current;
      if (!ed || !s) return;
      if (!locateTarget(p, ed.getText())) {
        await setProposal(p.id, (x) => ({ ...x, state: "conflict" }));
        return;
      }
      if (!(await s.snapshot("before-ai", p.kind))) {
        setNotice(t.saveFailed);
        return;
      }
      // Locate again after the save round trip: the author may have typed meanwhile.
      const loc = locateTarget(p, ed.getText());
      if (!loc) {
        await setProposal(p.id, (x) => ({ ...x, state: "conflict" }));
        return;
      }
      let partial = false;
      let applied = true;
      if (p.kind === "continue") {
        const current = ed.getText();
        ed.insertAt(loc.start, p.proposedText, continuationLead(current, loc.start, p.proposedText ?? "", meta.language));
      } else {
        const c = composeForAccept(p, meta.language, accepted);
        partial = c.partial;
        applied = ed.applyChanges(loc.start, c.segments, c.accepted);
      }
      if (!applied) {
        await setProposal(p.id, (x) => ({ ...x, state: "conflict" }));
        return;
      }
      s.markNext("ai-accept", p.kind);
      s.update(ed.getDoc());
      if (!(await s.flush())) setNotice(t.saveFailed); // text is applied and kept; the save banner offers retry
      setUndoable((u) => ({ ...u, [p.id]: JSON.stringify(ed.getDoc()) }));
      await setProposal(p.id, (x) => ({ ...x, state: partial ? "partially-accepted" : "accepted", appliedRevisionId: s.state.headRevisionId ?? undefined }));
  };
  const acceptRef = useRef(accept);
  useEffect(() => {
    acceptRef.current = accept;
  });

  useEffect(() => {
    if (!pendingApply || chapterId !== pendingApply.p.target.chapterId) return;
    const job = pendingApply;
    const timer = setTimeout(() => {
      if (!editor.current?.editor()) return;
      setPendingApply(null);
      void acceptRef.current(job.p, job.accepted);
    }, 60);
    return () => clearTimeout(timer);
  }, [pendingApply, chapterId, w.chapter]);

  const undoAccept = useCallback(
    async (p: AiProposal) => {
      const ed = editor.current;
      if (!ed || undoable[p.id] !== JSON.stringify(ed.getDoc())) return;
      ed.undo();
      setUndoable((u) => {
        const n = { ...u };
        delete n[p.id];
        return n;
      });
      await setProposal(p.id, (x) => ({ ...x, state: "dismissed" }));
    },
    [undoable, setProposal]
  );

  const canUndo = useMemo(() => Object.fromEntries(Object.keys(undoable).map((id) => [id, true])), [undoable]);
  /** After any edit, an accepted proposal can no longer be undone with one step (history remains). */
  const dropStaleUndo = useCallback((doc: unknown) => {
    setUndoable((u) => {
      const ids = Object.keys(u);
      if (!ids.length) return u;
      const json = JSON.stringify(doc);
      const keep = ids.filter((id) => u[id] === json);
      return keep.length === ids.length ? u : Object.fromEntries(keep.map((id) => [id, u[id]]));
    });
  }, []);

  const runReview = useCallback(async () => {
    if (!env.llm || !meta || !chapterId || !editor.current) return;
    const base = await ensureBaseRevision();
    if (!base) {
      setNotice(t.saveFailed);
      return;
    }
    const text = editor.current.getText();
    const ctx = contextEntries(chapterId);
    const run: ReviewRun = {
      id: newId("rv"),
      projectId: meta.id,
      chapterId,
      revisionId: base,
      status: "running",
      startedAt: new Date().toISOString(),
      findings: [],
      droppedUnverifiable: 0,
      adapter: env.llm.id,
    };
    await recordReview(env.repo, run);
    w.setAi((s) => (s ? { ...s, reviews: [run, ...s.reviews] } : s));
    const ctrl = new AbortController();
    track(run.id, ctrl);
    let done: ReviewRun;
    try {
      const idx = meta.chapterOrder.indexOf(chapterId);
      const earlier = meta.chapterOrder
        .slice(Math.max(0, idx - 3), idx)
        .map((id) => `- ${meta.chapters[id].title}: ${meta.chapters[id].synopsis}`)
        .join("\n");
      const r = await generateReview(
        env.llm,
        { language: meta.language, chapterTitle: meta.chapters[chapterId].title, chapterText: text, bible: ctx, earlierSummary: earlier },
        { signal: ctrl.signal }
      );
      const reviewed = Math.min(text.length, CONTEXT_LIMITS.reviewChapter);
      const whole = reviewed === text.length;
      done = {
        ...run,
        coverage: { reviewed, total: text.length },
        // "No issues found" only when the whole chapter was read and nothing was discarded.
        status: r.findings.length ? "findings" : whole && r.dropped === 0 ? "no-findings" : "partial",
        finishedAt: new Date().toISOString(),
        droppedUnverifiable: r.dropped,
        model: r.model,
        findings: r.findings.map((f) => ({
          id: newId("f"),
          kind: f.kind,
          quote: f.quote,
          reason: f.reason,
          suggestion: f.suggestion,
          bibleEntryIds: entries.filter((e) => f.entryNames.includes(e.name)).map((e) => e.id),
          state: "open",
        })),
      };
    } catch (e) {
      const info = errorInfo(e);
      done = { ...run, status: info.code === "cancelled" ? "cancelled" : "failed", finishedAt: new Date().toISOString(), error: info };
    } finally {
      track(run.id, null);
    }
    await recordReview(env.repo, done).catch(() => undefined);
    w.setAi((s) => (s ? { ...s, reviews: s.reviews.map((r) => (r.id === run.id ? done : r)) } : s));
  }, [env, meta, chapterId, ensureBaseRevision, contextEntries, entries, t, w]);

  const jumpToQuote = useCallback(
    async (cid: Id, quote: string) => {
      setTab("manuscript");
      if (cid !== chapterId && !(await switchChapter(cid))) return;
      setTimeout(() => {
        const ed = editor.current;
        if (!ed) return;
        const text = ed.getText();
        let i = text.indexOf(quote);
        if (i < 0) {
          const q = quote.replace(/\s+/g, "");
          const flat = text.replace(/\s+/g, "");
          const j = flat.indexOf(q);
          if (j >= 0) {
            // map back from whitespace-free index
            let seen = 0;
            for (let k = 0; k < text.length; k++) {
              if (!/\s/.test(text[k])) {
                if (seen === j) {
                  i = k;
                  break;
                }
                seen++;
              }
            }
          }
        }
        if (i < 0) {
          setNotice(t.quoteMissing);
          return;
        }
        ed.selectOffsets(i, i + quote.length);
      }, 50);
    },
    [chapterId, switchChapter, t]
  );

  // ------------------------------------------------------------ inline suggestion (track-changes view)

  const focused = useMemo(
    () =>
      (w.ai?.proposals ?? []).find(
        (p) => p.target.chapterId === chapterId && p.state === "pending" && p.job.status === "succeeded" && Boolean(p.proposedText)
      ) ?? null,
    [w.ai, chapterId]
  );
  const focusedSegments = useMemo(
    () => (focused && focused.kind === "revise" && meta ? diffSegments(focused.target.sourceText, focused.proposedText ?? "", meta.language) : []),
    [focused, meta]
  );
  const focusedIds = useMemo(() => changeIds(focusedSegments), [focusedSegments]);
  const focusedAccepted = focused ? acceptedMap[focused.id] ?? focusedIds : [];

  const toggleChange = useCallback(
    (proposalId: string, changeId: number) => {
      setAcceptedMap((m) => {
        const p = w.ai?.proposals.find((x) => x.id === proposalId);
        const all = p && p.kind === "revise" && meta ? changeIds(diffSegments(p.target.sourceText, p.proposedText ?? "", meta.language)) : [];
        const cur = new Set(m[proposalId] ?? all);
        if (cur.has(changeId)) cur.delete(changeId);
        else cur.add(changeId);
        return { ...m, [proposalId]: [...cur] };
      });
    },
    [w.ai, meta]
  );

  useEffect(() => {
    const ed = editor.current;
    if (!ed?.editor()) return;
    if (!focused) {
      ed.showSuggestion(null);
      return;
    }
    const loc = locateTarget(focused, ed.getText());
    const placed =
      Boolean(loc) &&
      ed.showSuggestion({
        id: focused.id,
        kind: focused.kind,
        start: loc!.start,
        length: loc!.end - loc!.start,
        segments: focusedSegments,
        text:
          focused.kind === "continue"
            ? continuationLead(ed.getText(), loc!.start, focused.proposedText ?? "", meta?.language ?? "ja") + (focused.proposedText ?? "")
            : undefined,
        accepted: focusedAccepted,
      });
    if (!placed) {
      // The text under the suggestion changed: it can no longer be applied as shown. Record that on the
      // proposal itself so the bar, the inline marks and the panel card all say the same thing.
      ed.showSuggestion(null);
      void setProposal(focused.id, (x) => (x.state === "pending" ? { ...x, state: "conflict" } : x));
    }
    // On narrow screens the AI sheet would cover the bar that applies a new suggestion: close it.
    const fresh = placed && lastShown.current !== focused.id;
    if (placed) lastShown.current = focused.id;
    const id = setTimeout(() => {
      setInlinePlaced(placed);
      if (fresh && window.innerWidth < 1080) setRight(false);
    }, 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused?.id, focusedAccepted.join(","), w.chapter?.key, placeTick]);

  // ------------------------------------------------------------ keyboard

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (e.isComposing) return;
      if (e.key === "Escape" && !document.querySelector("dialog[open]") && window.innerWidth < 1080 && (left || right)) {
        // On narrow windows the side panels are drawers: Esc closes them (dialogs handle their own Esc).
        setLeft(false);
        setRight(false);
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void w.saver.current?.flush();
      } else if (mod && e.key.toLowerCase() === "f" && tab === "manuscript") {
        e.preventDefault();
        setFindOpen(true);
        setTimeout(() => document.getElementById("np-find")?.focus(), 0);
      } else if (mod && e.key === ".") {
        e.preventDefault();
        const focus = left || right;
        setLeft(!focus);
        setRight(!focus);
      } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && meta && chapterId && tab === "manuscript") {
        const i = meta.chapterOrder.indexOf(chapterId) + (e.key === "ArrowUp" ? -1 : 1);
        if (i >= 0 && i < meta.chapterOrder.length) {
          e.preventDefault();
          void switchChapter(meta.chapterOrder[i]);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [w.saver, tab, left, right, meta, chapterId, switchChapter]);

  // ------------------------------------------------------------ render

  if (w.loadError && !meta) {
    return (
      <div className="np-shelf">
        <div className="np-banner bad" role="alert">
          <div className="np-banner-body">
            <strong>{t.loadFailed}</strong>
            <span>{w.loadError.message}</span>
          </div>
          <button className="np-btn" onClick={onBack}>
            {t.backToShelf}
          </button>
        </div>
      </div>
    );
  }
  if (!meta || !w.bible || !w.ai) return <p style={{ padding: 24 }}>{t.loading}</p>;

  const st = w.saverState;
  const saveLabel =
    !st || st.status === "saved"
      ? t.savedWhere(env.repo.storage.location)
      : st.status === "pending"
        ? t.savePending
        : st.status === "saving"
          ? t.saving
          : st.status === "conflict"
            ? t.saveConflict
            : t.saveFailed;

  const emergencyExport = () => {
    const text = editor.current?.getText() ?? "";
    void env.saveFile(`${meta.title}-${chapterMeta?.title ?? "chapter"}-${Date.now()}.txt`, text, "text/plain;charset=utf-8");
  };

  const proposals = w.ai.proposals.filter((p) => p.state !== "dismissed" || inFlightIds.has(p.id));
  const measure = prefs.measure === "narrow" ? (meta.language === "ja" ? "30em" : "32em") : prefs.measure === "wide" ? (meta.language === "ja" ? "42em" : "44em") : meta.language === "ja" ? "36em" : "38em";

  return (
    <div className="np-room" style={{ ["--np-body-size" as string]: `${prefs.fontSize}px`, ["--np-body-lh" as string]: String(prefs.lineHeight), ["--np-measure" as string]: measure }}>
      <header className="np-header">
        <button className="np-btn quiet icon" onClick={async () => { await w.saver.current?.flush(); await w.flushStats(); onBack(); }} aria-label={t.backToShelf} title={t.backToShelf}>
          <ArrowLeft />
        </button>
        <span className="np-title" title={meta.title}>
          {meta.title}
        </span>
        <nav className="np-tabs" role="tablist" aria-label={meta.title}>
          {(["manuscript", "structure", "bible", "review", "read"] as const).map((k) => (
            <button key={k} role="tab" className="np-tab" aria-selected={tab === k} onClick={async () => { await w.saver.current?.flush(); setTab(k); }}>
              {k === "read" ? t.read : t[k]}
            </button>
          ))}
        </nav>
        <div className="np-spacer" />
        <span className={`np-save ${st?.status ?? "saved"}`} role="status" aria-live="polite">
          <span className="dot" aria-hidden="true" />
          <span className="hide-narrow">{saveLabel}</span>
          <span className="show-narrow np-save-label">{!st || st.status === "saved" ? t.savedShort(env.repo.storage.location) : saveLabel}</span>
        </span>
        <button className="np-btn quiet np-hbtn" onClick={() => {
            setHistoryText(editor.current?.getText());
            setDialog("history");
          }} title={t.history} disabled={!chapterId}>
          <History aria-hidden="true" /> <span className="np-hlabel">{t.history}</span>
        </button>
        <button className="np-btn quiet np-hbtn" onClick={() => setDialog("export")} title={t.export}>
          <Download aria-hidden="true" /> <span className="np-hlabel">{t.export}</span>
        </button>
        <button className="np-btn quiet np-hbtn" onClick={() => setDialog("settings")} title={t.settings}>
          <Settings2 aria-hidden="true" /> <span className="np-hlabel">{t.settings}</span>
        </button>
      </header>

      {/* The writing room stays mounted on every tab (only hidden), so returning to it never shows an older
          copy of the chapter and its undo history, selection and inline suggestion survive. */}
      <div hidden={tab !== "manuscript"} className={`np-body${left ? "" : " no-left"}${right ? "" : " no-right"}`}>
          <aside className="np-left" aria-label={t.chapters}>
            <div className="np-pane-head">
              <h2>{t.chapters}</h2>
              <button className="np-btn quiet icon small show-drawer" aria-label={t.close} onClick={() => setLeft(false)}>
                <X />
              </button>
              <button
                className="np-btn quiet icon small"
                aria-label={t.addChapter}
                title={t.addChapter}
                onClick={async () => {
                  let newId: string | null = null;
                  const m = await w.mutateMeta((m) => {
                    const r = addChapter(m, chapterId ?? undefined);
                    newId = r.chapter.id;
                    return r.meta;
                  });
                  if (m && newId) void switchChapter(newId);
                }}
              >
                <Plus />
              </button>
            </div>
            <ol className="np-chapters">
              {meta.chapterOrder.map((id, i) => {
                const c = meta.chapters[id];
                const flagged = w.bible!.needsCheck.includes(id);
                return (
                  <li key={id}>
                    <button className="np-chapter" aria-current={id === chapterId} onClick={() => void switchChapter(id).then(() => window.innerWidth < 1080 && setLeft(false))}>
                      <span className="n">{i + 1}</span>
                      <span className="t">{c.title}</span>
                      <span className="c">
                        {flagged ? "⚑ " : ""}
                        {meta.language === "ja" ? formatCount(c.stats.characters, lang) : formatCount(c.stats.words, lang)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </aside>

          <main className="np-center">
            <div className="np-toolbar" role="toolbar" aria-label={t.manuscript}>
              <button className="np-btn quiet icon small" onClick={() => setLeft((v) => !v)} aria-label={t.chapters} aria-pressed={left} title={t.chapters}>
                <PanelLeft />
              </button>
              <span className="sep" />
              <button className="np-btn quiet icon small" onClick={() => editor.current?.undo()} aria-label={t.undo} title={`${t.undo} (⌘Z)`}>
                <Undo2 />
              </button>
              <button className="np-btn quiet icon small" onClick={() => editor.current?.redo()} aria-label={t.redo} title={`${t.redo} (⇧⌘Z)`}>
                <Redo2 />
              </button>
              <span className="sep" />
              <button className="np-btn quiet icon small" onClick={() => editor.current?.toggle("h2")} aria-label={t.heading} title={t.heading}>
                <Heading2 />
              </button>
              <button className="np-btn quiet icon small" onClick={() => editor.current?.toggle("bold")} aria-label={t.bold} title={`${t.bold} (⌘B)`}>
                <Bold />
              </button>
              <button className="np-btn quiet icon small" onClick={() => editor.current?.toggle("italic")} aria-label={t.italic} title={`${t.italic} (⌘I)`}>
                <Italic />
              </button>
              <button className="np-btn quiet icon small" onClick={() => editor.current?.toggle("hr")} aria-label={t.sceneBreak} title={t.sceneBreak}>
                <Asterisk />
              </button>
              <span className="sep" />
              <button className="np-btn quiet icon small" onClick={() => { setFindOpen((v) => !v); setTimeout(() => document.getElementById("np-find")?.focus(), 0); }} aria-label={t.findInChapter} aria-pressed={findOpen} title={`${t.findInChapter} (⌘F)`}>
                <Search />
              </button>
              <button className="np-btn quiet icon small hide-phone" onClick={() => { const f = left || right; setLeft(!f); setRight(!f); }} aria-label={left || right ? t.focusMode : t.exitFocus} title={`${left || right ? t.focusMode : t.exitFocus} (⌘.)`}>
                {left || right ? <Maximize2 /> : <Minimize2 />}
              </button>
              <span className="np-count" aria-live="off">
                {meta.language === "ja" ? `${formatCount(counts.characters, lang)} ${t.characters}` : `${formatCount(counts.words, lang)} ${t.words}`}
              </span>
              <button className="np-btn quiet icon small" onClick={() => setRight((v) => !v)} aria-label={t.ai} aria-pressed={right} title={t.ai}>
                <PanelRight />
              </button>
            </div>
            {findOpen && (
              <div className="np-findbar" role="search">
                <label htmlFor="np-find" className="sr-only">
                  {t.findInChapter}
                </label>
                <input
                  id="np-find"
                  className="np-input"
                  type="search"
                  value={findQuery}
                  placeholder={t.findInChapter}
                  onChange={(e) => {
                    setFindQuery(e.target.value);
                    const s = editor.current?.setFind(e.target.value, 0);
                    setFindState({ current: s?.matches.length ? 1 : 0, total: s?.matches.length ?? 0 });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      const next = e.shiftKey ? findState.current - 2 : findState.current;
                      const total = findState.total;
                      if (!total) return;
                      const idx = ((next % total) + total) % total;
                      editor.current?.setFind(findQuery, idx);
                      setFindState({ current: idx + 1, total });
                    } else if (e.key === "Escape") {
                      setFindOpen(false);
                      editor.current?.setFind("");
                      editor.current?.focus();
                    }
                  }}
                />
                <span style={{ fontSize: 13, color: "var(--np-ink-2)" }} aria-live="polite">
                  {findQuery ? (findState.total ? t.matches(findState.current, findState.total) : t.noMatches) : ""}
                </span>
                <button className="np-btn quiet small" onClick={() => { setFindOpen(false); editor.current?.setFind(""); }}>
                  {t.close}
                </button>
              </div>
            )}
            {(st?.status === "error" || st?.status === "conflict" || notice || w.metaError) && (
              <div style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
                {st?.status === "error" && (
                  <div className="np-banner bad" role="alert">
                    <div className="np-banner-body">
                      <strong>{t.saveFailed}</strong>
                      <span>{st.error?.code === "quota" ? t.quotaErrorBody : t.saveErrorBody}</span>
                      <details>
                        <summary style={{ cursor: "pointer", fontSize: 13 }}>Details</summary>
                        <code style={{ fontSize: 12 }}>{st.error?.code}: {st.error?.message}</code>
                      </details>
                      <div className="np-actions">
                        <button className="np-btn small primary" onClick={() => void w.saver.current?.flush()}>
                          {t.retry}
                        </button>
                        <button className="np-btn small" onClick={emergencyExport}>
                          {t.emergencyExport}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {st?.status === "conflict" && (
                  <div className="np-banner bad" role="alert">
                    <div className="np-banner-body">
                      <strong>{t.saveConflict}</strong>
                      <span>{t.conflictBody}</span>
                      <div className="np-actions">
                        <button className="np-btn small primary" onClick={() => void w.saver.current?.resolveConflict("mine")}>
                          {t.keepMine}
                        </button>
                        <button
                          className="np-btn small"
                          onClick={async () => {
                            const theirs = await w.saver.current?.resolveConflict("theirs");
                            if (chapterId) w.replaceChapterBody(chapterId, theirs?.doc ?? { type: "doc", content: [{ type: "paragraph" }] }, theirs?.id ?? null);
                          }}
                        >
                          {t.takeTheirs}
                        </button>
                        <button className="np-btn small quiet" onClick={emergencyExport}>
                          {t.emergencyExport}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {notice && st?.status !== "error" && (
                  <div className="np-banner warn" role="status">
                    <div className="np-banner-body">{notice}</div>
                    <button className="np-btn small quiet" onClick={() => setNotice(null)}>
                      {t.close}
                    </button>
                  </div>
                )}
                {w.metaError && (
                  <div className="np-banner warn" role="status">
                    <div className="np-banner-body">
                      {t.saveFailed}: {w.metaError.message}
                    </div>
                    <button className="np-btn small quiet" onClick={() => w.setMetaError(null)}>
                      {t.close}
                    </button>
                  </div>
                )}
              </div>
            )}
            {meta.sample && <div className="np-banner info" style={{ margin: "8px 12px 0" }}>{t.sampleNote}</div>}
            <div className="np-scroll">
              <div className="np-page">
                {chapterMeta && (
                  <ChapterTitle
                    key={chapterId}
                    value={chapterMeta.title}
                    label={`${chapterIndex + 1}`}
                    onCommit={(title) => void w.mutateMeta((m) => ({ ...m, chapters: { ...m.chapters, [chapterId!]: { ...m.chapters[chapterId!], title } } }))}
                  />
                )}
                {w.chapter && (
                  <ManuscriptEditor
                    key={w.chapter.key}
                    ref={editor}
                    chapterKey={w.chapter.key}
                    initial={w.chapter.initial}
                    language={meta.language}
                    placeholder={t.placeholder}
                    sans={prefs.bodyFont === "sans"}
                    ariaLabel={`${t.manuscript}: ${chapterMeta?.title ?? ""}`}
                    onChange={(doc) => {
                      w.saver.current?.update(doc);
                      updateCounts(doc);
                      dropStaleUndo(doc);
                    }}
                    onSelectionChange={setHasSelection}
                    onToggleChange={(cid) => focused && toggleChange(focused.id, cid)}
                    onSuggestionLost={() => setPlaceTick((n) => n + 1)}
                    onReady={() => setPlaceTick((n) => n + 1)}
                  />
                )}
              </div>
            </div>
            {focused && (
              <div className="np-acceptbar" role="region" aria-label={t.aiBarLabel}>
                <Sparkles aria-hidden="true" />
                <span className="what">
                  {!inlinePlaced
                    ? t.aiConflict
                    : focused.kind === "continue"
                      ? t.aiBarContinue
                      : t.aiBarRevise(focusedAccepted.length, focusedIds.length)}
                  {inlinePlaced && focused.target.baseRevisionId !== st?.headRevisionId ? t.aiBarPassageSame : ""}
                </span>
                {inlinePlaced && (
                  <button
                    className="np-btn small primary"
                    disabled={focused.kind === "revise" && focusedAccepted.length === 0}
                    onClick={() => void accept(focused, focused.kind === "revise" ? new Set(focusedAccepted) : null)}
                  >
                    <Check />{" "}
                    {focused.kind === "continue"
                      ? t.aiInsert
                      : focusedAccepted.length === focusedIds.length
                        ? t.aiAcceptAll
                        : t.acceptCount(focusedAccepted.length, focusedIds.length)}
                  </button>
                )}
                <button className="np-btn small" onClick={() => void setProposal(focused.id, (x) => ({ ...x, state: "dismissed" }))}>
                  <X /> {t.aiDismiss}
                </button>
              </div>
            )}
          </main>

          <aside className="np-right" aria-label={t.ai}>
            {chapterId && (
              <AiPanel
                meta={meta}
                chapterId={chapterId}
                proposals={proposals}
                reviews={w.ai.reviews}
                entries={entries}
                streaming={streaming}
                hasSelection={hasSelection}
                headRevisionId={st?.headRevisionId ?? null}
                canUndo={canUndo}
                onContinue={(ins, len) => void runProposal("continue", ins, len)}
                onRevise={(ins) => void runProposal("revise", ins, 0)}
                onReview={() => void runReview()}
                onCancel={(id) => void cancel(id)}
                onAccept={(p, a) => void accept(p, a)}
                onDismiss={(p) => void setProposal(p.id, (x) => ({ ...x, state: "dismissed" }))}
                onRetry={(p) => {
                  if (p.target.chapterId !== chapterId) return;
                  // Ask again for the same passage: re-select it (the selection was cleared when the first request started).
                  const ed = editor.current;
                  const loc = ed ? locateTarget(p, ed.getText()) : null;
                  if (!ed || !loc) {
                    setNotice(t.retryTargetGone);
                    return;
                  }
                  ed.selectOffsets(loc.start, loc.end);
                  void setProposal(p.id, (x) => ({ ...x, state: "dismissed" }));
                  void runProposal(p.kind, p.instruction, p.kind === "continue" ? 400 : 0);
                }}
                onUndo={(p) => void undoAccept(p)}
                onOpenReview={() => setTab("review")}
                onJump={(q) => void jumpToQuote(chapterId, q)}
                onClose={() => setRight(false)}
                acceptedMap={acceptedMap}
                inlineId={focused && inlinePlaced ? focused.id : null}
                onToggleChange={toggleChange}
              />
            )}
          </aside>
          <button className="np-drawer-backdrop" aria-label={t.close} onClick={() => { setLeft(false); setRight(false); }} tabIndex={-1} />
      </div>
      {tab === "structure" ? (
        <StructureView
          meta={meta}
          bible={w.bible}
          mutateMeta={w.mutateMeta}
          onOpen={(id) => { setTab("manuscript"); void switchChapter(id); }}
          onDeleteChapter={async (id) => {
            // Never leave the editor (and its autosave) on the chapter being deleted.
            if (chapterId === id) {
              const ok = await switchChapter(meta.chapterOrder[0]);
              if (!ok) throw new Error(t.saveFailed);
            }
            return w.deleteChapter(id);
          }}
        />
      ) : tab === "bible" ? (
        <BibleView meta={meta} bible={w.bible} chapterId={chapterId} mutateBible={w.mutateBible} mutateMeta={w.mutateMeta} />
      ) : tab === "review" ? (
        <ReviewView
          meta={meta}
          bible={w.bible}
          reviews={w.ai.reviews}
          headRevisionId={st?.headRevisionId ?? null}
          currentChapterId={chapterId}
          aiAvailable={Boolean(env.llm)}
          onRun={async (cid) => { setTab("manuscript"); if (await switchChapter(cid)) setTimeout(() => void runReview(), 80); }}
          onJump={(cid, q) => void jumpToQuote(cid, q)}
          onSetState={async (runId, fid, state) => {
            const upd = await env.repo.updateAi(meta.id, (s) => ({
              ...s,
              reviews: s.reviews.map((r) => (r.id === runId ? { ...r, findings: r.findings.map((f) => (f.id === fid ? { ...f, state } : f)) } : r)),
            }));
            w.setAi(upd.value);
          }}
          onClearCheck={(cid) => void w.mutateBible((b) => ({ ...b, needsCheck: b.needsCheck.filter((x) => x !== cid) }))}
          background={bgReview}
        />
      ) : tab === "read" ? (
        <ReaderView meta={meta} onEdit={(id) => { setTab("manuscript"); void switchChapter(id); }} startChapterId={chapterId} />
      ) : null}

      {chapterId && (
        <HistoryDialog
          language={meta.language}
          currentText={historyText}
          open={dialog === "history"}
          onClose={() => setDialog(null)}
          projectId={meta.id}
          chapterId={chapterId}
          chapterTitle={chapterMeta?.title ?? ""}
          history={st?.history ?? []}
          headRevisionId={st?.headRevisionId ?? null}
          onSnapshot={async (label) => {
            await w.saver.current?.snapshot("snapshot", label || undefined);
          }}
          onRestore={async (revId) => {
            const s = w.saver.current;
            editor.current?.editor()?.setEditable(false);
            if (!s || !(await s.flush())) {
              editor.current?.editor()?.setEditable(true);
              return;
            }
            const head = await env.repo.loadChapter(meta.id, chapterId);
            const r = await env.repo.restoreRevision(meta.id, chapterId, revId, head.head.etag);
            await w.loadChapter(chapterId);
            setDialog(null);
            return r.revision.id;
          }}
        />
      )}
      <ExportDialog
        open={dialog === "export"}
        onClose={() => setDialog(null)}
        meta={meta}
        bible={w.bible}
        beforeExport={async () => (await w.saver.current?.flush()) ?? true}
        pendingSuggestions={(w.ai?.proposals ?? []).filter((p) => p.state === "pending" && p.job.status === "succeeded").length}
      />
      <SettingsDialog open={dialog === "settings"} onClose={() => setDialog(null)} />
    </div>
  );
}

function ChapterTitle({ value, label, onCommit }: { value: string; label: string; onCommit(v: string): void }) {
  const [v, setV] = useState(value);
  return (
    <input
      className="np-chapter-title"
      aria-label={`${label}`}
      value={v}
      maxLength={200}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() && v !== value && onCommit(v.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          (e.target as HTMLInputElement).blur();
          document.querySelector<HTMLElement>(".np-prose")?.focus();
        }
      }}
    />
  );
}

