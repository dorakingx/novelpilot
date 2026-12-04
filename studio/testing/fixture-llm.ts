import { FixtureLlmAdapter, LlmError, type LlmRequest } from "../ai/llm";

/**
 * Deterministic answers for UI tests and local demos. Labelled as a test fixture in the UI; only reachable
 * from development builds (`?fixture=1`) and tests. Special instructions trigger failure paths:
 *   "#fail-quota", "#fail-auth", "#fail-network", "#bad-json", "#slow"
 */
export function createFixtureAdapter() {
  const adapter = new FixtureLlmAdapter(async (req: LlmRequest) => {
    const p = req.prompt;
    const ja = /[ぁ-んァ-ン一-龯]/.test(p.slice(-400));
    if (p.includes("#fail-quota")) throw new LlmError("quota", "fixture quota");
    if (p.includes("#fail-auth")) throw new LlmError("auth", "fixture auth");
    if (p.includes("#fail-network")) throw new LlmError("network", "fixture network");
    if (p.includes("#slow"))
      await new Promise<void>((r, reject) => {
        const timer = setTimeout(r, 4000);
        req.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new LlmError("cancelled", "cancelled"));
        });
      });
    if (req.format === "json") {
      if (p.includes("#bad-json")) return { text: '{"findings": [ {"kind": "check", "quote": ', stopReason: "end" as const };
      const body = p.split(/## (?:本文|Chapter text)\n/)[1] ?? "";
      const firstSentence = (body.match(ja ? /[^。\n]{6,40}。/ : /[^.\n]{10,120}\./) ?? [""])[0].trim();
      return {
        text: JSON.stringify({
          findings: [
            firstSentence ? { kind: "check", quote: firstSentence, reason: ja ? "（テスト用）確認してください。" : "(test fixture) Please check this.", entries: [] } : null,
            { kind: "style", quote: ja ? "本文に存在しない引用" : "a quote that is not in the text", reason: "invented" },
          ].filter(Boolean),
        }),
        model: "fixture",
        stopReason: "end" as const,
      };
    }
    if (p.includes("## 推敲する部分") || p.includes("## Passage to revise")) {
      const passage = (p.split(/## (?:推敲する部分|Passage to revise)\n/)[1] ?? "").split(/\n\n## /)[0];
      if (p.includes("#same")) return { text: passage, model: "fixture", stopReason: "end" as const };
      const revised = ja
        ? passage.replace(/た。/g, "ていた。").replace(/静かに/g, "そっと")
        : passage.replace(/\bstood\b/g, "hung").replace(/\bcold\b/g, "icy").replace(/\bsingle\b/g, "lone");
      return { text: revised === passage ? passage + (ja ? "そして息をついた。" : " She breathed out.") : revised, model: "fixture", stopReason: "end" as const };
    }
    return {
      text: ja ? "風が変わった。ナギは顔を上げ、霧の向こうに灯りを探した。\n\n灯台の窓は、まだ暗いままだった。" : "The wind changed. Nagi looked up and searched the fog for a light.\n\nThe lighthouse windows were still dark.",
      model: "fixture",
      stopReason: "end" as const,
    };
  });
  Object.defineProperty(adapter, "label", { value: "Test fixture (no AI, not billed)" });
  return adapter;
}
