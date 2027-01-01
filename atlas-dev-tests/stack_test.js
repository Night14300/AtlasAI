// The Stack tab (README 114): what the map says (stack.js), what the server really answers, and the page on the PC and the phone.
// Run: bash sandbox.sh stack_run.sh   (screenshots: stack_*.png next to this file in the sandbox)
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const { chromium, devices } = require("playwright");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3147, BASE = "http://127.0.0.1:" + PORT;
const build = require(path.join(APP, "stack.js"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 1500))); };
function req(method, p, body) {
  return new Promise((res) => { const r = http.request(BASE + p, { method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { try { res({ code: x.statusCode, j: JSON.parse(t), t }); } catch (e) { res({ code: x.statusCode, j: null, t }); } }); }); r.on("error", () => res({ code: 0, j: null, t: "" })); r.end(body ? JSON.stringify(body) : undefined); });
}
// a made-up, well-connected Atlas; change() makes one thing different
function world(change) {
  const now = Date.now(), svc = (slug, name, via, state) => ({ slug, name, via, state });
  const w = { now, power: true, internet: true, thinking: false, resting: false, session: false, autonomy: true, approvals: 0, phones: 1, glasses: false, tailscale: true, call: { configured: false, active: false },
    brain: { on: true, count: 42 }, grow: true, journal: { on: true, busy: false }, heartbeat: { on: true, running: false }, queue: { queued: 0, running: false },
    models: { online: true, loaded: ["big:26b"], chat: "big:26b", calls: "small:8b", builds: "big:26b" }, voice: { enabled: true, installed: true, running: true, ready: true, provider: "elevenlabs", hearing: { ready: true, device: "cuda" }, error: null },
    calls: [], composio: { configured: true, error: false },
    services: [svc("todoist", "Todoist", "hub", "connected"), svc("gmail", "Gmail", "hub", "connected"), svc("googlecalendar", "Google Calendar", "hub", "connected"), svc("google_maps", "Google Maps", "hub", "connected"), svc("googledocs", "Google Docs", "hub", "connected"), svc("github", "GitHub", "composio", "connected"), svc("spotify", "Spotify", "hub", "off")],
    desk: { on: true, why: false, busy: false, watching: false, chrome: true, browserOpen: false, phone: { paired: false, online: false } },
    web: { on: true, search: "Tavily", weather: "Open-Meteo" }, code: true, docker: { engine: false, image: false, building: false }, home: { speaker: false, speaking: false, assistant: false }, link: { set: true, on: true, otherOn: true, otherUp: true, otherBusy: false } };
  if (change) change(w); return w;
}
const flat = (v) => { const o = {}; v.you.concat(v.ways, [v.core], v.inside).forEach((n) => { o[n.id] = n; }); v.branches.forEach((b) => { o[b.id] = b; b.leaves.forEach((n) => { o[n.id] = Object.assign({ parent: b.id }, n); }); }); return o; };

