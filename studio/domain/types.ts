/**
 * NovelPilot studio domain model (schema v1).
 *
 * Storage layout (see docs/architecture.md):
 *   p/{projectId}/meta            ProjectMeta        small, conditional (etag)
 *   p/{projectId}/bible           StoryBibleDoc      small, conditional
 *   p/{projectId}/ch/{chapterId}  ChapterHead        small, conditional — points at the current revision
 *   p/{projectId}/rev/{revId}     Revision           immutable object (the chapter body)
 *   p/{projectId}/ai              AiState            proposals + review runs, conditional
 */

export const STUDIO_SCHEMA_VERSION = 1 as const;

export type Id = string;
export type WorkLanguage = "ja" | "en";
export type UiLanguage = "ja" | "en";

/** Minimal manuscript document (ProseMirror JSON subset). The single source of truth for a chapter body. */
export type ManuscriptMark = { type: "bold" | "italic" };
export type ManuscriptText = { type: "text"; text: string; marks?: ManuscriptMark[] };
export type ManuscriptHardBreak = { type: "hardBreak" };
export type ManuscriptInline = ManuscriptText | ManuscriptHardBreak;
export type ManuscriptParagraph = { type: "paragraph"; content?: ManuscriptInline[] };
export type ManuscriptHeading = { type: "heading"; attrs: { level: 2 | 3 }; content?: ManuscriptInline[] };
export type ManuscriptRule = { type: "horizontalRule" };
export type ManuscriptBlock = ManuscriptParagraph | ManuscriptHeading | ManuscriptRule;
export interface ManuscriptDoc {
  type: "doc";
  content: ManuscriptBlock[];
}

export type ChapterStatus = "idea" | "drafting" | "revising" | "done";

export interface ChapterMeta {
  id: Id;
  title: string;
  synopsis: string;
  pov: string;
  status: ChapterStatus;
  /** Bible entry ids the author chose as context for this chapter. */
  bibleRefs: Id[];
  /** Cached stats of the head revision (for shelf / outline; recomputed on save). */
  stats: TextStats;
  updatedAt: string;
}

export interface CoverStyle {
  hue: number;
  pattern: "lines" | "grid" | "arcs" | "plain";
}

export interface ProjectMeta {
  schemaVersion: typeof STUDIO_SCHEMA_VERSION;
  id: Id;
  title: string;
  logline: string;
  language: WorkLanguage;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  /** Stable chapter ids in reading order. Display numbers are derived from this order only. */
  chapterOrder: Id[];
  chapters: Record<Id, ChapterMeta>;
  cover: CoverStyle;
  /** Samples live in their own namespace and are never mixed with real work. */
  sample: boolean;
}

export interface TextStats {
  /** Visible characters excluding whitespace, counted by grapheme cluster. */
  characters: number;
  /** Whitespace-separated words (meaningful for English). */
  words: number;
  paragraphs: number;
}

export type RevisionKind =
  | "autosave"
  | "snapshot"
  | "before-ai"
  | "ai-accept"
  | "restore"
  | "import"
  | "before-structure";

export interface Revision {
  id: Id;
  projectId: Id;
  chapterId: Id;
  parentId: Id | null;
  kind: RevisionKind;
  label?: string;
  createdAt: string;
  doc: ManuscriptDoc;
  stats: TextStats;
}

export interface RevisionSummary {
  id: Id;
  parentId: Id | null;
  kind: RevisionKind;
  label?: string;
  createdAt: string;
  stats: TextStats;
}

export interface ChapterHead {
  projectId: Id;
  chapterId: Id;
  headRevisionId: Id | null;
  /** Newest first. Autosaves are thinned (see retention in repository.ts); snapshots are kept. */
  history: RevisionSummary[];
}

// ---------------------------------------------------------------- Story bible

export type BibleKind = "character" | "place" | "rule" | "style" | "event" | "thread";
/** Who said this is true: the author (fixed), an AI suggestion, or extracted from the manuscript. */
export type BibleOrigin = "author" | "ai-suggested" | "extracted";

