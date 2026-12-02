import { createProjectMeta, emptyBible, newBibleEntry, newChapterMeta, now, orderedChapters } from "./project";
import { docToMarkdown, docToPlainText, markdownToDoc, plainTextToDoc, sanitizeDoc } from "./text";
import type { BibleEntry, BibleKind, Id, ManuscriptDoc, ProjectMeta, StoryBibleDoc, WorkLanguage } from "./types";

export const PROJECT_FILE_FORMAT = "novelpilot.project";
export const PROJECT_FILE_VERSION = 1;
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

export interface ProjectFile {
  format: typeof PROJECT_FILE_FORMAT;
  version: typeof PROJECT_FILE_VERSION;
  exportedAt: string;
  meta: ProjectMeta;
  bible: StoryBibleDoc;
  bodies: Record<Id, ManuscriptDoc>;
}

export interface ImportedWork {
  meta: ProjectMeta;
  bible: StoryBibleDoc;
  bodies: Record<Id, ManuscriptDoc>;
  notes: string[];
}

export class ImportError extends Error {
  constructor(
    readonly code: "too-large" | "unknown-version" | "not-a-project" | "empty" | "unsupported",
    message: string
  ) {
    super(message);
    this.name = "ImportError";
  }
}

// ---------------------------------------------------------------- export

export function chapterHeading(meta: ProjectMeta, index: number, title: string): string {
  const n = index + 1;
  const prefix = meta.language === "ja" ? `第${n}章` : `Chapter ${n}`;
  return title && title !== prefix ? `${prefix}　${title}`.replace(/^(Chapter \d+)　/, "$1: ") : prefix;
}

export interface ExportSelection {
  /** Chapters included. Empty chapters are skipped and reported, never presented as finished. */
  included: Id[];
  skippedEmpty: Id[];
}

export function selectExportChapters(meta: ProjectMeta, bodies: Record<Id, ManuscriptDoc>): ExportSelection {
  const included: Id[] = [];
  const skippedEmpty: Id[] = [];
  for (const c of orderedChapters(meta)) {
    const text = bodies[c.id] ? docToPlainText(bodies[c.id]).trim() : "";
    (text ? included : skippedEmpty).push(c.id);
  }
  return { included, skippedEmpty };
}

