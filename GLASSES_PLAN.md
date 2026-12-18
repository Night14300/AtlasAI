# Atlas on the glasses as a web app: plan

Status: **All phases (G1-G5) done.** The HUD is live on the glasses, with Ask and Atlas's voice (README 95-96). The Android app is retired (README 97).

## 1. What the test showed (2026-12-17)

- **It works much better than the Android app** (Quinn). It runs at 30 frames a second, and the animations are smooth with no flicker.
- **Input:** swipes arrive as arrow keys and a tap as Enter, as Meta documents.
- **Install:** the Meta AI app's Web Apps menu didn't appear for us. Meta's install link (`fb-viewapp://web_app_deep_link?...`) worked when tapped from a page in Chrome on the phone.
- **Boot:** the glasses show the app's launch icon at first, so the page waits 1.5 s on black, and the animation tells the page when it has finished.
- **Reaching Atlas:** the glasses could NOT reach Atlas. They aren't on the tailnet, so the real version needs a public address. That address is what this plan is about.

## 2. The goal

The Core HUD on the glasses with live data:
- clock, weather, the briefing, notification lines and the Health tab;
- smooth animations drawn in the glasses' browser;
- swipes to move, a tap to answer Atlas's questions.

It must expose as little of Atlas to the internet as possible.

## 3. What becomes public

One new Funnel path on the port that already carries `/twilio`: **`/glasses-app/`**. Nothing else is added. The Atlas app and the control center stay on the tailnet only.

What the path serves:

| Address | What it is | Key needed |
|---|---|---|
| `/glasses-app/` and its files (page, fonts, boot animation) | The page itself. It contains no personal data, so a stranger who opens it sees an empty HUD that asks to be paired. | No |
| `/glasses-app/api/pair` | The pairing step (section 4) | Pairing code |
| `/glasses-app/api/feed` | The HUD data as JSON | Yes |
| `/glasses-app/api/events` | "Something changed" pings so the HUD updates live (a stream; the page reconnects on its own) | Yes |
| `/glasses-app/api/answer` | Yes/No answers to Atlas's questions (section 6) | Yes |

Everything else under `/glasses-app/` answers 404. The existing `/hud/*` and `/v1/*` routes stay tailnet only, so the Android app and Visor keep working, unchanged.

## 4. The key: pairing instead of a key in the address

**Recommended: pairing.**
1. The first time the page opens on the glasses, it shows a 6-digit code.
2. You type the code on your phone: Settings > Glasses > Pair web app.
3. Atlas then gives that page its own long random key. The page keeps it in the glasses' browser storage.

Why this way:
- The key is never in the web app's address. Meta's app stores that address, and so would anyone who sees the screen.
- Pairing codes last 5 minutes and work once.
- Wrong codes and wrong keys count toward a lockout (10 tries in 5 minutes, the same as the glasses key today).

**Fallback, if the glasses' browser storage doesn't survive a restart** (to be tested first, section 8 phase G1): the key goes in the part of the address after `#`. Browsers never send that part to any server, so it doesn't reach Tailscale's or Atlas's logs. Meta's app would still store it.

Either way:
- Atlas keeps only a hash of the key.
- The phone shows when the key was last used and can make a new one, which stops the old one at once.
- Keys are never written to logs. Every request is checked in constant time.

## 5. What the feed contains

It is the same data the HUD uses now: hud.js feed(), sent as JSON instead of a drawn picture. The page draws it with the same hud-render.js, made to run in the browser too, so the design stays one piece of code.

What someone holding the key could see:
- the clock and weather;
- the briefing;
- each notification's one-line title: email sender and subject, calendar event names, to-dos;
- Health: status, current task, next heartbeat.

What is NOT in it: email bodies, attachments, anything from notes or memory, and any key or account detail.

**Optional privacy level** (section 9, question 2):
- "full": as above.
- "short": no email subjects, only the sender.
- "counts only": "3 new emails", "2 events today".

## 6. Approvals from the glasses

Today POST /hud/answer can answer any open question, including approving a red action (for example, sending an email).

