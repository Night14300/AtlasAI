# Project Pleiades: Atlas Control Center

Atlas is Quinn's personal assistant running on local Ollama (default model gemma4:26b). Node server, no framework, no build step. Quinn is a freelance web designer on Windows 11 (24 GB+ VRAM) and reaches Atlas from a phone over Tailscale. Pleiades is the umbrella name for the whole project. Long-term plan: collect rated replies, then fine-tune two models (Atlas, and the Atlas call model used for phone calls).

## Standing rules (do not break)
- The real Atlas must NEVER use the alias "Auren" (that is the reservation/call persona only).
- Emotions: normal and limp "angry" keep the original look. Only full-access angry is the aggressive red. No "Limp happy"-style labels.
- Never touch or overwrite Quinn's `config.json` (holds API keys and settings). Never commit it. Never print secrets.
- API keys live only in config.json. Emails are only proposals needing approval. Atlas-written personality text is sanitized (BAD_LINE).
- Every UI change to the phone app (public/m) must bump `CACHE` in public/m/sw.js (currently "atlas-m-61").
- Add a numbered section to README.txt for every user-visible feature (last is 65).
- Quinn's old install flow was "unzip over the folder". Working in place in this folder replaces that. Keep node_modules/ and data/ out of any zip.

## Run
    npm install
    node server.js          (config.json: host, port, ollamaUrl, model)
Background start runs watchdog.js, which starts server.js and restarts it on request (exit code 75), crash or hang.
Windows launchers: start*.bat, atlas-hidden.vbs, install/uninstall-autostart.bat, setup-voice.bat (voice/voice_server.py).
Test mode: `ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js`.

