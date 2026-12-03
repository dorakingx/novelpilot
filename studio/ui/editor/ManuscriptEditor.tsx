"use client";

import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { TextSelection } from "@tiptap/pm/state";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { DiffSegment } from "../../domain/diff";
import { sanitizeDoc } from "../../domain/text";
import type { ManuscriptDoc, WorkLanguage } from "../../domain/types";
import { manuscriptExtensions, findKey, type FindState } from "./extensions";
import { suggestionKey, suggestionOverlay, type InlineSuggestion } from "./suggestions";
import { applyAcceptedChanges, buildTextIndex, insertProse, rangeHasMarks } from "./text-index";

export interface SelectionInfo {
  from: number;
  to: number;
  startOffset: number;
  endOffset: number;
  text: string;
  before: string;
  after: string;
}

export interface EditorApi {
  getDoc(): ManuscriptDoc;
  getText(): string;
  selection(): SelectionInfo;
  /** Apply accepted changes for a range that starts at `startOffset` in the current text. One undo step. */
  applyChanges(startOffset: number, segments: DiffSegment[], accepted: ReadonlySet<number>): boolean;
  /** Insert a continuation at `offset`; `lead` is the separator from continuationLead(). One undo step. */
  insertAt(offset: number, text: string, lead?: string): void;
  rangeHasMarks(startOffset: number, endOffset: number): boolean;
  selectOffsets(start: number, end: number, flash?: boolean): void;
  setFind(query: string, current?: number): FindState;
  /** Show (or clear) one AI suggestion inline. Returns false if it could not be placed. */
  showSuggestion(s: InlineSuggestion | null): boolean;
  undo(): void;
  redo(): void;
  focus(): void;
  toggle(mark: "bold" | "italic" | "h2" | "h3" | "hr"): void;
  editor(): Editor | null;
}

interface Props {
  chapterKey: string;
  initial: ManuscriptDoc;
  language: WorkLanguage;
  placeholder: string;
  sans: boolean;
  ariaLabel: string;
  onChange(doc: ManuscriptDoc): void;
  onSelectionChange?(hasSelection: boolean): void;
  initialSelection?: number;
  /** Click on an inline change: include / exclude it. */
  onToggleChange?(changeId: number): void;
  /** Called after an edit when the inline suggestion was showing and is no longer (the author edited inside it). */
  onSuggestionLost?(): void;
  /** Called once the editor instance exists (also after a remount, e.g. returning from another tab). */
  onReady?(): void;
}

