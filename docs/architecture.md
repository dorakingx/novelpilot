# Architecture — NovelPilot studio (web + Anna)

Checked against Anna docs `Anna-Partners/anna-developer-docs@6f80827` and examples
`whtcjdtc2007/anna-executa-examples@8ea3869` (both 2026-11-27), read on 2026-12-02. Anna CLI pinned:
`@anna-ai/cli@0.1.68`. Facts that are inferred rather than documented are marked *(inferred)*.

## Layers

```
studio/domain   pure TS: document schema, counting, diff, structure edits, import/export, prompts, validators
studio/storage  StorageAdapter port → IndexedDbStorage (web) · AnnaStorage (APS) · MemoryStorage (tests)
                StudioRepository: revisions, conditional head updates, history retention
studio/ai       LlmAdapter port → WebLlmAdapter (/api/studio/complete) · AnnaLlmAdapter (anna.llm.stream)
                · FixtureLlmAdapter (tests and the labelled sample preview only)
                ai jobs: one place for retry classification, budgets, cancel, stale-result rejection
studio/ui       React UI shared by both targets (plain CSS tokens in studio/ui/studio.css)
app/            Next.js shell for the web target (page = studio, /classic = previous pipeline)
anna/           Anna target: Vite entry → anna/bundle (static SPA), manifest.json, app.json,
                executas/novel-engine (Node, reverse sampling + APS scope "app")
```

The Anna build imports only `studio/*` and `anna/src/*`. `npm run check:anna-boundary` fails the build if
the bundle contains provider code or strings (`openrouter`, `generativelanguage`, `GOOGLE_AI`, `/api/`).

## Why these choices

| Decision | Chosen | Alternatives considered |
|---|---|---|
| Anna UI build | Vite entry over the shared `studio/` code, `base: './'`, no inline script, SDK import kept external | `next export` (API routes block export, emits inline bootstrap scripts); rewrite in another framework (not wanted) |
| Editor | Tiptap 3 core (MIT): StarterKit subset + Placeholder, own search/count | textarea (no rich text, no reliable undo grouping); paid Tiptap Cloud/AI (excluded) |
| Canonical body | ProseMirror JSON subset (`ManuscriptDoc`): paragraph, heading 2/3, bold, italic, hard break, rule | Markdown as source (lossy round trips) |
| Anna single-chapter AI | `anna.llm.stream` from the iframe (65,536-token ceiling, accumulate tokens) | Executa for every call (adds Agent dependency: a sleeping Cloud Agent would block simple actions) |
| Anna multi-step AI | bundled Node Executa via `tools.invokeAsync`, reverse sampling (≤ 8,192 tokens per call), checkpoint per chapter to APS `scope:"app"` | browser loop (dies with the window) |
| Executa dependency | `optional_executas` | `required_executas` blocks the whole UI while the Agent is offline |
| Anna storage | small docs in `anna.storage` (KV, `if_match`), revision bodies in `anna.files` objects | everything in KV (64 KB advisory per value) |
| Web storage | IndexedDB, CAS inside one readwrite transaction | localStorage (5 MB, synchronous, no transactions) |

## Data model and storage keys

See `studio/domain/types.ts`. Stable ids everywhere; display chapter numbers derive from `chapterOrder`.

| Key | Content | Write rule |
|---|---|---|
| `p/{project}/meta` | title, language, chapter order + chapter meta, cover | conditional (etag) |
| `p/{project}/bible` | entries (origin: author / ai-suggested / extracted, `locked`), thread marks | conditional |
| `p/{project}/ch/{chapter}` | head revision id + history summaries | conditional |
| `p/{project}/rev/{revision}` | immutable chapter body (`ManuscriptDoc`) | write-once object |
| `p/{project}/ai` | proposals and review runs with their job state | conditional, merge-retry |
| `s/…` | same layout for sample works (separate namespace) | |

Save = write a new revision object → conditionally move the chapter head. A failed head update leaves the
previous head intact; the orphan object is deleted best-effort. A head etag mismatch is a **conflict**
shown to the author, never last-write-wins.

History retention: snapshots, before-AI, AI-accept, restore and import revisions are kept. Autosaves inside
a 10-minute burst replace each other; at most 40 autosave entries per chapter are kept (older autosave
bodies are deleted). Restore writes a new revision, so nothing after it is lost.

## AI proposals

A proposal stores `projectId`, `chapterId`, `baseRevisionId`, the exact range and its text + hash, the
bible entries sent, job state, and `proposedText`. Before sending, the editor flushes the save so the base
revision equals the text sent. Applying:

1. open the proposal's own chapter (never "the selected chapter");
2. verify the range text still equals `sourceText` (hash); otherwise look for one unique occurrence; if
   neither, mark **conflict** (offer re-request / copy / insert as new paragraph);
3. save a `before-ai` snapshot, then apply the accepted hunks in one ProseMirror transaction (one undo
   step); unchanged text keeps its marks; newline-bearing hunks are applied as open slices.

Review findings must quote text that exists in the reviewed chapter (`quoteExists`), otherwise they are
dropped and counted. A review run records the revision it read and becomes "outdated" when the head moves.
States "no findings", "not run", "failed" and "partially checked" are distinct.

## Failure handling (single place: `studio/ai/jobs.ts`)

| Error | Retry | Shown as |
|---|---|---|
| network / timeout / rate-limit / provider 5xx | ≤ 1 automatic retry, short backoff, inside the job budget | "Couldn't reach the model" + retry |
| auth (`APP_NOT_GRANTED`, signed out) | none | sign-in / subscription message, text kept |
| quota (`APP_QUOTA_EXCEEDED`, `-32002`) | none | "Anna credit is not enough", text kept |
| bad output (empty, wrong language, invalid JSON) | one format repair for JSON only (no new generation) | failed, raw output not applied |
| cancelled | none | cancelled; late results are discarded |

No fallback text, no provider fallback, no mock in a live run. The Anna build has no path to the web
adapter. `stopReason === "maxTokens"` is reported as "cut off", never silently extended.

## Anna specifics

- SDK: `import { AnnaAppRuntime } from "/static/anna-apps/_sdk/latest/index.js"` (host-served ESM, external in Vite).
- Manifest schema 4; no `permissions` / `host_capabilities` / `ui.host_api` method lists (retired).
- CSP: scripts only from bundle + SDK origin; fonts self-hosted (`font-src 'self' data:`); `connect-src`
  extended with `https:` only for presigned `anna.files` PUTs.
- Export: build the file, upload with `anna.files.upload_init → PUT → upload_finalize`, then
  `anna.files.download` (top-level save dialog). Print/PDF uses the same path with a print-styled HTML file
  *(window.print in the iframe is undocumented — not relied on)*.
- Theme / locale: `anna.theme`, `anna.onThemeChange`, `anna.locale`.
- No native `alert/confirm/prompt` anywhere in studio code (lint rule).

## Web specifics

`POST /api/studio/complete` runs the requested provider only (no cross-provider fallback, no mock, no
fallback prose). Model output is never logged. The previous 9-agent pipeline stays at `/classic`.