## Architecture (server.js, ~2400 lines + modules)
Sections (search the `/* ---------- ... ---------- */` banners): storage layer (`store`/`persist` -> data/*.json), live events (SSE to every device), ollama state, work sessions, morning summary, weather, one-shot model calls, chat (tool loop), pings, pairing/access, http helpers, routes.
- Tools: action tools live in `TOOL_HANDLERS`. Info tools (web, notes, todo, mail, calendar, weather, session tools) are detected by `isInfoCall` and handled in the info path.
- `r.untrusted`: once web/email/attachment/foreign-calendar content is read, action tools are blocked for that run. Sessions go read-only the same way.
- `maxRounds()`: 5 normal, unlimited in full access (Stop ends it; repeat guard and step trimming in doWeb/round), 30 in sessions.
- Guards/nudges: claimsUnbackedChange, ungrounded, aboutCalTodo (ACK regex so "Thanks" doesn't trigger a re-check), stripCheckApology, gemmaClean (strips the leaked `thought` label).
- Modes: rest mode (wantsRest, restWithReflection, goRest), full access (read-only wide limits), limp mode (offline). Emotions render in public/shared/holo.js (core = piston facets: 80 tiles driven by voice level from voice.js `V.level()` / listen.js `T.level()`).
- `/api/send` order: busy checks -> weather -> morning -> work session -> rest -> normal chat.
- Composio: `composio/gateway.js` is the ONLY code that may touch outside services (SDK @composio/core 0.34.0, ESM, loaded with import()). Every result is {ok,data,error,retryable,code}. `composio/tiers.js` decides green/yellow/red from words in the slug + Composio tags (unknown = red); the gateway enforces it: red never runs from execute(), it returns an approval that only `runApproved(id)` (the person's Approve tap in answerPing) can run, with the stored args. `composio/usage.js` = call limits (settings.limits: daily, daily autonomous, per tick; opts.source and opts.tickId on every execute/search; approved actions never blocked) and the call log data/composio-calls.jsonl (argument NAMES only). `composio/capabilities.js` = discovery, prompt summary, result compaction. Atlas sees three meta-tools: find_tools, run_tool, list_connections. `settings.js` loads atlas-settings.json (all tunables; gitignored; defaults snapshot in data/ so changed defaults reach old files); single-tool tiers in tier-overrides.json. Gmail, Calendar and Todoist have NO per-service code any more (google.js, mail.js, calendar.js, todoist.js were deleted); morning summary = `feeds.morning` in settings (composio/feeds.js), notification Add = `actions` in settings (runAction in server.js), Email tab = `emailTidy` in settings (mailtidy.js). Offline tests run the real gateway against `atlas-dev-tests/fake_composio.js` (env ATLAS_COMPOSIO_FAKE, sandbox only). Past replies keep a short tool trace (msg.trace) replayed into context; without it gemma stops calling tools in long chats. Live test with the real model and account: `bash ../atlas-dev-tests/sandbox.sh composio_live_run.sh` (creates and deletes one marked Todoist task, declines one email).
Modules: personality.js (growing personality: persona.txt foundation + data/personality-grown.md, versions, revert), journal.js (harness-owned journal in <notes>/journal: journal.md, opinions.md, open_questions.md, archive/; reflect = forced JSON form via chatOnce format after every tool-using reply (quietSeconds), plain chats after idleMinutes, every work session end (journalAfterSession), flushed before rest; promptBlock() in buildSystem; nightly consolidate() from journalTick; order-like sentences cut by BAD; note tools refused in the journal folder (journalFolderOf); state in data/journal-state.json), heartbeat.js (tick every settings.heartbeat.everyMinutes: observe in code via feeds (GREEN, source heartbeat, tickId) -> think/decide JSON forms -> act from a fixed menu (tool from heartbeat.tools via heartbeatRunTool in server.js, note, notify capped, research, work_session via startSession(...,"heartbeat")) -> journal.reflect; curiosity = research an open question; heartbeatBlocked()/interrupted(since) make it yield; kill switch = store.settings.autonomyOff via setAutonomy(), also gates journal and morning auto; state data/heartbeat.json; test hook env ATLAS_HEARTBEAT_CHECK_MS), askgate.js (ask gate: applies() on hand-back replies/ask_user in chat; check() = GATE_SCHEMA form via chatOnce; harness lookup-first rule; sendBackNote vs escalation() with a Yes/No ping {gate:true} that restarts the chat on answer; failed tool attempts tracked in startChat attemptBefore/attemptAfter, r.failOut after askGate.attempts; stats data/gate-stats.json, /api/gate), honesty.js (critic pass in afterGate/honestThen inside startChat, positions via prepare() before round() and positionLine/pushbackLine in buildSystem, judgeChange tags msg.honesty held/changed_new_reason/caved/disagreed, preference pairs data/honesty-pairs.jsonl via honestyPairs(); caved replies excluded from SFT export; /api/training-export?kind=honesty), safeguards (Step 11: limits.perSessionCalls via tickId "s-<session id>", limits.sessionSearches, limits.dailyAutoPings via autoPingOk() and createPing {quiet}, heartbeat loop protection loopRepeats/loopWindowTicks/loopPauseHours + resume(), session loopStop/stall -> journal.note(); /api/autonomy feeds the Autonomy tab; phone kill switch in m/app.js renderAuto), activity.js (data/activity.jsonl, readable log of autonomous actions, /api/activity), weather.js (Open-Meteo default, NWS alerts, optional Google Weather key), mailtidy.js (Email clean-up tab on the gateway), notes.js, web.js, files.js, pages.js, reservations.js, phone.js, voice.js, notifications.js (forwarded phone notifications: filtered, sorted by the model with no tools, and only acted on after approval).
UI: public/index.html + cc.js (control center tabs incl. Personality, Work, Morning, Weather, Email clean-up via /api/mailtidy), public/m/ (phone PWA, network-first service worker), public/shared/atlas-client.js (SSE `fire(...)` handlers: personality, rated, session, morning).

## Features built
Outside services through Composio (Connections panel), ElevenLabs cloud voice (voice.js `elevenSay`, optional, config-only; falls back to local Kokoro) with v3 audio tags (styles + one-off cues like [laughs]; tagged sentences route to `elevenLabsTagModel`, default eleven_v3; tag lists duplicated in voice.js and public/shared/voice.js, keep in sync; prompt text from `voice.tagHelp()`), Personality that grows, Good/Bad reply rating + training export (/api/training-export), autonomous work sessions (default 30 min, no step limit, pings at milestones, approval for calls/texts, ping when finished; organizing only for now), morning summary, weather connector, rest mode with reflection, full access, notes, web search, reservations/calls, voice, "Hey Atlas".

## Tests
The mock harness lives next to this folder in ../atlas-dev-tests (see its README). Always run it through the disposable copy, from Git Bash: `bash ../atlas-dev-tests/sandbox.sh cal_run.sh`. That rebuilds ../atlas-test-sandbox with a fake config and no real data, then runs the runner there. The runners delete the `data` folder of the app copy they run against, so never adapt them to point at this folder.

## Git
The repo root is the parent folder and covers this app and ../atlas-dev-tests. config.json, data/, notes/, node_modules/ and voice/venv/ are ignored and must stay that way.

## Not yet verified on real hardware
Real gemma4 with sessions/reflection, real inbox in full access, real Open-Meteo/NWS calls, Google Weather API (docs-based), Hey Atlas, limp mode offline, three-month calendar search, the double-check fix.

## Ideas / next
- Fine-tuning script (LoRA/QLoRA) once ~500+ rated replies exist; train Atlas and the call model.
- Code-capable sessions with a sandboxed `run_check` tool, only after Atlas is reliable.

## Style
Plain Node (CommonJS), no framework. Keep changes small and tested. Prefer editing in place over rewriting server.js.