function unit() {
  let n = flat(build(world()));
  ok("every part has a name, a state, a short note and an explanation", Object.values(n).every((x) => x.name && /^(ok|busy|off|bad|wait)$/.test(x.state) && x.note && x.about.length > 20), JSON.stringify(Object.values(n).filter((x) => !x.note || !x.about)));
  ok("a service hangs on the connector it really uses", n["s-gmail"].parent === "hub" && n["s-github"].parent === "composio");
  ok("switched to Composio, it moves there", flat(build(world((w) => { w.services[1].via = "composio"; })))["s-gmail"].parent === "composio");
  ok("a service that isn't connected is off, not broken", n["s-spotify"].state === "off");
  n = flat(build(world((w) => { w.services[1].state = "expired"; })));
  ok("a sign-in that ran out shows as a problem, also on its connector", n["s-gmail"].state === "bad" && n.hub.state === "bad" && n.hub.note === "1 needs a new sign-in" && n["s-todoist"].state === "ok");
  n = flat(build(world((w) => { w.calls = [{ ts: w.now - 3000, slug: "GMAIL_FETCH_EMAILS" }, { ts: w.now - 60000, slug: "TODOIST_GET_TASKS" }]; })));
  ok("only a service called just now shows as in use", n["s-gmail"].state === "busy" && n["s-todoist"].state === "ok");
  n = flat(build(world((w) => { w.internet = false; })));
  ok("without internet the cloud parts are down and the models aren't", n["s-gmail"].state === "bad" && n["w-search"].state === "bad" && n["v-eleven"].state === "bad" && n["m-chat"].state === "ok" && n["s-spotify"].state === "off");
  n = flat(build(world((w) => { w.models.online = false; })));
  ok("without Ollama the models are down", n.ollama.state === "bad" && n["m-chat"].state === "bad");
  n = flat(build(world((w) => { w.thinking = true; })));
  ok("while he answers, the server and the chat model work, the call model doesn't", n.server.state === "busy" && n["m-chat"].state === "busy" && n["m-calls"].state === "ok");
  n = flat(build(world((w) => { w.power = false; w.autonomy = false; })));
  ok("switched off: the server and the heartbeat say so", n.server.state === "off" && n.heartbeat.state === "off");
  n = flat(build(world((w) => { w.tailscale = null; w.docker = null; w.voice = null; w.call = null; })));
  ok("what hasn't been checked yet says Checking", [n.tailscale, n["k-docker"], n.voice, n.calls].every((x) => x.state === "wait" && x.note === "Checking"));
  n = flat(build(world((w) => { w.voice = { enabled: true, installed: true, running: true, ready: true, provider: "kokoro", hearing: { ready: false } }; })));
  ok("with the local voice there is no cloud voice on the map", !n["v-eleven"] && n["v-kokoro"].state === "ok" && n["v-hear"].state === "off");
}

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8");
let srv = null, mock = null, out = "";
(async () => {
  let b = null;
  try {
    unit();
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.writeFileSync("fake_composio.log", ""); fs.writeFileSync("fake_state.json", "{}"); fs.writeFileSync("mock15.log", "");
    const SECRETS = { tavilyKey: "tvly-madeup-1234567890", elevenLabsKey: "sk-madeup-0987654321", elevenLabsVoiceId: "voicemadeup77", twilioToken: "twmadeup5544332211", homeAssistantToken: "hamadeup99887766" };
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), SECRETS, { elevenLabsBase: "http://127.0.0.1:9", ollamaUrl: "http://127.0.0.1:11499", port: PORT, voicePort: 5147, webSearch: false, notesDir: "notes_ui_vault", reservationName: "Quinn" })));
    mock = spawn(process.execPath, ["mock15.js"], { cwd: __dirname, stdio: "ignore" });
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test-madeup-key", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "fake_composio.log"), ATLAS_FAKE_STATE: path.join(__dirname, "fake_state.json") }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); const s = await req("GET", "/api/state"); up = !!(s.j && s.j.online && s.j.model); }
    ok("server is up", up, out.slice(-300));
    for (let i = 0; i < 40; i++) { const s = await req("GET", "/api/composio/status"); if (s.j && s.j.refreshedAt) break; await sleep(400); }

    const t0 = Date.now(), first = await req("GET", "/api/stack"), took = Date.now() - t0;
    ok("the server answers quickly, also the first time", first.code === 200 && took < 3000, first.code + " " + took + " ms " + first.t.slice(0, 300));
    await sleep(5000);
    const a = await req("GET", "/api/stack"), n = flat(a.j), st = (await req("GET", "/api/state")).j, cs = (await req("GET", "/api/composio/status")).j;
    ok("the real models are on it", n["m-chat"].note === st.model && n.ollama.state === "ok", JSON.stringify([n["m-chat"], n.ollama]));
    ok("the connected services are on it", n["s-gmail"] && n["s-gmail"].state === "ok" && n["s-gmail"].parent === "composio", JSON.stringify([Object.keys(n), cs && cs.connected]));
    ok("no phone paired, Copilot off, web off: shown as off", n.phone.state === "off" && n.copilot.state === "off" && n.web.state === "off", JSON.stringify([n.phone, n.copilot, n.web]));
    const texts = first.t + a.t;
    ok("no key, token or address is in the answer", Object.values(SECRETS).concat(["test-madeup-key", "127.0.0.1", ".ts.net"]).every((x) => texts.indexOf(x) < 0));
    await req("POST", "/api/heartbeat", { action: "stop" });
    await sleep(300); ok("stopping his own work switches the heartbeat off on the map", flat((await req("GET", "/api/stack")).j).heartbeat.state === "off");

    b = await chromium.launch();
    let now = () => build(world()); // the page gets a well-connected Atlas from here on
    const open = async (o, url) => { const c = await b.newContext(o), p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message)); await p.goto(BASE + url); await p.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 20000 }); return p; };
    // lines end on their boxes, boxes don't overlap, nothing sticks out or is cut off
    const layout = () => { const q = (s) => [].slice.call(document.querySelectorAll("#avpane-stack " + s)), m = document.querySelector(".stk").getBoundingClientRect(), B = {}, probs = [];
      q(".stk-n").forEach((e) => { B[e.dataset.id] = e.getBoundingClientRect(); [].slice.call(e.querySelectorAll("b, small")).concat(e).forEach((x) => { if (x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline") probs.push("cut " + e.dataset.id); }); });
      const ids = Object.keys(B); ids.forEach((x, i) => { if (B[x].right > m.right + 1 || B[x].left < m.left - 1) probs.push("out " + x); ids.slice(i + 1).forEach((y) => { const p = B[x], r = B[y]; if (p.left < r.right - 1 && r.left < p.right - 1 && p.top < r.bottom - 1 && r.top < p.bottom - 1) probs.push("overlap " + x + "/" + y); }); });
      q(".stk-lines g").forEach((g) => { const p = g.querySelector("path"), id = g.dataset.id, r = B[id], s = p.getPointAtLength(0), e = p.getPointAtLength(p.getTotalLength()); if (![s, e].some((k) => k.x + m.left >= r.left - 2 && k.x + m.left <= r.right + 2 && k.y + m.top >= r.top - 2 && k.y + m.top <= r.bottom + 2)) probs.push("loose " + id); });
      const pane = document.getElementById("avpane-stack"); if (pane.scrollWidth > pane.clientWidth + 1) probs.push("sideways"); return { probs, n: ids.length, lines: q(".stk-lines g").length }; };

    for (const [name, o, url] of [["pc", { viewport: { width: 1440, height: 900 } }, "/"], ["small", { viewport: { width: 1000, height: 700 } }, "/"], ["phone", { ...devices["Pixel 7"] }, "/m/"], ["narrow", { ...devices["Pixel 7"], viewport: { width: 340, height: 700 } }, "/m/"]]) {
      const p = await open(o, url); await p.route("**/api/stack", (r) => r.fulfill({ json: now() }));
      await p.click("#avtab-stack"); await p.waitForSelector("#avpane-stack .stk-n"); await p.waitForTimeout(400);
      const l = await p.evaluate(layout);
      ok(name + ": every box fits, no overlaps, every line ends on its box", !l.probs.length && l.n > 30 && l.lines === l.n - 7, JSON.stringify(l)); // the server and the six parts inside it have no line
      await p.screenshot({ path: "stack_" + name + ".png" });
      await p.evaluate(() => { document.getElementById("avpane-stack").scrollTop = 1e6; }); await p.waitForTimeout(150); await p.screenshot({ path: "stack_" + name + "_low.png" });
      if (name === "pc") {
        await p.click('.stk-n[data-id="s-gmail"]');
        ok("a click explains the part and lights its way to Atlas", /mail/.test(await p.textContent(".stk-card p")) && (await p.$$eval(".stk-lines g.on", (x) => x.map((e) => e.dataset.id).sort().join())) === "hub,s-gmail" && (await p.$$eval(".stk-link", (x) => x.map((e) => e.textContent).join())) === "Atlas Hub");
        await p.screenshot({ path: "stack_pc_picked.png" });
        await p.click(".stk-link"); ok("the connected parts can be followed", /Atlas Hub/.test(await p.textContent(".stk-ch b")) && (await p.$$(".stk-link")).length === 7, await p.textContent(".stk-card"));
        await p.keyboard.press("Escape"); ok("Escape closes it", await p.$eval(".stk-card", (e) => e.hidden) && !(await p.$(".stk.picked")));
        now = () => build(world((w) => { w.thinking = true; w.services[1].state = "expired"; }));
        await p.evaluate(() => { document.querySelector('.stk-n[data-id="s-todoist"]').focus(); });
        await req("POST", "/api/send", { text: "Hello" });
        const lit = await p.waitForFunction(() => document.querySelector('.stk-lines g[data-id="m-chat"]').dataset.live && document.querySelector('.stk-n[data-id="s-gmail"]').dataset.s === "bad", null, { timeout: 5000 }).then(() => true, () => false);
        ok("it changes by itself when he starts working, without losing your place", lit && (await p.evaluate(() => document.activeElement.dataset.id)) === "s-todoist");
        await p.screenshot({ path: "stack_pc_live.png" }); now = () => build(world());
        let asked = 0; p.on("request", (r) => { if (/api\/stack/.test(r.url())) asked++; });
        await p.click("#avtab-core"); await p.waitForTimeout(700); asked = 0; await p.waitForTimeout(11000); ok("with another tab open it stops asking", asked === 0, asked);
        await p.unroute("**/api/stack"); await p.route("**/api/stack", (r) => r.fulfill({ status: 500, json: { error: "made-up trouble" } }));
        await p.click("#avtab-stack"); await p.waitForTimeout(500); ok("when the server can't answer, it says so and keeps the last map", /made-up trouble/.test(await p.textContent("#avpane-stack .av-err")) && (await p.$$(".stk-n")).length > 30);
      }
      if (name === "phone") { await p.tap('.stk-n[data-id="copilot"]'); await p.waitForTimeout(200); await p.screenshot({ path: "stack_phone_picked.png" }); ok("phone: a tap explains the part, chat hidden", /screen/.test(await p.textContent(".stk-card p")) && await p.evaluate(() => getComputedStyle(document.getElementById("composer")).display === "none")); }
      ok(name + ": no page errors", !p.errs.length, p.errs.join(" | ")); await p.context().close();
    }
  } catch (e) { ok("crashed", false, e.stack); }
  finally {
    if (b) await b.close();
    if (srv) srv.kill(); if (mock) mock.kill();
    fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(path.join(APP, "notes_ui_vault"), { recursive: true, force: true });
    console.log(bad ? "\n" + bad + " FAILED" : "\nALL PASSED"); process.exit(bad ? 1 : 0);
  }
})();
