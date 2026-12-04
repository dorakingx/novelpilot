"use client";

import { AlertTriangle, ArrowDown, ArrowUp, Check, CheckCheck, Circle, CircleDashed, FileDown, History, Info, Lock, PenLine, Plus, RotateCcw, ScanSearch, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { addChapter, moveChapter, newBibleEntry, removeChapterFromOrder } from "../domain/project";
import { docToPlainText } from "../domain/text";
import { diffSegments } from "../domain/diff";
import { exportMarkdown, exportPlainText, exportPrintHtml, exportProjectFile, selectExportChapters, chapterHeading } from "../domain/transfer";
import type {
  BibleEntry,
  BibleKind,
  ChapterStatus,
  FindingState,
  Id,
  ManuscriptDoc,
  ProjectMeta,
  ReviewRun,
  RevisionSummary,
  StoryBibleDoc,
  ThreadBeat,
} from "../domain/types";
import { useStudio, type BackgroundJobState } from "./context";
import { formatCount, formatDate } from "./i18n";
import { ConfirmDeleteDialog, Dialog } from "./parts";

// ---------------------------------------------------------------- structure

export function StructureView({
  meta,
  bible,
  mutateMeta,
  onOpen,
  onDeleteChapter,
}: {
  meta: ProjectMeta;
  bible: StoryBibleDoc;
  mutateMeta(fn: (m: ProjectMeta) => ProjectMeta): Promise<ProjectMeta | null>;
  onOpen(id: Id): void;
  /** Permanent delete of a removed chapter; resolves with the number of pieces that could not be removed. */
  onDeleteChapter(id: Id): Promise<{ leftover: number }>;
}) {
  const { t, lang } = useStudio();
  const [deleting, setDeleting] = useState<{ id: Id; title: string } | null>(null);
  const removed = Object.values(meta.chapters).filter((c) => !meta.chapterOrder.includes(c.id));
  const [announce, setAnnounce] = useState("");
  const move = async (id: Id, d: number) => {
    const m = await mutateMeta((m) => moveChapter(m, id, d));
    if (m) {
      setAnnounce(`${m.chapters[id].title}: ${m.chapterOrder.indexOf(id) + 1}`);
      setTimeout(() => document.getElementById(`np-move-${id}-${d < 0 ? "up" : "down"}`)?.focus(), 0);
    }
  };
  return (
    <div className="np-view">
      <div className="np-view-inner">
        <header>
          <h1>{t.structure}</h1>
          <button className="np-btn" onClick={() => void mutateMeta((m) => addChapter(m).meta)}>
            <Plus /> {t.addChapter}
          </button>
        </header>
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
        <ol className="np-outline">
          {meta.chapterOrder.map((id, i) => {
            const c = meta.chapters[id];
            return (
              <li key={id}>
                <span className="num" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="fields np-row-fields">
                  <label className="np-field title">
                    <span className="sr-only">{t.title}</span>
                    <Blur value={c.title} onCommit={(v) => mutateMeta((m) => ({ ...m, chapters: { ...m.chapters, [id]: { ...m.chapters[id], title: v || m.chapters[id].title } } }))} />
                  </label>
                  <label className="np-field pov">
                    <span className="sr-only">{t.pov}</span>
                    <Blur value={c.pov} placeholder={t.pov} onCommit={(v) => mutateMeta((m) => ({ ...m, chapters: { ...m.chapters, [id]: { ...m.chapters[id], pov: v } } }))} />
                  </label>
                  <label className="np-field status">
                    <span className="sr-only">{t.status}</span>
                    <select
                      className={`np-select np-status ${c.status}`}
                      value={c.status}
                      onChange={(e) => void mutateMeta((m) => ({ ...m, chapters: { ...m.chapters, [id]: { ...m.chapters[id], status: e.target.value as ChapterStatus } } }))}
                    >
                      {(["idea", "drafting", "revising", "done"] as const).map((s) => (
                        <option key={s} value={s}>
                          {t.statuses[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="len">
                    {meta.language === "ja" ? `${formatCount(c.stats.characters, lang)} ${t.characters}` : `${formatCount(c.stats.words, lang)} ${t.words}`}
                  </span>
                  <details className="np-fold synopsis">
                    <summary>{c.synopsis ? c.synopsis : `+ ${t.synopsis}`}</summary>
                    <label className="np-field">
                      <span className="sr-only">{t.synopsis}</span>
                      <Blur multiline value={c.synopsis} onCommit={(v) => mutateMeta((m) => ({ ...m, chapters: { ...m.chapters, [id]: { ...m.chapters[id], synopsis: v } } }))} />
                    </label>
                  </details>
                  {bible.needsCheck.includes(id) && <span className="np-chip warn">⚑ {t.needsCheck}</span>}
                </div>
                <div className="moves">
                  <button id={`np-move-${id}-up`} className="np-btn small quiet icon" aria-label={`${t.moveUp}: ${c.title}`} title={t.moveUp} disabled={i === 0} onClick={() => void move(id, -1)}>
                    <ArrowUp />
                  </button>
                  <button id={`np-move-${id}-down`} className="np-btn small quiet icon" aria-label={`${t.moveDown}: ${c.title}`} title={t.moveDown} disabled={i === meta.chapterOrder.length - 1} onClick={() => void move(id, 1)}>
                    <ArrowDown />
                  </button>
                  <button className="np-btn small quiet icon" aria-label={`${t.manuscript}: ${c.title}`} title={t.manuscript} onClick={() => onOpen(id)}>
                    <PenLine />
                  </button>
                  <button
                    className="np-btn small quiet"
                    aria-label={`${t.removeChapter}: ${c.title}`}
                    title={t.removeChapter}
                    disabled={meta.chapterOrder.length <= 1}
                    onClick={() => void mutateMeta((m) => removeChapterFromOrder(m, id))}
                  >
                    <Trash2 /> <span className="hide-narrow-inline">{t.removeLabel}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
        {removed.length > 0 && (
          <section>
            <h2 style={{ fontSize: 15, marginBottom: 8 }}>{t.removedChapters}</h2>
            <ul className="np-list">
              {removed.map((c) => (
                <li key={c.id} className="np-entry" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <span>{c.title}</span>
                  <span style={{ display: "flex", gap: 6 }}>
                    <button className="np-btn small" onClick={() => void mutateMeta((m) => ({ ...m, chapterOrder: [...m.chapterOrder, c.id] }))}>
                      <Undo2 /> {t.restore}
                    </button>
                    <button className="np-btn small quiet danger" onClick={() => setDeleting({ id: c.id, title: c.title })} aria-label={`${t.deleteForever}: ${c.title}`}>
                      <Trash2 /> {t.deleteForever}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {deleting && (
          <ConfirmDeleteDialog
            open
            title={t.deleteChapterTitle(deleting.title)}
            body={t.deleteChapterBody}
            confirmLabel={t.deleteForever}
            cancelLabel={t.cancel}
            onCancel={() => setDeleting(null)}
            onConfirm={async () => {
              const r = await onDeleteChapter(deleting.id);
              setDeleting(null);
              setAnnounce(r.leftover ? t.deleteLeftover(r.leftover) : t.deleted);
            }}
          />
        )}
      </div>
    </div>
  );
}

function Blur({ value, onCommit, multiline, placeholder }: { value: string; onCommit(v: string): unknown; multiline?: boolean; placeholder?: string }) {
  const [v, setV] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setV(value);
  }
  const commit = () => {
    if (v !== value) void onCommit(v.trim());
  };
  return multiline ? (
    <textarea className="np-textarea" rows={2} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} maxLength={2000} />
  ) : (
    <input
      className="np-input"
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      maxLength={300}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

// ---------------------------------------------------------------- bible

const KINDS: BibleKind[] = ["character", "place", "rule", "style", "event", "thread"];

export function BibleView({
  meta,
  bible,
  chapterId,
  mutateBible,
  mutateMeta,
}: {
  meta: ProjectMeta;
  bible: StoryBibleDoc;
  chapterId: Id | null;
  mutateBible(fn: (b: StoryBibleDoc) => StoryBibleDoc): Promise<StoryBibleDoc | null>;
  mutateMeta(fn: (m: ProjectMeta) => ProjectMeta): Promise<ProjectMeta | null>;
}) {
  const { t } = useStudio();
  const [kind, setKind] = useState<BibleKind | "all">("all");
  const [editing, setEditing] = useState<Id | null>(null);
  const list = bible.entries.filter((e) => kind === "all" || e.kind === kind);
  const refs = chapterId ? meta.chapters[chapterId]?.bibleRefs ?? [] : [];
  const chapterNo = chapterId ? meta.chapterOrder.indexOf(chapterId) + 1 : 0;

  const update = (id: Id, patch: Partial<BibleEntry>) =>
    mutateBible((b) => {
      const before = b.entries.find((e) => e.id === id);
      const entries = b.entries.map((e) => (e.id === id ? { ...e, ...patch, updatedAt: new Date().toISOString() } : e));
      // A change to a fixed / author fact flags the chapters that use it; text is never rewritten.
      const factChanged = before && (before.locked || patch.locked) && ("summary" in patch || "details" in patch || "name" in patch);
      const flagged = factChanged ? meta.chapterOrder.filter((cid) => meta.chapters[cid].bibleRefs.includes(id)) : [];
      return { ...b, entries, needsCheck: [...new Set([...b.needsCheck, ...flagged])] };
    });

  return (
    <div className="np-view">
      <div className="np-view-inner">
        <header>
          <h1>{t.bible}</h1>
          <button
            className="np-btn"
            onClick={() => void mutateBible((b) => ({ ...b, entries: [newBibleEntry(kind === "all" ? "character" : kind, t.name), ...b.entries] }))}
          >
            <Plus /> {t.addEntry}
          </button>
        </header>
        {bible.entries.length === 0 && <p style={{ color: "var(--np-ink-2)" }}>{t.bibleEmpty}</p>}
        <div className="np-two">
          <nav className="np-kinds" aria-label={t.bible}>
            {(["all", ...KINDS] as const).map((k) => (
              <button key={k} className="np-chapter" aria-current={kind === k} onClick={() => setKind(k)} style={{ gridTemplateColumns: "1fr auto" }}>
                <span className="t">{k === "all" ? t.kindAll : t.bibleKinds[k]}</span>
                <span className="c">{k === "all" ? bible.entries.length : bible.entries.filter((e) => e.kind === k).length}</span>
              </button>
            ))}
          </nav>
          <ul className="np-list">
            {list.map((e) =>
              editing !== e.id ? (
                <li key={e.id} className="np-entry np-bible-card">
                  <div className="np-bible-row">
                    <span className="np-chip">{t.bibleKinds[e.kind]}</span>
                    <strong className="name">{e.name}</strong>
                    {e.locked && (
                      <span className="np-chip ok">
                        <Lock aria-hidden="true" /> {t.origins.author}
                      </span>
                    )}
                    {!e.locked && e.origin !== "author" && <span className="np-chip accent">{t.origins[e.origin]}</span>}
                    {chapterId && refs.includes(e.id) && <span className="np-chip info">{t.usedInChapterN(chapterNo)}</span>}
                    <span style={{ flex: 1 }} />
                    <button className="np-btn small quiet" onClick={() => setEditing(e.id)} aria-label={`${t.edit}: ${e.name}`}>
                      <PenLine /> {t.edit}
                    </button>
                  </div>
                  {e.summary && <p className="summary">{e.summary}</p>}
                </li>
              ) : (
              <li key={e.id} className="np-entry">
                <h3>
                  <span className="np-chip">{t.bibleKinds[e.kind]}</span>
                  <span className={`np-chip ${e.origin === "author" ? "ok" : e.origin === "ai-suggested" ? "accent" : "info"}`}>
                    {e.locked && <Lock aria-hidden="true" />} {t.origins[e.origin]}
                  </span>
                </h3>
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
                  <label className="np-field">
                    <span>{t.name}</span>
                    <Blur value={e.name} onCommit={(v) => update(e.id, { name: v || e.name })} />
                  </label>
                  <label className="np-field">
                    <span>{t.type}</span>
                    <select className="np-select" value={e.kind} onChange={(ev) => void update(e.id, { kind: ev.target.value as BibleKind })}>
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {t.bibleKinds[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="np-field">
                  <span>{t.summary}</span>
                  <Blur multiline value={e.summary} onCommit={(v) => update(e.id, { summary: v })} />
                </label>
                <label className="np-field">
                  <span>{t.details}</span>
                  <Blur multiline value={e.details} onCommit={(v) => update(e.id, { details: v })} />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
                  <label className="np-check">
                    <input type="checkbox" checked={e.locked} onChange={(ev) => void update(e.id, { locked: ev.target.checked, origin: ev.target.checked ? "author" : e.origin })} />
                    {t.locked}
                  </label>
                  {chapterId && (
                    <label className="np-check">
                      <input
                        type="checkbox"
                        checked={refs.includes(e.id)}
                        onChange={(ev) =>
                          void mutateMeta((m) => {
                            const cur = m.chapters[chapterId].bibleRefs;
                            const next = ev.target.checked ? [...new Set([...cur, e.id])] : cur.filter((x) => x !== e.id);
                            return { ...m, chapters: { ...m.chapters, [chapterId]: { ...m.chapters[chapterId], bibleRefs: next } } };
                          })
                        }
                      />
                      {t.usedInChapterN(chapterNo)}
                    </label>
                  )}
                  <span style={{ flex: 1 }} />
                  <button className="np-btn small primary" onClick={() => setEditing(null)}>
                    <Check /> {t.done}
                  </button>
                  {e.kind === "thread" && chapterId && (
                    <span style={{ display: "inline-flex", gap: 4 }}>
                      {(["setup", "mention", "payoff"] as ThreadBeat[]).map((beat) => (
                        <button
                          key={beat}
                          className="np-btn small"
                          onClick={() =>
                            void mutateBible((b) => ({
                              ...b,
                              threads: [...b.threads.filter((x) => !(x.entryId === e.id && x.chapterId === chapterId)), { id: `${e.id}-${chapterId}`, entryId: e.id, chapterId, beat, note: "" }],
                            }))
                          }
                          aria-pressed={bible.threads.some((x) => x.entryId === e.id && x.chapterId === chapterId && x.beat === beat)}
                        >
                          {t.beats[beat]} ({chapterNo})
                        </button>
                      ))}
                    </span>
                  )}
                </div>
              </li>
              )
            )}
          </ul>
        </div>
        <ThreadTable meta={meta} bible={bible} />
      </div>
    </div>
  );
}

/** Threads by chapter: the same information as a timeline, readable as a table. */
function ThreadTable({ meta, bible }: { meta: ProjectMeta; bible: StoryBibleDoc }) {
  const { t } = useStudio();
  const threads = bible.entries.filter((e) => e.kind === "thread");
  if (!threads.length) return null;
  const symbol: Record<ThreadBeat, string> = { setup: "●", mention: "○", payoff: "◆" };
  return (
    <section className="np-threads" aria-labelledby="np-threads-h">
      <h2 id="np-threads-h" style={{ fontSize: 16, marginBottom: 8 }}>
        {t.threads}
      </h2>
      <table>
        <thead>
          <tr>
            <th scope="col">{t.bibleKinds.thread}</th>
            {meta.chapterOrder.map((id, i) => (
              <th key={id} scope="col" title={meta.chapters[id].title}>
                {i + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {threads.map((e) => {
            const marks = bible.threads.filter((x) => x.entryId === e.id);
            const paid = marks.some((m) => m.beat === "payoff");
            return (
              <tr key={e.id}>
                <th scope="row" style={{ fontWeight: 500 }}>
                  {e.name} {!paid && <span className="np-chip warn">{t.findingKinds.thread}</span>}
                </th>
                {meta.chapterOrder.map((cid) => {
                  const m = marks.find((x) => x.chapterId === cid);
                  return <td key={cid}>{m ? <span title={t.beats[m.beat]}>{symbol[m.beat]} <span className="sr-only">{t.beats[m.beat]}</span></span> : ""}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p style={{ fontSize: 12.5, color: "var(--np-ink-2)", marginTop: 6 }}>
        ● {t.beats.setup} · ○ {t.beats.mention} · ◆ {t.beats.payoff}
      </p>
    </section>
  );
}

// ---------------------------------------------------------------- review

export function ReviewView({
  meta,
  bible,
  reviews,
  headRevisionId,
  currentChapterId,
  aiAvailable,
  onRun,
  onJump,
  onSetState,
  onClearCheck,
  background,
}: {
  meta: ProjectMeta;
  bible: StoryBibleDoc;
  reviews: ReviewRun[];
  headRevisionId: string | null;
  currentChapterId: Id | null;
  aiAvailable: boolean;
  onRun(chapterId: Id): void;
  onJump(chapterId: Id, quote: string): void;
  onSetState(runId: Id, findingId: Id, state: FindingState): void;
  onClearCheck(chapterId: Id): void;
  background?: {
    available: boolean;
    job: BackgroundJobState | null;
    cancelRequested: boolean;
    start(chapterIds: Id[]): Promise<void>;
    cancel(): Promise<void>;
  };
}) {
  const { t, lang } = useStudio();
  const isOutdated = (run: ReviewRun | undefined, cid: Id): boolean =>
    Boolean(
      run &&
        run.status !== "running" &&
        ((currentChapterId === cid && run.revisionId !== headRevisionId) || meta.chapters[cid].updatedAt > (run.finishedAt ?? run.startedAt))
    );
  const bg = background;
  const active = bg?.job && (bg.job.state === "queued" || bg.job.state === "running");
  return (
    <div className="np-view">
      <div className="np-view-inner">
        <ReviewStrip meta={meta} reviews={reviews} isOutdated={isOutdated} />
        <header style={{ order: -1 }}>
          <h1>{t.review}</h1>
          {bg?.available && (
            <button className="np-btn" disabled={Boolean(active)} onClick={() => void bg.start(meta.chapterOrder)}>
              <ScanSearch /> {t.reviewAllBg}
            </button>
          )}
        </header>
        {bg?.available && <p style={{ fontSize: 13, color: "var(--np-ink-2)" }}>{t.reviewAllNote}</p>}
        {bg?.job && (
          <div className={`np-banner ${bg.job.state === "failed" ? "bad" : bg.job.state === "succeeded" ? "info" : "warn"}`} role="status">
            <div className="np-banner-body">
              <strong>
                {bg.cancelRequested && active
                  ? t.aiCancelRequested
                  : { queued: t.bgQueued, running: t.bgRunning, succeeded: t.bgDone, failed: t.bgFailed, cancelled: t.bgCancelled, unknown: t.bgUnknown }[bg.job.state]}
              </strong>
              {bg.job.result?.total ? <span>{t.bgProgress(bg.job.result.done ?? 0, bg.job.result.total)}</span> : null}
              {(bg.job.result?.error?.code || bg.job.error) && (
                <details>
                  <summary style={{ cursor: "pointer", fontSize: 13 }}>Details</summary>
                  <code style={{ fontSize: 12, overflowWrap: "anywhere" }}>{bg.job.result?.error?.code ?? bg.job.error}</code>
                </details>
              )}
            </div>
            {active && (
              <button className="np-btn small" onClick={() => void bg.cancel()} disabled={bg.cancelRequested}>
                <X /> {t.aiCancel}
              </button>
            )}
          </div>
        )}
        <ol className="np-list">
          {meta.chapterOrder.map((cid, i) => {
            const run = reviews.find((r) => r.chapterId === cid);
            const outdated = isOutdated(run, cid);
            const openN = run?.findings.filter((f) => f.state === "open").length ?? 0;
            const stateChip = outdated
              ? <span className="np-chip"><History aria-hidden="true" /> {t.reviewStale}{openN ? ` · ${t.toRecheck(openN)}` : ""}</span>
              : !run
              ? <span className="np-chip"><Circle aria-hidden="true" /> {t.reviewNotRun}</span>
              : run.status === "running"
                ? <span className="np-chip info">{t.reviewRunning}</span>
                : run.status === "no-findings"
                  ? <span className="np-chip ok"><Check /> {t.reviewNoFindings}</span>
                  : run.status === "partial"
                    ? <span className="np-chip warn"><CircleDashed aria-hidden="true" /> {t.reviewPartial}</span>
                  : run.status === "findings"
                    ? <span className="np-chip warn"><AlertTriangle aria-hidden="true" /> {t.openFindings(run.findings.filter((f) => f.state === "open").length)}{outdated ? ` (${t.outdatedShort})` : ""}</span>
                    : <span className="np-chip bad"><AlertTriangle aria-hidden="true" /> {t.reviewFailed}</span>;
            return (
              <li key={cid} className="np-entry">
                <h3>
                  <span>
                    {i + 1}. {meta.chapters[cid].title}
                  </span>
                  {stateChip}
                  {bible.needsCheck.includes(cid) && (
                    <span className="np-chip warn">
                      ⚑ {t.needsCheck}
                      <button className="np-btn small quiet" onClick={() => onClearCheck(cid)} aria-label={`${t.findingStates.resolved}: ${t.needsCheck}`}>
                        <Check />
                      </button>
                    </span>
                  )}
                  <span style={{ flex: 1 }} />
                  {!outdated && (
                    <button className="np-btn small quiet" disabled={!aiAvailable || run?.status === "running"} onClick={() => onRun(cid)}>
                      <ScanSearch /> {t.aiReview}
                    </button>
                  )}
                </h3>
                {run && run.status !== "running" && (
                  <p style={{ fontSize: 12.5 }}>
                    {t.reviewOf("", formatDate(run.finishedAt ?? run.startedAt, lang))}
                    {run.model ? ` · ${run.model}` : ""}
                  </p>
                )}
                {run?.error && <p>{t.errors[run.error.code] ?? run.error.message}</p>}
                {run && run.droppedUnverifiable > 0 && <p style={{ fontSize: 12.5 }}>{t.reviewDropped(run.droppedUnverifiable)}</p>}
                {run?.coverage && run.coverage.reviewed < run.coverage.total && <p style={{ fontSize: 12.5 }}>{t.reviewCoverage(run.coverage.reviewed, run.coverage.total)}</p>}
                {outdated && (
                  <button className="np-btn small primary" style={{ alignSelf: "flex-start" }} disabled={!aiAvailable} onClick={() => onRun(cid)}>
                    <ScanSearch /> {t.reReview}
                  </button>
                )}
                {run?.findings.map((f) => (
                  <div key={f.id} className={`np-entry np-finding${outdated ? " outdated" : ""}`} style={{ background: "var(--np-bg)" }}>
                    <h3 style={{ fontSize: 14 }}>
                      <span className={`np-chip ${outdated ? "" : f.kind === "contradiction" ? "bad" : f.kind === "check" ? "warn" : f.kind === "thread" ? "accent" : "info"}`}>{t.findingKinds[f.kind]}</span>
                      <span className="np-chip">{outdated && f.state === "open" ? t.outdatedShort : t.findingStates[f.state]}</span>
                    </h3>
                    <blockquote>{f.quote}</blockquote>
                    <p>{f.reason}</p>
                    {f.suggestion && <p style={{ fontStyle: "italic" }}>{f.suggestion}</p>}
                    {f.bibleEntryIds.length > 0 && (
                      <p style={{ fontSize: 12.5 }}>
                        {t.aiContextSent}: {bible.entries.filter((e) => f.bibleEntryIds.includes(e.id)).map((e) => e.name).join("、")}
                      </p>
                    )}
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button className="np-btn small" onClick={() => onJump(cid, f.quote)}>
                        {t.jumpTo}
                      </button>
                      {(["accepted", "dismissed", "resolved", "open"] as FindingState[])
                        .filter((s) => s !== f.state && (!outdated || s === "dismissed" || s === "resolved"))
                        .map((s) => (
                          <button key={s} className="np-btn small quiet" onClick={() => onSetState(run.id, f.id, s)}>
                            {s === "dismissed" ? <X /> : s === "open" ? <RotateCcw /> : s === "resolved" ? <CheckCheck /> : <Check />} {t.findingActions[s]}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function ReviewStrip({ meta, reviews, isOutdated }: { meta: ProjectMeta; reviews: ReviewRun[]; isOutdated(run: ReviewRun | undefined, cid: Id): boolean }) {
  const { t } = useStudio();
  const cells = meta.chapterOrder.map((cid) => {
    const run = reviews.find((r) => r.chapterId === cid);
    const stale = isOutdated(run, cid);
    const kind = !run ? "none" : stale ? "stale" : run.status === "findings" ? "findings" : run.status === "no-findings" ? "ok" : run.status === "partial" ? "partial" : run.status === "running" ? "running" : "failed";
    return { cid, kind, open: run?.findings.filter((f) => f.state === "open").length ?? 0 };
  });
  const done = cells.filter((c) => c.kind === "ok" || c.kind === "findings").length;
  const stale = cells.filter((c) => c.kind === "stale").length;
  const open = cells.filter((c) => c.kind !== "stale").reduce((n, c) => n + c.open, 0);
  const label = t.reviewSummary(done, cells.length, open) + (stale ? t.reviewSummaryStale(stale) : "");
  return (
    <div className="np-strip" role="img" aria-label={label}>
      <div className="np-strip-cells" aria-hidden="true">
        {cells.map((c, i) => (
          <span key={c.cid} className={`np-cell ${c.kind}`} title={`${i + 1}. ${meta.chapters[c.cid].title}`}>
            <span className="n">{i + 1}</span>
            {c.kind === "ok" ? "✓" : c.kind === "findings" ? "!" : c.kind === "stale" ? "↻" : c.kind === "partial" ? "◐" : c.kind === "failed" ? "×" : ""}
          </span>
        ))}
      </div>
      <span>{label}</span>
    </div>
  );
}

// ---------------------------------------------------------------- reader

export function ReaderView({ meta, onEdit, startChapterId }: { meta: ProjectMeta; onEdit(id: Id): void; startChapterId: Id | null }) {
  const { env, t, prefs } = useStudio();
  const [bodies, setBodies] = useState<Record<Id, ManuscriptDoc> | null>(null);
  useEffect(() => {
    void env.repo.loadAllBodies(meta).then(setBodies);
  }, [env.repo, meta]);
  useEffect(() => {
    if (bodies && startChapterId) document.getElementById(`np-read-${startChapterId}`)?.scrollIntoView();
  }, [bodies, startChapterId]);
  if (!bodies) return <p style={{ padding: 24 }}>{t.loading}</p>;
  return (
    <div className="np-reader">
      <article className="np-page">
        <h1 style={{ fontFamily: "var(--np-font-serif)", fontSize: 28, margin: "24px 0 8px" }}>{meta.title}</h1>
        {meta.chapterOrder.map((id, i) => (
          <section key={id} id={`np-read-${id}`} aria-labelledby={`np-rh-${id}`}>
            <h2 id={`np-rh-${id}`}>
              {chapterHeading(meta, i, meta.chapters[id].title)}{" "}
              <button className="np-btn small quiet" onClick={() => onEdit(id)} aria-label={`${t.manuscript}: ${meta.chapters[id].title}`}>
                <PenLine />
              </button>
            </h2>
            <div className={`np-prose${prefs.bodyFont === "sans" ? " sans" : ""}`} lang={meta.language}>
              {docToPlainText(bodies[id])
                .split("\n")
                .filter((p) => p.trim())
                .map((p, k) => (
                  <p key={k}>{p}</p>
                ))}
            </div>
          </section>
        ))}
      </article>
    </div>
  );
}

// ---------------------------------------------------------------- history

export function HistoryDialog({
  language,
  currentText,
  open,
  onClose,
  projectId,
  chapterId,
  chapterTitle,
  history,
  headRevisionId,
  onSnapshot,
  onRestore,
}: {
  language: "ja" | "en";
  currentText?: string;
  open: boolean;
  onClose(): void;
  projectId: Id;
  chapterId: Id;
  chapterTitle: string;
  history: RevisionSummary[];
  headRevisionId: string | null;
  onSnapshot(label: string): Promise<void>;
  onRestore(revId: Id): Promise<unknown>;
}) {
  const { env, t, lang } = useStudio();
  const [label, setLabel] = useState("");
  const [preview, setPreview] = useState<{ id: Id; text: string } | null>(null);
  const show = async (id: Id) => {
    const r = await env.repo.loadRevision(projectId, id);
    setPreview({ id, text: r ? docToPlainText(r.doc) : "" });
  };
  return (
    <Dialog open={open} title={`${t.historyTitle} — ${chapterTitle}`} onClose={onClose} wide>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
        <label className="np-field" style={{ flex: 1, minWidth: 200 }}>
          <span>{t.snapshotLabel}</span>
          <input className="np-input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} />
        </label>
        <button
          className="np-btn primary"
          onClick={async () => {
            await onSnapshot(label);
            setLabel("");
          }}
        >
          {t.snapshot}
        </button>
      </div>
      <p style={{ fontSize: 12.5, color: "var(--np-ink-2)" }}>{t.historyPolicy}</p>
      <div className="np-history-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.4fr)", gap: 12 }}>
        <ol className="np-list" style={{ maxHeight: "50vh", overflow: "auto" }}>
          {history.map((h) => (
            <li key={h.id}>
              <button className="np-chapter" aria-current={preview?.id === h.id} onClick={() => void show(h.id)} style={{ gridTemplateColumns: "1fr auto" }}>
                <span className="t">
                  {t.kinds[h.kind]}
                  {h.label && h.kind === "snapshot" ? `: ${h.label}` : ""}
                  {h.id === headRevisionId ? ` · ${t.current}` : ""}
                  <br />
                  <small style={{ color: "var(--np-ink-2)" }}>{formatDate(h.createdAt, lang)}</small>
                </span>
                <span className="c">{language === "en" ? `${formatCount(h.stats.words, lang)} ${t.wordsUnit}` : `${formatCount(h.stats.characters, lang)} ${t.charsUnit}`}</span>
              </button>
            </li>
          ))}
        </ol>
        <div>
          {preview ? (
            <>
              {preview.id !== headRevisionId && currentText !== undefined ? (
                <>
                  <p style={{ fontSize: 12.5, color: "var(--np-ink-2)", margin: "0 0 6px" }}>{t.compareLegend}</p>
                  <div className="np-diff" style={{ maxHeight: "42vh" }} aria-label={t.compareLegend}>
                    {diffSegments(currentText, preview.text, language).map((s, i) =>
                      s.kind === "equal" ? (
                        <span key={i}>{s.text}</span>
                      ) : (
                        <span key={i}>
                          {s.removed && <del>{s.removed}</del>}
                          {s.added && <ins>{s.added}</ins>}
                        </span>
                      )
                    )}
                  </div>
                </>
              ) : (
                <div className="np-diff" style={{ maxHeight: "42vh" }}>
                  {preview.text || "—"}
                </div>
              )}
              {preview.id !== headRevisionId && (
                <>
                  <p style={{ fontSize: 12.5, margin: "8px 0", color: "var(--np-ink-2)" }}>{t.restoreNote}</p>
                  <button className="np-btn" onClick={() => void onRestore(preview.id)}>
                    <Undo2 /> {t.restoreThis}
                  </button>
                </>
              )}
            </>
          ) : null}
        </div>
      </div>
      <span hidden>{chapterId}</span>
    </Dialog>
  );
}

// ---------------------------------------------------------------- export

export function ExportDialog({
  open,
  onClose,
  meta,
  bible,
  beforeExport,
  pendingSuggestions = 0,
}: {
  open: boolean;
  onClose(): void;
  meta: ProjectMeta;
  bible: StoryBibleDoc;
  beforeExport(): Promise<boolean>;
  pendingSuggestions?: number;
}) {
  const { env, t } = useStudio();
  const [bodies, setBodies] = useState<Record<Id, ManuscriptDoc> | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      const ok = await beforeExport();
      const b = await env.repo.loadAllBodies(meta);
      if (cancelled) return;
      setStatus(ok ? null : t.exportUnsaved);
      setBodies(b);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, beforeExport, env.repo, meta, t]);
  const sel = useMemo(() => (bodies ? selectExportChapters(meta, bodies) : null), [bodies, meta]);
  const safe = meta.title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "novel";
  const run = async (kind: "txt" | "md" | "json" | "html") => {
    if (!bodies || !sel) return;
    try {
      if (kind === "txt") await env.saveFile(`${safe}.txt`, exportPlainText(meta, bodies, sel), "text/plain;charset=utf-8");
      if (kind === "md") await env.saveFile(`${safe}.md`, exportMarkdown(meta, bodies, sel), "text/markdown;charset=utf-8");
      if (kind === "json") await env.saveFile(`${safe}.novelpilot.json`, exportProjectFile(meta, bible, bodies), "application/json");
      if (kind === "html") await env.saveFile(`${safe}-print.html`, exportPrintHtml(meta, bodies, sel), "text/html;charset=utf-8");
      setStatus(t.exportDone);
    } catch (e) {
      setStatus(String((e as Error)?.message ?? e));
    }
  };
  return (
    <Dialog open={open} title={t.exportTitle} onClose={onClose}>
      {!bodies ? (
        <p>{t.loading}</p>
      ) : (
        <>
          {sel && sel.skippedEmpty.length > 0 && (
            <p className="np-note warn"><AlertTriangle aria-hidden="true" /> {t.emptyChaptersNamed(sel.skippedEmpty.map((id) => `${meta.chapterOrder.indexOf(id) + 1}. ${meta.chapters[id].title}`).join(", "))}</p>
          )}
          {pendingSuggestions > 0 && <p className="np-note"><Info aria-hidden="true" /> {t.exportPendingAi(pendingSuggestions)}</p>}
          <div className="np-actions-list">
            <button className="np-btn" onClick={() => void run("txt")}>
              <FileDown /> {t.exportTxt}
            </button>
            <button className="np-btn" onClick={() => void run("md")}>
              <FileDown /> {t.exportMd}
            </button>
            <button className="np-btn" onClick={() => void run("json")}>
              <FileDown /> {t.exportJson}
            </button>
            <button className="np-btn" onClick={() => void run("html")}>
              <FileDown /> {t.exportPrint}
            </button>
          </div>
        </>
      )}
      {status && (
        <p role="status" style={{ fontSize: 13.5 }}>
          {status}
        </p>
      )}
    </Dialog>
  );
}
