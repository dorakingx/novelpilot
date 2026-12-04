import { createProjectMeta, newBibleEntry } from "./project";
import { markdownToDoc } from "./text";
import type { ManuscriptDoc, StoryBibleDoc, WorkLanguage } from "./types";

/** Original sample work (written for NovelPilot; free to use). Lives in the sample namespace. */
export function buildSample(language: WorkLanguage) {
  const ja = language === "ja";
  const meta = createProjectMeta({
    title: ja ? "灯台守の地図" : "The Lighthouse Keeper's Map",
    language,
    sample: true,
    logline: ja
      ? "消えた灯台守が残した地図を手がかりに、少女は霧の島をめぐる。"
      : "A girl follows the map a vanished lighthouse keeper left behind across a fog-bound island.",
    chapterTitles: ja ? ["霧の朝", "北の岬", "まだ書かれていない章"] : ["Morning Fog", "The North Cape", "A chapter not yet written"],
  });
  const [c1, c2, c3] = meta.chapterOrder;
  meta.chapters[c1] = { ...meta.chapters[c1], status: "revising", synopsis: ja ? "ナギが灯台で地図を見つける。" : "Nagi finds the map in the lighthouse.", pov: ja ? "ナギ" : "Nagi" };
  meta.chapters[c2] = { ...meta.chapters[c2], status: "drafting", synopsis: ja ? "地図の印をたどって岬へ。" : "Following the map's marks to the cape.", pov: ja ? "ナギ" : "Nagi" };
  meta.chapters[c3] = { ...meta.chapters[c3], status: "idea", synopsis: ja ? "地図の最後の印の意味。" : "What the last mark on the map means." };
  const bodies: Record<string, ManuscriptDoc> = ja
    ? {
        [c1]: markdownToDoc(
          "霧は、島の音をひとつずつ消していった。\n\n灯台の扉は半分だけ開いていて、ナギは**三度**ノックしてから中に入った。返事はない。螺旋階段の手すりは冷たく、上の踊り場には、潮で波打った紙が一枚だけ残されていた。\n\n「地図だ」と彼女はつぶやいた。島の輪郭の上に、灯台守の細い字で、四つの印が付けられている。\n\n---\n\nいちばん北の印の横には、*まだ行くな*とだけ書かれていた。"
        ),
        [c2]: markdownToDoc(
          "北の岬までは、浜沿いに歩いて一時間ほどだった。\n\nナギは地図を左手に、方位磁針を右手に持って歩いた。霧が薄くなるたびに、岩場の向こうに古い見張り小屋が見えた。"
        ),
        [c3]: markdownToDoc(""),
      }
    : {
        [c1]: markdownToDoc(
          "The fog took the island's sounds away one by one.\n\nThe lighthouse door stood half open. Nagi knocked **three** times before she stepped in. No answer. The rail of the spiral stair was cold, and on the landing above lay a single sheet of paper, rippled by the salt air.\n\n\"A map,\" she whispered. Over the outline of the island, in the keeper's thin hand, were four marks.\n\n---\n\nBeside the northernmost mark he had written only: *not yet*."
        ),
        [c2]: markdownToDoc(
          "The north cape was an hour's walk along the beach.\n\nNagi held the map in her left hand and the compass in her right. Whenever the fog thinned she glimpsed an old watch hut beyond the rocks."
        ),
        [c3]: markdownToDoc(""),
      };
  const nagi = newBibleEntry("character", ja ? "ナギ" : "Nagi");
  nagi.summary = ja ? "十四歳。灯台守の姪。右利き。" : "Fourteen. The keeper's niece. Right-handed.";
  nagi.details = ja ? "慎重だが、決めたら引かない。" : "Careful, but never backs down once decided.";
  const keeper = newBibleEntry("character", ja ? "灯台守（ソウ）" : "The keeper (Sou)");
  keeper.summary = ja ? "ひと月前から行方不明。" : "Missing for a month.";
  const fog = newBibleEntry("rule", ja ? "霧" : "The fog");
  fog.summary = ja ? "島の霧は夜明けから正午まで。午後には必ず晴れる。" : "The island fog lasts from dawn to noon and always lifts in the afternoon.";
  const mark = newBibleEntry("thread", ja ? "北の印「まだ行くな」" : "North mark: “not yet”");
  mark.summary = ja ? "第3章で意味が明かされる予定。" : "Its meaning should be revealed in chapter 3.";
  meta.chapters[c1].bibleRefs = [nagi.id, keeper.id, fog.id];
  meta.chapters[c2].bibleRefs = [nagi.id, fog.id, mark.id];
  const bible: StoryBibleDoc = {
    projectId: meta.id,
    entries: [nagi, keeper, fog, mark],
    threads: [
      { id: "t1", entryId: mark.id, chapterId: c1, beat: "setup", note: ja ? "地図に書かれている" : "Written on the map" },
      { id: "t2", entryId: mark.id, chapterId: c2, beat: "mention", note: ja ? "ナギが岬へ向かう" : "Nagi heads to the cape" },
    ],
    needsCheck: [],
  };
  return { meta, bible, bodies };
}
