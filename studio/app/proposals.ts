import { now } from "../domain/project";
import { newId, textHash } from "../domain/text";
import type { AiErrorInfo, AiProposal, AiState, AiTarget, Id, ReviewRun } from "../domain/types";
import type { StudioRepository } from "../storage/repository";

export const ANCHOR_CHARS = 80;
const MAX_KEPT = 60;

export function makeTarget(input: {
  projectId: Id;
  chapterId: Id;
  baseRevisionId: Id;
  text: string;
  from: number;
  to: number;
  kind: AiProposal["kind"];
}): AiTarget {
  const sourceText = input.kind === "continue" ? input.text.slice(Math.max(0, input.from - ANCHOR_CHARS), input.from) : input.text.slice(input.from, input.to);
  const first = sourceText ? input.text.indexOf(sourceText) : -1;
  const sourceUnique = first >= 0 && input.text.indexOf(sourceText, first + 1) < 0;
  return {
    sourceUnique,
    projectId: input.projectId,
    chapterId: input.chapterId,
    baseRevisionId: input.baseRevisionId,
    from: input.from,
    to: input.to,
    sourceText,
    sourceHash: textHash(sourceText),
  };
}

/**
 * Where does this proposal apply in the chapter's *current* text? Returns the start offset, or null when
 * the original text is gone (a conflict the author must resolve). The chapter is the proposal's own one;
 * the caller never passes another chapter's text.
 */
export function locateTarget(p: Pick<AiProposal, "kind" | "target">, currentText: string): { start: number; end: number } | null {
  const t = p.target;
  if (textHash(t.sourceText) !== t.sourceHash) return null;
  if (p.kind === "continue") {
    const anchor = t.sourceText;
    if (currentText.slice(t.from - anchor.length, t.from) === anchor && t.from <= currentText.length) return { start: t.from, end: t.from };
    if (!anchor) return t.from <= currentText.length ? { start: t.from, end: t.from } : null;
    if (!t.sourceUnique) return null;
    const first = currentText.indexOf(anchor);
    if (first < 0 || currentText.indexOf(anchor, first + 1) >= 0) return null;
    return { start: first + anchor.length, end: first + anchor.length };
  }
  if (currentText.slice(t.from, t.to) === t.sourceText) return { start: t.from, end: t.to };
  if (!t.sourceText || !t.sourceUnique) return null;
  const first = currentText.indexOf(t.sourceText);
  if (first < 0 || currentText.indexOf(t.sourceText, first + 1) >= 0) return null;
  return { start: first, end: first + t.sourceText.length };
}

function trim(state: AiState): AiState {
  const keep = (list: { state?: string; job?: { status: string } }[]) => list.length > MAX_KEPT;
  if (keep(state.proposals)) state.proposals = state.proposals.slice(0, MAX_KEPT);
  if (state.reviews.length > MAX_KEPT) state.reviews = state.reviews.slice(0, MAX_KEPT);
  return state;
}

export async function recordProposal(repo: StudioRepository, p: Omit<AiProposal, "id" | "createdAt" | "state">): Promise<AiProposal> {
  const proposal: AiProposal = { ...p, id: newId("ai"), createdAt: now(), state: "pending" };
  await repo.updateAi(p.target.projectId, (s) => trim({ ...s, proposals: [proposal, ...s.proposals] }));
  return proposal;
}

export async function patchProposal(repo: StudioRepository, projectId: Id, id: Id, patch: (p: AiProposal) => AiProposal): Promise<AiProposal | null> {
  let out: AiProposal | null = null;
  await repo.updateAi(projectId, (s) => ({
    ...s,
    proposals: s.proposals.map((p) => {
      if (p.id !== id) return p;
      out = patch(p);
      return out;
    }),
  }));
  return out;
}

export function finishJob(p: AiProposal, r: { text?: string; error?: AiErrorInfo; model?: string; attempts: number; cutOff?: boolean }): AiProposal {
  const failed = Boolean(r.error);
  return {
    ...p,
    proposedText: r.text,
    notes: r.cutOff ? ["cut-off"] : p.notes,
    job: {
      ...p.job,
      status: failed ? (r.error!.code === "cancelled" ? "cancelled" : "failed") : "succeeded",
      finishedAt: now(),
      attempts: r.attempts,
      error: r.error,
      model: r.model,
    },
  };
}

export async function recordReview(repo: StudioRepository, run: ReviewRun): Promise<void> {
  await repo.updateAi(run.projectId, (s) => trim({ ...s, reviews: [run, ...s.reviews.filter((r) => r.id !== run.id)] }));
}

/**
 * After a reload, requests that were in flight in this browser have no live connection any more. Their
 * outcome is unknown: they are shown as such (never as failed or successful) and are not re-sent.
 */
export function markInterrupted(state: AiState, inFlightHere: ReadonlySet<Id>): AiState {
  let changed = false;
  const proposals = state.proposals.map((p) => {
    if ((p.job.status === "running" || p.job.status === "queued" || p.job.status === "cancel-requested") && !inFlightHere.has(p.id)) {
      changed = true;
      return { ...p, job: { ...p.job, status: p.job.status === "cancel-requested" ? ("cancelled" as const) : ("unknown" as const) } };
    }
    return p;
  });
  const reviews = state.reviews.map((r) => {
    if (r.status === "running" && !inFlightHere.has(r.id)) {
      changed = true;
      return { ...r, status: "unknown" as const };
    }
    return r;
  });
  return changed ? { ...state, proposals, reviews } : state;
}
