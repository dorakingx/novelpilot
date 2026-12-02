import { diffArrays } from "diff";
import type { WorkLanguage } from "./types";

export type DiffSegment =
  | { kind: "equal"; text: string; start: number }
  | { kind: "change"; id: number; removed: string; added: string; start: number };

/** Tokens that keep the diff readable: words for English, word-ish segments for Japanese. */
export function tokenize(text: string, language: WorkLanguage): string[] {
  if (!text) return [];
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new Intl.Segmenter(language, { granularity: "word" });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return text.split(/(\s+|[、。！？「」.,!?])/u).filter(Boolean);
}

/**
 * Segments between source and proposal. `start` is the offset in the source text, so each change can be
 * mapped back to an exact document position. Adjacent removals/insertions are merged into one change.
 */
export function diffSegments(source: string, proposed: string, language: WorkLanguage): DiffSegment[] {
  const parts = diffArrays(tokenize(source, language), tokenize(proposed, language));
  const out: DiffSegment[] = [];
  let offset = 0;
  let nextId = 0;
  for (const p of parts) {
    const text = p.value.join("");
    if (!p.added && !p.removed) {
      out.push({ kind: "equal", text, start: offset });
      offset += text.length;
      continue;
    }
    const prev = out[out.length - 1];
    const change =
      prev && prev.kind === "change"
        ? prev
        : (out.push({ kind: "change", id: nextId++, removed: "", added: "", start: offset }), out[out.length - 1] as Extract<DiffSegment, { kind: "change" }>);
    if (p.removed) {
      change.removed += text;
      offset += text.length;
    } else {
      change.added += text;
    }
  }
  return out;
}

/** Text that results from accepting only the listed change ids. */
export function composeAccepted(segments: DiffSegment[], accepted: ReadonlySet<number>): string {
  return segments
    .map((s) => (s.kind === "equal" ? s.text : accepted.has(s.id) ? s.added : s.removed))
    .join("");
}

export function changeIds(segments: DiffSegment[]): number[] {
  return segments.filter((s): s is Extract<DiffSegment, { kind: "change" }> => s.kind === "change").map((s) => s.id);
}
