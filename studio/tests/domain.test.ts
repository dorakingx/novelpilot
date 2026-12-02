import assert from "node:assert/strict";
import { test } from "node:test";
import { composeAccepted, diffSegments, changeIds } from "../domain/diff";
import { addChapter, createProjectMeta, moveChapter, orderedChapters, removeChapterFromOrder } from "../domain/project";
import {
  countCharacters,
  countWords,
  docToMarkdown,
  docToPlainText,
  markdownToDoc,
  plainTextToDoc,
  quoteExists,
  sanitizeDoc,
} from "../domain/text";
import { exportMarkdown, exportPlainText, exportPrintHtml, exportProjectFile, importProjectJson, importText, ImportError } from "../domain/transfer";

test("character count ignores whitespace and counts emoji / surrogate pairs once", () => {
  assert.equal(countCharacters("吾輩は 猫で\nある。"), 8);
  assert.equal(countCharacters("👨‍👩‍👧 𠮷野家"), 4);
  assert.equal(countCharacters(""), 0);
});

test("word count is whitespace based and ignores punctuation-only tokens", () => {
  assert.equal(countWords("The cat sat — on the mat."), 6);
  assert.equal(countWords("  "), 0);
});

test("plain text and markdown round-trip through the document model", () => {
  const doc = plainTextToDoc("一行目\n\n二行目\n* * *\n三行目");
  assert.equal(doc.content.length, 4);
  assert.equal(doc.content[2].type, "horizontalRule");
  const md = markdownToDoc("## Scene\n\nShe said **no** and *left*.\n\n---\n\n<script>alert(1)</script>");
  assert.equal(md.content[0].type, "heading");
  const back = docToMarkdown(md);
  assert.match(back, /\*\*no\*\*/);
  assert.match(back, /\*left\*/);
  // HTML is kept as literal text, never interpreted
  assert.match(docToPlainText(md), /<script>alert\(1\)<\/script>/);
});

test("sanitizeDoc drops unknown nodes and marks", () => {
  const doc = sanitizeDoc({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "ok", marks: [{ type: "link", attrs: { href: "javascript:x" } }, { type: "bold" }] }] },
      { type: "iframe", content: [{ type: "text", text: "x" }] },
    ],
  });
  assert.deepEqual(doc.content[0], { type: "paragraph", content: [{ type: "text", text: "ok", marks: [{ type: "bold" }] }] });
  assert.equal(doc.content[1].type, "paragraph");
  assert.deepEqual(sanitizeDoc("nope"), { type: "doc", content: [{ type: "paragraph" }] });
});

test("quoteExists tolerates whitespace / bracket differences but rejects invented quotes", () => {
  const text = "「行かないで」と彼女は言った。\nThe door  was open.";
  assert.ok(quoteExists(text, "行かないで と彼女は言った"));
  assert.ok(quoteExists(text, "the door was open"));
  assert.ok(!quoteExists(text, "彼は笑った"));
});

test("chapter ids are stable across reorder and removal", () => {
  let meta = createProjectMeta({ title: "Test", language: "en", chapterTitles: ["A", "B", "C"] });
  const [a, b, c] = meta.chapterOrder;
  meta = moveChapter(meta, c, -2);
  assert.deepEqual(meta.chapterOrder, [c, a, b]);
  const added = addChapter(meta, a, "D");
  assert.deepEqual(added.meta.chapterOrder, [c, a, added.chapter.id, b]);
  const removed = removeChapterFromOrder(added.meta, b);
  assert.equal(removed.chapters[b].title, "B", "removed chapter metadata is kept for restore");
  assert.deepEqual(orderedChapters(removed).map((x) => x.title), ["C", "A", "D"]);
});

test("diff segments compose to source (none accepted) and proposal (all accepted) in Japanese and English", () => {
  for (const [lang, src, prop] of [
    ["ja", "彼は静かに扉を開けた。部屋は暗かった。", "彼はそっと扉を開けた。部屋は真っ暗だった。"],
    ["en", "He opened the door slowly. The room was dark.", "He eased the door open. The room was pitch dark."],
  ] as const) {
    const segs = diffSegments(src, prop, lang);
    const ids = changeIds(segs);
    assert.ok(ids.length >= 2);
    assert.equal(composeAccepted(segs, new Set()), src);
    assert.equal(composeAccepted(segs, new Set(ids)), prop);
    const partial = composeAccepted(segs, new Set([ids[0]]));
    assert.notEqual(partial, src);
    assert.notEqual(partial, prop);
  }
});