export function exportPlainText(meta: ProjectMeta, bodies: Record<Id, ManuscriptDoc>, sel = selectExportChapters(meta, bodies)): string {
  const parts = [meta.title, ""];
  meta.chapterOrder.forEach((id, i) => {
    if (!sel.included.includes(id)) return;
    parts.push(chapterHeading(meta, i, meta.chapters[id].title), "", docToPlainText(bodies[id]).replace(/\n/g, "\n\n"), "");
  });
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function exportMarkdown(meta: ProjectMeta, bodies: Record<Id, ManuscriptDoc>, sel = selectExportChapters(meta, bodies)): string {
  const parts = [`# ${meta.title}`];
  meta.chapterOrder.forEach((id, i) => {
    if (!sel.included.includes(id)) return;
    parts.push(`## ${chapterHeading(meta, i, meta.chapters[id].title)}`, docToMarkdown(bodies[id]).replace(/^## /gm, "### "));
  });
  return parts.join("\n\n") + "\n";
}

export function exportProjectFile(meta: ProjectMeta, bible: StoryBibleDoc, bodies: Record<Id, ManuscriptDoc>): string {
  const file: ProjectFile = { format: PROJECT_FILE_FORMAT, version: PROJECT_FILE_VERSION, exportedAt: now(), meta, bible, bodies };
  return JSON.stringify(file, null, 2);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Self-contained, escaped HTML for print / "Save as PDF". No scripts. */
export function exportPrintHtml(meta: ProjectMeta, bodies: Record<Id, ManuscriptDoc>, sel = selectExportChapters(meta, bodies)): string {
  const ja = meta.language === "ja";
  const blockHtml = (doc: ManuscriptDoc) =>
    doc.content
      .map((b) => {
        if (b.type === "horizontalRule") return `<p class="rule">＊　＊　＊</p>`;
        const inner = (b.content ?? [])
          .map((n) => {
            if (n.type === "hardBreak") return "<br>";
            let t = esc(n.text);
            const m = new Set((n.marks ?? []).map((x) => x.type));
            if (m.has("italic")) t = `<em>${t}</em>`;
            if (m.has("bold")) t = `<strong>${t}</strong>`;
            return t;
          })
          .join("");
        return b.type === "heading" ? `<h3>${inner}</h3>` : `<p>${inner}</p>`;
      })
      .join("\n");
  const chapters = meta.chapterOrder
    .map((id, i) =>
      sel.included.includes(id)
        ? `<section class="chapter"><h2>${esc(chapterHeading(meta, i, meta.chapters[id].title))}</h2>\n${blockHtml(bodies[id])}</section>`
        : ""
    )
    .join("\n");
  return `<!doctype html>
<html lang="${meta.language}"><head><meta charset="utf-8"><title>${esc(meta.title)}</title>
<style>
@page { size: A5; margin: 18mm 16mm; }
body { font-family: ${ja ? '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif' : 'Georgia,"Times New Roman",serif'}; font-size: 10.5pt; line-height: 1.85; color: #111; }
h1 { font-size: 20pt; text-align: center; margin: 30vh 0 0; page-break-after: always; }
h2 { font-size: 13pt; margin: 0 0 1.5em; page-break-before: always; }
p { margin: 0; text-indent: 1em; line-break: strict; overflow-wrap: anywhere; orphans: 2; widows: 2; }
p.rule { text-align: center; text-indent: 0; margin: 1em 0; }
</style></head>
<body><h1>${esc(meta.title)}</h1>
${chapters}
</body></html>`;
}

// ---------------------------------------------------------------- import

function detectLanguage(text: string): WorkLanguage {
  const sample = text.slice(0, 4000);
  const cjk = sample.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  const letters = sample.match(/\p{L}/gu)?.length ?? 1;
  return cjk / letters > 0.3 ? "ja" : "en";
}

const CHAPTER_LINE = /^(?:#{1,2}\s+(.+)|(第[0-9０-９一二三四五六七八九十百]+章.*)|(Chapter\s+\d+.*))$/i;

/** Split a plain/markdown manuscript into chapters at "# / ##", "第N章" or "Chapter N" lines. */
function splitChapters(text: string): { title: string; body: string }[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const chapters: { title: string; body: string[] }[] = [];
  for (const line of lines) {
    const m = CHAPTER_LINE.exec(line.trim());
    if (m) chapters.push({ title: (m[1] ?? m[2] ?? m[3]).trim(), body: [] });
    else {
      if (!chapters.length) chapters.push({ title: "", body: [] });
      chapters[chapters.length - 1].body.push(line);
    }
  }
  const out = chapters.map((c) => ({ title: c.title, body: c.body.join("\n").trim() })).filter((c) => c.body || c.title);
  return out.length ? out : [{ title: "", body: "" }];
}

function workFromChapters(
  title: string,
  language: WorkLanguage,
  chapters: { title: string; body: string }[],
  toDoc: (s: string) => ManuscriptDoc,
  notes: string[]
): ImportedWork {
  const list = chapters.length ? chapters : [{ title: "", body: "" }];
  const meta = createProjectMeta({
    title,
    language,
    chapterTitles: list.map((c, i) => c.title || (language === "ja" ? `第${i + 1}章` : `Chapter ${i + 1}`)),
  });
  const bodies: Record<Id, ManuscriptDoc> = {};
  meta.chapterOrder.forEach((id, i) => (bodies[id] = toDoc(list[i].body)));
  return { meta, bible: emptyBible(meta.id), bodies, notes };
}

export function importText(fileName: string, content: string): ImportedWork {
  if (content.length > MAX_IMPORT_BYTES) throw new ImportError("too-large", "file is larger than 8 MB");
  if (!content.trim()) throw new ImportError("empty", "file is empty");
  const isMd = /\.(md|markdown)$/i.test(fileName);
  const language = detectLanguage(content);
  let title = fileName.replace(/\.[^.]+$/, "");
  let text = content;
  const h1 = /^#\s+(.+)\n/.exec(content);
  if (isMd && h1) {
    title = h1[1].trim();
    text = content.slice(h1[0].length);
  }
  const chapters = splitChapters(text);
  const notes = [`${chapters.length} chapter(s) detected`];
  return workFromChapters(title, language, chapters, isMd ? markdownToDoc : plainTextToDoc, notes);
}

const BIBLE_KINDS: BibleKind[] = ["character", "place", "rule", "style", "event", "thread"];

/** NovelPilot project JSON: studio v1 files, or the previous (v0) pipeline export. Unknown versions are refused. */
export function importProjectJson(content: string): ImportedWork {
  if (content.length > MAX_IMPORT_BYTES) throw new ImportError("too-large", "file is larger than 8 MB");
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(content);
  } catch {
    throw new ImportError("not-a-project", "not valid JSON");
  }
  if (data.format === PROJECT_FILE_FORMAT) {
    if (data.version !== PROJECT_FILE_VERSION) throw new ImportError("unknown-version", `project file version ${String(data.version)} is not supported by this app`);
    const file = data as unknown as ProjectFile;
    if (!file.meta || !Array.isArray(file.meta.chapterOrder)) throw new ImportError("not-a-project", "missing chapters");
    // Re-key everything so an import never overwrites an existing work.
    const meta = createProjectMeta({
      title: String(file.meta.title ?? ""),
      language: file.meta.language === "en" ? "en" : "ja",
      logline: String(file.meta.logline ?? ""),
      chapterTitles: file.meta.chapterOrder.map((id) => String(file.meta.chapters?.[id]?.title ?? "")),
    });
    const bodies: Record<Id, ManuscriptDoc> = {};
    file.meta.chapterOrder.forEach((oldId, i) => {
      const newIdForChapter = meta.chapterOrder[i];
      const src = file.meta.chapters?.[oldId];
      if (src) {
        meta.chapters[newIdForChapter] = {
          ...meta.chapters[newIdForChapter],
          synopsis: String(src.synopsis ?? ""),
          pov: String(src.pov ?? ""),
          status: src.status ?? "drafting",
        };
      }
      bodies[newIdForChapter] = sanitizeDoc(file.bodies?.[oldId]);
    });
    const idMap = new Map(file.meta.chapterOrder.map((old, i) => [old, meta.chapterOrder[i]]));
    // Chapters the author removed from the order stay restorable after a round trip.
    for (const oldId of Object.keys(file.meta.chapters ?? {})) {
      if (idMap.has(oldId)) continue;
      const src = file.meta.chapters[oldId];
      const c = { ...newChapterMeta(String(src.title ?? "")), synopsis: String(src.synopsis ?? ""), pov: String(src.pov ?? ""), status: src.status ?? "drafting" };
      meta.chapters[c.id] = c;
      bodies[c.id] = sanitizeDoc(file.bodies?.[oldId]);
      idMap.set(oldId, c.id);
    }
    const entryMap = new Map<string, string>();
    const entries: BibleEntry[] = (file.bible?.entries ?? []).map((e) => {
      const ne = newBibleEntry(BIBLE_KINDS.includes(e.kind) ? e.kind : "event", String(e.name ?? ""), e.origin ?? "author");
      entryMap.set(e.id, ne.id);
      return { ...ne, summary: String(e.summary ?? ""), details: String(e.details ?? ""), locked: Boolean(e.locked) };
    });
    for (const [oldId, newChapterId] of idMap) {
      const refs: string[] = file.meta.chapters?.[oldId]?.bibleRefs ?? [];
      meta.chapters[newChapterId].bibleRefs = refs.map((r) => entryMap.get(r)).filter((x): x is string => Boolean(x));
    }
    const threads = (file.bible?.threads ?? [])
      .filter((t) => entryMap.has(t.entryId) && idMap.has(t.chapterId))
      .map((t) => ({ ...t, id: `${t.id}`, entryId: entryMap.get(t.entryId)!, chapterId: idMap.get(t.chapterId)! }));
    return { meta, bible: { projectId: meta.id, entries, threads, needsCheck: [] }, bodies, notes: [] };
  }
  // Previous NovelPilot pipeline export (StoryProject).
  const bibleV0 = data.storyBible as Record<string, unknown> | undefined;
  if (bibleV0 && Array.isArray(bibleV0.chapters)) {
    const language: WorkLanguage = data.language === "en" ? "en" : "ja";
    const chapters = (bibleV0.chapters as Record<string, unknown>[])
      .slice()
      .sort((a, b) => Number(a.number ?? 0) - Number(b.number ?? 0))
      .map((c) => ({ title: String(c.title ?? ""), body: String(c.draft ?? ""), synopsis: String(c.purpose ?? "") }));
    const work = workFromChapters(String(data.title ?? ""), language, chapters, plainTextToDoc, ["Imported from a previous NovelPilot export"]);
    work.meta.chapterOrder.forEach((id, i) => (work.meta.chapters[id].synopsis = chapters[i].synopsis));
    const chars = Array.isArray(bibleV0.characters) ? (bibleV0.characters as Record<string, unknown>[]) : [];
    for (const c of chars) {
      const e = newBibleEntry("character", String(c.name ?? ""), "author");
      e.summary = String(c.role ?? "");
      e.details = ["desire", "fear", "flaw", "arc", "speechStyle"].map((k) => (c[k] ? `${k}: ${String(c[k])}` : "")).filter(Boolean).join(" / ");
      work.bible.entries.push(e);
    }
    const world = bibleV0.worldbuilding as Record<string, unknown> | null;
    if (world?.rules) {
      const e = newBibleEntry("rule", language === "ja" ? "世界のルール" : "World rules");
      e.summary = String(world.rules);
      work.bible.entries.push(e);
    }
    return work;
  }
  throw new ImportError("not-a-project", "this JSON is not a NovelPilot project");
}
