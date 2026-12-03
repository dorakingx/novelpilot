# UI quality loop — iterations

Rubric Q1–Q9 (`ui-quality-loop.md`), two independent AI critics per round, lower score per criterion counts.
Screenshots: `artifacts/ui/iter-N/` (not committed; regenerate with `UI_ITER=N npx playwright test e2e/capture.spec.ts`).
These are AI reviews of screenshots, not real-user tests.

## Iteration 1 — 2026-12-03 (commit ba2a164 + Esc fix)

| | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Mean |
|---|---|---|---|---|---|---|---|---|---|---|
| Critic A | 3 | 2 | 3 | 3 | 2 | 3 | 2 | 2 | 3 | 2.56 |
| Critic B | 3 | 2 | 3 | 3 | 2 | 3 | 2 | 2 | 3 | 2.56 |
| **Lower** | 3 | 2 | 3 | 3 | 2 | 3 | 2 | 2 | 3 | **2.56** |

Top defects: toolbar showed "0 words" (count read before the editor existed); AI panel small print always
visible; review "1/1" chip, revision hash, version size without unit; dialogs pinned top-left; clipped labels
at 390 px (bible chips, export, history); colour-only save dot on phones; insertions marked only by colour;
past-tense review buttons; icon-only shelf actions; bible/structure read as admin forms.

Changes for iteration 2: immediate, correct word count (+ E2E test); "What's sent" fold; one primary AI
action; "Tap a change to leave it out" + "Accept 2 of 3" only when meaningful; underlined insertions;
icons on status chips; review summary strip with per-chapter shapes (✓ ! ↻ ◐ ×), outdated detection for any
chapter, "1 open" chip, time instead of hash; verb buttons (Accept / Dismiss / Mark resolved); units in
history; dialogs centred (bottom sheet with grabber on phones); drawers with close buttons and Esc; phone
header on one row with a "Saved" word; bible "All"/"Type" labels and scrollable chips; notes-like fields in
bible/structure; labelled shelf and structure actions; Sample chip contrast; scene-break icon.

## Iteration 2 — 2026-12-03 (commit ef2fa58)

| | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Mean |
|---|---|---|---|---|---|---|---|---|---|---|
| Critic A | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 3 | 3.00 |
| Critic B | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 3 | 3.00 |
| **Lower** | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 2 | 3 | **3.00** (+0.44) |

Top defects: outdated review looked current and kept Accept; summary contradicted the row; AI panel card
overflowed at 1440; history sheet narrow and truncated at 390; tiny per-change toggles; progress bar looked
like measured progress under reduced motion; "Ask again" offered when the allowance is gone; same icon for
Accept and Mark resolved; bible as always-open forms; phone tabs/toolbar clipped; placeholder contrast.

Changes for iteration 3: outdated findings faded with only Dismiss / Mark resolved and a primary "Review
again"; summary counts current vs outdated; card overflow fixed; full-width history sheet, single column on
phones; 44 px change rows under each diff ("1 stood → hung ✓"); striped indeterminate bar under reduced
motion; no retry for quota/auth; "Stopped. Your text is unchanged."; older suggestions folded under
"Earlier"; shorter card headers; distinct icons; read-first bible cards with Edit/Done; phone tabs fit,
focus button hidden on phones; placeholder colour; export names the empty chapters; shelf shows the hero
only when there is one work; cover colour derived from the title.

## Iteration 3 — 2026-12-03 (commit 7194890)

| | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Mean |
|---|---|---|---|---|---|---|---|---|---|---|
| Critic A | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3.00 |
| Critic B | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3.11 |
| **Lower** | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | **3.00** (±0) |

**Plateau** (rule 7): the lower-of-two mean did not rise by ≥ 0.2 over the best of the last three
iterations (2.56 → 3.00 → 3.00). Detail polishing stops here.

Honesty/contrast defects confirmed in round 3 were still fixed (required during a plateau), guarded by
E2E: outdated review count now reads "1 open (outdated)" and the summary "0 open findings · 1 outdated";
Stop always settles to "Stopped. Your text is unchanged."; suggestion cards name their source/model;
"Formatting outside the changes is kept"; finding actions are "Agree / Dismiss / Fixed — resolve" and an
outdated review offers no Agree; outdated findings use a dashed border instead of fading; small targets
≥ 32 px; phone shelf settings no longer on its own row; "Used in ch. 1". Structure became a compact
outline (title, POV, status chip, length; synopsis folded).

