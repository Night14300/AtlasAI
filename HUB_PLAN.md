# Atlas Hub plan

Atlas Hub replaces Tailscale (getting from the phone to the PC) and Composio (signing in to outside services).
The phone app and the PC both connect *outward* to a small rented relay. The relay only passes along encrypted
messages. Connectors and their tokens stay on the PC.

This file is how a new session picks up the work. Update it at the end of every phase.

## Status

**The plan changed on 2026-12-16. Read section 8 first.** Tailscale stays and Composio goes. The relay, the APK and our own E2E layer are dropped.

| Phase | State | Date |
|---|---|---|
| 0 Inventory | Done; four answers still open (section 8, open questions) | 2026-12-16 |
| A Connector framework | Built and tested offline (section 9) | 2026-12-16 |
| B Todoist | Built and tested against a fake Todoist; **not yet run against the real account** (needs Quinn's token) | 2026-12-16 |
| C Gmail | Built and tested against a fake Gmail; **real sign-in and real approved test email not done** (needs the Google Cloud project) | 2026-12-16 |
| D Calendar and Maps | Built and tested against fakes; **real accounts not done** (same project) | 2026-12-16 |
| E Attack testing | Done on our own code, offline (section 9); real-account parts listed as not tested | 2026-12-16 |
| F Cutover (Composio off) | **Waiting**: needs Quinn's sign-ins, a week on the Hub, then Quinn's approval | |
| G GitHub (added 2026-12-16, Quinn: "Build it") | Built and tested against a fake GitHub; **real token not used yet** | 2026-12-16 |
| (optional) PQ phone ↔ PC layer | Not started (only if Quinn wants it) | |

**Resume here:** the next step is Quinn's: section 10, steps 1–3 (Todoist and GitHub are live on the Hub; Google can now be finished from the phone, section 13). Atlas was restarted 2026-12-16 with the Hub loaded; every service is still on Composio.

### Rules for every phase (from Quinn)
- Use established, maintained cryptography libraries. Never write our own algorithms.
- Keep Tailscale and Composio working until Quinn approves removing them.
- Atlas still asks before anything involving code or outside people.
- Keep secrets outside the repo, and never print them in logs or chat.
- Deliver every control center update as a new, complete zip, not a patch.
- Test each phase, and say plainly what failed or was not tested.
- Commit after each phase, then stop and wait for "next".
- The repo is public. No hostnames, keys, tokens or real personal data go in this file or any commit.

## 1. What depends on Tailscale today

| # | What | How it uses Tailscale | Code |
|---|---|---|---|
| T1 | Phone app (the PWA at /m/: chat, attachments, voice, approvals, the board) | `tailscale serve` gives the PC an HTTPS name on the tailnet, and the phone opens it. The phone pairs once with a code, then uses a device token. | server.js `tailscaleName()` and `/api/pair` (about line 3380); public/m/app.js |
| T2 | Phone address shown in the control center | Asks `tailscale status` for the PC's name, so the pairing screen can show the address. | server.js about line 3481; public/cc.js about line 830 |
| T3 | Phone calls (Twilio) | A **public** Tailscale Funnel on port 8443 exposes **only** `/twilio`. Twilio fetches `/twilio/voice` (signature checked) and opens a live audio websocket at `/twilio/stream`. Atlas turns the funnel on by itself at start-up. | server.js `ensureFunnel()` (about line 3334); phone.js |
| T4 | Push notifications | Not Tailscale. Web Push (VAPID): the payload is encrypted for the phone's browser and carried by Google's push service (FCM, for Chrome on Android). Tapping one opens /m/, which needs T1. | server.js `sendPush()` (about line 2973) |
| T5 | Phone notifications forwarded to Atlas (Tasker or MacroDroid) | The phone app POSTs each notification to Atlas over the tailnet. | notifications.js |
| T6 | Smart glasses, Visor (an OpenAI-compatible `/v1`) | Tailnet only, with the glasses key. | server.js about lines 3078 and 3459 |
| T7 | Glasses HUD app (Atlas Glasses, Android) | `/hud/feed`, `/hud/frame.svg`, `/hud/events`, `/hud/img`, `/hud/answer` over the tailnet, with the glasses key. | server.js about line 3092; README 82 and 86 |
| T8 | Glasses web-app test (only a test so far) | Would need a public HTTPS path (a funnel path) for Meta's glasses browser. | atlas-dev-tests/glasses-webapp |
| T9 | Home network features (speaker, cast) | Deliberately **avoid** the Tailscale adapter. Not affected. | cast.js, speaker.js |

Web search does **not** use Tailscale or Composio. It calls DuckDuckGo, Brave or Tavily directly (web.js). Not affected.

## 2. What depends on Composio today

All outside-service access goes through one file, composio/gateway.js (`@composio/core` 0.34.0). Nothing else calls
those services directly. The key is `composioApiKey` in config.json.

### Tools actually used
From data/composio-calls.jsonl, by name only, counted 2026-12-16:

| Service | Tools | Calls | Used by |
|---|---|---|---|
| Gmail | FETCH_EMAILS, LIST_MESSAGES, BATCH_MODIFY_MESSAGES (archive), CREATE_EMAIL_DRAFT, REPLY_TO_THREAD, SEND_EMAIL | about 320 | board.js, mailtidy.js, heartbeat feeds, morning summary, HUD feed, chat |
| Todoist | FILTER_TASKS, GET_ALL_TASKS, CREATE_TASK, UPDATE_TASK, CLOSE_TASK | about 260 | board.js, feeds, notifications.js suggestions, chat |
| Google Calendar | EVENTS_LIST, EVENTS_LIST_ALL_CALENDARS, FIND_EVENT, CREATE_EVENT, PATCH_EVENT, DELETE_EVENT | about 205 | feeds, leaveby.js, notifications.js, chat, HUD |
| Google Maps | travel times (read-only) | — | leaveby.js |
| Spotify | planned (README 85, tiers.toolkitYellow) | not connected yet | speaker / home |
| Anything else connected later | `find_tools` / `run_tool` let the model use any connected toolkit with no code change | — | capabilities.js |

### Other Composio-specific code
- The **Connections panel** (public/shared/connections-ui.js, cc.js, m/index.html), where accounts are signed in through Composio's links.
- **Usage limits and the call log** (composio/usage.js). The log records argument names only, never values.
- **Feeds** (composio/feeds.js and atlas-settings.json `feeds`, `board`, `emailTidy`), which use Composio tool slugs.
- **Tiers** (composio/tiers.js), which partly rely on Composio's `readOnlyHint` and `destructiveHint` tags.
- tools/composio-check.js, and the Composio key pattern in training.js `scrub`.

## 3. How approvals are enforced today

The approvals are enforced **in code**. The prompt only explains them.

1. **Outside services: tier rules in the gateway** (composio/tiers.js, run inside `gateway.execute`).
   - **GREEN** reads. **YELLOW** is a reversible change to Quinn's own data (do it, then tell). **RED** sends, deletes, pays, posts, calls, invites, or involves other people.
   - Anything unknown is RED. Arguments that name other people (attendees, share_with and so on) make it RED. So does trash or spam.
   - Settings sensitive to other people (forwarding, ACLs, delegates) are RED.
   - After untrusted content (email, the web) has been read, YELLOW is raised to RED.
   - A RED call **does not run**. The gateway stores the exact slug and arguments as an approval: it is used once, expires after `approvalMinutes` (120), and is kept in data/composio-approvals.json.
   - Only `runApproved(id)` runs it, with the stored arguments. The model never holds the id or the run path.
   - `maxTier` lets loops refuse anything above GREEN without even asking. `forceApproval` makes even a YELLOW action wait.
   - Overrides for single tools go in tier-overrides.json.
2. **How the approval reaches Quinn.** A ping (`store.pings`) goes to the phone as a one-tap card and a Web Push, and also to the HUD (`/hud/answer`). The Approve tap calls `gateway.runApproved`.
3. **Code: tool drafting** (drafts.js). A drafted tool is added only after Quinn approves. The approval is tied to a sha256 of every file, and network access is off unless approved. Code runs in the workspace container with `--network none` (workspace.js).
4. **Outside people.** Phone calls (phone.js) run only after an approval. Emails are proposals, with send as RED.
5. **The ask gate** (askgate.js). Atlas must try to solve a problem itself before asking, but escalation is *allowed* exactly for the things that must be asked: irreversible actions, money, other people, and personal preferences.

**What the Hub changes.** The tier engine and the approval store stay on the PC. The Hub's connector framework (Phase 4) must keep `execute → classify → (RED) store → runApproved` as the only path. Each connector declares its own tier per action, instead of relying on Composio's tags.

Approval taps from the phone will arrive through the relay. They must be authenticated messages from the paired phone, bound to the approval id and checked for replay. Otherwise a malicious relay could approve things (tested in Phase 7).

## 4. Proposed design (draft; Phase 1 settles the details)

```
 Phone app (APK) ──TLS──►  Relay (small Linux VPS)  ◄──TLS── PC (Atlas)
      │                    knows device IDs only,                  │
      └────── end-to-end encrypted messages (keys only on phone and PC) ──────┘
```

- **Relay.** A small Node or Go service on a rented VPS, behind TLS (Let's Encrypt).
  - Devices authenticate with a per-device signature key. There are rate limits.
  - Offline queue: ciphertext only, expiring (for example after 24 h).
  - Logs: no content, only sizes and timings.
  - It holds no keys that can decrypt anything.
- **End-to-end layer.** Hybrid X25519 + ML-KEM-768 key agreement, then AES-256-GCM messages. Use an existing, reviewed construction if possible rather than combining the parts ourselves. The candidates are X-Wing (a standard hybrid KEM) inside HPKE (RFC 9180), or a Noise-style handshake from a maintained library. Phase 1 compares the libraries (Node on the PC, Kotlin/Java on Android) and reports their maintenance and audit status.
- **Pairing.** The PC shows a QR code containing its long-term public key fingerprint and a one-time code. The phone scans it, and both sides confirm. After that:
  - Rotation: new session keys regularly and long-term keys on demand.
  - Replay protection: message counters plus a window.
  - Revocation: "forget this phone" on the PC, which the relay also enforces by device ID.
- **Phone app.** A native Android APK (Kotlin), so the relay never serves app code.
  - Keys live in Android Keystore.
  - Push goes through FCM as data-only "you have mail" wake-ups with no content. The app then fetches the ciphertext from the relay.
- **Connectors on the PC.** One interface: `signIn`, `listActions` (each with a declared tier), `run`, `needsApproval`, `errors`.
  - Tokens are encrypted with Windows DPAPI (the user scope), outside the repo.
  - The gateway, tiers and approvals stay as they are, with the connectors as a new backend. That way `find_tools`, `run_tool`, feeds and the board keep working while each service moves over.
- **Cutover.** Each service gets a switch, composio or hub (capabilities.js already has a per-toolkit `mode`). Both run side by side until Quinn approves removal.

### Things the relay design must also cover
1. **Twilio calls need a public webhook** (T3). Twilio cannot talk to our encrypted layer, so the relay has to accept Twilio's HTTPS. There are two options:
   - (a) TLS passthrough. The relay routes by name without decrypting, and the certificate lives on the PC. The relay never sees call audio, but this is more setup.
   - (b) The relay terminates TLS and forwards. This is simpler, but the relay could see call audio.
   - Recommendation: (a).
2. **Glasses.** The Visor, the HUD app and a future glasses web app (T6–T8) also need a path.
   - The HUD app is ours, so it can speak the Hub protocol like the phone.
   - Visor speaks plain HTTPS to an OpenAI-style address, so it needs option (a) as well.
   - A glasses web app runs in Meta's browser and would need a browser-side version of the protocol.
3. **Tasker or MacroDroid notification forwarding** (T5) is replaced by the APK reading notifications itself (Android notification access). That removes Tasker.

## 5. Monthly costs (estimates, 2026-12-16; check the prices when buying)

| Item | Today | With Atlas Hub |
|---|---|---|
| Tailscale (Personal plan) | $0 | $0 (removed at the end) |
| Composio | $0 if on the free plan. **Check the dashboard.** Usage is about 800 counted calls so far. | $0 (removed at the end) |
| Relay VPS (1 vCPU, 1–2 GB) | — | about $4–7 (Hetzner, DigitalOcean, Vultr and others). Oracle's free tier is $0 but less reliable to get. |
| Domain name for the relay's TLS certificate | — | about $1 a month ($10–15 a year). Optional: free DNS names (for example DuckDNS) can work. |
| Let's Encrypt certificates | — | $0 |
| Push (Firebase Cloud Messaging) | $0 (Web Push already uses it) | $0 |
| Google OAuth (Gmail, Calendar) as a personal, unverified app | — | $0. Limits are in Q4. |
| Google Maps (travel times) | Through Composio | Google's free monthly allowance probably covers it (at most 40 routes a day), but it needs a billing account with a card. |
| Todoist API | Through Composio | $0 |
| Twilio | Unchanged | Unchanged |
| **Total** | **about $0** | **about $5–8 a month (about $60–100 a year)** |

The real cost is time:
- There are 8 phases.
- The Android app (Phase 3) and the crypto and pairing work (Phase 1) are the biggest.
- From then on, each service's API changes become our job, not Composio's.

## 6. Open questions for Quinn

1. **Account owner.** A VPS, a domain, a Google Cloud project (OAuth client, Maps billing) and a Firebase project each need an account holder and, for some, a card. Who owns them? (Answered privately; not recorded here.)
2. **Composio plan.** Is Composio free for you now, or paid? This decides whether the Hub saves money or only adds the VPS cost.
3. **Which VPS provider and region?** The recommendation is a cheap one near you, about $5 a month. Do you want to buy a domain (about $12 a year), or use a free DNS name?
4. **Gmail and Google sign-in limits.** A personal Google OAuth app that is not verified:
   - shows an "unverified app" warning when you sign in, and is limited to 100 users (fine for you);
   - needs Gmail's restricted scopes, and verifying those would need a paid security assessment (not worth it). Unverified is fine for personal use.
   - In "Testing" mode, sign-ins expire every 7 days. In "Production, unverified" they don't.
   - OK to run it as Production, unverified, for your account only?
5. **Twilio calls through the relay.** Option (a), TLS passthrough (the relay can't hear calls, more setup), or (b) (simpler, but the relay could hear calls)? The recommendation is (a).
6. **Glasses.** Should the Visor and the Atlas Glasses HUD app move to the Hub in this project, or keep Tailscale for now? Removing Tailscale at the end would break them unless they move too.
7. **Push service.** FCM (Google) is the dependable choice on Android. Notifications would carry no content, only a wake-up. Is FCM OK, or would you rather try UnifiedPush/ntfy (no Google, less reliable on battery saver)?
8. **Phone app updates.** Today the phone app updates itself (the PWA). An APK has to be rebuilt and reinstalled for every phone UI change, unless we use auto-update through the relay, which would mean the relay *does* serve app code. Is a manual reinstall OK?
9. **Tasker forwarding.** Can the new APK read your phone's notifications itself (Android notification access), replacing Tasker or MacroDroid?
10. **Spotify, Maps and anything else you have connected in Composio but that Atlas hasn't used yet.** Should Phase 6 cover only the services listed in section 2, or everything connected in your Composio dashboard? (I can't see your dashboard; tell me what's there.)
11. **"Complete zip" deliveries.** Should the zip be the whole atlas-control-center folder without config.json, data/, notes/, node_modules/, voice/venv/ and atlas-settings.json? Where should it go (for example a `releases/` folder outside the repo)?

## 7. Decisions log
- 2026-12-16: Phase 0 inventory written. No code changed.
- 2026-12-16, Quinn's priorities:
  - (1) Get rid of Composio's tool-call limit.
  - (2) Post-quantum encryption for external connections is "just for fun". Keep Tailscale if it is better, because it is free and easy.
  - **Decision: keep Tailscale.** The relay, our own E2E layer and the APK (old Phases 1–3) are dropped for now.
  - Sections 1 (T1–T9) and 4 stay as reference only.

## 8. Revised plan (after Quinn's priorities, 2026-12-16)

### Post-quantum facts, measured 2026-12-16
- Node v24.19.0 with OpenSSL 3.5.7 **already negotiates the hybrid X25519MLKEM768 by default** with gmail.googleapis.com, www.googleapis.com, api.todoist.com, maps.googleapis.com, routes.googleapis.com and backend.composio.dev.
- Today the path is PC → Composio (PQ), then Composio → Google or Todoist, which we can't see or control.
- With our own connectors, the PC talks **straight to Google and Todoist over PQ TLS**, with no middleman. This needs no crypto code of our own.
- A Phase 7 check pins it: every connector request must report X25519MLKEM768, otherwise a warning.
- Tailscale (WireGuard) is not post-quantum as far as we know; check before claiming either way. That only covers phone ↔ PC, which never leaves Quinn's own devices and Tailscale's encrypted tunnel.
- An optional "for fun" phase at the end: a hybrid PQ layer for phone ↔ PC messages *inside* Tailscale, using established libraries. It is skippable.

### Tool-call limits
- Composio's plan limits disappear when Composio is removed.
- What's left are each service's own API quotas. They are much higher for one person:
  - Gmail API: per-user per-second unit limits, and a large daily project quota.
  - Todoist: about 1,000 requests per 15 minutes per user.
  - Google Maps: a free monthly allowance per API, then billed.
  - Verify these numbers in each phase.
- Atlas's **own** safety limits (atlas-settings.json `limits`: dailyCalls 400, dailyAutoCalls 150, perTickCalls 25, perSessionCalls 150) are separate. They stop runaway loops. Quinn decides whether to raise them. On 2026-12-16 at the time of this check: 76 counted calls, 64 of them automatic, 0 refused.

### New phase list
| Phase | What | Done when |
|---|---|---|
| 0 | Inventory (this file) | Quinn has answered the questions |
| A | Connector framework on the PC | Detailed below |
| B | Todoist | Read and add tasks; gated actions wait; Composio Todoist off with a switch |
| C | Gmail | Reads mail, makes a task from one, sends Quinn an approved test |
| D | Google Calendar and Maps | Feeds, leave-by and the HUD work without Composio |
| E | Attack testing on our own systems | Detailed below |
| F | Cutover | Detailed below |
| (optional) | PQ layer for phone ↔ PC inside Tailscale | Just for fun |

- **Phase A, the connector framework:**
  - The interface: sign in, list actions with declared tiers, run, needs approval, errors.
  - Tokens are kept with Windows DPAPI outside the repo, and approvals are enforced in the existing gateway.
  - A Connections page.
  - A per-service switch between "composio" and "hub".
  - Done when tests show a RED action can't run without approval.
- **Phase E, attack testing:**
  - Stolen-token handling, hidden instructions in test emails, approval bypasses, and the PQ TLS check.
- **Phase F, cutover:**
  - Run all services on the Hub for a week, then remove Composio with Quinn's approval.
  - Revoke the Composio connections.

### Open questions still needing answers
- Q1, account owner, now only for a Google Cloud project: an OAuth client for Gmail and Calendar, plus a Maps key with billing.
- Q4, Gmail running as Production, unverified.
- Q10, the full list of services in the Composio dashboard.
- Q11, the zip format.
- New: Todoist via a **personal API token** (Todoist Settings → Integrations → Developer, no OAuth app needed)? It is the simplest.
- New: when Composio is gone, should Atlas's own daily limits go up, and to what?

## 9. What was built and tested (2026-12-16, while Quinn was out)

### Built
All of it is off until Quinn switches a service in Connections. Every service starts on Composio.
- **hub/index.js:** the connector framework. It holds the registry (every file in hub/connectors), a switch per service (data/hub.json), the Connections view, paste-in secrets, Google sign-in, sign-out, and pre-approval checks.
- **hub/secrets.js:** sign-ins encrypted with Windows DPAPI (CurrentUser, app entropy) in %LOCALAPPDATA%\AtlasHub\secrets, outside the repo.
- **hub/net.js:** HTTPS through Node's TLS. It records each connection's key exchange. hub.requirePQ offers only X25519MLKEM768.
- **hub/google.js:** Google OAuth for installed apps.
  - It uses PKCE S256, a one-time state, and a loopback redirect to 127.0.0.1.
  - Each service signs in separately and gets only its own scopes.
  - Access tokens live in memory only.
- **hub/kit.js:**
  - error codes;
  - safe email headers (no CR/LF, checked addresses), plain-text MIME;
  - HTML to text with hidden parts removed.
- **Connectors.** They keep Composio's tool names, input names and result shapes, so the board, feeds, Email clean-up, leave-by and the HUD needed no change.
  - todoist.js (API v1, personal token): filter, all, get, projects, create, update, close, reopen, delete (red).
  - gmail.js (scope gmail.modify):
    - Green: fetch, list, fetch by id.
    - Yellow: batch modify (archive), draft.
    - Red: send and reply. Both are checked before the approval and limited to 4000 characters, so the whole body fits on the approval card.
  - googlecalendar.js (scopes calendar.events and calendar.calendarlist.readonly):
    - Green: list, list all calendars, find, get.
    - Create is yellow, and red with guests.
    - Patch, update and delete are red, per Quinn's rule. Guests are told only when there are guests.
  - google_maps.js: Routes API computeRoutes, with the key in a header.
- **The gateway** (composio/gateway.js) routes Hub services to the Hub.
  - Searches for them are local.
  - The declared tier is a floor, even over tier-overrides.json.
  - Approvals store a copy of the arguments.
  - Hub actions are validated before an approval is made.
- **usage.js:** Hub calls skip Composio's dailyCalls and dailyAutoCalls, so **the call limit is gone for switched services**. limits.hubDailyCalls (5000 a day) is a runaway guard, and the per-tick and per-session guards stay.
- **server.js:** the /api/hub routes, PC only.
- **public/hub-ui.js:** the Atlas Hub section in Connections.
- **Documentation:** README section 87 and hub/CONNECTORS.md (how to add a connector).

### Tested
- **hub_test.js:** 85 checks, all passing, against fake_hub.js (made-up data) and fake_composio.js, with the real gateway, tiers, approvals, limits and DPAPI.
  - **[A]** Switching services; the DPAPI round trip and tamper failure; local search; RED becomes an approval that runs once with the stored arguments; overrides can't lower RED; Composio's limits are skipped for the Hub while the runaway guard still works; the log uses argument names only.
  - **[B]** Todoist read, add, update, complete, missing ids, the morning feed, and an expired then re-pasted token.
  - **[C]** Gmail:
    - Sign-in: PKCE, state, scope; a one-time state; refusal of a partial grant.
    - Reading: hidden HTML and invisible characters are removed; the fast scan; the morning feed.
    - **An email turned into a task, with approval.**
    - **A sent email that waited for approval, then went out exactly as shown.**
    - Header injection and over-long bodies are refused before any approval.
    - A reply in the thread with the right headers; drafts; archiving; trash is RED.
    - A cancelled access token is refreshed silently; a revoked sign-in shows Expired, then signing in again fixes it.
  - **[D]** Calendar sign-in; the morning feed; all calendars; your own event is yellow with no emails; all-day events; guests make it RED; changing an event is RED, with the event shown on the card and guests told; delete is RED; bad times are refused before approval; Maps not connected, working, key only in a header, and a wrong key.
  - **[E]** See below.
- **hub_test.js with LIVE_PQ=1:** **the real** www.googleapis.com, gmail.googleapis.com, api.todoist.com, routes.googleapis.com and oauth2.googleapis.com each completed a TLS handshake with **only** X25519MLKEM768 offered. No credentials were sent.
- **hub_srv_test.js:** the real server, 20 checks, all passing.
  - The routes are PC-only. A cross-site POST is refused. Only the Hub's own secret names can be set, and no secret comes back.
  - Atlas's connection list merges the Hub and Composio.
  - A Google redirect Atlas didn't start is refused. The full redirect sign-in works. Sign-out works.
  - No secret appears in data/ or in the server output.
  - **Browser:** the Connections section renders, the switch works, nothing secret is shown, and there are no page errors.
- **The full suite** (run_all.sh in the sandbox, 2026-12-16), with the Hub suites added: 69 suites passed and 2 failed (rest-mode-ui: "stray text removed from the reply"; ui-holo_test: "offline ends at 2-3"). Both passed when re-run alone right after, and neither touches connections, so they look timing-sensitive under the full run's load. 5 UI suites ran with no checks, as before.

### Phase E: attack tests (our own systems only, offline)
| Attack | Result |
|---|---|
| Run a RED action without approval (direct execute, maxTier, every limit open, heartbeat source) | Blocked: it always becomes an approval |
| Change what runs after approval (mutate the returned approval object) | Blocked: the stored copy is used. **This was a real weakness, fixed** (the gateway used to keep the same object) |
| Reuse a used or declined approval, or guess an id | Blocked |
| Lower a RED tier with tier-overrides.json | Blocked for Hub actions. **New protection** (Composio tools can still be overridden, as before) |
| Header injection in subject or recipient (hidden Bcc) | Refused before an approval is made |
| Path tricks in ids (task, calendar, message ids like ../settings) | Refused |
| Hidden instructions in an email (display:none, font-size:0, hidden, zero-width characters) | Removed before Atlas reads it. **Limit:** text that is visible but persuasive still reaches the model. That is handled by the untrusted rule (changes need approval after reading mail), not by filtering |
| Stolen secrets from Atlas's files | No token, key, client secret or refresh token in data/, logs or server output. The DPAPI files don't contain them |
| Another web page in the PC's browser posting to /api/hub | 403 (origin check) |
| The phone or another tailnet device opening /api/hub | Refused (PC only) |
| A forged Google redirect | Refused (one-time state, 10 minutes) |
| A partial Google grant (missing scope) | Refused with what is missing |
| A service that won't do post-quantum, with requirePQ on | The handshake fails before anything is sent (by construction: only the PQ group is offered). Not tested against a real non-PQ server |

**Not tested (say so plainly):**
- Real accounts: Todoist, Gmail, Calendar and Maps were never called with real credentials. Real Google sign-in pages, consent and the "unverified app" screen were not seen. Real API quirks (Todoist API v1 field names, Gmail edge cases) are from the docs and fakes only.
- A malicious *model* trying approval bypasses in a real chat: the gateway rules are tested directly, not through the real-model track.
- DPAPI against another Windows user or PC (designed to fail; not tried).
- The phone's Connections list with Hub services (the same API as before; not opened on the phone).
- Revoking one Google service may sign the other out (same client). Expected and documented, not tested against real Google.
- Chat wording: the model is still told results come "through Composio" (prompt text left as is on purpose; changing it needs a track run).

## 10. Cutover (Phase F): what Quinn does, then the checklist

### Steps that need Quinn (and whoever owns the Google Cloud project)
1. Todoist: paste the API token in Connections (Atlas Hub section), then press "Use Atlas Hub". Ask Atlas "what's due today?" and "add a to-do: Hub test".
2. Google Cloud project (README section 87, step 2): APIs, consent screen published as Production, Desktop client, Maps key. Then paste the client ID and secret, sign in Gmail and Calendar, paste the Maps key, and switch all three.
3. The live checks (they finish Phases B, C and D for real):
   - Todoist: read today's tasks; add a task and complete it.
   - Gmail: read the inbox; make a task from one email (approve it); ask Atlas to email *you* a test (approve it, then check it arrives exactly as shown).
   - Calendar: read today; add your own event; ask it to move that event (approve it); delete it (approve it).
   - Leave-by: an event with a place shows a drive time.

### End-to-end checklist (before Composio is turned off)
- [ ] All four services show "Signed in" and "Runs through Atlas Hub".
- [ ] The Autonomy tab's call log shows via "hub" for every call for 7 days, with no "limit" refusals.
- [ ] Morning summary, board, Email clean-up, leave-by and the HUD notes all show real data.
- [ ] Every RED action asked for approval (send, reply, change or delete event, invite, delete task).
- [ ] Connections shows post-quantum (X25519MLKEM768) for every host.
- [ ] No "needs reconnecting" pings during the week.
- [ ] Then, **with Quinn's approval only:** remove composioApiKey from config.json (Quinn does this), disconnect the services in Composio's dashboard (revokes Composio's Google and Todoist access), and remove the @composio/core package in a later commit.

### Backup
- The secrets in %LOCALAPPDATA%\AtlasHub\secrets **can't be restored on another PC or Windows user** (DPAPI). After moving PCs, simply sign in again. Don't back them up.
- data/hub.json (the switches) is in data/, which is backed up with Atlas's data.

### Updates
- A connector is one file (hub/CONNECTORS.md).
- When a service changes its API, the Hub test with the fake shows what broke. Fix the connector, then run hub_run.sh.

### Key rotation
- **Todoist:** make a new token in Todoist (the old one stops), then paste it.
- **Google:** in Google Cloud, add a new client secret, paste it, then delete the old one. Sign in again only if asked. To cut Atlas off completely: myaccount.google.com/permissions → Atlas → Remove access.
- **Maps:** make a new key, paste it, then delete the old key.

### Rollback
- "Use Composio" on any service switches it back at once, as long as Composio is still set up. That's why Composio stays until the end of the week.
- After Composio is removed, rollback means putting the key back and reconnecting in Composio's dashboard.

### Decisions made without Quinn (2026-12-16); change any of them
- Todoist uses a personal API token (simplest; no OAuth app).
- Google is a Desktop OAuth client, with Gmail and Calendar signed in separately, each with minimal scopes.
- Gmail uses gmail.modify. Gmail has no smaller scope that covers reading AND archiving, and it can't delete mail forever.
- Changing existing calendar events is RED (Quinn's rule). Through Composio, PATCH was yellow.
- Hub calls have no Composio daily caps, but a 5000-a-day runaway guard (limits.hubDailyCalls).
- hub.requirePQ is off by default. All five hosts do PQ anyway. Turn it on for "PQ or nothing".
- The "complete zip" for each update is the whole atlas-control-center folder minus everything .gitignore excludes (config.json, data/, notes/, node_modules/, voice/venv/, atlas-settings.json, tier-overrides.json). Zips go in C:\Atlas Control Center\releases\ (*.zip is ignored by git).

## 11. GitHub (2026-12-16)
- Composio's list showed GitHub connected, although Atlas had never used it (it wasn't in the call log). Quinn chose to build it rather than let it go with Composio.
- **hub/connectors/github.js:** fine-grained personal access token.
  - Green: user, your repositories, a repository, issues, issue comments, pull requests, a pull request, commits, file and folder contents (text up to 100 KB; binary files not shown), and issue search.
  - Red: create an issue, comment, update or close an issue. Each shows the whole text (4000 characters at most) and, for updates, which issue.
  - **There are deliberately no code-changing tools** (files, commits, branches, merges), per the rule that Atlas asks before anything involving code. Adding one needs a new decision.
- **Post-quantum:** api.github.com does NOT do post-quantum TLS (checked 2026-12-16: a handshake offering only X25519MLKEM768 fails; the default uses X25519). GitHub on the Hub therefore uses X25519. hub.requirePQ: true would block it (tested live).
- **The gateway's approval preview** now also recognizes ids named *_number (like issue_number), so the card shows which issue. This also helps Composio tools.
- **Tested:** the GitHub block in hub_test.js covers reads, path tricks refused, issue creation waiting for approval and then going out exactly as shown, comments and closing being RED, the preview showing the issue, a declined approval changing nothing, an over-long text refused before asking, no code-changing tools, a missing repository, a refused token, and no token leaks. hub_srv_test.js covers the token box in Connections.
- **Not tested:** a real GitHub token or account.

## 12. Tokens from the phone (2026-12-16, Quinn: "Yes")
- Quinn had no PC access and asked to set up Todoist from the phone. Pasting a token in chat was ruled out (secrets never go in chat).
- **Routes:** /api/hub/phone (GET), /api/hub/phone/secret and /api/hub/phone/mode (POST) for paired devices.
  - Only Todoist and GitHub. Google stays PC-only, because of the 127.0.0.1 redirect and the client secret.
  - Tokens are write-only. The cross-site origin check applies.
  - The activity log records which device saved a token.
  - The full /api/hub is still PC-only.
- **Phone UI:** Settings > Atlas Hub tokens (m/app.js renderHubPhone). Cache atlas-m-74.
- **Tested:** hub_srv_test.js [phone] covers: unpaired 401; pairing; only two services and no Google or secret fields; /api/hub 403 even when paired; another origin 403; Gmail refused; a non-token refused; token saved and not echoed; switch to the Hub; the PC page shows the change; the activity line without the token; no token in data or output. [phone ui] checks the Settings rows at 390 px, nothing wider than the screen, and no page errors.
- **Not tested:** a real phone over real Tailscale.

## 13. Google sign-in from the phone (2026-12-16, Quinn chose "Option B")
- Quinn set up the Google Cloud project from the phone:
  - APIs enabled.
  - The consent screen is in **Testing** with Quinn as a test user. Publish app stayed greyed out even with Branding complete, so Google refresh tokens expire every 7 days.
  - A Desktop client and a Maps key were created.
- **The phone can now:**
  - paste google_client_id, google_client_secret and google_maps_key;
  - call /api/hub/phone/connect for the Google URL;
  - call /api/hub/phone/finish with the pasted address of the failed 127.0.0.1 redirect. The PC then finishes the sign-in, keeping the PKCE verifier and the one-time state (10 minutes).
- **Disconnect** stays PC-only.
- **Tested in hub_srv_test.js [phone google]:**
  - both client values are required;
  - values are not echoed back;
  - only Gmail and Calendar can connect;
  - the URL comes back to 127.0.0.1;
  - wrong, foreign or made-up-state addresses are refused;
  - a cross-site request gets 403;
  - the pasted address finishes the sign-in;
  - an address can't be reused;
  - the Maps key is saved;
  - disconnect from the phone gets 403;
  - activity is logged without secrets, and there are no secrets in data or output.
  - [phone ui] checks the six cards and the sign-in steps.
- **Not tested:** the real Google flow on Quinn's phone.
- **Sign-out notice** (Quinn: "Yes"), README 90: when hub.run hits auth_expired, Atlas tells you once (push, chat event, activity). Tracked in st.told, which survives restarts and clears when the service works again or a new key is pasted. Tested in hub_test (Gmail revoke, GitHub refused token, no repeat, no repeat after restart, reset). **Not tested:** the server's hubSignedOut (chat line and push) end to end.

## 14. Live (2026-12-16)
- Quinn pasted the Todoist and GitHub tokens from the phone. They are saved in DPAPI, and the activity log names the phone.
- **Read-only checks on the real accounts passed:**
  - Todoist: projects and today's filter.
  - GitHub: user, 8 repositories, issues.
- **Key exchange:**
  - api.todoist.com: X25519MLKEM768 (post-quantum).
  - api.github.com: X25519 (expected).
- Todoist and GitHub switched to the Hub (mode hub) by Claude after Quinn said "Todoist and GitHub connected" (the "Use Atlas Hub" tap had been missed). Gmail, Calendar and Maps are still on Composio, waiting on the Google Cloud project.
- **Still to do:** a write through Atlas itself (a task added from chat). Atlas reading Todoist in a real chat is also not yet confirmed.
- **Google from the phone, live (2026-12-16):**
  - Fix: "Finish sign-in" looked like it did nothing, because errors showed in the note at the top of the section, off screen. Now the result shows under the button. The server also accepts the address without "http://". Cache atlas-m-76. hub_srv_run passed.
  - Quinn then signed in Gmail and Calendar, saved the Maps key and switched all three to the Hub from the phone. All five services: hub/active.
  - Maps route check: OK, routes.googleapis.com X25519MLKEM768.
  - Gmail and Calendar checks: **refused (forbidden)**. The Gmail API and the Google Calendar API are not enabled in the Cloud project yet. Quinn must enable both in Google Cloud > APIs & Services > Library. Sign-in itself worked: oauth2, gmail and www.googleapis.com all used X25519MLKEM768.
- **Gmail and Calendar live (2026-12-16):** after the Gmail and Calendar APIs were enabled for the client's project, the read-only checks passed: Gmail 3 messages, Calendar 3 events, all over X25519MLKEM768. All five services now run on the Hub with real reads checked. **Still to do:** writes through Atlas chat (an approved test email to self, a test calendar event, a Todoist task), then a week on the Hub before Quinn decides about Composio.
- **Writes through Atlas chat (2026-12-16, Quinn: "All worked"):** the call log shows via "hub" for TODOIST_CREATE_TASK and GOOGLECALENDAR_CREATE_EVENT (yellow), and for GMAIL_SEND_EMAIL (red): the first call returned needs_approval, then it was run by source "approved" after Quinn's tap. **Live testing is done.** Next: a week on the Hub. Then Quinn decides whether to remove Composio (only with explicit approval).

## 15. Composio backup switch (2026-12-16, Quinn: "Wire up composio as a backup with a switch... I don't want to get rid of composio, just cut the limits")
- **Decision:** Composio is kept for good, as a backup. Removing it is off the table unless Quinn says otherwise.
- **How it works:**
  - hub.json `backup: true` makes mode() return "composio" for every service. Each service's own choice (st.modes, shown as `own`) is kept, so turning it off restores them.
  - hub.setBackup(on) and hub.backup().
  - Routes: POST /api/hub/backup {on} (PC) and /api/hub/phone/backup {on} (paired phone, Origin-checked); on must be a boolean. Activity logs who switched it.
- **UI:**
  - The PC Connections panel has a .hubBackup row. The phone has a "Composio backup" card first in Settings > Atlas Hub. Cache atlas-m-77.
  - Per-service switches are locked while backup is on.
- README 91.
- **Tests:** hub_test [A] covers backup on/off, routing, restart and the kept choices. hub_srv_test covers [backup] (phone, PC, refusals, activity) and [ui]/[phone ui]. All passed.
- **Not tested:** flipping it live on the real accounts.
- **Not built (on purpose):** automatic fallback to Composio when a Hub call fails. A failed write might have half-happened, and an automatic switch would hide sign-outs.

## 16. Spotify on the Hub (2026-12-17, Quinn chose "Atlas Hub" over a Composio auth config)
Composio doesn't manage Spotify sign-in ("no auth config"), so Spotify needs its own developer app either way. Quinn chose
to put it on the Hub.
- **Built:** hub/spotify.js (OAuth authorization code with PKCE S256, no client secret; scopes user-read-playback-state,
  user-modify-playback-state, user-read-currently-playing only; Spotify rotates refresh tokens and each new one is saved
  to the DPAPI store) and hub/connectors/spotify.js with Composio's slugs and input names: GET_PLAYBACK_STATE,
  GET_CURRENTLY_PLAYING_TRACK, GET_AVAILABLE_DEVICES, SEARCH_FOR_ITEM (green); START_RESUME_PLAYBACK, PAUSE_PLAYBACK,
  SKIP_TO_NEXT, SKIP_TO_PREVIOUS, SET_PLAYBACK_VOLUME, ADD_ITEM_TO_PLAYBACK_QUEUE (yellow). Return address
  http://127.0.0.1:<port>/api/hub/oauth/spotify (PC page, or pasted from the phone like Google). README 94.
- **Tested:** hub_spotify_run.sh all passed (38: sign-in, refusing stray returns and missing scopes, tiers through the real
  gateway, input checks, no device / no Premium messages, token rotation, sign-out notice, the phone flow and the
  glasses' Now playing through the Hub). hub_run, hub_srv_run and glassespage_run passed.
- **Not tested:** the real Spotify (needs the developer app). If the app is made under another Spotify account, Quinn's
  Spotify account must be added under the app's User Management. Controls need Spotify Premium.
- **What Quinn does:** developer.spotify.com > Dashboard > Create app: any name, Redirect URI exactly
  http://127.0.0.1:3000/api/hub/oauth/spotify, tick Web API, save. Copy the Client ID. On the phone: Settings > Atlas Hub
  > Spotify: paste the Client ID, Save, Sign in with Spotify, paste the address of the page that didn't load, then
  Use Atlas Hub.