export interface BibleEntry {
  id: Id;
  kind: BibleKind;
  name: string;
  summary: string;
  details: string;
  origin: BibleOrigin;
  /** Author-confirmed facts the AI must not contradict. */
  locked: boolean;
  updatedAt: string;
}

export type ThreadBeat = "setup" | "mention" | "payoff";
export interface ThreadMark {
  id: Id;
  entryId: Id;
  chapterId: Id;
  beat: ThreadBeat;
  note: string;
}

export interface StoryBibleDoc {
  projectId: Id;
  entries: BibleEntry[];
  threads: ThreadMark[];
  /** Chapters whose context changed after a locked/author entry was edited. */
  needsCheck: Id[];
}

// ---------------------------------------------------------------- AI proposals & review

export type AiTaskKind = "continue" | "revise" | "review";

export type JobStatus =
  | "queued"
  | "running"
  | "cancel-requested"
  | "cancelled"
  | "failed"
  | "succeeded"
  /** The page reloaded or lost connection before an answer arrived; the outcome is unknown. */
  | "unknown";

export type AiErrorCode =
  | "auth"
  | "quota"
  | "model"
  | "network"
  | "timeout"
  | "rate-limit"
  | "cancelled"
  | "bad-output"
  | "unavailable"
  | "unknown";

export interface AiErrorInfo {
  code: AiErrorCode;
  message: string;
  retryable: boolean;
}

export interface AiTarget {
  projectId: Id;
  chapterId: Id;
  /** Head revision the request text was taken from (saved before sending). */
  baseRevisionId: Id;
  /** Text offsets (studio plain-text rule: blocks joined by "\n") in that revision. For "continue" from == to. */
  from: number;
  to: number;
  /** Exact text of the range when sent ("continue": up to 80 characters before the insert point), and its hash. */
  sourceText: string;
  sourceHash: string;
  /** The source text occurred exactly once when the proposal was made (allows relocating it later). */
  sourceUnique?: boolean;
}

export type ProposalState = "pending" | "accepted" | "partially-accepted" | "dismissed" | "conflict";

export interface AiProposal {
  id: Id;
  kind: Exclude<AiTaskKind, "review">;
  target: AiTarget;
  instruction: string;
  /** Bible entries actually sent as context. */
  contextEntryIds: Id[];
  job: { status: JobStatus; startedAt: string; finishedAt?: string; attempts: number; error?: AiErrorInfo; model?: string; adapter: string };
  proposedText?: string;
  notes?: string[];
  state: ProposalState;
  /** Revision created by accepting (for undo / history). */
  appliedRevisionId?: Id;
  createdAt: string;
}

export type FindingKind = "contradiction" | "check" | "style" | "thread";
export type FindingState = "open" | "accepted" | "dismissed" | "resolved";

export interface ReviewFinding {
  id: Id;
  kind: FindingKind;
  quote: string;
  reason: string;
  suggestion?: string;
  bibleEntryIds: Id[];
  state: FindingState;
}

export type ReviewStatus = "running" | "failed" | "no-findings" | "findings" | "partial" | "cancelled" | "unknown";

export interface ReviewRun {
  id: Id;
  projectId: Id;
  chapterId: Id;
  revisionId: Id;
  status: ReviewStatus;
  startedAt: string;
  finishedAt?: string;
  findings: ReviewFinding[];
  /** Findings dropped because their quote is not in the chapter text. */
  droppedUnverifiable: number;
  /** Characters actually sent for review vs. chapter length; a partial review is never "no findings". */
  coverage?: { reviewed: number; total: number };
  error?: AiErrorInfo;
  adapter: string;
  model?: string;
}

export interface AiState {
  projectId: Id;
  proposals: AiProposal[];
  reviews: ReviewRun[];
}

// ---------------------------------------------------------------- Per-device preferences (not synced)

export interface ResumePoint {
  chapterId: Id;
  selectionFrom?: number;
  scrollRatio?: number;
  at: string;
}

export interface StudioPrefs {
  uiLanguage: UiLanguage;
  theme: "system" | "light" | "dark";
  fontSize: number;
  lineHeight: number;
  measure: "narrow" | "normal" | "wide";
  bodyFont: "serif" | "sans";
}
