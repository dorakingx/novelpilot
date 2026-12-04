# Implementation status — NovelPilot studio + Anna target

Single status page for this work (the App Studio dashboard mirrors it). Branch `feat/anna-writing-studio`.
Last updated 2026-12-02. Grades: **pass** (evidence below) · **partial** (part verified, rest named) ·
**fail** · **not-run** · **n/a**. Automated checks passing is not a claim of full accessibility or
real-user validation.

## Where it stands

| Phase | State | Notes |
|---|---|---|
| Brief & rules | done | `SPEC.md` (scope and A01–A15 from the owner's request) |
| Design | done | `docs/architecture.md` (layers, storage keys, proposal rules, Anna decisions) |
| Build | core done | web studio working end to end; Anna bundle + Executa built and validated locally |
| Verify / QA | in progress | independent review (8 major findings, all fixed with regression tests), E2E 9/9 incl. axe and 100k perf, AI eval on Anna (17/20; review pass^3 5/6) — see `docs/ai-eval.md`. UI quality loop: 2.56 → 3.00 → 3.00 → (inline track changes, D5 A) 2.78 → 3.11 (plateau; `docs/ui-iterations.md`); E2E 15/15 |
| Release prep | not started | nothing pushed, deployed or submitted |

## Baseline (previous version, `main` @ 56722ab, reproduced 2026-12-02)

- Reload after the Judge Demo returned to the empty launcher: **all work lost** (no persistence).
- `window.confirm` used before PDF export; `resetProject()` discards the work.
- Static review items (fallback prose / fabricated "no issues", chapter-agnostic chat revisions, IME Enter,
  layered retries) confirmed in source (`lib/agent-fallbacks.ts`, `lib/run-agent.ts`,
  `components/ChapterChatPanel.tsx`, `components/PlanChatPanel.tsx`, `lib/gemma.ts`). The new studio does
  not use those paths; the old pipeline is kept at `/classic` for comparison only.

## Acceptance checks

| ID | Grade | Evidence | Not yet verified |
|---|---|---|---|
| A01 write without AI, IME | pass (emulated IME) | Browser: typed a new paragraph, Enter, selection, undo/redo (web, EN). All Enter handlers in studio inputs check `isComposing`; the editor is ProseMirror (native IME handling) | E2E: CDP IME composition inserts once; Enter while composing does not commit. Not tried with a physical Japanese keyboard |
| A02 reload restores | pass (web + real Anna) | Browser: typed → "Saved in this browser" → reload → same text, same chapter (`#work=` + per-device resume point). Unit: `storage.test.ts` save→reload | — (real Anna: a new Anna window loaded the work and inserted text from APS) |
| A03 save failure | pass (unit) / partial (UI) | `saver.test.ts`: injected network failure keeps text, status `error`, backoff retry succeeds; quota not auto-retried. UI banner with Retry + "Export the text" | Forcing offline in a real browser session |
| A04 two tabs | pass | `saver.test.ts`: second writer gets a conflict; "use mine" keeps theirs in history, "open theirs" keeps mine in history; IndexedDB CAS test | E2E: two real tabs typing at once → visible conflict; the losing tab's text found in History |
| A05 proposal stays on its chapter | pass | Browser: proposal made on ch.1, switched to ch.2, accepted → app reopened ch.1 and applied there; ch.2 unchanged | — |
| A06 late result vs manual edits | pass (unit) | `proposals.test.ts`: changed source → conflict; moved-but-unique text relocated; ambiguous → conflict. UI shows "original text changed" with copy / ask again | Browser repro with a slow live model |
| A07 partial accept + one undo | pass | `editor.test.ts` (marks outside the change kept, heading kept, one undo restores exactly); browser: 2 of 3 changes accepted, bold kept, "Undo accept" restored the paragraph | Japanese multi-paragraph proposal in the browser |
| A08 failures never look like success | pass | `ai.test.ts` (empty / placeholder / wrong language / unchanged / truncated / invalid JSON → `bad-output`); review drops invented quotes (browser: "1 finding dropped"); Executa: malformed JSON → failed chapter, all-failed run → `failed` | — |
| A09 cancel / reload / resume | partial | Unit: cancel aborts and discards late result; reload marks in-flight requests `unknown` (not re-sent). Executa protocol test: re-invoking a run does not re-pay finished chapters; quota stops the run keeping finished chapters | Live cancel in Anna; Cloud Agent sleep/restart |
| A10 Anna auth / credit failure | partial | Adapter maps `APP_QUOTA_EXCEEDED` / `APP_NOT_GRANTED` / error frames; harness (`--no-llm`): refusal shown as "AI is not available here", nothing applied. `check-anna-bundle.mjs`: no provider code or `/api/` paths in the Anna bundle | Real Anna account with low credit |
| A11 reorder / archive / restore | partial | Unit: stable ids across reorder/remove/restore; shelf archive/restore implemented | Browser pass over archive → restore with proposals and history |
| A12 export / re-import | partial | Unit: JA export keeps order and punctuation; project JSON round-trips bodies exactly; unknown versions refused | 102k-character import/edit measured (open 97 ms, switch ~50 ms, worst key 16 ms); printed PDF glyph check not run |
| A13 isolation | partial | Revisions from another work are refused (unit). Anna: data only in the app's `scope:"app"` bucket under the host's user identity; no client-supplied user id | Two real Anna accounts |
| A14 keyboard / phone / zoom | pass (automated) | Browser: 390 px — no horizontal scroll; panels become drawers below 1080 px; reorder has keyboard buttons; shortcuts listed in Display settings | E2E: keyboard-only create → write; no horizontal scroll at 320/390/640 px; axe 0 serious/critical (light+dark). Screen reader not tried |
| A15 icon | partial | `artifacts/brand/sheet.png`: 16/32/48/120 px on light and dark, mono variant, round and rounded masks | Anna listing image spec check at release |

## Anna target (checked 2026-12-02)

| Check | Result |
|---|---|
| `anna-app validate --strict` (CLI 0.1.68, schema dispatcher 0.36.0) | pass |
| `npm run build:anna` → bundle 5 files / ~750 KiB, Executa 20 KiB; boundary check (no provider code, no inline scripts) | pass |
| `anna-app dev --no-llm`: bundle loads, SDK connects, sample work saved through `anna.storage` ("Saved to Anna") | pass (legacy dev storage) |
| `anna-app executa dev`: describe, `ping` (v2, sampling negotiated), `review_work` | pass |
| Executa protocol tests (fake Agent): 7/7 | pass |
| Background job from the window (`tools.invokeAsync`) in the harness | dispatched; failed as expected because `--no-llm` disables reverse sampling (`tool_failed`) |
| Real Anna host LLM (`anna-app dev --storage aps`, owner's account) | **pass** — continue (5 s), revise (accepted, bold kept), chapter review (1 verified quote); model reported by Anna: `google/gemini-3-flash-preview` |
| Real APS storage | **pass** — sample created, edits "Saved to Anna", reloaded in a new Anna window |
| Export via `anna.files` | **partial** — upload + download call succeeded ("Exported"); the host save dialog did not appear in the embedded test browser |
| Private working draft + version 0.1.0 (not released, not submitted) | pass — `anna-app apps push` / `apps cut 0.1.0`; Executa 1.0.1 archives on Anna's CDN; listing logo uploaded |
| Installed in the owner's Anna (production host) | pass — app opens from the dashboard, sample saved "Saved to Anna", reopened after reload with the work intact |
| Background job (bundled Executa) | **fail** — `tool_failed`: the Executa is *optional*, and Anna does not auto-install optional Executas; the owner's Cloud Agent (v1.1.0-beta.58) lists "NovelPilot Engine — Not Installed" with no install control. Options: make it required (auto-install, but the window waits while the Agent wakes) or keep the feature off on Anna for now |
| Decision D4 (2026-12-03) | Background review hidden on Anna for now (`ANNA_BACKGROUND_REVIEW = false` in `anna/src/main.tsx`); private 0.1.1 cut and installed; per-chapter review verified on the installed app (2 findings) |
| Decision D6 (2026-12-03) | Private 0.1.2 cut (version_id 3168, still draft, not released) and installed from the Developer Console. On the installed app with the real Anna model (`google/gemini-3-flash-preview`): revise → 5 changes drawn inline, change 3 left out, "Accept 4 of 5" applied the other four with bold kept; chapter review → 1 open finding; continue → continuation drawn inline, dismissed; close + reopen → revised text (81 words) and review state restored from Anna storage. Defect found: an English continuation inserted after a word ran into it ("air.She") → fixed in code with `continuationLead` (unit test); **not yet in the installed app** (needs a 0.1.3 cut) |
| Decision D7 (2026-12-04) | Private 0.1.3 cut (version_id 3170, draft) with the spacing fix and new listing text, installed. Japanese on real Anna: continue (paragraph breaks kept, no stray space) and review (2 findings quoting the text) pass; **revise failed** ("answer wasn't usable") and **Ask again silently did nothing** (it looked for a selection that had been cleared). **Tab-switch bug found**: returning to Manuscript showed the chapter as first opened (stored data intact, but typing then could overwrite newer text). All three fixed in code with E2E tests (22/22; the tab test fails on the old code); not yet installed — needs a 0.1.4 cut. Release materials: `docs/privacy.md`, `docs/release/anna-listing.md`, README |
| Decision D8 (2026-12-04) | Private 0.1.4 cut (version_id 3188, draft, not released) and installed. Real Anna (`google/gemini-3-flash-preview`): **Japanese revise passes** (7 changes inline, 1 left out, 6 applied, 511 chars restored after reopen); **tab switch keeps text** (typed marker kept after Review and Structure; pending suggestion and left-out change kept); Japanese continue (4 paragraphs) and review (2 findings with exact quotes) pass; English revise with partial accept (6 of 7) passes. Six listing screenshots captured (`docs/release/screenshots/`). Post-cut fix: continuation preview no longer shows a blank line the insert does not add (E2E 22/22) |
| Decision D9 (2026-12-04) | Owner tries 0.1.4. Added **permanent delete** (code only, not cut): archived works → Delete permanently (every stored piece of the work: meta, chapter heads, revisions, bible, AI state, job records); removed chapters → Delete permanently (text, history, AI suggestions/reviews and thread marks for it). Confirmation dialog with Cancel focused. New `StorageAdapter.delete` in memory, IndexedDB and Anna APS adapters. Also: the bookshelf now shows the card actions (rename, duplicate, archive) when there is only one work — before, a single work could not be archived; and when every work is archived the shelf still offers New work / Bring a manuscript. Unit 65/65, E2E 24/24, Anna 7/7 |
| Decision D10 (2026-12-04) | Owner: no feedback on 0.1.4. Private 0.1.5 cut (version_id 3192, draft, not released) and installed. Real Anna, throwaway work "Delete test (temporary)" with 2 chapters: chapter 2 (the open chapter) removed → Delete permanently → gone, editor moved to chapter 1; work archived → Delete permanently → "Deleted" with nothing left over; after reopening the app the work and the archived entry are gone, the other two works unchanged (914 chars, 119 words). Storage keys were not inspected directly (the app runs in Anna's cross-origin frame); evidence is the UI and the zero-leftover result |
| Decision D11 (2026-12-04) | PR https://github.com/dorakingx/novelpilot/pull/1 opened (not merged); CI and Vercel preview build pass. Preview (behind Vercel sign-in): studio loads and saves in the browser, but **web AI fails**: `/api/test-provider` on the preview reports OpenRouter 401 "User not found" and Google 400 "API key not valid". **Production has the same result today**, so the current public site's AI is already broken (not caused by this branch). Fix needs new provider keys entered in Vercel's environment settings. `anna-app apps sync-meta --dry-run` works (name, tagline, description, links, logo); it does not carry screenshots or a privacy field. Listing text now mentions permanent delete |
| Decision D12–D13 (2026-12-04) | Owner: expired Vercel keys are fine; Anna is the product. PR #1 merged to `main` (2bc821b); Vercel production now serves the studio (`/`, `/classic` and the API return 200; web AI off). Anna listing synced (text, logo) and privacy URL + 6 screenshot URLs saved in the Developer Console. App still a **draft**: not released, not submitted for review |
| Decision D14 (2026-12-04) | Submitted v0.1.5 for Anna review (`apps submit-review`): status `pending_review`. Approval publishes to the App Store immediately (console wording). Reviewer notes not attached (no field in the CLI; the console's submit button opened a browser dialog that I closed without answering, so nothing was sent from it) |

Found with the real model and fixed: word-level diffs were too fragmented to review (now merged into readable hunks), and `*italic*` markers were inserted literally (now real formatting). The single real review finding was a false positive (claimed a rule the bible doesn't state) — input for the AI evaluation set.

Bugs found and fixed while testing in the harness: storage `get` without `exists`/`etag` on the legacy
backend (work "not found"), and ignored `event:"error"` stream frames (wrong error shown).

## Commands

```
npm run lint        # ESLint (0 errors)
npm run typecheck   # tsc --noEmit
npm test            # 54 unit tests (studio + legacy formatter)
npm run test:anna   # Anna bundle build + boundary check + 7 Executa protocol tests (Node 22)
npm run build       # Next.js web build
cd anna && npm install && npx anna-app validate --strict
```

## Known gaps / next

1. Bundled Executa on real Anna (needs a private working draft via `anna-app apps push`) and a check of the host save dialog in a normal browser.
2. UI: plateau at 3.00/5 (AI critics). Next structural step: AI changes shown inside the manuscript; richer History. Physical-keyboard IME check; printed PDF check.
3. UI polish seen on phone width: header actions wrap onto a second row; "Partially accepted" label.
4. AI quality: see `docs/ai-eval.md` (Japanese review over-flags; 'no changes' revise state).
5. Structure-level AI (outline suggestions) and bible extraction from text — not implemented.