**Decided (Quinn, 2026-12-17): every approval works on the glasses too.** Red ones (outside people, code) need a second confirming tap there. The original recommendation below was not taken, and is kept for the record.

Originally recommended:
- **On the glasses:** answer Atlas's Yes/No questions, approve changes to your own data (a task, a calendar event for yourself), and say No to anything.
- **Phone only:** anything that involves outside people or code. That means sending or replying to email, inviting people, calling, and anything code-related. The glasses show "Approve on your phone" for these.

The glasses can always say No.

**Why:** if the glasses key ever leaked, the worst someone could do is say yes to small changes in your own lists. They couldn't send anything to anyone in your name.

## 7. Updates, speed and the boot animation

- **Live updates:** the events stream says when something changed, and the page then fetches the feed. If the stream drops, the page retries with backoff and keeps showing the last data with a small "offline" mark.
- **Clock:** the page keeps time itself from the glasses' own clock, which fixes the "PC clock is 1 s behind" problem from the app.
- **Boot:** the page's own animated boot (as in the test), so there is no video player and no pause button.

## 8. Phases (each: tested, committed, new zip, then wait for "next")

- **G1. Storage check** (small): a test page checks whether the glasses keep browser storage after the app is closed and the glasses restart. The answer decides pairing vs. the `#` key. Needs `/glasses-test` on the Funnel again for a few minutes (needs your OK at that time).
  - **Done 2026-12-17.** atlas-dev-tests/glasses-webapp/site/storage.html (served at the test root with ROOT_PAGE=storage.html) was opened on the glasses, then the glasses were restarted and it was opened again. Result: localStorage and IndexedDB were remembered, the cookie was not, and navigator.storage.persist() returned no. **Decision:** pairing, with the key in localStorage and IndexedDB, never a cookie. Because storage isn't guaranteed to last, the page shows a new pairing code by itself whenever its key is missing or refused. The Funnel path was turned off again.
