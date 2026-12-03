import assert from "node:assert/strict";
import { test } from "node:test";
import { getSchema } from "@tiptap/core";
import { Node as PMNode } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { closeHistory, history, undo } from "@tiptap/pm/history";
import { changeIds, composeAccepted, diffSegments } from "../domain/diff";
import { docToPlainText, sanitizeDoc } from "../domain/text";
import type { ManuscriptDoc } from "../domain/types";
import { manuscriptExtensions } from "../ui/editor/extensions";
import { applyAcceptedChanges, buildTextIndex, insertProse, rangeHasMarks } from "../ui/editor/text-index";
import { suggestionKey, suggestionOverlay } from "../ui/editor/suggestions";

const schema = getSchema(manuscriptExtensions());

const sample: ManuscriptDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "一" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "彼は" },
        { type: "text", text: "静かに", marks: [{ type: "bold" }] },
        { type: "text", text: "扉を開けた。" },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: "部屋は暗かった。" }] },
    { type: "horizontalRule" },
    { type: "paragraph", content: [{ type: "text", text: "Outside, it rained." }] },
  ],
};

function state(doc: ManuscriptDoc) {
  return EditorState.create({ schema, doc: PMNode.fromJSON(schema, doc), plugins: [history()] });
}

test("text index matches the studio plain-text rule and maps offsets to positions", () => {
  const s = state(sample);
  const idx = buildTextIndex(s.doc);
  assert.equal(idx.text, "一\n彼は静かに扉を開けた。\n部屋は暗かった。\n\nOutside, it rained.");
  for (let o = 0; o < idx.text.length; o++) {
    if (idx.text[o] === "\n") continue;
    const p = idx.posAt(o);
    assert.equal(s.doc.textBetween(p, p + 1), idx.text[o], `offset ${o}`);
    assert.equal(idx.offsetAt(p), o);
  }
});

test("partial accept changes only the accepted span, keeps marks outside it, and is one undo step", () => {
  let s = state(sample);
  const idx = buildTextIndex(s.doc);
  const start = idx.text.indexOf("彼は");
  const source = "彼は静かに扉を開けた。\n部屋は暗かった。";
  const proposed = "彼は静かに扉を押し開けた。\n部屋は真っ暗だった。";
  const segs = diffSegments(source, proposed, "ja");
  const ids = changeIds(segs);
  assert.ok(ids.length >= 2);
  const accepted = new Set([ids[ids.length - 1]]); // only the second-paragraph change
  const tr = closeHistory(s.tr);
  assert.ok(applyAcceptedChanges(tr, idx, start, segs, accepted));
  s = s.apply(tr);
  const after = buildTextIndex(s.doc).text;
  assert.equal(after.slice(start, start + composeAccepted(segs, accepted).length), composeAccepted(segs, accepted));
  assert.match(after, /部屋は真っ暗だった。/);
  assert.match(after, /扉を開けた。/, "rejected change not applied");
  const json = s.doc.toJSON() as ManuscriptDoc;
  const para = sanitizeDoc(json).content[1];
  assert.deepEqual(para, sample.content[1], "first paragraph (with bold) untouched");
  assert.equal(json.content[0].type, "heading");
  // one undo restores the original exactly
  undo(s, (t) => (s = s.apply(t)));
  assert.deepEqual(sanitizeDoc(s.doc.toJSON()), sample);
});

test("accepting all changes inside a bold span keeps bold on the unchanged text", () => {
  let s = state(sample);
  const idx = buildTextIndex(s.doc);
  const source = "彼は静かに扉を開けた。";
  const start = idx.text.indexOf(source);
  const proposed = "彼は静かに扉を押した。";
  const segs = diffSegments(source, proposed, "ja");
  const tr = s.tr;
  applyAcceptedChanges(tr, idx, start, segs, new Set(changeIds(segs)));
  s = s.apply(tr);
  const p = sanitizeDoc(s.doc.toJSON()).content[1];
  assert.equal(docToPlainText({ type: "doc", content: [p] }), proposed);
  const bold = (p as { content: { text: string; marks?: unknown[] }[] }).content.find((n) => n.marks?.length);
  assert.equal(bold?.text, "静かに");
});

