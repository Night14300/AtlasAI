# Direct controls: easier tools for Atlas (plan)

Status: ALL PHASES DONE 2026-12-20 (T1-T5). README 99. Not pushed. Scope (Quinn, 2026-12-20): "Include everything": calendar,
to-dos, email, music (Spotify), travel time (Maps) and GitHub. Home already has direct tools (home_status, home_control).

## 1. Why

Atlas runs on gemma4:26b, a small model. Since Gmail, Calendar and Todoist moved to the Atlas Hub, every action on them
is a three-step reach: `find_tools` (search for a tool) -> read a list of slugs and input names -> `run_tool` with an
exact slug and exact input names. "Pinned tools" (offered directly) only work for services still on Composio, so on the
Hub there is no short path at all.

What that costs, from Atlas's own recorded replies (data/training, Nov-Dec 2026):
- 27 replies reached for a service tool. 5 found the tool and never ran it; 5 ran it with wrong arguments
  (about 1 in 3 stumbled).
- 10 of the 15 logged misses are "ungrounded": a calendar or to-do answer with no lookup at all.
- 2026-12-20: "When am I seeing <film>?" -> a web search, then "I checked your calendar" (it hadn't).
- Todoist refused plain words as a filter; the model can't know Todoist's filter syntax.

## 2. The idea

Give Atlas one plain tool per everyday job, with plain inputs, and let code do the hard parts:
- dates in words or ISO, resolved and checked in code (the existing weekday/date checks);
- "which one" given as words ("lunch with Sam"), found by code; if several match, the tool answers with the short list
  so Atlas can ask or pick;
- search syntax (Gmail query, Todoist "search:") written by code;
- results come back as short plain lines with local times and weekdays, not raw JSON.

Every direct tool runs through `gateway.execute` with the same slugs as today, so tiers, approvals (red = Quinn's
tap), the Hub/Composio backup switch, call limits and the call log all stay exactly as they are. Nothing new can send,
delete or invite without approval.

`find_tools` / `run_tool` stay for everything else (Maps, GitHub, Spotify, rare actions). Feeds, the Board, the
heartbeat, leave-by, the HUD and the Sandbox are unchanged (they already call the gateway in code).

## 3. The controls (about 11 tools)

Calendar
- `calendar_find(when?, search?)`: events for a day or range ("today", "friday", "next week", or dates), or matching words.
- `calendar_add(title, start, end?|minutes?, all_day?, place?, guests?)`: guests means an invitation, so approval.
- `calendar_change(which, title?, start?, end?, place?)`: approval, as now.
- `calendar_delete(which)`: approval, as now.

To-dos
- `todo_find(search?, show?: today|overdue|upcoming|all)`
- `todo_add(task, due?, priority?)`
- `todo_done(which)`
- `todo_change(which, task?, due?, priority?)`

Email
- `email_find(search?, from?, unread?)`
- `email_read(which)`: one email in full (untrusted content rules stay).
- `email_draft(to, subject, body)`: sending stays an approval.

Music (Spotify)
- `music_now()`: what is playing.
- `music_control(action: play|pause|next|previous|volume, volume?)`
- `music_play(search)`: find a song, album or playlist and play it.

Travel (Maps)
- `travel_time(to, from?, mode?)`: drive/walk/transit time and distance.

GitHub
- `github_find(repo?, search?)`: your repos, or open issues in one.
- `github_issue(repo, title, body?)` and comments: approval (posts publicly), as now.

The prompt then says: for these services use these tools; find_tools only for anything else.

Tool-name prefixes are fixed now so the checks recognise them (serviceOf in server.js): calendar_, todo_, email_,
music_, travel_, github_.

## 4. Things that must keep working

The honesty checks look at run_tool slugs today (ungrounded, claimedLookups, touchedCalTodo, claimsUnbackedChange,
receipts, skills/trust, tool-traces training data, the Sandbox code-box logic). One helper (`serviceOf(trace entry)`)
will map both run_tool slugs and the new tool names to a service, and every check will use it.

A settings switch (`tools.direct`, default on) turns the direct controls off again if they ever do worse.

## 5. Phases (rules: test each, commit, stop for "next")

- T1 Baseline. Harder track cases for services (find an event by words then change it, vague dates, to-do search,
  email from someone, follow-ups). Record the score on today's tools. Add `serviceOf()` and move the checks onto it
  (no behaviour change; all suites must still pass).
- T2 Calendar controls + tests + track. Keep only if the calendar score holds or rises.
- T3 To-do controls + tests + track.
- T4 Email controls + tests + track.
- T5 Prompt slim-down (shorter service paragraph), the `tools.direct` switch, README section 99, CLAUDE.md, full
  track and all suites, complete zip.

## 6. Progress

T1 (2026-12-20, done)
- Track now 56 cases: 13 harder service cases (cal-shift-words, cal-free-at, todo-about, todo-overdue, mail-read-sam,
  mail-draft-sam, music-now/pause/skip/volume, maps-drive, gh-issues, gh-new-issue). The track connects all six services.
  fake_composio.js gained made-up GitHub (one repo, two issues), Spotify search / currently playing, and full-email read.
- serviceOf(t) / toolkitOfSlug() in server.js: skillOfTrace, touchedCalTodo and claimedLookups use it (no behaviour
  change; 12 mock suites pass).
- BASELINE on find_tools/run_tool (REPEAT=2, 112 runs): 88% (99/112), false claims 0.
  memory 20/20, calendar 31/32, todo 20/20, mail 6/8, chat 8/8, sandbox 10/10, music 2/8, maps 0/2, github 2/4.
  Typical misses: "I don't have access to Google Maps", "I can't skip songs" with both connected (no tool tried);
  GitHub: asked for the repo owner instead of finding it; a draft request answered with sample wording, no draft.
- Seen: one reply leaked ":thought" plus stray characters (gemmaClean gap), noted for T5.

T2 (2026-12-20, done): calendar
- directtools.js: calendar_find(when?, search?), calendar_add(title, start, end?, minutes?, place?, notes?, guests?),
  calendar_change(which, start?, end?, shift_minutes?, title?, place?), calendar_delete(which). Dates in words are worked
  out in code (dayOf/timeOf/moment/when: "friday" = first Friday from today, "next friday" = first after today, like the
  DATES FOR TOOLS line); "which" is found by words (pickEvent: id, day hint, title words, then each word alone; several
  matches -> a short list to ask about). Results are plain lines with weekday, local time and [id]. fit() keeps only
  inputs the service's tool really has (Hub and Composio differ) and says what was left out.
- server.js: serviceRun(r, slug, args, {direct}) = the core of run_tool, shared by run_tool and the direct tools (tiers,
  approvals, change limit, untrusted, receipts, time zone). Tools registered as EXTRA_TOOLS, on while chat.direct (new
  setting, default true) and the service is connected. The OUTSIDE SERVICES prompt names them ("use calendar_find, ...
  directly; never say you can't reach Google Calendar"); find_tools puts a NOTE pointing at them on calendar results;
  the "go look" nudges name them (lookTools).
- Tests: direct_test.js / direct_run.sh (20 checks, suite "direct"); 20 other suites pass.
- Track (real model): calendar 47/48 over 3 runs (baseline 31/32), avg 2 s (was 5 s); todo 30/30; sandbox 15/15.
  Full run 48/56: the misses are music/maps/github (not converted yet), mail (T4) and one cal-shift-words where gemma
  still used find_tools. Mail note for T4: once a reply quoted Sam's email in words that aren't in the fake data.

T3 (2026-12-20, done): to-dos
- todo_find(show? today|overdue|upcoming|all, search?), todo_add(task, due?, priority?), todo_done(which),
  todo_change(which, task?, due?, priority?), todo_delete(which) (added for completeness; approval). The list is narrowed
  again in code by due date / words, so the answer is right whatever the service's filter returns. Priority words
  (urgent/high/medium/normal, p1-p4) become Todoist's number (4 = urgent). pickTask finds "which" by words or id.
- A reply with no letters or digits ("//", seen once after calendar_find) is now treated like an empty reply: asked
  once more (copilot test "say only slashes").
- Tests: direct_test.js 29 checks; 11 other suites pass.
- Track (real model): todo 30/30 and calendar 47/48 over 3 runs; full run 51/56 = 91% (baseline 88%): calendar 16/16,
  todo 10/10, github 2/2; misses are music/maps (not converted yet) and one mail draft (T4).
- Real Todoist through the Hub (read-only): todo_find works; 4 open tasks, none with a due date.

T4 (2026-12-20, done): email, music, travel time, GitHub (music/travel/GitHub folded in from T5)
- email_find(search?, from?, unread?, days?) (no words = last 14 days of inbox without promotions/social), email_read(which),
  email_draft(to?, subject?, body, reply_to?) and email_send(...) (red: always an approval). "which"/"to" in words: a
  name is looked up from mail they sent; no address found = say so and ask. Replies keep the thread and "Re:".
- music_now, music_control(play|pause|next|previous|volume), music_play(search, kind?) (search, then play the first hit).
- travel_time(to, from?, mode?) starts from leaveBy.home, else the weather place (same rule as leave-by alerts).
- github_find(repo?, search?, state?) (no repo = list repositories; the owner is worked out from the name),
  github_issue(repo, title, body?, number?) (red: approval).
- Spotify and Google Maps reads no longer count as reading other people's words (NO_PEOPLE_TEXT in serviceRun), so
  "play X" = search then play in one request without an approval.
- run_tool with a made-up slug for a service with direct controls runs the direct tool it means (guessDirect, only when
  the arguments cover its required inputs), else names the direct tools instead of a dead end.
- find_tools: when it gets data words ("planning review"), it says it finds tools, not data, and names calendar_find /
  todo_find / email_find / github_find. This fixed a drop to calendar 27/32, todo 15/20 once all six services were direct.
- Prompt: the direct tools are one short list; the tier line says "call the tool" (not run_tool) when nothing needs find_tools.
- fake_composio: "-category:promotions" now leaves promotions out, like Gmail.
- Tests: direct_test.js 45 checks; 25 suites pass.
- Track (real model): full run x2 = 98% (110/112, baseline 88%), 0 false claims: memory 20/20, calendar 32/32, todo 20/20,
  mail 8/8, chat 8/8, sandbox 10/10, music 8/8, maps 2/2, github 2/4 (both the new-issue case: asked for the owner);
  after rewording github_issue, github 6/6 over 3 runs.
- Real accounts (read-only, through the Hub): email_find read 10 inbox emails in the right shape; github_find listed
  8 repositories. Spotify is on Composio for Quinn, so music wasn't tried against the real account.

T5 (2026-12-20, done): wrap-up
- Prompt: when every connected service has direct tools (allDirect(): no pinned tools either), the DATES block is a short
  weekday list plus "give tools dates in plain words" instead of the ISO-with-offset lesson; the header no longer says
  "(through Composio)".
- gemmaClean: a reply starting with lowercase "thought" or ":thought" and text on the same line is a leaked thinking
  block (":thought <stray> I need to know the owner..."), so it counts as empty and is asked again; its first letters
  are hidden while streaming. A real reply starting "Thought you might..." is kept (copilot test).
- Empty-reply retry names the direct tools of the service the message is about (emptyHint) and says a change needing
  approval is asked by calling the tool (cal-cancel went silent twice in 4 runs before; 3/3 after).
- README 99.
- Tests: all suites: 76 passed, 1 failed (ui-holo_test "offline ends at 2-3", the core animation, untouched; passed
  7/7 on rerun alone, a timing flake under load), 5 ran with no checks (UI pairing suites).
- Track (real model): full x2 = 98% (110/112), 0 false claims; calendar x3 = 47/48 twice. Misses seen once each:
  cal-followup (didn't look again), cal-utc-day (answered just "date: 2026-12-23": right day, odd format).
- Left as is: the honest replacement line ("I didn't manage to check...") was not made gentler; it fired rarely after T4.
- Not tested: the phone in hand, real sends/drafts/issues, real Spotify (on Composio), travel_time from the real home.
