# Anna Founding Builder Program — fit check for NovelPilot

Sources (checked 2026-12-06):
- An email from the Anna partner team (2026-12-06), replying to our questions. NovelPilot was found on GitHub.
- The official program thread:
  https://forum.anna.partners/t/turn-your-ai-agents-apps-into-recurring-monthly-grants-join-the-anna-ai-os-founding-builder-program-up-to-80k-month-pool/205
  The post is dated 2026-08-03. Later updates: portfolio rules 2026-10-04, window extended 2026-11-12, anti-cheat rules 2026-12-01.

Nothing here is a promise of income. Anna says it cannot promise featured placement, traffic or user numbers.

## What the rules require

| Requirement | Rule (short quote or summary) | NovelPilot today |
|---|---|---|
| Approved and published on the Anna Marketplace | "Approved and published on the Anna Marketplace" | 0.1.5 has been `pending_review` since 2026-12-04. Review usually takes "3–5 business days". |
| AI at the core | "Superficial chatbot add-ons do not qualify" | Continue, revise and review are the main tasks. All three go through `anna.llm.stream`. |
| Qualified App Run | A signed-in user "successfully executes the App's declared primary function and returns a meaningful, non-trivial result". Opening the app, failures, cancellations, and developer/QA/self runs do not count. | A finished continue, revise or review run uses the user's Anna AI allowance and returns text. Stopped runs and quota errors produce no result, so they should not count. |
| Eligible AI usage | The email says it must use an eligible AI feature that consumes AI credits. The thread says usage counts whether paid for by free credits, paid credits or BYOK. | The thread never names the host LLM. **Open question:** confirm that `anna.llm.stream` runs count. |
| 200 Qualified MAU in a calendar month | Tiers: 200 / 500 / 1,000 / 4,000 / 10,000 / 20,000 MAU → $50 / $100 / $200 / $1,000 / $2,500 / $5,000 a month | 0 so far. Only the owner has used it, and owner runs do not count. |
| Monthly maintenance | "at least one meaningful maintenance or product improvement activity" every calendar month | Needs a monthly plan (see below). |
| Portfolio | All of a builder's apps are evaluated together, with users deduplicated; at most one grant a month | Any other apps published under the same developer account count together with NovelPilot. |
| Qualification window | 2026-09-01 – 2027-03-31; each month is judged separately | December 2026 to March 2027 remain. |
| Payout | Paid in cash within about 30 days after the month ends, after MAU validation, anti-cheat and identity checks. The email says Passionfroot handles payment. | The owner sets up payment and handles tax. There is nothing to do until a month qualifies. |
| Fair play | No bots, synthetic accounts, reciprocal runs or "incentivized usage". From December 2026, artificial traffic is "scrubbed and excluded entirely". | We only promote normally. We never ask anyone to run the app just to be counted. |

## Gaps, in order

1. **Approval.** Waiting for review.
2. **Confirm that host LLM runs count.** Ask in the Developer Forum or the Builder Discord.
3. **Real users.** The app is desktop only, which limits reach. A phone layout already exists in the web build, but Anna is marked desktop only.
4. **Monthly maintenance**, decided per month after real feedback. Candidates:
   - Fewer Japanese time-passing false positives in review. The clean control was wrongly flagged in 3 of 3 runs.
   - Two-pane History.
   - Whole-work review on Anna.
   - Phone support on Anna.

## Drafts (not sent)

These need the owner's approval before anything is sent or posted.

### Reply email (optional; the partner's email asked no question)

> Hi Isabel,
>
> Thanks for the detailed overview and the links.
>
> NovelPilot 0.1.5 is now built on Anna (app storage, Anna's host LLM for all AI features) and was submitted for review on December 4.
>
> One question on eligibility: every AI feature in NovelPilot (continue, revise, review) calls Anna's host LLM through the app SDK and uses the signed-in user's Anna AI allowance. Can you confirm these runs count as eligible AI usage for Qualified MAU?
>
> I'll also join the Builder Discord.
>
> Best,
> Doraking

### Builder Discord introduction

> Hi all, I'm building NovelPilot, a writing studio for long-form fiction in Japanese and English: chapters with history, a story bible, and AI that only suggests. Revisions appear inside the manuscript as numbered changes you accept one by one; reviews quote the exact passage.
> Repo: https://github.com/dorakingx/novelpilot. Version 0.1.5 is in review.
> First feature on Anna: continue / revise / review through the host LLM. Next I'd like whole-work continuity review.
> Question: do host LLM runs (`anna.llm.stream`) count as eligible AI usage for Qualified MAU?
