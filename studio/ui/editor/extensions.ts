import { Extension, type AnyExtension } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { buildTextIndex } from "./text-index";

/** The manuscript schema: paragraph, heading 2/3, bold, italic, hard break, horizontal rule. Nothing else. */
export function manuscriptExtensions(placeholder = ""): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      blockquote: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      codeBlock: false,
      code: false,
      strike: false,
      underline: false,
      link: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      undoRedo: { depth: 200, newGroupDelay: 600 },
    }),
    Placeholder.configure({ placeholder }),
    FindHighlight,
  ];
}

export interface FindState {
  query: string;
  current: number;
  matches: { from: number; to: number }[];
}

export const findKey = new PluginKey<FindState>("np-find");

function computeMatches(doc: Parameters<typeof buildTextIndex>[0], query: string) {
  if (!query) return [];
  const index = buildTextIndex(doc);
  const hay = index.text.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  const out: { from: number; to: number }[] = [];
  let i = hay.indexOf(needle);
  while (i >= 0 && out.length < 2000) {
    const from = index.posAt(i);
    const to = index.posAt(i + needle.length - 1) + 1;
    if (to > from) out.push({ from, to });
    i = hay.indexOf(needle, i + Math.max(1, needle.length));
  }
  return out;
}

/** In-chapter search as decorations: never modifies the document. */
export const FindHighlight = Extension.create({
  name: "npFind",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => ({ query: "", current: 0, matches: [] }),
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(findKey) as Partial<FindState> | undefined;
            if (meta) {
              const query = meta.query ?? prev.query;
              const matches = computeMatches(state.doc, query);
              const current = Math.min(Math.max(0, meta.current ?? 0), Math.max(0, matches.length - 1));
              return { query, current, matches };
            }
            if (tr.docChanged && prev.query) {
              const matches = computeMatches(state.doc, prev.query);
              return { ...prev, matches, current: Math.min(prev.current, Math.max(0, matches.length - 1)) };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const s = findKey.getState(state);
            if (!s || !s.matches.length) return DecorationSet.empty;
            return DecorationSet.create(
              state.doc,
              s.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === s.current ? "np-find current" : "np-find" }))
            );
          },
        },
      }),
    ];
  },
});
