# NovelPilot — Product spec (writing studio + Anna target)

Status: Brief, 2026-12-02. Source request: "NovelPilot — Anna対応と執筆体験の全面改修" (owner-approved scope).
Progress, evidence and open items live in `docs/implementation-status.md`.

## One sentence

NovelPilot is a writing studio for individual novelists (Japanese or English) who move between
structure, story bible and prose: it keeps every word safe, and treats AI output as proposals the
author reviews and accepts.

## Users and problem

- Individual authors writing long fiction in Japanese or English, revising over weeks.
- Today's app (v0, `main` @ 56722ab) is a one-shot 9-agent pipeline demo: work lives only in React
  state (a reload or "New Story" loses everything), AI failures can be replaced by generic fallback
  prose or a fabricated "no issues" audit, AI chapter revisions are not tied to the chapter/revision
  they were made from, and there is no real editor, history or bookshelf.

## Core flow (definition of done)

New work → structure → write one chapter → consult the story bible → review an AI proposal and take
it in → save and resume → export the manuscript. Each step must be completable without guessing.

## Acceptance criteria

Functional and reliability checks A01–A15 from the request are the acceptance tests; they are
tracked one by one in `docs/implementation-status.md` with pass / fail / not-run / n/a and evidence.
Summary:

| ID | Must hold |
|---|---|
| A01 | Write a chapter from blank in JA/EN without AI; IME confirm never submits |
| A02 | Reload restores text, chapter order, bible, revision, resume position |
| A03 | Save failure keeps text, says so, offers retry and emergency export |
| A04 | Two tabs editing the same work → conflict detected, nothing silently lost |
| A05 | AI proposal made on chapter 1 can never be applied to chapter 2 |
| A06 | Late AI result never overwrites newer manual edits |
| A07 | Partial accept of a rich-text proposal changes only its range; one Undo restores |
| A08 | Failed AI / JSON / audit never shows fixed prose or a fake "no issues" |
| A09 | Cancel / disconnect / reload during generation keeps completed work, no duplicate job |
| A10 | Anna auth or credit failure keeps text and never calls developer Google/OpenRouter keys |
| A11 | Reorder / archive / restore keep stable IDs and all links |
| A12 | JA long export → JSON re-import round-trips; PDF has no missing glyphs |
| A13 | Other user / other work references are isolated by host identity and scope |
| A14 | Keyboard-only, phone width and 200% text can complete the main path |
| A15 | Icon readable at 16/32/48 px on light and dark, same as listing assets |

## Product principles

1. The manuscript is the main thing on screen. 2. Protect what was written (real save
acknowledgements, history, conflict detection, undo). 3. The author decides; AI only proposes.
4. Show facts: running, not run, failed, partial and saved are different states. 5. Short paths
work: one chapter, one paragraph, one bible lookup. 6. Look and behaviour share one set of rules.

## Distribution targets

| Target | UI | AI | Storage |
|---|---|---|---|
| Web (Vercel, existing) | Next.js app | existing server providers via `/api/*` (developer keys, server-side only) | browser IndexedDB (verified, per device) |
| Anna | static React bundle in Anna's sandboxed iframe | **Anna Host LLM only** (App LLM / Executa reverse sampling) | Anna APS (user × app scope) |

The Anna bundle must contain no provider keys and no code path to Google/OpenRouter adapters.

## Out of scope (this round)

Co-editing, new paid services, social features, publishing marketplace, audio/video, AI cover
generation, a separate native mobile app, doraking.xyz changes, promo video/slides/posts.

## Constraints

- Same repo (`dorakingx/novelpilot`, public). Work on `feat/anna-writing-studio`; production
  (`main` → Vercel) is not changed without approval.
- No new paid contracts or auto-charge; Anna test calls use the developer's existing allowance, small.
- No secrets, user manuscripts or private logs in the repo. Manuscripts are never logged.
- External actions (push that deploys, merge to main, Anna submission, visibility changes) need
  the owner's explicit approval for that target and operation.
