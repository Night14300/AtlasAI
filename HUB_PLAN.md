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
| A Connector framework | Not started | |
| B Todoist | Not started | |
| C Gmail | Not started | |
| D Calendar and Maps | Not started | |
| E Attack testing | Not started | |
| F Cutover (Composio off) | Not started | |
| (optional) PQ phone ↔ PC layer | Not started | |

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

