# Anna listing — NovelPilot (prepared 2026-12-04, not submitted)

Nothing here has been submitted, released or written to the store listing. The listing text lives in
`anna/app.json` and is sent with `anna-app apps sync-meta` — run only after the owner approves submission.

## Fields

| Field | Value |
|---|---|
| Name | NovelPilot |
| Slug | `novelpilot` (fixed) |
| Category | `creative` |
| Tagline (≤160) | A quiet studio for long fiction in Japanese or English. AI suggests changes inside your text; you choose each one. |
| Description | `anna/app.json` → `description` (English, then a short Japanese paragraph; 1,297 chars) |
| Logo | `anna/assets/logo-512.png` (blue book + nib; `brand/`) — already uploaded to the draft |
| Homepage | https://github.com/dorakingx/novelpilot |
| Support | https://github.com/dorakingx/novelpilot/issues |
| Privacy | https://github.com/dorakingx/novelpilot/blob/main/docs/privacy.md — **valid only after the branch is merged to `main`** |
| Form factors | desktop only (mobile review checklist does not apply) |

## Screenshots (max 6, URLs) — to capture from the installed build that has every fix

Take them from the real Anna window (real model output, no test fixture), crop to the app window, 1560×~690.

1. Bookshelf with two works (English sample + a Japanese work)
2. Writing room: an AI revision shown inline as numbered changes, one left out, the apply bar visible
3. Writing room: Japanese work with a continuation shown inline
4. Review: findings that quote the chapter, with Agree / Dismiss / Fixed
5. Story bible: characters and fixed facts, "Used in ch." chips
6. Structure: chapter list with status and point of view

Captured on 2026-12-04 from the installed private 0.1.4 with the real Anna model, cropped to the app window
(1506×650): `docs/release/screenshots/1-bookshelf.png` … `6-structure.png`. The Japanese work is a test chapter
written for this check; the English work is the built-in sample (its "sample work" banner is visible in 2).
Anna takes screenshot **URLs**: they need a public host (for example the repo's raw files once merged to `main`).

## Notes for the reviewer (paste into the review request)

- All AI calls go through `anna.llm.stream` (host LLM); the bundle contains no other provider.
- Storage: `anna.storage` with `scope: "app"`; file URLs from `anna.files` (presigned PUT/GET). This is why
  `csp_overrides.connect-src` allows `https:`.
- The bundled Executa `novel-engine` (background whole-work review) is optional and its button is hidden in
  this version (decision D4); per-chapter review works without it.
- Test path: open the sample work → select a paragraph → Revise selection → click a numbered change to leave
  it out → Accept → Review tab → Review this chapter.

## Pre-submission checklist

| Check | Status |
|---|---|
| Real Anna: continue, revise with partial accept, review, save + reopen (English) | pass on 0.1.2; revise with partial accept (6 of 7) re-checked on 0.1.4 |
| Real Anna: continue (paragraph breaks kept), review (Japanese) | pass on 0.1.3 and 0.1.4 |
| Real Anna: revise (Japanese) | failed once on 0.1.3 (unusable answer, cause not confirmed); **pass on 0.1.4**: 7 changes inline, change 7 left out, 6 applied, saved and restored after reopening (511 chars) |
| Tab switch keeps the latest text | failed on 0.1.1–0.1.3; **pass on 0.1.4** (typed text kept after Review and Structure; pending suggestion and a left-out change kept after a tab visit) |
| Privacy notes | written (`docs/privacy.md`) |
| Permanent delete (works, chapters) | pass on 0.1.5 on real Anna (throwaway work; nothing left over; gone after reopening) |
| Listing text, logo | ready in `anna/app.json` |
| Screenshots | captured on 0.1.4 (6 files); URLs saved in the listing |
| `main` contains the code and privacy page | done — PR #1 merged 2026-12-04 (2bc821b); privacy page opens on `main` |
| Listing sync | done 2026-12-04: `apps sync-meta` (name, tagline, description, links, logo); privacy URL and 6 screenshot URLs (raw files on `main`) saved in the Developer Console listing form |
| Web AI on Vercel | off — provider keys expired; owner: fine, Anna is the product |
| Owner approval to submit for review | given 2026-12-04 (D14 A) |
| Submitted for review | 2026-12-04 via `anna-app apps submit-review`: status `pending_review`, v0.1.5 pinned. The console states that approval publishes the app to the App Store immediately. The CLI submit has no notes field, so the reviewer notes above were not attached |

Known small gap in 0.1.4: the continuation preview shows a blank line between paragraphs that is not inserted
(the inserted text is correct). Fixed in code after the cut (E2E checks the preview and the inserted paragraphs);
ships with the next cut.