Remaining below-5 themes both critics repeat (structural, not polish): show AI changes **inside the
manuscript** (track-changes style) with a sticky Accept bar, especially on phones; a richer History
(compare against current, restore from preview); a picture of the book's structure (chapter sizes on one
scale); header actions labelled at desktop width; fewer type sizes. No real-user test has been run.

## Iteration 4 — 2026-12-03 (commit 1952f02 + History compare) — D5 A structural change

The owner chose one structural redesign (D5 A): AI revisions are drawn **inside the manuscript** as
numbered insertions/deletions (click a change to include or leave it out), a sticky bar applies them, and
History compares a version with the current text. Captured as `artifacts/ui/iter-5`.

| | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Mean |
|---|---|---|---|---|---|---|---|---|---|---|
| Critic A | 3 | 3 | 4 | 3 | 2 | 3 | 2 | 3 | 3 | 2.89 |
| Critic B | 3 | 3 | 3 | 4 | 2 | 3 | 3 | 3 | 3 | 3.00 |
| **Lower** | 3 | 3 | 3 | 3 | 2 | 3 | 2 | 3 | 3 | **2.78** (−0.22) |

The structural change introduced a real honesty bug that both critics found independently: after leaving
the Manuscript tab (or editing inside the suggested passage) the inline marks disappeared but the bar still
offered "Accept all". Other confirmed defects: the suggestion appeared three times (inline, panel preview,
panel change list); the live suggestion could be folded under "Earlier"; an outdated review said "1 open
(outdated)" next to a summary of "0 open"; unlabelled coverage squares; ~10 px change numbers; icon-only
header actions; "Saved" on phones hid where; "fixture" vs "test-fixture"; editor focus ring read as a box
around the whole chapter.

Changes for iteration 5 (all E2E-guarded where behavioural):
- One state for the suggestion: when an edit touches the suggested passage the proposal itself becomes
  *conflict* (bar and marks go, the card says why); after a remount (tab switch) the marks are redrawn.
  New E2E: "editing inside a shown suggestion retires it everywhere", "inline suggestion is still drawn
  after visiting another tab".
- While a suggestion is shown in the text the panel card is one line ("3 changes shown in the text — apply
  from the bar below") with details folded; live work is ordered first and never folded; Continue becomes
  secondary while a suggestion waits.
- One outdated rule for the review list and the strip; outdated rows read "Outdated — the text changed ·
  1 to re-check" in a neutral chip and findings show "outdated" instead of "Open"; strip cells are numbered
  (44×32 px) with stronger borders.
- Change numbers are 12 px filled badges; deletions keep the ink colour; editor focus ring removed (the
  caret shows focus); header actions show text labels from 1280 px; phone save status "Saved locally".

## Iteration 5 — 2026-12-03 (commit a04b230), captured as `artifacts/ui/iter-6`

| | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Q9 | Mean |
|---|---|---|---|---|---|---|---|---|---|---|
| Critic A | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3.11 |
| Critic B | 4 | 3 | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3.22 |
| **Lower** | 4 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | **3.11** (+0.33 vs iter 4; +0.11 vs best of last three) |

Still a **plateau** by rule 7 (best of the last three was 3.00; +0.11 < 0.2). Honesty went from 2 to 3 for both
critics; the structural change itself (inline changes) raised Q1 to 4.

Honesty defects confirmed in round 5 and fixed afterwards (commit after a04b230; E2E 15/15):
- On phones the AI sheet covered the bar that applies a new suggestion → the sheet closes when a suggestion
  is placed (new E2E "phone: … the AI sheet closes …").
- Review summary "0 of 3 chapters reviewed" beside "Reviewed Dec 3" → "0 of 3 chapters reviewed and up to
  date · 0 open findings · 1 to re-check".
- Bar after edits elsewhere in the chapter: now says "(other text changed since; this passage is still as it
  was)" — the passage is re-located against the current text before it is drawn or applied.
- Export says that pending AI suggestions are not included; the empty-chapter notice is an inline warning
  with an icon instead of a box that looked like a control.
- Empty AI panel hint pointed at "actions next to the text" → names the real buttons.
- Quota message says Anna does not report the remaining amount or reset time to the app.
- Same save wording on desktop and phone ("Saved in this browser" / "Saved in browser").
- Reduced-motion progress dashes at full colour (critic measured 2.85:1).

Not done (structural or taste, left for real-user feedback): two-pane History with preview/restore, a
dismissible sample banner and calmer chrome, labelled phone header/structure icons via a "More" menu,
one status-chip system across review and bible, the bible "Used in ch." chip for thread-only entries,
3 type sizes. No real-user test has been run.
