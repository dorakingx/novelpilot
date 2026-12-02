# NovelPilot brand mark

**Mark:** an open book being written by a pen nib that leans forward, on a blue gradient tile.
Book = the novel · nib = writing · forward lean = *Pilot* (moving the story ahead). The lines of text on
the left page show a work in progress.

## Why this mark (2026-12-02)

- Anna's official sample apps (media-studio, focus-flow, voice-demo, visual-brand) use one pattern:
  a rounded-square tile, a vivid gradient and **one literal pictogram that names the function**.
  The Anna app store itself needs sign-in and was not reviewed.
- Well-known writing and reading apps also rely on recognisable objects (book, nib, page, bookmark);
  a bare letterform only works for brands people already know.
- The first mark (a folded-page "N", kept in git history) said nothing about the app at a glance.

Compared at 16/32/48/96 px on light and dark, and next to the Anna samples
(`artifacts/brand/explorations-round1.png`, `explorations-round2.png`):

| Candidate | Reads as | Verdict |
|---|---|---|
| Book + nib | "write a book" | kept, refined |
| Nib + dotted route | travel / flight; dots vanish when small | dropped |
| Page + nib | any notes or docs app | dropped |
| Book + bookmark | e-book reader | dropped |
| Folded-page N | an abstract letter | replaced |

Refinement: a more vivid gradient (`#4F8FC0 → #244A6E`, the app's blue family), a larger copper nib
(`#F0A46E`) leaning 14°, and text lines on the page. An indigo variant (round 2, A3) pops more next to Anna
icons but leaves the brand palette; it stays as an option. No AI "sparkle": it is a cliché, and the spec
warns against piling symbols on.

## Files

| File | Use |
|---|---|
| `novelpilot-mark.svg` | source of truth (≥ 48 px, listing, app icon) |
| `novelpilot-mark-small.svg` | 16–32 px (favicon): same shapes, no inner details |
| `novelpilot-mark-mono.svg` | single colour (`currentColor`) |
| `novelpilot-lockup.svg` | mark + wordmark |
| `explorations/` | candidates from both rounds |

`scripts/export-brand.sh` writes every PNG/ICO (16, 32, 48, 180, 192, 256, 512), `app/icon.svg`,
`app/apple-icon.png`, `app/favicon.ico`, `anna/assets/logo-512.png` and the Anna view icon from these sources.

**Origin:** drawn by hand as SVG for NovelPilot (by Claude, 2026-12-02). No image generation, stock art or
third-party logos were used; no other app's icon was copied.
