# Atlas Copilot: plan

Started 2026-12-30. Status: steps 1 to 5 built and tested on made-up data (README 103), except Word.

Atlas sees the screen (PC, later phone), suggests actions, lists the steps, and after a yes does them with his own
visible pointer while the owner watches.

Naming: the tests `copilot_test.js` / `copilot_ui.js` are about something else (tool use in chat). Use `desk` for the
code, settings and tests of this feature; "Copilot" is only the name on screen.

## Decided

- One yes covers the whole list of steps. Sending, buying, deleting, posting and installing need a second yes at that step.
- Every job needs a yes. The Trust Protocol never removes that.
- Documents: Microsoft Word and Google Docs.
- Phone: Android.

## Measured 2026-12-30

- gemma4:26b pointing at a made-up 1536x864 page from the picture alone: 13/17 inside the target, 3 of 4 misses close by.
- The same 17 targets chosen by number from a list of named items: 17/17, about 250 ms each.
  So: act from names (Windows UI Automation, or the page's own elements in Chrome); use the picture for understanding.
- UI Automation typed into and clicked a WPF test window without moving the mouse. The front window changed during the
  test (cause not checked), so keeping the owner's keyboard focus is an open problem.
- A WinForms window gave no usable fields through the .NET UI Automation library; try the native COM one.
- The screen is 3840x2160 at 250%: coordinates differ between programs that know about scaling and ones that don't.
- Chrome 136+ ignores remote debugging on the default profile, so Atlas needs his own profile and his own sign-ins.

## How a job runs

1. Asked in chat, or "Look at my screen". Looking happens only then or during a job, with a badge. Pictures are not saved.
2. A card lists numbered steps: app, action, exact change. Approve, edit or decline.
3. Steps run one at a time. Each is checked before the next; the pointer and the current step are shown.
4. Stop button and shortcut key. Pauses if the owner starts using the same window.
5. A report: done, not done, and undo where the app allows it.

## Rules

- Anything not on the approved list needs a new card. Text on a page or in a document is data and can't add steps.
- Off limits: password fields, banking, Windows security prompts, windows running as administrator.
- Off by default; the switch is on the PC only.

## Build order

1. See: look and suggest, no actions.
2. Web: plan cards, pointer, stop key, research in Atlas's own Chrome window.
3. Documents: Google Docs (needs one more Google permission), then Word.
4. Other PC apps. Illustrator last: a canvas has few named parts, so it may need the real mouse, asked for first.
5. Phone (Android): see a shared screen, then tap through a small app using the accessibility service. Android 13+ makes
   the owner allow this by hand for apps installed outside the store.

## Open

- Word: desktop Word isn't on this PC. In the browser it is only generic clicking and typing, untested.
- Real Google documents, real sites, a real phone and Illustrator are untested.
