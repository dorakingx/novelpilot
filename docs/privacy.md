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

**There is no permanent delete inside the app yet.** A work can be archived (hidden from the bookshelf),
but its data stays in storage. To remove everything: on the web, clear this site's data in the browser;
on Anna, uninstalling the app follows Anna's own data rules.

Questions: https://github.com/dorakingx/novelpilot/issues
