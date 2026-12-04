# NovelPilot privacy notes

Applies to the NovelPilot studio (web and Anna). Last checked against the code on 2026-12-03.

## What is stored, and where

| Target | Where your works live | Who can read them |
|---|---|---|
| Anna app | Your Anna account's app storage (`scope: "app"`: key-value records and files) | You, through Anna. The developer has no access path in the app and runs no server for it |
| Web (Vercel) | This browser only (IndexedDB) | You, on this browser. Nothing is uploaded except the AI requests below |

Stored: works, chapters and their versions (history), structure, story bible, review results and AI
suggestions (including dismissed ones, up to a fixed number per work).

## What is sent to an AI model, and when

Only when you press an AI button (Continue writing, Revise selection, Review this chapter):

- **Continue**: work and chapter title, the story-bible entries linked to the chapter, the end of the
  previous chapter (excerpt), the text before the cursor (excerpt), a short excerpt after it, and your
  optional instruction.
- **Revise**: chapter title, linked story-bible entries, the selected passage, a short excerpt before and
  after it, and your optional instruction.
- **Review**: chapter title, linked story-bible entries, the chapter text, and short summaries of earlier
  chapters.

The panel's **What's sent** fold lists the story-bible entries that will be included.

- On **Anna**, requests go only through Anna's host LLM and use your Anna AI allowance. The app bundle
  contains no other AI provider and no developer key; a build check (`npm run test:anna`) enforces this.
  The model's reply is stored as a suggestion in your app storage until you accept or dismiss it.
- On the **web** target, requests go to the site's server route, which forwards them to the one provider
  configured by the site operator. The route accepts same-origin requests only and limits size and rate.

## What is not collected

- No analytics, tracking pixels, advertising identifiers or third-party scripts.
- The web route does not log requests or manuscript text.
- The Anna bundle makes network requests only to Anna (host API and the short-lived file URLs Anna issues).

## Export and deletion

Export any work as TXT, Markdown, project JSON (re-importable) or print HTML.

**Permanent delete** (in the code from 2026-12-04; the installed Anna 0.1.4 does not have it yet):

- *A whole work*: archive it, choose **Show archived**, then **Delete permanently** and confirm. Every chapter
  and its history, the story bible, AI suggestions and reviews, and background-job records of that work are
  removed from this browser (web) or from Anna's storage for this app (Anna). The work leaves the bookshelf
  first; if the connection drops part-way, the remaining pieces are invisible and the app says how many could
  not be removed.
- *One chapter*: in Structure, **Remove** it from the order, then **Delete permanently** under
  "Removed chapters" and confirm. Its text and history, the AI suggestions and reviews for it, and its thread
  marks in the story bible are removed.
- Deleting cannot be undone. Export first if you may need the text.
- Known limit: an old history entry whose own cleanup failed earlier (rare) is not tracked any more and is not
  removed by these actions. On the web, clearing this site's data removes everything; on Anna, uninstalling the
  app follows Anna's own data rules.

Questions: https://github.com/dorakingx/novelpilot/issues
