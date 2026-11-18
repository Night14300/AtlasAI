// Rebuilt check: the top bar shows the Chat, Calls and Builds models and follows a model switch.
// The original hdr.js was lost, so this is a best guess at its purpose from hdr_run.sh and hud_ui.js.
const { chromium } = require("playwright");
const http = require("http");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (p, b) => new Promise((res) => { const r = http.request({ host: "127.0.0.1", port: 3120, path: p, method: "POST", headers: { "Content-Type": "application/json" } }, (x) => { x.resume(); x.on("end", res); }); r.end(JSON.stringify(b || {})); });
const ok = (n, c, x) => console.log((c ? "PASS " : "FAIL ") + n + (x ? " | " + x : ""));

(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("http://127.0.0.1:3120/"); await sleep(1500);
  const role = (id) => p.textContent("#" + id);
  ok("chat role shows the chat model", /llama3\.1:8b/.test(await role("roleChat")), await role("roleChat"));
  ok("calls role shows the call model", /llama3\.1:8b/.test(await role("roleCalls")), await role("roleCalls"));
  ok("builds role is filled in", (await role("roleBuilds")).trim().length > 0, await role("roleBuilds"));
  await post("/api/models/pull", { model: "gemma4:26b" }); await sleep(3000);
  await post("/api/model", { model: "gemma4:26b" }); await sleep(1000);
  ok("chat role follows a model switch", /gemma4:26b/.test(await role("roleChat")), await role("roleChat"));
  ok("calls role stays on the fast model", /llama3\.1:8b/.test(await role("roleCalls")), await role("roleCalls"));
  ok("no page errors", !errs.length, errs.join("; "));
  await b.close(); process.exit(0);
})().catch((e) => { console.log("ERROR", e.message); process.exit(1); });
