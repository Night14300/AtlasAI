// Atlas Hub through the real server (README 87): the Connections routes are PC-only, never hand a secret back, refuse
// other web pages, finish a Google sign-in on the 127.0.0.1 redirect, and a switched service reaches Atlas's connection list.
// Run with: bash sandbox.sh hub_srv_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3168, DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400))); };
function req(method, p, body, headers) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* html */ } res({ status: x.statusCode, text: t, json: j }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
require("./mock_base.js")({ port: 11568, once: () => JSON.stringify({ nothing_worth_doing: true, actions: [] }), stream: (b, c) => c.say("Hello.") });
const FAKE = require("./fake_hub.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hubsrv-"));
const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");

function chromium0() { try { return require("playwright").chromium; } catch (e) { return null; } }
(async () => {
  const fake = await FAKE.start(0);
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(tmp, "state.json"), JSON.stringify({ connected: ["gmail"] }));
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11568", port: PORT, voicePort: 5168, webSearch: false, weather: false })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false, startupDelayMinutes: 600 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 } }));
  const srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, {
    ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"),
    ATLAS_FAKE_LOG: path.join(tmp, "composio.log"), ATLAS_FAKE_STATE: path.join(tmp, "state.json"),
    ATLAS_HUB_FAKE: "http://127.0.0.1:" + fake.address().port, ATLAS_HUB_SECRETS_DIR: path.join(tmp, "secrets") }) });
  let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { up = (await req("GET", "/api/state")).status === 200; } catch (e) { /* not up */ } }
  ok("the server starts with the Hub", up, out.slice(-600));
  try {
    let r = await req("GET", "/api/hub");
    ok("the control center on the PC gets the Hub view", r.status === 200 && r.json.services.length === 5 && r.json.services.every((s) => s.mode === "composio"), r.text);
    r = await req("GET", "/api/hub", null, { Host: "atlas-pc.example.ts.net", "X-Forwarded-For": "100.101.102.103" });
    ok("a phone or anything else over the network can't open it", r.status !== 200 && !/services/.test(r.text), r.status + " " + r.text);
    r = await req("POST", "/api/hub/secret", { name: "todoist_token", value: FAKE.TODOIST_TOKEN }, { Origin: "https://evil.example" });
    ok("another web page in the PC's browser can't paste a token in", r.status === 403);
    r = await req("POST", "/api/hub/secret", { name: "todoist_token", value: FAKE.TODOIST_TOKEN });
    ok("pasting the Todoist token works and nothing secret comes back", r.status === 200 && r.text.indexOf(FAKE.TODOIST_TOKEN) < 0 && r.json.services.find((s) => s.toolkit === "todoist").state === "active", r.text);
    r = await req("POST", "/api/hub/secret", { name: "composio_key", value: "x" });
    ok("only the Hub's own secret names can be set", r.status === 400);
    r = await req("POST", "/api/hub/mode", { toolkit: "todoist", mode: "hub" });
    ok("Todoist switches to the Hub", r.status === 200 && r.json.services.find((s) => s.toolkit === "todoist").mode === "hub");
    let st = null; for (let i = 0; i < 20; i++) { await sleep(300); st = (await req("GET", "/api/composio/status?refresh=1")).json; if (st && st.connected.some((c) => c.slug === "todoist")) break; }
    ok("Atlas's connection list now has Todoist (from the Hub) next to Gmail (from Composio)", st && st.connected.some((c) => c.slug === "todoist") && st.connected.some((c) => c.slug === "gmail"), st);
    r = await req("GET", "/api/hub/oauth/google?code=x&state=made-up");
    ok("a Google redirect Atlas didn't start shows a plain page and signs nothing in", r.status === 200 && /Not signed in/.test(r.text) && !/<script/i.test(r.text));
    await req("POST", "/api/hub/secret", { name: "google_client_id", value: "123456789-fakeclient.apps.googleusercontent.com" });
    await req("POST", "/api/hub/secret", { name: "google_client_secret", value: "GOCSPX-fake-secret-123" });
    await req("POST", "/api/hub/mode", { toolkit: "gmail", mode: "hub" });
    r = await req("POST", "/api/hub/connect", { toolkit: "gmail" });
    const u = r.json && r.json.url ? new URL(r.json.url) : null;
    ok("Sign in with Google gives Google's sign-in link, coming back to this PC on " + PORT, !!u && u.hostname === "accounts.google.com" && u.searchParams.get("redirect_uri") === "http://127.0.0.1:" + PORT + "/api/hub/oauth/google", r.text);
    r = await req("GET", "/api/hub/oauth/google?code=code-gmail&state=" + encodeURIComponent(u.searchParams.get("state")), null, { Host: "127.0.0.1:" + PORT });
    ok("Google's redirect back finishes the sign-in", r.status === 200 && /Gmail is connected/.test(r.text), r.text);
    r = await req("GET", "/api/hub");
    ok("Gmail shows signed in, and the view has no token in it", r.json.services.find((s) => s.toolkit === "gmail").state === "active" && !/rt-gmail|at-gmail|GOCSPX/.test(r.text));
    const files = fs.readdirSync(DATA).map((f) => path.join(DATA, f)).filter((f) => fs.statSync(f).isFile());
    ok("no secret is written anywhere in Atlas's data folder", files.every((f) => !/rt-gmail|GOCSPX|0123456789abcdef0123/.test(fs.readFileSync(f, "latin1"))), files.map((f) => path.basename(f)));
    ok("no secret appears in the server's output", !/rt-gmail|at-gmail|GOCSPX|0123456789abcdef0123/.test(out));
    r = await req("POST", "/api/hub/disconnect", { toolkit: "gmail" });
    ok("signing Gmail out works", r.status === 200 && r.json.services.find((s) => s.toolkit === "gmail").state === "not connected");

    // ---- the token box in the phone app's Settings (README 88): a paired phone over Tailscale
    const TS = { Host: "atlas-pc.example.ts.net:" + PORT };
    const raw = (method, p, body, headers) => new Promise((res, rej) => {
      const r2 = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, headers: x.headers, text: t, json: j }); }); });
      r2.on("error", rej); if (body) r2.write(JSON.stringify(body)); r2.end();
    });
    r = await raw("GET", "/api/hub/phone", null, TS);
    ok("[phone] an unpaired device gets nothing", r.status === 401 && !/todoist/i.test(r.text), r.status + " " + r.text);
    const nc = (await raw("POST", "/api/pair/new", {})).json || {};
    r = await raw("POST", "/api/pair", { code: nc.code, name: "Test phone" }, TS);
    const cookie = String((r.headers["set-cookie"] || [])[0] || "").split(";")[0];
    ok("[phone] a test phone pairs", r.status === 200 && /^atlas_session=/.test(cookie), r.status + " " + r.text);
    const PH = Object.assign({ Cookie: cookie }, TS);
    r = await raw("GET", "/api/hub/phone", null, PH);
    ok("[phone] the paired phone sees only Todoist and GitHub, with no Google setup and no secrets", r.status === 200 && r.json.services.map((x) => x.toolkit).join() === "todoist,github" && !/googleClient|secretsDir|pq|client/i.test(r.text), r.text);
    r = await raw("GET", "/api/hub", null, PH);
    ok("[phone] the full Hub page stays PC-only, even for the paired phone", r.status === 403, r.status);
    r = await raw("POST", "/api/hub/phone/secret", { toolkit: "github", value: FAKE.GITHUB_TOKEN }, Object.assign({ Origin: "https://evil.example" }, PH));
    ok("[phone] another web page can't paste a token through the phone's session", r.status === 403);
    r = await raw("POST", "/api/hub/phone/secret", { toolkit: "gmail", value: "x".repeat(40) }, PH);
    ok("[phone] Google services can't be set from the phone", r.status === 400 && /Google needs the PC/.test(r.text));
    r = await raw("POST", "/api/hub/phone/secret", { toolkit: "github", value: "not a token" }, PH);
    ok("[phone] something that isn't a token is refused", r.status === 400 && /doesn't look like/.test(r.text));
    r = await raw("POST", "/api/hub/phone/mode", { toolkit: "github", mode: "hub" }, PH);
    ok("[phone] a service can be switched (switching before a token is allowed by the API; the app greys the button)", r.status === 200);
    await raw("POST", "/api/hub/phone/mode", { toolkit: "github", mode: "composio" }, PH);
    r = await raw("POST", "/api/hub/phone/secret", { toolkit: "github", value: FAKE.GITHUB_TOKEN }, PH);
    ok("[phone] pasting the GitHub token from the phone works, and the token isn't sent back", r.status === 200 && r.text.indexOf(FAKE.GITHUB_TOKEN) < 0 && r.json.services.find((x) => x.toolkit === "github").state === "active", r.text);
    r = await raw("POST", "/api/hub/phone/mode", { toolkit: "github", mode: "hub" }, PH);
    ok("[phone] GitHub switches to the Hub from the phone", r.status === 200 && r.json.services.find((x) => x.toolkit === "github").mode === "hub");
    r = await req("GET", "/api/hub");
    ok("[phone] the PC's Connections page shows the change", r.json.services.find((x) => x.toolkit === "github").mode === "hub" && r.json.services.find((x) => x.toolkit === "github").state === "active");
    const act = fs.existsSync(path.join(DATA, "activity.jsonl")) ? fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8") : "";
    ok("[phone] the activity log says a token was saved from the phone, without the token", /GitHub token was saved from Test phone/.test(act) && act.indexOf(FAKE.GITHUB_TOKEN) < 0, act.slice(-400));
    ok("[phone] the GitHub token isn't in Atlas's data or the server output", fs.readdirSync(DATA).map((f) => path.join(DATA, f)).filter((f) => fs.statSync(f).isFile()).every((f) => fs.readFileSync(f, "latin1").indexOf(FAKE.GITHUB_TOKEN) < 0) && out.indexOf(FAKE.GITHUB_TOKEN) < 0);
    if (chromium0()) {
      const b0 = await chromium0().launch(); const c0 = await b0.newContext({ viewport: { width: 390, height: 844 } });
      await c0.addCookies([{ name: "atlas_session", value: cookie.split("=")[1], domain: "localhost", path: "/" }]);
      const pg = await c0.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(e.message));
      await pg.goto("http://localhost:" + PORT + "/m/"); await sleep(1500);
      await pg.click("#gear").catch(() => {}); await pg.waitForSelector("#hubPhone .hubPhoneRow", { timeout: 8000 }).catch(() => {});
      const rows = await pg.$$eval("#hubPhone .hubPhoneRow", (els) => els.map((e) => ({ t: e.innerText, pw: !!e.querySelector("input[type=password]") })));
      ok("[phone ui] Settings shows Todoist and GitHub with password boxes", rows.length === 2 && rows.every((x) => x.pw) && /Todoist/.test(rows[0].t) && /GitHub/.test(rows[1].t) && /Atlas Hub/.test(rows[1].t), rows);
      const box = await pg.$("#hubPhone"); if (box) { await box.scrollIntoViewIfNeeded(); await box.screenshot({ path: path.join(os.tmpdir(), "atlas-hub-phone.png") }); }
      const wide = await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
      ok("[phone ui] nothing sticks out sideways on a phone screen", wide);
      ok("[phone ui] no page errors", errs.length === 0, errs);
      await b0.close();
    }

    // ---- the Connections tab in a real browser
    let chromium = null; try { chromium = require("playwright").chromium; } catch (e) { console.log("SKIP [ui] Playwright isn't installed in the sandbox"); }
    if (chromium) {
      const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage(), errs = [];
      p.on("pageerror", (e) => errs.push(e.message));
      await p.goto("http://localhost:" + PORT + "/"); await p.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 20000 }).catch(() => {});
      await p.click("#connBtn"); await p.waitForSelector("#connPanel:not([hidden])");
      await p.waitForFunction(() => document.querySelectorAll("#hubBox .connRow").length === 5, null, { timeout: 10000 }).catch(() => {});
      const rows = await p.$$eval("#hubBox .connRow", (rs) => rs.map((x) => x.querySelector("strong").textContent + "=" + x.querySelector(".connPill").textContent + "/" + Array.from(x.querySelectorAll("button")).map((bb) => bb.textContent).join("+")));
      ok("[ui] the Atlas Hub section lists the five services with their sign-in state and switch", rows.length === 5 && rows.some((x) => /^Todoist=Signed in\/.*Use Composio/.test(x)) && rows.some((x) => /^Gmail=Not signed in\/Sign in with Google\+Use Composio/.test(x)), rows.join(" | "));
      ok("[ui] a token box is offered for Google Maps as a password field; none for GitHub, already connected from the phone", await p.$eval("#hubBox", (h) => !Array.from(h.querySelectorAll("input")).some((i) => i.placeholder.indexOf("GitHub") >= 0) && ["Maps"].every((n) => Array.from(h.querySelectorAll("input")).some((i) => i.type === "password" && i.placeholder.indexOf(n) >= 0))));
      const rowCal = (await p.$$("#hubBox .connRow"))[2];
      await (await rowCal.$("button:has-text('Use Atlas Hub')")).click();
      await p.waitForFunction(() => /Use Composio/.test(document.querySelectorAll("#hubBox .connRow")[2].textContent), null, { timeout: 8000 }).catch(() => {});
      ok("[ui] the switch button moves Calendar to the Hub", (await req("GET", "/api/hub")).json.services.find((s) => s.toolkit === "googlecalendar").mode === "hub");
      ok("[ui] the page shows nothing secret", !/0123456789abcdef0123|GOCSPX|rt-gmail/.test(await p.content()));
      await p.$eval("#connPanel", (e) => { e.style.maxHeight = "none"; e.style.overflow = "visible"; let x = e.parentElement; while (x) { x.style.maxHeight = "none"; x.style.overflow = "visible"; x = x.parentElement; } });
      await (await p.$("#hubBox")).screenshot({ path: path.join(os.tmpdir(), "atlas-hub-connections.png") });
      ok("[ui] no page errors", !errs.length, errs.join("; "));
      await b.close();
    }
  } finally {
    srv.kill(); await new Promise((x) => srv.once("exit", x)); fake.close();
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
  }
  console.log(bad ? bad + " FAILED" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("CRASH " + (e && e.stack)); process.exit(1); });
