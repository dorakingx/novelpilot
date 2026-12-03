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