test("nearby word changes are merged into readable hunks (real-model rewrite)", () => {
  const src = "The lighthouse door stood half open. Nagi knocked three times before she stepped in. No answer. The rail of the spiral stair was cold";
  const prop = "The lighthouse door stood ajar. Nagi knocked three times before stepping inside, but no answer came. The spiral staircase railing felt cold";
  const segs = diffSegments(src, prop, "en");
  const ids = changeIds(segs);
  assert.ok(ids.length <= 6, `got ${ids.length} hunks`);
  assert.equal(composeAccepted(segs, new Set(ids)), prop);
  assert.equal(composeAccepted(segs, new Set()), src);
  for (const s of segs) if (s.kind === "change") assert.equal(src.slice(s.start, s.start + s.removed.length), s.removed);
});

test("export skips empty chapters and keeps order; project JSON re-imports with the same content", () => {
  const meta = createProjectMeta({ title: "夜の図書館", language: "ja", chapterTitles: ["始まり", "空白", "終わり"] });
  const [c1, c2, c3] = meta.chapterOrder;
  const bodies = {
    [c1]: plainTextToDoc("一。\n「二」、三！"),
    [c2]: plainTextToDoc(""),
    [c3]: markdownToDoc("**強調**と*斜体*。\n\n---\n\n最後の行。"),
  };
  const txt = exportPlainText(meta, bodies);
  assert.match(txt, /第1章　始まり/);
  assert.doesNotMatch(txt, /空白/);
  assert.ok(txt.indexOf("始まり") < txt.indexOf("終わり"));
  const md = exportMarkdown(meta, bodies);
  assert.match(md, /\*\*強調\*\*/);
  const html = exportPrintHtml(meta, bodies);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /lang="ja"/);

  const bible = { projectId: meta.id, entries: [], threads: [], needsCheck: [] };
  const json = exportProjectFile(meta, bible, bodies);
  const back = importProjectJson(json);
  assert.notEqual(back.meta.id, meta.id, "import never reuses ids");
  assert.deepEqual(orderedChapters(back.meta).map((c) => c.title), ["始まり", "空白", "終わり"]);
  back.meta.chapterOrder.forEach((id, i) => assert.deepEqual(back.bodies[id], bodies[meta.chapterOrder[i]]));
});

test("unknown project versions and non-project JSON are refused", () => {
  assert.throws(() => importProjectJson(JSON.stringify({ format: "novelpilot.project", version: 99 })), (e: unknown) => e instanceof ImportError && e.code === "unknown-version");
  assert.throws(() => importProjectJson("{\"hello\":1}"), (e: unknown) => e instanceof ImportError && e.code === "not-a-project");
  assert.throws(() => importProjectJson("not json"), ImportError);
});

test("text import splits chapters on headings and detects language", () => {
  const w = importText("story.txt", "第1章 雨\n雨が降る。\n\n第2章 晴れ\n晴れた。");
  assert.equal(w.meta.language, "ja");
  assert.equal(w.meta.chapterOrder.length, 2);
  const md = importText("book.md", "# My Book\n\n## Chapter 1\n\nIt rained.\n\n## Chapter 2\n\nIt cleared.");
  assert.equal(md.meta.title, "My Book");
  assert.equal(md.meta.language, "en");
  assert.equal(md.meta.chapterOrder.length, 2);
});

test("previous NovelPilot exports import chapters and characters", () => {
  const legacy = {
    title: "Old",
    language: "en",
    storyBible: {
      chapters: [
        { number: 2, title: "Two", draft: "Second." },
        { number: 1, title: "One", draft: "First." },
      ],
      characters: [{ name: "Ren", role: "lead", desire: "truth" }],
      worldbuilding: { rules: "Memory can be traded." },
    },
  };
  const w = importProjectJson(JSON.stringify(legacy));
  assert.deepEqual(orderedChapters(w.meta).map((c) => c.title), ["One", "Two"]);
  assert.equal(w.bible.entries.length, 2);
});
