import type {
  ManuscriptBlock,
  ManuscriptDoc,
  ManuscriptInline,
  ManuscriptMark,
  TextStats,
} from "./types";

// ---------------------------------------------------------------- ids & hashing

export function newId(prefix = ""): string {
  const c = globalThis.crypto;
  const raw =
    c && "randomUUID" in c
      ? c.randomUUID().replace(/-/g, "")
      : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return prefix ? `${prefix}_${raw.slice(0, 20)}` : raw.slice(0, 24);
}

/** FNV-1a 32-bit over UTF-16 code units. Used only to detect that a text range changed. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${h.toString(36)}`;
}

// ---------------------------------------------------------------- counting

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** Grapheme clusters, so emoji, ZWJ sequences and surrogate pairs count as one. */
export function graphemeLength(text: string): number {
  if (!text) return 0;
  if (segmenter) {
    return Array.from(segmenter.segment(text)).length;
  }
  return Array.from(text).length;
}

/** Characters excluding all whitespace (Japanese convention: 文字数, spaces and newlines not counted). */
export function countCharacters(text: string): number {
  return graphemeLength(String(text ?? "").replace(/\s+/gu, ""));
}

/** Words separated by whitespace (English convention). CJK runs without spaces count as one word. */
export function countWords(text: string): number {
  const t = String(text ?? "").trim();
  if (!t) return 0;
  return t.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function computeStats(text: string): TextStats {
  return {
    characters: countCharacters(text),
    words: countWords(text),
    paragraphs: text.split(/\n+/).filter((p) => p.trim()).length,
  };
}

// ---------------------------------------------------------------- document <-> text

export function emptyDoc(): ManuscriptDoc {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

function inlineText(content: ManuscriptInline[] | undefined): string {
  if (!content) return "";
  return content.map((n) => (n.type === "text" ? n.text : "\n")).join("");
}

/** Plain text: one line per block. The same rule the editor uses for ranges (block separator "\n"). */
export function docToPlainText(doc: ManuscriptDoc): string {
  return doc.content
    .map((b) => (b.type === "horizontalRule" ? "* * *" : inlineText(b.content)))
    .join("\n");
}

/** Markdown with the subset we support: ## / ### headings, **bold**, *italic*, --- rules. */
export function docToMarkdown(doc: ManuscriptDoc): string {
  const inlineMd = (content?: ManuscriptInline[]) =>
    (content ?? [])
      .map((n) => {
        if (n.type === "hardBreak") return "  \n";
        let t = n.text.replace(/([*_`\\])/g, "\\$1");
        const marks = new Set((n.marks ?? []).map((m) => m.type));
        if (marks.has("italic")) t = `*${t}*`;
        if (marks.has("bold")) t = `**${t}**`;
        return t;
      })
      .join("");
  return doc.content
    .map((b) => {
      if (b.type === "horizontalRule") return "---";
      if (b.type === "heading") return `${"#".repeat(b.attrs.level)} ${inlineMd(b.content)}`;
      return inlineMd(b.content);
    })
    .join("\n\n");
}

function textNode(text: string, marks?: ManuscriptMark[]): ManuscriptInline[] {
  if (!text) return [];
  return [marks && marks.length ? { type: "text", text, marks } : { type: "text", text }];
}

/** Plain text → paragraphs. Blank lines and single newlines both start a new paragraph (novel convention). */
export function plainTextToDoc(text: string): ManuscriptDoc {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const content: ManuscriptBlock[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    if (/^\s*(\*\s*\*\s*\*|―{2,}|-{3,})\s*$/.test(line)) {
      content.push({ type: "horizontalRule" });
      continue;
    }
    content.push({ type: "paragraph", content: textNode(line) });
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

function parseInlineMarkdown(src: string): ManuscriptInline[] {
  const out: ManuscriptInline[] = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const unescape = (s: string) => s.replace(/\\([*_`\\])/g, "$1");
  while ((m = re.exec(src))) {
    if (m.index > last) out.push(...textNode(unescape(src.slice(last, m.index))));
    if (m[2]) out.push(...textNode(unescape(m[2]), [{ type: "bold" }]));
    else out.push(...textNode(unescape(m[3] ?? m[4] ?? ""), [{ type: "italic" }]));
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push(...textNode(unescape(src.slice(last))));
  return out;
}

/** Markdown subset → doc. HTML is never interpreted: tags stay literal text. */
export function markdownToDoc(md: string): ManuscriptDoc {
  const blocks = String(md ?? "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const content: ManuscriptBlock[] = [];
  for (const raw of blocks) {
    const block = raw.trim();
    if (!block) continue;
    if (/^(-{3,}|\*{3,}|\*\s\*\s\*)$/.test(block)) {
      content.push({ type: "horizontalRule" });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(block);
    if (h && !block.includes("\n")) {
      const level = h[1].length <= 2 ? 2 : 3;
      content.push({ type: "heading", attrs: { level }, content: parseInlineMarkdown(h[2]) });
      continue;
    }
    for (const line of block.split("\n")) {
      if (!line.trim()) continue;
      content.push({ type: "paragraph", content: parseInlineMarkdown(line.trim()) });
    }
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/**
 * Validate and normalize untrusted document JSON (imports, storage). Unknown node or mark types are
 * dropped to plain text; nothing is ever rendered as HTML.
 */
export function sanitizeDoc(input: unknown): ManuscriptDoc {
  const doc = input as { type?: unknown; content?: unknown };
  if (!doc || doc.type !== "doc" || !Array.isArray(doc.content)) return emptyDoc();
  const blocks: ManuscriptBlock[] = [];
  const cleanInline = (arr: unknown): ManuscriptInline[] => {
    if (!Array.isArray(arr)) return [];
    const out: ManuscriptInline[] = [];
    for (const n of arr) {
      const node = n as { type?: unknown; text?: unknown; marks?: unknown };
      if (node?.type === "hardBreak") out.push({ type: "hardBreak" });
      else if (typeof node?.text === "string" && node.text) {
        const marks = Array.isArray(node.marks)
          ? (node.marks as { type?: unknown }[])
              .map((mk) => mk?.type)
              .filter((t): t is "bold" | "italic" => t === "bold" || t === "italic")
              .map((type) => ({ type }))
          : [];
        out.push(marks.length ? { type: "text", text: node.text, marks } : { type: "text", text: node.text });
      }
    }
    return out;
  };
  for (const b of doc.content) {
    const block = b as { type?: unknown; attrs?: { level?: unknown }; content?: unknown };
    if (block?.type === "horizontalRule") blocks.push({ type: "horizontalRule" });
    else if (block?.type === "heading") {
      const level = block.attrs?.level === 3 ? 3 : 2;
      blocks.push({ type: "heading", attrs: { level }, content: cleanInline(block.content) });
    } else if (block && typeof block === "object") {
      const content = cleanInline(block.content);
      blocks.push(content.length ? { type: "paragraph", content } : { type: "paragraph" });
    }
  }
  return { type: "doc", content: blocks.length ? blocks : [{ type: "paragraph" }] };
}

/** Same rule as the editor's text index: a horizontal rule contributes no characters or words. */
export function docStats(doc: ManuscriptDoc): TextStats {
  return computeStats(doc.content.map((b) => (b.type === "horizontalRule" ? "" : inlineText(b.content))).join("\n"));
}

/** Normalise for "does this quote exist in the text" checks: unify whitespace and common quote marks. */
export function normalizeForQuote(text: string): string {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[「」『』]/g, "")
    .replace(/\s+/gu, "")
    .toLowerCase();
}

export function quoteExists(haystack: string, quote: string): boolean {
  const q = normalizeForQuote(quote);
  if (q.length < 2) return false;
  return normalizeForQuote(haystack).includes(q);
}

/**
 * The separator to put before an AI continuation inserted at `offset` of `text` so it does not run into the
 * previous word ("air.She"). English gets a space after a non-space character; Japanese gets none. Multi-
 * paragraph continuations start a new paragraph and need no separator.
 */
export function continuationLead(text: string, offset: number, continuation: string, language: "ja" | "en"): string {
  const clean = continuation.replace(/\n{2,}/g, "\n").trim();
  if (language !== "en" || !clean || clean.includes("\n")) return "";
  const prev = text.slice(0, offset).slice(-1);
  if (!prev || /\s/.test(prev)) return "";
  if (/^[,.;:!?)\]}'"’”…-]/.test(clean)) return "";
  return " ";
}
