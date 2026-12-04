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

Captured so far: the Japanese review (4) on 0.1.3 —
not used yet because 0.1.3 has the tab-switch bug below; recapture all six on the fixed build.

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
| Real Anna: continue, revise with partial accept, review, save + reopen (English) | pass on 0.1.2 |
| Real Anna: continue (paragraph breaks kept), review (Japanese) | pass on 0.1.3 |
| Real Anna: revise (Japanese) | **fail on 0.1.3** — model returned an unusable answer; the reason is now shown and *Ask again* works (fixed in code, not yet installed) |
| Tab switch keeps the latest text | **fail on 0.1.3** (showed the chapter as first opened; typing then could overwrite newer text) — fixed in code with a regression test, not yet installed |
| Privacy notes | written (`docs/privacy.md`); app has no permanent delete yet (archive only) — stated |
| Listing text, logo | ready in `anna/app.json` |
| Screenshots | to capture on the fixed build |
| `main` contains the code and privacy page | not yet (branch not merged) |
| Owner approval to submit for review | not given |
