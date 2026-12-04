import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { DiffSegment } from "../../domain/diff";
import { buildTextIndex } from "./text-index";

/**
 * Inline view of one AI suggestion inside the manuscript (track-changes style). Pure decorations: the
 * document is never modified here. Deleted text is struck through in place; inserted text appears as
 * numbered widgets. If the author edits inside the suggested range the overlay disappears (the accept
 * path then reports a conflict instead of guessing).
 */
export interface InlineSuggestion {
  id: string;
  kind: "revise" | "continue";
  /** Text offset (studio plain-text rule) where the suggestion starts in the current text. */
  start: number;
  /** Length of the original range (0 for continue). */
  length: number;
  segments: DiffSegment[]; // revise
  text?: string; // continue
  accepted: number[];
}

interface State {
  s: InlineSuggestion | null;
  deco: DecorationSet;
  from: number;
  to: number;
}

export const suggestionKey = new PluginKey<State>("np-suggestion");

function widget(text: string, n: number | null, on: boolean, changeId: number | null) {
  return () => {
    const el = document.createElement("span");
    el.className = `np-sg-ins${on ? "" : " off"}`;
    el.setAttribute("contenteditable", "false");
    if (changeId !== null) el.dataset.npChange = String(changeId);
    if (n !== null) {
      const b = document.createElement("sup");
      b.className = "np-sg-n";
      b.textContent = String(n);
      el.appendChild(b);
    }
    // Show paragraph breaks as line breaks, exactly as they will be inserted (insertProse collapses blank
    // lines, so a blank line in the model's answer becomes one break here too).
    text.replace(/\n{2,}/g, "\n").split("\n").forEach((line, i) => {
      if (i > 0) el.appendChild(document.createElement("br"));
      if (line) el.appendChild(document.createTextNode(line));
    });
    return el;
  };
}

function build(state: EditorState, s: InlineSuggestion): State {
  const idx = buildTextIndex(state.doc);
  const decos: Decoration[] = [];
  const from = idx.posAt(s.start);
  const to = s.length ? idx.posAt(s.start + s.length - 1) + 1 : from;
  if (s.kind === "continue") {
    decos.push(Decoration.widget(from, widget(s.text ?? "", null, true, null), { side: 1, key: `c-${s.id}` }));
  } else {
    let n = 0;
    const accepted = new Set(s.accepted);
    for (const seg of s.segments) {
      if (seg.kind !== "change") continue;
      n++;
      const on = accepted.has(seg.id);
      const a = s.start + seg.start;
      if (seg.removed.length) {
        const f = idx.posAt(a);
        const t = idx.posAt(a + seg.removed.length - 1) + 1;
        if (t > f) decos.push(Decoration.inline(f, t, { class: `np-sg-del${on ? "" : " off"}`, "data-np-change": String(seg.id) }));
      }
      const at = seg.removed.length ? idx.posAt(a + seg.removed.length - 1) + 1 : idx.posAt(a);
      decos.push(Decoration.widget(at, widget(seg.added, seg.added ? n : n, on, seg.id), { side: 1, key: `w-${s.id}-${seg.id}-${on}` }));
    }
  }
  return { s, deco: DecorationSet.create(state.doc, decos), from, to };
}

export function suggestionOverlay(onToggle: (id: number) => void) {
  return Extension.create({
    name: "npSuggestion",
    addProseMirrorPlugins() {
      return [
        new Plugin<State>({
          key: suggestionKey,
          state: {
            init: () => ({ s: null, deco: DecorationSet.empty, from: 0, to: 0 }),
            apply(tr, prev, _old, state) {
              const meta = tr.getMeta(suggestionKey) as { s: InlineSuggestion | null } | undefined;
              if (meta) return meta.s ? build(state, meta.s) : { s: null, deco: DecorationSet.empty, from: 0, to: 0 };
              if (!prev.s || !tr.docChanged) return prev;
              // Edits inside the suggested range invalidate the overlay; edits elsewhere just move it.
              let touched = false;
              tr.mapping.maps.forEach((m) =>
                m.forEach((oldStart, oldEnd) => {
                  if (oldEnd >= prev.from && oldStart <= prev.to) touched = true;
                })
              );
              if (touched) return { s: null, deco: DecorationSet.empty, from: 0, to: 0 };
              return { ...prev, deco: prev.deco.map(tr.mapping, tr.doc), from: tr.mapping.map(prev.from), to: tr.mapping.map(prev.to) };
            },
          },
          props: {
            decorations: (state) => suggestionKey.getState(state)?.deco ?? DecorationSet.empty,
            handleDOMEvents: {
              mousedown: (_view, event) => {
                const el = (event.target as HTMLElement | null)?.closest?.("[data-np-change]") as HTMLElement | null;
                if (!el) return false;
                event.preventDefault();
                onToggle(Number(el.dataset.npChange));
                return true;
              },
            },
          },
        }),
      ];
    },
  });
}
