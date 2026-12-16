# Adding a connector to Atlas Hub

A connector is one file in `hub/connectors/`. The gateway (`composio/gateway.js`) does everything else: tiers,
approvals, limits, the call log, find_tools and run_tool. A connector never decides whether something may run. It only
declares how risky each action is and does the work.

## 1. Write `hub/connectors/<toolkit>.js`

```js
"use strict";
const { api, props, int, str, HubError } = require("../kit");
const BASE = "https://api.example.com/v1";

module.exports = {
  toolkit: "example",            // lower case; tool slugs start with its upper-case form: EXAMPLE_...
  name: "Example",
  description: "One sentence on what Atlas can do with it.",
  auth: "token",                 // "token" (pasted), "key" (pasted API key) or "google" (OAuth, see hub/google.js)
  secret: "example_token",       // token/key only: the secret's name in the DPAPI store
  authHeaders: (t) => ({ Authorization: "Bearer " + t }), // token/key only; never put a secret in the URL
  actions: {
    EXAMPLE_LIST_ITEMS: {
      name: "List items", tier: "green", description: "What it does, for the model.",
      inputs: props({ query: ["string", "Search words."], limit: ["integer", "Most items (default 20)."] }), required: [],
      run: async (a, ctx) => ({ items: (await api(ctx, "GET", BASE + "/items?q=" + encodeURIComponent(str(a.query)))).items })
    },
    EXAMPLE_SEND_MESSAGE: {
      name: "Send message", tier: "red", description: "Sends a message to someone. Needs your approval.",
      inputs: props({ to: ["string", "Who."], text: ["string", "The message."] }), required: ["to", "text"],
      validate: (a) => { if (str(a.text).length > 4000) throw new HubError("Too long to show on the approval card.", "bad_args"); },
      run: (a, ctx) => api(ctx, "POST", BASE + "/messages", { json: { to: str(a.to), text: str(a.text) } })
    }
  }
};
```

Rules:
- **Tiers.** `green` only reads. `yellow` changes the person's own data in a way that can be undone. `red` is anything
  that sends, deletes, pays, posts, invites, shares, or reaches another person. When unsure, choose red.
  - The gateway's word rules can raise a tier, never lower it. tier-overrides.json can't lower a connector's tier either.
  - Name actions with the usual words (LIST/GET/FETCH, CREATE/UPDATE, SEND/DELETE), so the word rules agree with you.
- **validate(args)** runs before an approval is made. Use it for every red action, so the person is never asked to
  approve a call that would fail or that isn't what the card shows.
- **Ids in URLs.** Check them with a strict pattern (see `taskId` in todoist.js) and `encodeURIComponent` them.
  Otherwise an id like `../settings` could reach another endpoint.
- **Header values** (email subjects, names) must never contain CR or LF. Use `kit.headerText` and `kit.addresses`.
- **Other people's text** (messages, documents): run HTML through `kit.htmlToText` (it drops hidden parts) and plain
  text through `kit.clean`.
- **Errors.** Throw `HubError(message, code, retryable)` with the gateway's codes: `bad_args`, `item_not_found`,
  `forbidden`, `rate_limited`, `network`, `auth_expired`, `no_connection`. `kit.api` already maps HTTP answers.
- **Keeping old consumers working.** If the service used to be on Composio, keep Composio's slugs, input names and
  result shape, so feeds, the board and settings keep working.
- Use only `ctx.net` (hub/net.js) for HTTP. It records the TLS key exchange and honours `hub.requirePQ`.

## 2. Register it

Nothing to register: every file in `hub/connectors/` is loaded. If it uses a pasted secret, add the secret's name and a
format pattern to `SETTABLE` in hub/index.js, and a label to `PASTE` in public/hub-ui.js.

## 3. Test it

- Add the service's fake endpoints to `atlas-dev-tests/fake_hub.js`, with made-up data only.
- Add a phase block to `atlas-dev-tests/hub_test.js` covering:
  - each action;
  - that red actions wait for approval;
  - that bad ids are refused;
  - that no secret appears in any file (`leaks()`).
- Run `bash ../atlas-dev-tests/sandbox.sh hub_run.sh`.

## 4. Document it

Add it to README section 87 and to HUB_PLAN.md.
