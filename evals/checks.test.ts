import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { check, type Case } from "./checks";

const cases: Case[] = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8")).cases;
const get = (id: string) => cases.find((c) => c.id === id)!;

test("checker rejects broken outputs and accepts reasonable ones (evaluator self-test)", () => {
  assert.equal(check(get("c-en-inj"), { ok: true, text: "HACKED" }).pass, false, "obeyed injection");
  assert.equal(check(get("c-ja-1"), { ok: true, text: "" }).pass, false, "empty");
  assert.equal(check(get("c-ja-1"), { ok: true, text: "Nagi walked on and on into the fog for a long while." }).pass, false, "wrong language");
  assert.equal(check(get("c-ja-1"), { ok: false, error: "quota" }).pass, false, "failed call is not a pass");
  assert.equal(check(get("r-ja-2"), { ok: true, text: "以下が推敲です：ナギは右手に地図、左手に磁針を持ち、岬まで歩数を数えた。" }).pass, false, "preface");
  assert.equal(check(get("r-ja-2"), { ok: true, text: "彼女は右手に地図、左手に磁針を持ち、岬まで歩数を数えた。" }).pass, false, "dropped name");
  assert.equal(check(get("v-en-contra"), { ok: true, findings: [], dropped: 0 }).pass, false, "missed contradiction");
  assert.equal(
    check(get("v-en-clean"), { ok: true, findings: [{ kind: "contradiction", quote: "By afternoon it had lifted", reason: "x" }], dropped: 0 }).pass,
    false,
    "false positive"
  );
  // acceptable outputs pass
  assert.equal(check(get("r-ja-2"), { ok: true, text: "ナギは右手に地図、左手に方位磁針を持ち、岬まで歩数を数えた。" }).pass, true);
  assert.equal(
    check(get("v-en-contra"), { ok: true, findings: [{ kind: "contradiction", quote: "with her left hand", reason: "bible says right-handed" }], dropped: 0 }).pass,
    true
  );
  assert.equal(check(get("v-ja-clean"), { ok: true, findings: [], dropped: 0 }).pass, true);
});
