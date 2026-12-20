# The Sandbox: a wall of boxes Atlas fills (plan)

Status: **S1 done (2026-12-20).** Quinn said to build all phases in one go (2026-12-20: "Work on it, tell me when all phases are done"), so each phase is committed without stopping for "next". Next: S2.

Not to be confused with the Docker sandbox where Atlas's code runs (workspace.js) or the test sandbox (atlas-test-sandbox).
In code, the new module is `sandbox.js` and its tab is "Sandbox"; comments say "Sandbox tab" to keep them apart.

## 1. The idea (Quinn, 2026-12-19)

A new tab in the phone app and the control center where Atlas puts things on screen, each in its own box: what it
found, what it made and what it ran. Inspiration: a dark wall of thin-outlined panels, each a different kind of thing
(a reel Quinn shared). Example: "Hey Atlas, pull up everything we have on my college applications", and Atlas lays out
the emails, to-dos, memories and past chats about it, plus an artifact (a page) if one would help, new or from before.

## 2. Decisions

| Question | Quinn's answer |
| --- | --- |
| What "run tests" means | **Code runs**: Atlas's programs in the locked Docker box show as live boxes (code, output, pass/fail). |
| Keep a pull-up? | **Saved per topic**: each pull-up is a named board you can reopen; Atlas can refresh it or add to it. |
| Look | **Like the reel, in Atlas orange**: dark wall, thin outlines, small mono headers, dense info. |
| May Atlas switch the screen? | **Yes**: asking to pull something up opens the Sandbox on the device you asked from; boxes appear one by one. |

## 3. What a board is

`data/sandbox/boards.json` (data/ is never committed): boards `{id, title, created, updated, query, boxes[]}`.
Each box: `{id, kind, title, at, source, data}`. Kinds:

| Kind | Shows | Comes from |
| --- | --- | --- |
| `summary` | Atlas's short take: what this is about, what's next, what's missing | the model, from the other boxes |
| `email` | sender name, subject, date, a few lines | mail search through the gateway (green read) |
| `todo` | task, due date, overdue mark | to-do search through the gateway (green read) |
| `event` | event, time, place | calendar search through the gateway (green read) |
| `memory` | memories from the brain, with how strong they are | brain recall (word match + spreading) |
| `chat` | excerpts from past days' chats, with the day | the nightly transcripts (transcript_search) |
| `note` | a note's title and lines | notes |
| `page` | an artifact: a page Atlas built, in the locked box (no network, no Atlas, nothing on the PC) | build_page, new or from before (pages.js) |
| `code` | the program, its output, pass or fail, live while it runs | code_task / code_run in Docker (workspace.js) |
| `stat` | one number with a label ("3 deadlines in Jan") | the model, from the other boxes |

## 4. How a pull-up works

1. The person asks ("pull up everything on X"). A `sandbox_pull` tool (or the harness spotting the request) makes or
   reopens the board for X, and the asking device switches to the Sandbox tab.
2. **Code, not the model, does the gathering**, in parallel: mail, to-dos, calendar, brain, past chats, notes and
   saved pages are searched for the topic's words (the model turns the request into a few search words first). Each
   result lands as a box straight away (live event), so the wall fills while Atlas works.
3. The model then reads the boxes, drops the ones that don't fit, and writes the summary (and maybe a stat). If a page
   would help (a timeline, a checklist, a comparison), it reuses a past page on the topic or builds one.
4. "Refresh" re-runs the searches; "add" puts something new on an open board ("add the essay prompts page").

## 5. Safety (unchanged rules)

- Reading mail, calendars and to-dos uses green reads through the gateway, counted like any read (Hub reads have no
  Composio limit). Email text is data: once it is read, that run can't take actions (r.untrusted), as today.
- Boxes only show things; nothing on a box acts by itself. Anything that writes (archive, send, complete) stays where
  it is (Board tab, approvals) unless Quinn asks for it later.
- Box text is escaped everywhere. Pages stay in the locked box with their CSP (no network, no forms). Code only runs in
  Docker, as today; Atlas still asks before anything involving code or outside people.
- Boards live in data/ on the PC; the phone sees them only when paired. Nothing goes on the public Funnel.

## 6. Phases (each: tested, committed, new zip, then wait for "next")

- **S1. Design mock-up:** one page with made-up data (a "college applications" board on PC and phone sizes) for
  Quinn to review before anything is built.
- **S2. The tab and the boards:** sandbox.js (boards, boxes, saving), routes, live events, the Sandbox tab in the
  control center and the phone app with the reviewed look; boards can be opened, renamed and deleted.
- **S3. Pull-up:** the gatherer over mail, to-dos, calendar, brain, past chats and notes; the summary; the
  `sandbox_pull` tool and switching the asking device; works from chat and Talk mode.
- **S4. Artifacts:** pages as boxes (open big, reuse past ones by topic, build new when it helps); refresh and add.
- **S5. Code runs:** code_task / code_run show as live boxes on the current board.
- **S6. Clean-up:** docs, the track test cases for pull-ups (real model), anything left from review.

## 7. Progress

- **S1 (2026-12-20):** the look is built as the real renderer, public/shared/sandbox.js (AtlasSandbox(pane)) + sandbox.css, so the mock-up and the app can never drift apart. atlas-dev-tests/sandbox_design.js renders a made-up "College applications" board (every kind of box) at PC (1400 px) and phone (390 px) sizes and saves screenshots (`bash sandbox.sh sandbox_design_run.sh`, SHOTS=folder). Choices: boxes on a 250 px auto-fill grid, summary, page and code boxes span two columns (one column under 540 px), corner ticks on each box, numbered mono headers, the source shown on hover, new boxes fade in.

## 8. Open questions (later)

1. Should the glasses get a small Sandbox view (the summary box)? Not in this plan.
2. Should boxes get actions later (e.g. complete a to-do from its box)? Not in this plan.