export const ManuscriptEditor = forwardRef<EditorApi, Props>(function ManuscriptEditor(props, ref) {
  const onChange = useRef(props.onChange);
  const onSel = useRef(props.onSelectionChange);
  const onToggle = useRef(props.onToggleChange);
  const onLost = useRef(props.onSuggestionLost);
  const hadOverlay = useRef(false);
  const onReady = useRef(props.onReady);
  useEffect(() => {
    onChange.current = props.onChange;
    onSel.current = props.onSelectionChange;
    onToggle.current = props.onToggleChange;
    onLost.current = props.onSuggestionLost;
    onReady.current = props.onReady;
  });

  const editor = useEditor(
    {
      extensions: [...manuscriptExtensions(props.placeholder), suggestionOverlay((id) => onToggle.current?.(id))],
      content: props.initial,
      immediatelyRender: false,
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: {
          class: `np-prose${props.sans ? " sans" : ""}`,
          lang: props.language,
          "aria-label": props.ariaLabel,
          "aria-multiline": "true",
          role: "textbox",
          spellcheck: props.language === "en" ? "true" : "false",
        },
      },
      onUpdate: ({ editor: e, transaction }) => {
        onChange.current(sanitizeDoc(e.getJSON()));
        // The overlay plugin clears itself when an edit touches the suggested range; tell the owner so the
        // accept bar never offers a suggestion that is no longer visible.
        if (transaction.docChanged && hadOverlay.current && !suggestionKey.getState(e.state)?.s) {
          hadOverlay.current = false;
          onLost.current?.();
        }
      },
      onSelectionUpdate: ({ editor: e }) => onSel.current?.(!e.state.selection.empty),
      onCreate: ({ editor: e }) => {
        if (props.initialSelection && props.initialSelection <= e.state.doc.content.size) {
          try {
            e.commands.setTextSelection(props.initialSelection);
          } catch {
            /* position no longer valid */
          }
        }
      },
    },
    [props.chapterKey]
  );

  useEffect(() => {
    if (editor) onReady.current?.();
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setOptions({
      editorProps: {
        attributes: {
          class: `np-prose${props.sans ? " sans" : ""}`,
          lang: props.language,
          "aria-label": props.ariaLabel,
          "aria-multiline": "true",
          role: "textbox",
          spellcheck: props.language === "en" ? "true" : "false",
        },
      },
    });
  }, [editor, props.sans, props.language, props.ariaLabel]);

  useImperativeHandle(
    ref,
    (): EditorApi => ({
      editor: () => editor,
      getDoc: () => sanitizeDoc(editor?.getJSON()),
      getText: () => (editor ? buildTextIndex(editor.state.doc).text : ""),
      selection: () => {
        if (!editor) return { from: 0, to: 0, startOffset: 0, endOffset: 0, text: "", before: "", after: "" };
        const { from, to } = editor.state.selection;
        const idx = buildTextIndex(editor.state.doc);
        const startOffset = idx.offsetAt(from);
        const endOffset = from === to ? startOffset : idx.offsetAt(to);
        return {
          from,
          to,
          startOffset,
          endOffset,
          text: idx.text.slice(startOffset, endOffset),
          before: idx.text.slice(0, startOffset),
          after: idx.text.slice(endOffset),
        };
      },
      applyChanges: (startOffset, segments, accepted) => {
        if (!editor) return false;
        const idx = buildTextIndex(editor.state.doc);
        const tr = closeHistory(editor.state.tr);
        const ok = applyAcceptedChanges(tr, idx, startOffset, segments, accepted);
        if (!ok) return false;
        closeHistory(tr);
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
      insertAt: (offset, text, lead = "") => {
        if (!editor) return;
        const idx = buildTextIndex(editor.state.doc);
        const tr = closeHistory(editor.state.tr);
        insertProse(tr, idx, offset, text, lead);
        closeHistory(tr);
        editor.view.dispatch(tr.scrollIntoView());
      },
      rangeHasMarks: (s, e) => {
        if (!editor) return false;
        const idx = buildTextIndex(editor.state.doc);
        return rangeHasMarks(editor.state.doc, idx.posAt(s), idx.posAt(Math.max(s, e - 1)) + 1);
      },
      selectOffsets: (s, e) => {
        if (!editor) return;
        const idx = buildTextIndex(editor.state.doc);
        const from = idx.posAt(s);
        const to = e > s ? idx.posAt(e - 1) + 1 : from;
        const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)).scrollIntoView();
        editor.view.dispatch(tr);
        editor.view.focus();
      },
      setFind: (query, current = 0) => {
        if (!editor) return { query, current: 0, matches: [] };
        editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, current }));
        const st = findKey.getState(editor.state)!;
        const m = st.matches[st.current];
        if (m) {
          const dom = editor.view.domAtPos(m.from);
          const el = (dom.node.nodeType === 1 ? dom.node : dom.node.parentElement) as HTMLElement | null;
          el?.scrollIntoView({ block: "center" });
        }
        return st;
      },
      showSuggestion: (s) => {
        if (!editor) return false;
        try {
          editor.view.dispatch(editor.state.tr.setMeta(suggestionKey, { s }).setMeta("addToHistory", false));
          hadOverlay.current = Boolean(s);
          return true;
        } catch {
          editor.view.dispatch(editor.state.tr.setMeta(suggestionKey, { s: null }).setMeta("addToHistory", false));
          hadOverlay.current = false;
          return false;
        }
      },
      undo: () => editor?.chain().focus().undo().run(),
      redo: () => editor?.chain().focus().redo().run(),
      focus: () => editor?.commands.focus(),
      toggle: (m) => {
        if (!editor) return;
        const c = editor.chain().focus();
        if (m === "bold") c.toggleBold().run();
        else if (m === "italic") c.toggleItalic().run();
        else if (m === "h2") c.toggleHeading({ level: 2 }).run();
        else if (m === "h3") c.toggleHeading({ level: 3 }).run();
        else c.setHorizontalRule().run();
      },
    }),
    [editor]
  );

  return <EditorContent editor={editor} />;
});
