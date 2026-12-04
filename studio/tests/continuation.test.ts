import assert from "node:assert/strict";
import { test } from "node:test";
import { continuationLead } from "../domain/text";

test("continuation separator: English after a word gets a space; Japanese, whitespace, punctuation and new paragraphs do not", () => {
  assert.equal(continuationLead("rippled by the salt air.", 24, "She smoothed the paper.", "en"), " ");
  assert.equal(continuationLead("air. ", 5, "She smoothed it.", "en"), "");
  assert.equal(continuationLead("air.\n", 5, "She smoothed it.", "en"), "");
  assert.equal(continuationLead("", 0, "She smoothed it.", "en"), "");
  assert.equal(continuationLead("and then", 8, ", quietly, she left.", "en"), "");
  assert.equal(continuationLead("air.", 4, "She left.\nThe door shut.", "en"), "");
  assert.equal(continuationLead("潮風に揺れていた。", 9, "彼女は紙を伸ばした。", "ja"), "");
});
