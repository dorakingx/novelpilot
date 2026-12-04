"use client";

import { AlertTriangle, Check, CircleHelp, Copy, Info, Loader, PenLine, RotateCcw, ScanSearch, Sparkles, Square, Undo2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { changeIds, composeAccepted, diffSegments, type DiffSegment } from "../domain/diff";
import type { AiProposal, BibleEntry, ProjectMeta, ReviewRun } from "../domain/types";
import { useStudio } from "./context";
import { formatDate } from "./i18n";

export interface AiPanelProps {
  meta: ProjectMeta;
  chapterId: string;
  proposals: AiProposal[];
  reviews: ReviewRun[];
  entries: BibleEntry[];
  streaming: Record<string, string>;
  hasSelection: boolean;
  headRevisionId: string | null;
  canUndo: Record<string, boolean>;
  onContinue(instruction: string, length: number): void;
  onRevise(instruction: string): void;
  onReview(): void;
  onCancel(id: string): void;
  onAccept(p: AiProposal, accepted: ReadonlySet<number> | null): void;
  onDismiss(p: AiProposal): void;
  onRetry(p: AiProposal): void;
  onUndo(p: AiProposal): void;
  onOpenReview(): void;
  onJump(quote: string): void;
  onClose?(): void;
  acceptedMap: Record<string, number[]>;
  /** Id of the suggestion currently shown inside the manuscript (with the accept bar), if any. */
  inlineId?: string | null;
  onToggleChange(proposalId: string, changeId: number): void;
}

export function AiPanel(props: AiPanelProps) {
  const { env, t, lang } = useStudio();
  const [instruction, setInstruction] = useState("");
  const language = props.meta.language;
  const [length, setLength] = useState(language === "ja" ? 400 : 200);
  const disabled = !env.llm;
  const chapterNo = (id: string) => props.meta.chapterOrder.indexOf(id) + 1;
  const chapterLabel = (id: string) => `${chapterNo(id)}. ${props.meta.chapters[id]?.title ?? ""}`;
  const refs = props.meta.chapters[props.chapterId]?.bibleRefs ?? [];
  const sentNames = props.entries.filter((e) => refs.includes(e.id)).map((e) => e.name);
  const running = props.proposals.some((p) => p.job.status === "running" || p.job.status === "cancel-requested");
  const latestReview = props.reviews.find((r) => r.chapterId === props.chapterId);

  // Live work first (running, then the suggestion shown in the text), so it is never folded under "Earlier".
  const rank = (p: AiProposal) => (p.job.status === "running" || p.job.status === "cancel-requested" ? 0 : p.id === props.inlineId ? 1 : 2);
  const visible = props.proposals
    .filter((p) => p.state === "pending" || p.state === "conflict" || p.job.status === "running" || props.canUndo[p.id])
    .slice(0, 12)
    .sort((a, b) => rank(a) - rank(b));

  return (
    <div className="np-panel">
      <div className="np-pane-head" style={{ padding: "10px 0 0" }}>
        <h2>{t.ai}</h2>
        {props.onClose && (
          <button className="np-btn quiet icon small show-drawer" aria-label={t.close} onClick={props.onClose}>
            <X />
          </button>
        )}
      </div>
      {disabled ? (
        <div className="np-banner warn">{t.aiDisabledNoAdapter}</div>
      ) : (
        <>
          <label className="np-field">
            <span>{t.aiInstruction}</span>
            <textarea
              className="np-textarea"
              rows={2}
              value={instruction}
              placeholder={t.aiInstructionPlaceholder}
              onChange={(e) => setInstruction(e.target.value)}
              maxLength={500}
            />
          </label>
          <div className="np-actions-list">
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <button className={`np-btn${props.inlineId ? "" : " primary"}`} style={{ flex: 1 }} onClick={() => props.onContinue(instruction, length)} disabled={running}>
                <Sparkles /> {t.aiContinue}
              </button>
              <label className="sr-only" htmlFor="np-len">
                {t.aiTarget}
              </label>
              <select id="np-len" className="np-select" style={{ width: "auto" }} value={length} onChange={(e) => setLength(Number(e.target.value))} title={t.aiTarget}>
                {(language === "ja" ? [200, 400, 800, 1500] : [100, 200, 400, 800]).map((n) => (
                  <option key={n} value={n}>
                    ~{n}
                    {language === "ja" ? "字" : "w"}
                  </option>
                ))}
              </select>
            </div>
            <button className="np-btn" onClick={() => props.onRevise(instruction)} disabled={running || !props.hasSelection} title={props.hasSelection ? "" : t.aiNeedsSelection}>
              <PenLine /> {t.aiRevise}
            </button>
            {!props.hasSelection && (
              <span className="np-meta" style={{ fontSize: 12.5, color: "var(--np-ink-2)" }}>
                {t.aiNeedsSelection}
              </span>
            )}
            <button className="np-btn" onClick={props.onReview} disabled={latestReview?.status === "running"}>
              <ScanSearch /> {t.aiReview}
            </button>
          </div>
          <details className="np-fold">
            <summary>
              <Info aria-hidden="true" /> {t.whatsSent}
            </summary>
            <p>
              {t.aiWhere(env.llm!.label)}
              <br />
              {t.aiContextSent}: {sentNames.length ? sentNames.join("、") : t.aiNoContext}
              <br />
              {t.aiCostNote}
            </p>
          </details>
        </>
      )}

      {latestReview && <ReviewSummary run={latestReview} headRevisionId={props.headRevisionId} onOpen={props.onOpenReview} />}

      <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {visible.length === 0 && !disabled && <p style={{ fontSize: 13.5, color: "var(--np-ink-2)" }}>{t.aiEmpty}</p>}
        {visible.slice(0, 2).map((p) => (
          <ProposalCard
            key={p.id}
            p={p}
            chapterLabel={chapterLabel(p.target.chapterId)}
            otherChapter={p.target.chapterId !== props.chapterId}
            streaming={props.streaming[p.id]}
            stale={p.target.chapterId === props.chapterId && p.target.baseRevisionId !== props.headRevisionId}
            canUndo={Boolean(props.canUndo[p.id])}
            language={language}
            uiLang={lang}
            onCancel={props.onCancel}
            onAccept={props.onAccept}
            onDismiss={props.onDismiss}
            onRetry={props.onRetry}
            onUndo={props.onUndo}
            acceptedIds={props.acceptedMap[p.id]}
            onToggleChange={props.onToggleChange}
            inline={p.id === props.inlineId}
          />
        ))}
        {visible.length > 2 && (
          <details className="np-fold">
            <summary>{t.earlier(visible.length - 2)}</summary>
        {visible.slice(2).map((p) => (
          <ProposalCard
            key={p.id}
            p={p}
            chapterLabel={chapterLabel(p.target.chapterId)}
            otherChapter={p.target.chapterId !== props.chapterId}
            streaming={props.streaming[p.id]}
            stale={p.target.chapterId === props.chapterId && p.target.baseRevisionId !== props.headRevisionId}
            canUndo={Boolean(props.canUndo[p.id])}
            language={language}
            uiLang={lang}
            onCancel={props.onCancel}
            onAccept={props.onAccept}
            onDismiss={props.onDismiss}
            onRetry={props.onRetry}
            onUndo={props.onUndo}
            acceptedIds={props.acceptedMap[p.id]}
            onToggleChange={props.onToggleChange}
          />
        ))}
          </details>
        )}
      </div>
    </div>
  );
}

function ReviewSummary({ run, headRevisionId, onOpen }: { run: ReviewRun; headRevisionId: string | null; onOpen(): void }) {
  const { t } = useStudio();
  const open = run.findings.filter((f) => f.state === "open").length;
  const outdated = run.revisionId !== headRevisionId && run.status !== "running";
  const label =
    run.status === "running"
      ? t.reviewRunning
      : run.status === "failed" || run.status === "unknown" || run.status === "cancelled"
        ? t.reviewFailed
        : run.status === "no-findings"
          ? t.reviewNoFindings
          : run.status === "partial"
            ? t.reviewPartial
            : t.openFindings(open);
  const tone = run.status === "failed" || run.status === "unknown" ? "bad" : run.status === "no-findings" ? "ok" : run.status === "running" ? "info" : "warn";
  return (
    <div className="np-proposal">
      <header>
        {outdated ? (
          <span className="np-chip">{t.reviewStale}{open ? ` · ${t.toRecheck(open)}` : ""}</span>
        ) : (
          <span className={`np-chip ${tone}`}>{label}</span>
        )}
      </header>
      {run.status === "running" && (
        <div className="np-progress" role="progressbar" aria-label={t.reviewRunning}>
          <span />
        </div>
      )}
      {run.error && <p style={{ fontSize: 13 }}>{t.errors[run.error.code] ?? run.error.message}</p>}
      {(run.status === "findings" || run.status === "no-findings" || run.status === "partial") && (
        <button className="np-btn small" onClick={onOpen}>
          {t.review} →
        </button>
      )}
    </div>
  );
}

function DiffView({ segments, accepted, toggle, label }: { segments: DiffSegment[]; accepted: Set<number>; toggle(id: number): void; label: string }) {
  let n = 0;
  return (
    <div className="np-diff" aria-label={label}>
      {segments.map((s, i) => {
        if (s.kind === "equal") return <span key={i}>{s.text}</span>;
        n++;
        const on = accepted.has(s.id);
        return (
          <span key={i} className={`chg${on ? "" : " rejected"}`}>
            <button
              type="button"
              className="toggle"
              aria-pressed={on}
              onClick={() => toggle(s.id)}
              title={on ? "✓" : "✗"}
              aria-label={`${n}: ${s.removed ? `− ${s.removed}` : ""} ${s.added ? `+ ${s.added}` : ""}`}
            >
              <span className="mark">{n}</span>
              {s.removed && <del>{s.removed}</del>}
              {s.added && <ins>{s.added}</ins>}
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** Large, touch-friendly list of the same changes: "1  stood → hung  ✓". */
function ChangeChips({ segments, accepted, toggle }: { segments: DiffSegment[]; accepted: Set<number>; toggle(id: number): void }) {
  const changes = segments.filter((s): s is Extract<DiffSegment, { kind: "change" }> => s.kind === "change");
  if (changes.length < 2) return null;
  return (
    <ul className="np-change-list">
      {changes.map((c, i) => {
        const on = accepted.has(c.id);
        return (
          <li key={c.id}>
            <button type="button" className={`np-change${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(c.id)}>
              <span className="n">{i + 1}</span>
              <span className="what">
                {c.removed && <del>{c.removed.trim() || "␣"}</del>}
                {c.removed && c.added && " → "}
                {c.added && <ins>{c.added.trim() || "␣"}</ins>}
              </span>
              <span className="state" aria-hidden="true">{on ? "✓" : "—"}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ProposalCard({
  p,
  chapterLabel,
  otherChapter,
  streaming,
  stale,
  canUndo,
  language,
  uiLang,
  onCancel,
  onAccept,
  onDismiss,
  onRetry,
  onUndo,
  acceptedIds,
  onToggleChange,
  inline = false,
}: Pick<AiPanelProps, "onCancel" | "onAccept" | "onDismiss" | "onRetry" | "onUndo" | "onToggleChange"> & {
  acceptedIds?: number[];
  /** This suggestion is shown inside the manuscript with the accept bar: keep the card to one line. */
  inline?: boolean;
  p: AiProposal;
  chapterLabel: string;
  otherChapter: boolean;
  streaming?: string;
  stale: boolean;
  canUndo: boolean;
  language: "ja" | "en";
  uiLang: "ja" | "en";
}) {
  const { t } = useStudio();
  const segments = useMemo(
    () => (p.kind === "revise" && p.proposedText ? diffSegments(p.target.sourceText, p.proposedText, language) : []),
    [p.kind, p.proposedText, p.target.sourceText, language]
  );
  const ids = useMemo(() => changeIds(segments), [segments]);
  const accepted = useMemo(() => new Set(acceptedIds ?? ids), [acceptedIds, ids]);
  const status = p.job.status;
  const title = `${p.kind === "continue" ? t.aiContinue : t.aiRevise}${otherChapter ? ` · ${chapterLabel}` : ""}`;
  const toggle = (id: number) => onToggleChange(p.id, id);
  const copy = () => void navigator.clipboard?.writeText(p.proposedText ?? "").catch(() => undefined);

  return (
    <article className="np-proposal" aria-label={title}>
      <header>
        <strong>{title}</strong>
        {status === "running" && <span className="np-chip info"><Loader aria-hidden="true" /> {t.aiRunning}</span>}
        {status === "cancel-requested" && <span className="np-chip warn">{t.aiCancelRequested}</span>}
        {status === "cancelled" && <span className="np-chip">{t.aiCancelled}</span>}
        {status === "failed" && <span className="np-chip bad"><AlertTriangle aria-hidden="true" /> {t.aiFailed}</span>}
        {status === "unknown" && <span className="np-chip warn"><CircleHelp aria-hidden="true" /> {t.aiUnknown}</span>}
        {p.state === "conflict" && <span className="np-chip bad"><AlertTriangle aria-hidden="true" /> {t.aiConflict}</span>}
        {p.notes?.includes("cut-off") && <span className="np-chip warn"><AlertTriangle aria-hidden="true" /> {t.aiCutOff}</span>}
      </header>
      <span className="np-meta">
        {formatDate(p.createdAt, uiLang)}
        {p.job.model ? ` · ${p.job.model}` : p.job.adapter ? ` · ${p.job.adapter}` : ""}
        {stale && !inline && p.state === "pending" && status === "succeeded" ? ` · ${t.aiStale}` : ""}
      </span>
      {(status === "running" || status === "cancel-requested") && (
        <>
          <div className="np-progress" role="progressbar" aria-label={t.aiRunning}>
            <span />
          </div>
          {streaming && (
            <div className="np-diff" aria-hidden="true">
              {streaming}
            </div>
          )}
          <button className="np-btn small" onClick={() => onCancel(p.id)} disabled={status === "cancel-requested"}>
            <Square /> {t.aiCancel}
          </button>
        </>
      )}
      {(status === "failed" || status === "unknown" || status === "cancelled") && (
        <>
          {p.job.error && <p style={{ fontSize: 13.5 }}>{p.job.error.code === "cancelled" ? t.textUnchanged : t.errors[p.job.error.code] ?? p.job.error.message}</p>}
          {p.job.error?.code === "quota" && <p style={{ fontSize: 12.5, color: "var(--np-ink-2)" }}>{t.aiQuotaHelp}</p>}
          {p.job.error?.code === "bad-output" && t.badOutputReason[p.job.error.message] && (
            <p style={{ fontSize: 12.5, color: "var(--np-ink-2)" }}>{t.badOutputReason[p.job.error.message]}</p>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {p.job.error?.code !== "quota" && p.job.error?.code !== "auth" && (
              <button className="np-btn small" onClick={() => onRetry(p)}>
                <RotateCcw /> {t.aiRetry}
              </button>
            )}
            <button className="np-btn small quiet" onClick={() => onDismiss(p)}>
              <X /> {t.aiDismiss}
            </button>
          </div>
        </>
      )}
      {inline && status === "succeeded" && p.proposedText && p.state === "pending" && (
        <>
          <p style={{ fontSize: 13.5, margin: 0 }}>{p.kind === "revise" ? t.shownInText(ids.length) : t.continueShownInText}</p>
          {p.kind === "revise" && (
            <details className="np-fold">
              <summary>{t.details}</summary>
              <DiffView segments={segments} accepted={accepted} toggle={toggle} label={title} />
              <ChangeChips segments={segments} accepted={accepted} toggle={toggle} />
            </details>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="np-btn small quiet" onClick={copy}>
              <Copy /> {t.aiCopy}
            </button>
            <button className="np-btn small quiet" onClick={() => onRetry(p)}>
              <RotateCcw /> {t.aiRetry}
            </button>
          </div>
        </>
      )}
      {!inline && status === "succeeded" && p.proposedText && p.state !== "accepted" && p.state !== "partially-accepted" && (
        <>
          {p.kind === "revise" ? (
            <>
              <span className="np-meta">
                {t.aiChangeCount(ids.length)}
                {ids.length > 1 ? ` · ${t.tapToExclude}` : ""} · {t.formattingKept}
              </span>
              <DiffView segments={segments} accepted={accepted} toggle={toggle} label={title} />
              <ChangeChips segments={segments} accepted={accepted} toggle={toggle} />
            </>
          ) : (
            <div className="np-diff">
              <ins>{p.proposedText}</ins>
            </div>
          )}
          {p.state === "conflict" && <p style={{ fontSize: 13.5 }}>{t.aiConflictHelp}</p>}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {p.state !== "conflict" &&
              (p.kind === "revise" ? (
                <>
                  <button className="np-btn small primary" onClick={() => onAccept(p, null)}>
                    <Check /> {t.aiAcceptAll}
                  </button>
                  {ids.length > 1 && accepted.size > 0 && accepted.size < ids.length && (
                    <button className="np-btn small" onClick={() => onAccept(p, accepted)}>
                      <Check /> {t.acceptCount(accepted.size, ids.length)}
                    </button>
                  )}
                </>
              ) : (
                <button className="np-btn small primary" onClick={() => onAccept(p, null)}>
                  <Check /> {t.aiInsert}
                </button>
              ))}
            <button className="np-btn small quiet" onClick={copy}>
              <Copy /> {t.aiCopy}
            </button>
            <button className="np-btn small quiet" onClick={() => onRetry(p)}>
              <RotateCcw /> {t.aiRetry}
            </button>
            <button className="np-btn small quiet" onClick={() => onDismiss(p)}>
              <X /> {t.aiDismiss}
            </button>
          </div>
          {otherChapter && p.state !== "conflict" && <span className="np-meta">→ {chapterLabel}</span>}
        </>
      )}
      {(p.state === "accepted" || p.state === "partially-accepted") && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className="np-chip ok">
            <Check /> {t.aiAccepted}
          </span>
          {canUndo && (
            <button className="np-btn small" onClick={() => onUndo(p)}>
              <Undo2 /> {t.aiUndoAccept}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function composeForAccept(p: AiProposal, language: "ja" | "en", accepted: ReadonlySet<number> | null) {
  const segments = diffSegments(p.target.sourceText, p.proposedText ?? "", language);
  const ids = changeIds(segments);
  const set = accepted ?? new Set(ids);
  return { segments, accepted: set, partial: set.size < ids.length, text: composeAccepted(segments, set) };
}