- **G2. Atlas side:**
  - the `/glasses-app/` routes, the pairing and the key;
  - the feed with the privacy level, and the answer rules from section 6;
  - the phone's Pair web app screen and README section.
  - Tests in the sandbox cover: no data without a key, lockouts, old keys refused after a new one, red approvals refused from the glasses, nothing secret in logs.
  - **Done 2026-12-17.** glassesapp.js, server routes, phone pairing in Settings > Glasses web app (cache atlas-m-78), README 92. A placeholder page sits at public/glasses-app/index.html until G3. glassesapp_run.sh: all passed (module: page, path checks, pairing, key once, hash only, the second tap, lockouts that never lock out the real key, code expiry, re-pair, restart, unpair, start limits, switches. Server: what outside requests reach, Origin, phone pairing, feed with questions, live stream, an answer reaching Atlas, the activity log, no key in data or output). hub_srv_run passed too. **Not tested:** anything on the real glasses or over the Funnel (that's G3/G4); the second tap with a real Composio approval end to end (covered in the module test with made-up pings).
- **G3. The page:** the design in section 10 (not hud-render.js: the page draws itself in HTML), swipes, live updates, boot, the offline mark. Tested in a headless browser at 600x600.
  - **Done 2026-12-17.** public/glasses-app/ (index.html, app.js, boot.html, fonts), README 93. New feed data: Atlas's state (Core), today's and tomorrow's events (Today), Home Assistant tiles, Spotify now playing, connections. New glasses actions: Home taps (only devices on the page; locks, garage doors and alarms need the second tap) and Spotify controls (yellow, through the gateway, read only while the page is open). Quinn chose to commit the home work (README 85) with G3; the Android-app HUD changes (README 86) stay uncommitted. glassespage_run.sh: all passed (29 module checks, 27 on the real server driving the real page in a 600x600 browser: pairing on screen, live updates, answers, the second tap, Home taps reaching a pretend Home Assistant, music reaching a pretend Spotify, OFFLINE, unpairing). glassesapp_run, home_run and hub_srv_run passed too. **Not tested:** on the real glasses (G4), real Home Assistant (not set up yet) and real Spotify (not connected yet), holo.js speed on the glasses, the 428 second-tap path through the page with a real Composio approval (covered by the module tests).
- **G4. Going live:** add `/glasses-app/` to the Funnel (needs your OK), install it with the phone link, and test on the glasses.
  - **Done 2026-12-17.** Quinn approved adding /glasses-app/ to the Funnel for good (port 8443, next to /twilio; nothing else of Atlas is on it). Checked from outside: the page, app.js, holo.js and the fonts load; api/feed without a key is 401; /api/state and /hud/feed are 404; pairing refuses other web pages (403). Quinn installed it with a temporary page (an fb-viewapp:// link built from the page's own address, so no hostname was ever in a file), paired it from the phone and used it on the glasses: "Everything looks good". The temporary install page was then deleted (not committed). To reinstall later, a phone link to `fb-viewapp://web_app_deep_link?appName=Atlas&appUrl=<the Funnel address of /glasses-app/, urlencoded>` does it. **Not reported/tested:** exact frame rate of the Core on the glasses, real Home Assistant (not set up) and real Spotify (Hub connector built in HUB_PLAN section 16, not signed in yet).
- **G5. Clean-up:** decide about the Android app (section 9, question 4), then update the docs.
  - **Done 2026-12-17.** Quinn chose to remove the Android app's Atlas side: hud-render.js, the /hud/* routes (feed, frame.svg, events, answer), /api/hud and /api/hud/frame.svg, and hud.design are gone; the never-committed extras (frame-image upload /hud/img, boot clip /hud/boot.*, the clock `at`, public/hud-boot.*, make-clip.js) were discarded (a copy of that diff was kept only in the session scratchpad). hud.js stays (the web app's feed), with maxNotes 30. The Android source stays outside the repo, untouched. The spike's build.js and template.html (they used hud-render.js) were removed; its built page stays. hud_test.js now reads the feed through the web app and checks the old addresses are gone. README 97. hud_run, glassesapp_run, glassespage_run and glasses_run passed.

## 9. Questions for Quinn

1. ~~Pairing or key in the address?~~ **Answered 2026-12-17: pairing code.** (If G1 shows the glasses forget browser storage, come back to Quinn before using the # key.)
2. **Answered 2026-12-17: full titles.** ~~Privacy level of the feed: full, short (no email subjects) or counts only? (Recommended: full. It is what you see in the HUD now, and the key is locked down.)~~
3. **Answered 2026-12-17: approvals on the phone AND the glasses** (all of them, including email and other red actions). Section 6 is changed to match: the glasses may approve everything; red ones (outside people, code) need a second confirming tap on the glasses, and the activity log says they came from the glasses. ~~Approvals: OK to keep emails, invites, calls and code phone-only, and allow the rest on the glasses? (Recommended: yes.)~~
4. **Answered 2026-12-17: retire it.** In G5: keep its source outside the repo, stop work on it, and decide whether the /hud/* routes it used can go. ~~The Android app: retire it, or keep it as a backup like Composio? (Recommended: keep the source outside the repo and stop working on it. The Atlas side for it, /hud/*, stays and costs nothing.)~~
5. **Voice** ("Hey Atlas" through the glasses mic) is not part of this plan. Whether a web app on the glasses can use the microphone is unknown, so it could become a later test.
   - **Answered 2026-12-17:** Meta's docs say a web app gets the glasses mic (getUserMedia) only with *verified* Developer Mode (an ID- or business-verified developer account), and even then only for testing, not everyday use. SpeechRecognition isn't documented; speechSynthesis is (a subset, through the glasses speaker). Text fields open Meta's own composer with dictation. Quinn chose **tap to dictate**: tap the Core page, speak into Meta's dictation, and the answer shows and is read out (README 95). No wake word on the glasses. **Not tested on the glasses yet:** whether focusing the field from a tap opens the dictation by itself, and whether the speaker reads the answer. **Tried on the glasses 2026-12-17:** the dictation and the spoken answer work, but it was the glasses' voice, so the answers are now read in Atlas's own voice (README 96) with the glasses' voice as the fallback. **Confirmed on the glasses 2026-12-17:** they play Atlas's voice (Quinn: "That worked great"), so audio clips from a web app do play through the glasses speaker.

## 10. HUD design (reviewed by Quinn on the glasses 2026-12-17: "looks good")

Quinn's picks: pages Core, Dashboard, Today, Questions, Home, Now playing, Health. Swipe left/right for pages. Review on the glasses.
Mock-up: atlas-dev-tests/glasses-webapp/site/design.html. It uses made-up data, is served by serve.js with ROOT_PAGE=design.html, and holo.js is copied next to it.

**Everywhere**
- **Top strip:** the page name in the centre, with seven marks under it (the current one long and glowing). Atlas's waiting questions count is top left. The clock is top right, hidden on the Dashboard because it has its own.
- **Moving (changed by Quinn 2026-12-17):** left/right first move the brackets sideways inside the page (Home tiles, music controls). Only from the outermost item on that side do they switch page, with a small bounce at the first and last page. Single-column pages (Dashboard, Today, Questions, Health) switch straight away. Arriving on a page, the brackets start on the side you came in from, at about the same height (single-column pages keep their place). Up/down move straight up or down to the nearest item (on Home, within the same column; Quinn, 2026-12-17). Now playing is one row, so up/down do nothing there. The skipped row Quinn saw on the Dashboard was the brackets aiming at a list still scrolling; they now aim at where the row ends up. Auto-repeated keys are ignored, so one swipe is one step. Tap opens the item or acts on it.
- **Open items:** a sheet on solid black. Left/right closes it. Up/down choose and tap acts.
- **New things** slide in from the top for 3.5 s on any page, with an icon, a label and one line.
- **Offline:** an "OFFLINE" mark top left, and the last data stays on screen.
- **Pairing screen:** the 6-digit code inside a countdown ring, with where to type it on the phone.
- **Boot:** the black pause, then the symbol animation, then Dashboard.
- **Look:** Atlas orange #FF781E (glow), #FFB45A, white text; Barlow; black is see-through; at least 22 px for anything you read.

**Pages** (in this order; Dashboard is where you start)
1. **Core:** Atlas's real core (holo.js) in the state's colours, with the state in big letters and what Atlas is doing under it. Tap: nothing in the real version yet (the mock cycles states). Open question: holo.js is heavy (2,400 particles), so measure fps on the glasses.
2. **Dashboard:** the current Core design, animated. The ring's ticks turn slowly and a glow sweeps round it. It shows the clock, date, weather, briefing and notifications (3 visible, scrolled, "n / total"). Tap on a notification: a question goes to Questions; an event goes to Today at that event; an email shows a short sheet; a task offers "Mark done".
3. **Today:** a timeline for today, then tomorrow. Past events are dimmed, with a glowing NOW line. Chips: STARTS IN, LEAVE BY (filled), ONLINE (outline). Tap: a sheet with a LEAVE IN countdown ring, drive time and traffic, when Atlas will remind you, and notes.
4. **Questions:** every open question and approval as cards. Email, calls and code are marked with a diamond and "needs a second tap". Tap opens it with its choices. On those, approving turns the button into "TAP AGAIN TO SEND", which pulses and resets after 4 s. The answer fills the button, then the card goes. When empty: "Nothing waiting".
5. **Home:** 2x3 tiles. A tile that's on glows from the bottom to its level. Tap toggles it. Locks and the garage need a second tap ("TAP AGAIN TO UNLOCK").
6. **Now playing:** the cover with a turning disc, the song, the artist, the speaker, a live equaliser, progress, and prev / play-pause / next / volume down / up (up/down picks a control, tap acts).
7. **Health:** the beat ring, which fills as the next heartbeat nears, with a live pulse line, HEALTHY and the next beat. Below it scroll: current task, autonomy, connections (Atlas Hub n of 5), Composio backup, model, uptime, last action.

**Needs from Atlas for G3** (all added in G3): Atlas's state and what it's doing (Core), events with times and places (Today, from leaveby/calendar rows), Home Assistant devices, Spotify now-playing and controls, and connection status. Home toggles and Spotify controls would be new glasses actions: own-data, one tap, except locks.
