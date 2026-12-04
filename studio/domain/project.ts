import { computeStats, newId } from "./text";
import {
  STUDIO_SCHEMA_VERSION,
  type BibleEntry,
  type ChapterMeta,
  type CoverStyle,
  type Id,
  type ProjectMeta,
  type StoryBibleDoc,
  type WorkLanguage,
} from "./types";

export const now = () => new Date().toISOString();

const PATTERNS: CoverStyle["pattern"][] = ["lines", "grid", "arcs", "plain"];

export function coverFor(seed: string): CoverStyle {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return { hue: h % 360, pattern: PATTERNS[h % PATTERNS.length] };
}

export function newChapterMeta(title: string): ChapterMeta {
  return {
    id: newId("ch"),
    title,
    synopsis: "",
    pov: "",
    status: "idea",
    bibleRefs: [],
    stats: computeStats(""),
    updatedAt: now(),
  };
}

export function createProjectMeta(input: {
  title: string;
  language: WorkLanguage;
  logline?: string;
  chapterTitles?: string[];
  sample?: boolean;
}): ProjectMeta {
  const id = newId(input.sample ? "sample" : "p");
  const titles = input.chapterTitles?.length ? input.chapterTitles : [defaultChapterTitle(input.language, 1)];
  const chapters = titles.map((t) => newChapterMeta(t));
  const ts = now();
  return {
    schemaVersion: STUDIO_SCHEMA_VERSION,
    id,
    title: input.title.trim() || untitled(input.language),
    logline: input.logline ?? "",
    language: input.language,
    createdAt: ts,
    updatedAt: ts,
    archivedAt: null,
    chapterOrder: chapters.map((c) => c.id),
    chapters: Object.fromEntries(chapters.map((c) => [c.id, c])),
    cover: coverFor(input.title.trim() || id),
    sample: Boolean(input.sample),
  };
}

export function untitled(language: WorkLanguage): string {
  return language === "ja" ? "無題の作品" : "Untitled work";
}

export function defaultChapterTitle(language: WorkLanguage, n: number): string {
  return language === "ja" ? `第${n}章` : `Chapter ${n}`;
}

export function emptyBible(projectId: Id): StoryBibleDoc {
  return { projectId, entries: [], threads: [], needsCheck: [] };
}

// ---------------------------------------------------------------- pure structure edits (return new objects)

export function addChapter(meta: ProjectMeta, afterId?: Id, title?: string): { meta: ProjectMeta; chapter: ChapterMeta } {
  const chapter = newChapterMeta(title ?? defaultChapterTitle(meta.language, meta.chapterOrder.length + 1));
  const order = [...meta.chapterOrder];
  const idx = afterId ? order.indexOf(afterId) : -1;
  order.splice(idx >= 0 ? idx + 1 : order.length, 0, chapter.id);
  return {
    chapter,
    meta: { ...meta, chapterOrder: order, chapters: { ...meta.chapters, [chapter.id]: chapter }, updatedAt: now() },
  };
}

export function moveChapter(meta: ProjectMeta, chapterId: Id, delta: number): ProjectMeta {
  const order = [...meta.chapterOrder];
  const i = order.indexOf(chapterId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return meta;
  order.splice(i, 1);
  order.splice(j, 0, chapterId);
  return { ...meta, chapterOrder: order, updatedAt: now() };
}

export function moveChapterTo(meta: ProjectMeta, chapterId: Id, toIndex: number): ProjectMeta {
  const i = meta.chapterOrder.indexOf(chapterId);
  if (i < 0) return meta;
  return moveChapter(meta, chapterId, Math.max(0, Math.min(meta.chapterOrder.length - 1, toIndex)) - i);
}

export function updateChapter(meta: ProjectMeta, chapterId: Id, patch: Partial<Omit<ChapterMeta, "id">>): ProjectMeta {
  const current = meta.chapters[chapterId];
  if (!current) return meta;
  return {
    ...meta,
    chapters: { ...meta.chapters, [chapterId]: { ...current, ...patch, updatedAt: now() } },
    updatedAt: now(),
  };
}

/** Chapters are removed from the order but kept in `chapters` so history and links survive (restorable). */
export function removeChapterFromOrder(meta: ProjectMeta, chapterId: Id): ProjectMeta {
  if (meta.chapterOrder.length <= 1) return meta;
  return { ...meta, chapterOrder: meta.chapterOrder.filter((id) => id !== chapterId), updatedAt: now() };
}

export function chapterNumber(meta: ProjectMeta, chapterId: Id): number {
  return meta.chapterOrder.indexOf(chapterId) + 1;
}

export function orderedChapters(meta: ProjectMeta): ChapterMeta[] {
  return meta.chapterOrder.map((id) => meta.chapters[id]).filter(Boolean);
}

export function projectStats(meta: ProjectMeta) {
  const chapters = orderedChapters(meta);
  return chapters.reduce(
    (acc, c) => ({ characters: acc.characters + c.stats.characters, words: acc.words + c.stats.words }),
    { characters: 0, words: 0 }
  );
}

export function newBibleEntry(kind: BibleEntry["kind"], name: string, origin: BibleEntry["origin"] = "author"): BibleEntry {
  return { id: newId("b"), kind, name, summary: "", details: "", origin, locked: origin === "author", updatedAt: now() };
}