test("a change that adds a paragraph break creates a real paragraph", () => {
  let s = state(sample);
  const idx = buildTextIndex(s.doc);
  const source = "部屋は暗かった。";
  const start = idx.text.indexOf(source);
  const segs = diffSegments(source, "部屋は暗かった。\n誰もいない。", "ja");
  const tr = s.tr;
  applyAcceptedChanges(tr, idx, start, segs, new Set(changeIds(segs)));
  s = s.apply(tr);
  const doc = sanitizeDoc(s.doc.toJSON());
  assert.equal(doc.content.length, sample.content.length + 1);
  assert.equal(docToPlainText(doc).split("\n")[3], "誰もいない。");
});

test("inserted model prose turns *italic* / **bold** into marks, not asterisks", () => {
  let s = state(sample);
  const idx = buildTextIndex(s.doc);
  const tr = s.tr;
  insertProse(tr, idx, idx.text.length, "The *t* in *yet* slashed.\n\nShe ran **fast**.");
  s = s.apply(tr);
  const text = buildTextIndex(s.doc).text;
  assert.ok(!text.includes("*"));
  assert.ok(text.endsWith("The t in yet slashed.\nShe ran fast."));
  const json = JSON.stringify(s.doc.toJSON());
  assert.match(json, /"italic"/);
  assert.match(json, /"bold"/);
});

test("insertProse at the end adds paragraphs; rangeHasMarks detects bold", () => {
  let s = state(sample);
  const idx = buildTextIndex(s.doc);
  const tr = s.tr;
  insertProse(tr, idx, idx.text.length, "Then it stopped.\n\nSilence.");
  s = s.apply(tr);
  const text = buildTextIndex(s.doc).text;
  assert.ok(text.endsWith("Outside, it rained.\nThen it stopped.\nSilence."));
  const i2 = buildTextIndex(s.doc);
  const b = i2.text.indexOf("静かに");
  assert.ok(rangeHasMarks(s.doc, i2.posAt(b), i2.posAt(b + 3)));
  assert.ok(!rangeHasMarks(s.doc, i2.posAt(i2.text.indexOf("部屋")), i2.posAt(i2.text.indexOf("部屋") + 2)));
});

test("inline suggestion overlay: never edits the text, survives edits elsewhere, clears on edits inside", () => {
  const ext = suggestionOverlay(() => undefined);
  const plugins = ext.config.addProseMirrorPlugins!.call({} as never) as never[];
  let s = EditorState.create({ schema, doc: PMNode.fromJSON(schema, sample), plugins });
  const idx = buildTextIndex(s.doc);
  const source = "部屋は暗かった。";
  const start = idx.text.indexOf(source);
  const segs = diffSegments(source, "部屋は真っ暗だった。", "ja");
  const before = JSON.stringify(s.doc.toJSON());
  s = s.apply(s.tr.setMeta(suggestionKey, { s: { id: "p1", kind: "revise", start, length: source.length, segments: segs, accepted: changeIds(segs) } }));
  assert.equal(JSON.stringify(s.doc.toJSON()), before, "document unchanged");
  assert.ok(suggestionKey.getState(s)!.deco.find().length >= 2);
  // edit before the range: overlay kept and moved
  s = s.apply(s.tr.insertText("X", 2));
  assert.ok(suggestionKey.getState(s)!.s, "kept after an edit elsewhere");
  // edit inside the range: overlay cleared
  const pos = buildTextIndex(s.doc).posAt(buildTextIndex(s.doc).text.indexOf("暗かった"));
  s = s.apply(s.tr.insertText("Y", pos));
  assert.equal(suggestionKey.getState(s)!.s, null, "cleared after an edit inside the suggestion");
});
