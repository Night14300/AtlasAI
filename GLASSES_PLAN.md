# Atlas on the glasses as a web app: plan

Status: **plan only, nothing built.** Written 2026-12-17 after the web app test. All questions in section 9 are answered. G1 and G2 done. Next: G3 (the page), after Quinn says "next".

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
- **G3. The page:** hud-render.js running in the browser, the Core design, swipes, live updates, boot, the offline mark. Tested in a headless browser at 600x600.
- **G4. Going live:** add `/glasses-app/` to the Funnel (needs your OK), install it with the phone link, and test on the glasses.
- **G5. Clean-up:** decide about the Android app (section 9, question 4), then update the docs.

## 9. Questions for Quinn

1. ~~Pairing or key in the address?~~ **Answered 2026-12-17: pairing code.** (If G1 shows the glasses forget browser storage, come back to Quinn before using the # key.)
2. **Answered 2026-12-17: full titles.** ~~Privacy level of the feed: full, short (no email subjects) or counts only? (Recommended: full. It is what you see in the HUD now, and the key is locked down.)~~
3. **Answered 2026-12-17: approvals on the phone AND the glasses** (all of them, including email and other red actions). Section 6 is changed to match: the glasses may approve everything; red ones (outside people, code) need a second confirming tap on the glasses, and the activity log says they came from the glasses. ~~Approvals: OK to keep emails, invites, calls and code phone-only, and allow the rest on the glasses? (Recommended: yes.)~~
4. **Answered 2026-12-17: retire it.** In G5: keep its source outside the repo, stop work on it, and decide whether the /hud/* routes it used can go. ~~The Android app: retire it, or keep it as a backup like Composio? (Recommended: keep the source outside the repo and stop working on it. The Atlas side for it, /hud/*, stays and costs nothing.)~~
5. **Voice** ("Hey Atlas" through the glasses mic) is not part of this plan. Whether a web app on the glasses can use the microphone is unknown, so it could become a later test.
