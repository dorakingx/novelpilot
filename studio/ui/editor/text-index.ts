import { Fragment, Slice, type Node as PMNode, type Schema } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import type { DiffSegment } from "../../domain/diff";

/**
 * Plain-text view of a ProseMirror document with an offset → position map.
 * Rule (same everywhere in the studio): blocks are joined with "\n", a hard break is "\n",
 * a horizontal rule is an empty line.
 */
export interface TextIndex {
  text: string;
  /** Document position for a text offset (0..text.length). */
  posAt(offset: number): number;
  /** Text offset for a document position (nearest preceding character). */
  offsetAt(pos: number): number;
}

export function buildTextIndex(doc: PMNode): TextIndex {
  const chars: string[] = [];
  const positions: number[] = [];
  let lastEnd = 1;
  let first = true;
  doc.forEach((block, offset) => {
    const start = offset + 1; // position inside the block
    if (!first) {
      chars.push("\n");
      positions.push(lastEnd);
    }
    first = false;
    if (block.isTextblock) {
      block.forEach((child, childOffset) => {
        const p = start + childOffset;
        if (child.isText) {
          const t = child.text ?? "";
          for (let i = 0; i < t.length; i++) {
            chars.push(t[i]);
            positions.push(p + i);
          }
        } else {
          chars.push("\n");
          positions.push(p);
        }
      });
      lastEnd = start + block.content.size;
    } else {
      lastEnd = offset + block.nodeSize; // after a leaf block
    }
  });
  const text = chars.join("");
  const end = lastEnd;
  return {
    text,
    posAt(o: number) {
      if (o <= 0) return positions.length ? positions[0] : 1;
      if (o >= positions.length) return end;
      return positions[o];
    },
    offsetAt(pos: number) {
      // positions is sorted ascending
      let lo = 0;
      let hi = positions.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (positions[mid] < pos) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    },
  };
}

/** Inline nodes for one line; model output's **bold** / *italic* become real marks, never literal asterisks. */
function inlineNodes(schema: Schema, line: string) {
  const nodes = [];
  const re = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) nodes.push(schema.text(line.slice(last, m.index)));
    nodes.push(schema.text(m[1] ?? m[2], [schema.marks[m[1] ? "bold" : "italic"].create()]));
    last = m.index + m[0].length;
  }
  if (last < line.length) nodes.push(schema.text(line.slice(last)));
  return nodes;
}

function paragraphsSlice(schema: Schema, text: string): Slice {
  const parts = text.split("\n");
  const nodes = parts.map((p) => schema.nodes.paragraph.create(null, p ? inlineNodes(schema, p) : null));
  return new Slice(Fragment.from(nodes), 1, 1);
}

/**
 * Apply accepted diff changes inside [rangeStart, …) of the current text, last change first, into `tr`.
 * Unchanged text keeps its marks; plain replacements inherit the marks at their start; changes that add
 * or remove line breaks are applied as open paragraph slices. Returns false if nothing was applied.
 */
export function applyAcceptedChanges(
  tr: Transaction,
  index: TextIndex,
  rangeStart: number,
  segments: DiffSegment[],
  accepted: ReadonlySet<number>
): boolean {
  const changes = segments.filter((s): s is Extract<DiffSegment, { kind: "change" }> => s.kind === "change" && accepted.has(s.id));
  if (!changes.length) return false;
  const schema = tr.doc.type.schema;
  for (const c of [...changes].reverse()) {
    const fromOff = rangeStart + c.start;
    const toOff = fromOff + c.removed.length;
    const from = index.posAt(fromOff);
    const to = c.removed.length ? index.posAt(toOff - 1) + 1 : from;
    const crossesBlocks = c.removed.includes("\n");
    if (c.added.includes("\n")) {
      tr.replace(from, crossesBlocks ? index.posAt(toOff) : to, paragraphsSlice(schema, c.added));
    } else if (crossesBlocks) {
      // Joining paragraphs: replace through the end position of the removed range.
      tr.insertText(c.added, from, index.posAt(toOff));
    } else if (c.added) {
      tr.insertText(c.added, from, to);
    } else {
      tr.delete(from, to);
    }
  }
  return true;
}

/** Insert prose at a text offset. Multiple paragraphs become real paragraphs. */
export function insertProse(tr: Transaction, index: TextIndex, offset: number, text: string, lead = ""): void {
  const pos = index.posAt(offset);
  const clean = text.replace(/\n{2,}/g, "\n").trim();
  if (!clean.includes("\n") && !/\*[^*\n]+\*/.test(clean)) {
    tr.insertText(lead + clean, pos);
    return;
  }
  if (!clean.includes("\n")) {
    tr.replace(pos, pos, new Slice(Fragment.from(inlineNodes(tr.doc.type.schema, lead + clean)), 0, 0));
    return;
  }
  // Start a new paragraph at the cursor, then the proposal's paragraphs.
  tr.replace(pos, pos, paragraphsSlice(tr.doc.type.schema, "\n" + clean));
}

/** Does any text inside [from, to) carry marks? Used to warn before a change drops formatting. */
export function rangeHasMarks(doc: PMNode, from: number, to: number): boolean {
  let found = false;
  doc.nodesBetween(from, to, (n) => {
    if (n.isText && n.marks.length) found = true;
    return !found;
  });
  return found;
}
