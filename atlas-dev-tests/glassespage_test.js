// The glasses web app page (README 93, GLASSES_PLAN.md G3): Atlas's state for the Core page, today's events, Home tiles,
// Now playing, connections, and the page itself in a 600x600 browser: pairing on screen, live data, swipes, the second
// tap, Home taps reaching Home Assistant and music taps reaching Spotify (both pretend). Made-up data only.
// Part 1 runs glassesapp.js alone with fakes; part 2 runs the real server and drives the real page with Playwright.
// Run with: bash sandbox.sh glassespage_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3171, HA = 18125, DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, phase = "";
const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + phase + "] " + n + (c || x === undefined ? "" : " | " + String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500))); };

function call(app, method, p, body, headers) {
  return new Promise((resolve) => {
    const { Readable } = require("stream");
    const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]);
    req.method = method; req.url = p; req.headers = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const res = { code: 0, head: {}, text: "", writeHead(c, h) { this.code = c; this.head = h || {}; }, write(t) { this.text += t; }, end(t) { if (t) this.text += t; let j = null; try { j = JSON.parse(this.text); } catch (e) { /* not json */ } resolve({ status: this.code, head: this.head, text: this.text, json: j }); } };
    app.route(req, res, p.split("?")[0]);
  });
}
// a pretend Home Assistant: a lamp, a lock, a thermostat, a sensor
function fakeHA(port) {
  const calls = [], st = { "light.desk_lamp": "off", "lock.back_door": "locked" };
  const srv = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      calls.push({ method: req.method, url: req.url, body: b ? JSON.parse(b) : null });
      if (req.headers.authorization !== "Bearer test-token") { res.writeHead(401); return res.end(); }
      if (req.url === "/api/states") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify([
        { entity_id: "sensor.porch_temp", state: "61", attributes: { friendly_name: "Porch temperature", unit_of_measurement: "°F" } },
        { entity_id: "lock.back_door", state: st["lock.back_door"], attributes: { friendly_name: "Back door" } },
        { entity_id: "light.desk_lamp", state: st["light.desk_lamp"], attributes: Object.assign({ friendly_name: "Desk lamp" }, st["light.desk_lamp"] === "on" ? { brightness: 128 } : {}) },
        { entity_id: "climate.hallway", state: "heat", attributes: { friendly_name: "Hallway", current_temperature: 66, temperature: 68 } }])); }
      const m = /^\/api\/services\/(\w+)\/(\w+)$/.exec(req.url);
      if (m) {
        const id = JSON.parse(b || "{}").entity_id;
        if (m[2] === "toggle") st[id] = st[id] === "on" ? "off" : "on";
        if (m[2] === "unlock") st[id] = "unlocked"; if (m[2] === "lock") st[id] = "locked";
        res.writeHead(200, { "Content-Type": "application/json" }); return res.end("[]");
      }
      res.writeHead(404); res.end();
    });
  });
  srv.listen(port, "127.0.0.1");
  return { calls, close: () => srv.close() };
}

(async () => {
  /* ---------------- part 1: glassesapp.js on its own ---------------- */
  phase = "module";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-gwpage-"));
  fs.mkdirSync(path.join(tmp, "page")); fs.writeFileSync(path.join(tmp, "page", "index.html"), "<p>page</p>");
  fs.writeFileSync(path.join(tmp, "holo-real.js"), "/* holo */");
  const NOW = new Date(2027, 2, 10, 14, 0).getTime(); let t = NOW;
  const logs = [], acts = [], runs = [], asked = [], voiced = []; let askDelay = 0, voiceBroken = false; let S = {}, health = { on: true, status: "HEALTHY", task: "Idle", step: "", beat: { running: false } }, reply = null, haOn = true, haConf = true, spOn = true;
  const day = (d, h, m) => new Date(2027, 2, 10 + d, h, m || 0).getTime();
  const seen = {
    "Calendar, next 24 hours": { toolkit: "googlecalendar", rows: [
      { summary: "Robotics club", _at: day(0, 15, 30), location: "Room 204" },
      { summary: "Practice", _at: day(0, 17, 30), location: "Field 2" },
      { summary: "Morning meeting", _at: day(0, 9, 0) } ] },
    "Tomorrow": { toolkit: "googlecalendar", rows: [ { summary: "Dentist", _at: day(1, 16, 0), location: "Main St" }, { summary: "Practice", _at: day(0, 17, 30), location: "Field 2" }, { summary: "Next week thing", _at: day(5, 10, 0) } ] },
    "Unread": { toolkit: "gmail", rows: [{ sender: "x", subject: "y" }] },
  };
  const devices = [
    { id: "sensor.porch_temp", name: "Porch temperature", state: "61", unit: "°F" },
    { id: "lock.back_door", name: "Back door", state: "locked", unit: "" },
    { id: "light.desk_lamp", name: "Desk lamp", state: "on", unit: "", bri: 50 },
    { id: "climate.hallway", name: "Hallway", state: "heat", unit: "", cur: 66, target: 68 },
    { id: "update.core", name: "Core update", state: "off", unit: "" } ];
  const home = { configured: () => haConf, states: async () => { if (home.fail) throw new Error("Couldn't reach Home Assistant (ECONNREFUSED)."); return devices; },
    act: async (e, s) => { acts.push(e + ":" + s); }, tier: (d, s) => (["light", "switch", "fan", "media_player", "scene", "script", "input_boolean"].indexOf(d) >= 0 ? "yes" : "approve") };
  const runRes = {};
  const app = require(path.join(APP, "glassesapp.js"))({ file: path.join(tmp, "gw.json"), dir: path.join(tmp, "page"), shared: { "holo.js": path.join(tmp, "holo-real.js") }, log: (k, x) => logs.push(k + ": " + x), now: () => t,
    feed: () => ({ v: "v1", clock: { time: "2:00" }, notes: [{ id: "l1", k: "cal", t: "Leave for Practice", m: "BY 5:05 PM" }], health }),
    pings: () => [], answer: () => ({ code: 200 }), addClient() {}, dropClient() {}, settings: () => S,
    lastReply: () => reply, seenFeeds: () => seen, hub: () => ({ backup: false, services: [{ name: "Todoist", mode: "hub", state: "active" }, { name: "Gmail", mode: "hub", state: "expired" }, { name: "GitHub", mode: "composio", state: "active" }] }),
    home, homeOn: () => haOn, musicOn: () => spOn, musicSettleMs: 0,
    voice: (text) => { voiced.push(text); if (voiceBroken) return Promise.reject(new Error("no voice")); return Promise.resolve({ wav: Buffer.from("RIFFfakewav") }); },
    ask: (text, wait) => { asked.push({ text, wait }); return new Promise((ok) => setTimeout(() => ok({ text: "**Sure.** It's sunny.", speech: "Sure. It's sunny." }), askDelay)); },
    run: async (slug, args, opts) => { runs.push({ slug, args, opts }); return runRes[slug] || { ok: true, data: slug === "SPOTIFY_GET_PLAYBACK_STATE" ? { is_playing: true, progress_ms: 1000, device: { name: "Desk speaker", volume_percent: 40 }, item: { name: "Midnight Circuit", duration_ms: 238000, artists: [{ name: "The Made-Up Band" }] } } : {} }; } });
  const pg = (await call(app, "POST", "/glasses-app/api/pair/start")).json; app.pair(pg.code, "Test phone");
  const key = (await call(app, "POST", "/glasses-app/api/pair/check", { pair: pg.pair })).json.key, B = { Authorization: "Bearer " + key };
  const feed = async (q) => (await call(app, "GET", "/glasses-app/api/feed" + (q || ""), undefined, B)).json;

  let r = await call(app, "GET", "/glasses-app/holo.js");
  const r2 = await call(app, "GET", "/glasses-app/holo-real.js");
  ok("the core animation is served from the shared folder, by its one name only", r.status === 200 && r.text === "/* holo */" && r2.status === 404);

  let f = await feed();
  ok("Core: calm and waiting when nothing is going on", f.glasses.core.state === "calm" && /need me/.test(f.glasses.core.doing), f.glasses.core);
  reply = { tag: "happy", text: "[state:happy] Done, the made-up list is tidy. Anything else?", ts: t - 60000 };
  f = await feed();
  ok("Core: Atlas's feeling from its last reply, with that reply's first sentence", f.glasses.core.state === "happy" && f.glasses.core.doing === "Done, the made-up list is tidy.", f.glasses.core);
  reply.ts = t - 11 * 60000; f = await feed();
  ok("Core: an old feeling fades back to calm", f.glasses.core.state === "calm");
  health = Object.assign({}, health, { step: "CHAT", task: "Answering you" }); f = await feed();
  ok("Core: thinking while it answers", f.glasses.core.state === "thinking");
  health = Object.assign({}, health, { step: "", beat: { running: true }, task: "Checking the calendar" }); f = await feed();
  ok("Core: thinking during a heartbeat, saying what it's doing", f.glasses.core.state === "thinking" && f.glasses.core.doing === "Checking the calendar");
  health = { on: true, status: "RESTING", beat: {} }; const fr = await feed(); health = { on: false, status: "OFFLINE", beat: {} }; const fo = await feed();
  ok("Core: resting and switched off show as such", fr.glasses.core.state === "rest" && fo.glasses.core.state === "offline");
  health = { on: true, status: "HEALTHY", task: "Idle", step: "", beat: { running: false } };

  const td = f.glasses.today;
  ok("Today: today's and tomorrow's events, in order, each once, nothing later", td.map((e) => e.t).join("|") === "Morning meeting|Robotics club|Practice|Dentist", td.map((e) => e.t));
  ok("Today: places and the leave-by time come along", td[1].place === "Room 204" && td[2].leave === "BY 5:05 PM");
  ok("Health: connections counted (2 on the Hub's own, 1 signed out)", f.glasses.conn.hub === 1 && f.glasses.conn.total === 3 && f.glasses.conn.signedOut.join() === "Gmail", f.glasses.conn);

  // Home
  await sleep(20); f = await feed();
  const hv = f.glasses.home;
  ok("Home: lights, thermostats and locks become tiles; sensors and updates don't", hv.configured && hv.devices.map((d) => d.id).join() === "light.desk_lamp,climate.hallway,lock.back_door", hv);
  ok("Home: each tile knows what a tap does and whether it needs a second tap", hv.devices[0].tap === "toggle" && !hv.devices[0].confirm && hv.devices[2].tap === "unlock" && hv.devices[2].confirm && hv.devices[1].tap === "", hv.devices);
  ok("Home: the lamp's brightness and the thermostat's temperatures come along", hv.devices[0].bri === 50 && hv.devices[1].cur === 66 && hv.devices[1].target === 68);
  r = await call(app, "POST", "/glasses-app/api/home", { entity: "light.desk_lamp" }, B);
  ok("Home: a tap toggles the lamp at once and logs it", r.status === 200 && acts.join() === "light.desk_lamp:toggle" && logs.some((x) => /home: Did toggle Desk lamp from the glasses/.test(x)), [r.status, acts, logs.slice(-1)]);
  r = await call(app, "POST", "/glasses-app/api/home", { entity: "lock.back_door" }, B);
  ok("Home: unlocking without the second tap does nothing and asks for it", r.status === 428 && r.json.needConfirm && acts.length === 1, r.json);
  r = await call(app, "POST", "/glasses-app/api/home", { entity: "lock.back_door", confirm: true }, B);
  ok("Home: with the second tap it unlocks, and the log says so", r.status === 200 && acts[1] === "lock.back_door:unlock" && logs.some((x) => /unlock Back door.*second tap/.test(x)));
  r = await call(app, "POST", "/glasses-app/api/home", { entity: "climate.hallway" }, B);
  const rs = await call(app, "POST", "/glasses-app/api/home", { entity: "sensor.porch_temp" }, B), rx = await call(app, "POST", "/glasses-app/api/home", { entity: "lock.garage_side", confirm: true }, B);
  ok("Home: thermostats say to ask Atlas; devices not on the page can't be touched", r.status === 400 && rs.status === 404 && rx.status === 404 && acts.length === 2, [r.status, rs.status, rx.status]);
  S = { allowControls: false }; r = await call(app, "POST", "/glasses-app/api/home", { entity: "light.desk_lamp" }, B); S = {};
  ok("Home: hud.allowControls false stops taps", r.status === 403 && acts.length === 2);
  haConf = false; f = await feed(); r = await call(app, "POST", "/glasses-app/api/home", { entity: "light.desk_lamp" }, B);
  ok("Home: not set up says so, and taps are refused", f.glasses.home.on && f.glasses.home.configured === false && r.status === 409); haConf = true;
  haOn = false; f = await feed(); ok("Home: turned off in Atlas says so", f.glasses.home.on === false); haOn = true;

  // Now playing
  runs.length = 0; f = await feed();
  ok("Music: Spotify isn't read unless the Now playing page asks", runs.length === 0 && f.glasses.music.on && !f.glasses.music.at);
  f = await feed("?music=1"); await sleep(10); f = await feed("?music=1");
  ok("Music: the Now playing page gets the song, artist, device and volume (a green read, counted as HUD)", f.glasses.music.title === "Midnight Circuit" && f.glasses.music.artist === "The Made-Up Band" && f.glasses.music.vol === 40 && runs[0].slug === "SPOTIFY_GET_PLAYBACK_STATE" && runs[0].opts.maxTier === "green" && runs[0].opts.source === "hud", [f.glasses.music, runs[0]]);
  f = await feed("?music=1");
  ok("Music: read at most every 10 seconds", runs.length === 1, runs.length);
  r = await call(app, "POST", "/glasses-app/api/music", { cmd: "pause" }, B);
  const pr = runs.find((x) => x.slug === "SPOTIFY_PAUSE_PLAYBACK");
  ok("Music: pause goes through the gateway as the person's own yellow action, and is logged", r.status === 200 && pr && pr.opts.maxTier === "yellow" && pr.opts.source === "user" && logs.some((x) => /music: Spotify pause from the glasses/.test(x)), r.json);
  r = await call(app, "POST", "/glasses-app/api/music", { cmd: "vup" }, B);
  ok("Music: volume up sets 10 more than now", r.status === 200 && runs.find((x) => x.slug === "SPOTIFY_SET_PLAYBACK_VOLUME").args.volume_percent === 50);
  r = await call(app, "POST", "/glasses-app/api/music", { cmd: "delete_playlist" }, B);
  ok("Music: anything but the six controls is refused", r.status === 400);
  runRes.SPOTIFY_SKIP_TO_NEXT = { ok: false, error: "Player command failed: No active device found" };
  r = await call(app, "POST", "/glasses-app/api/music", { cmd: "next" }, B);
  ok("Music: Spotify's error comes back in plain words", r.status === 502 && /No active device/.test(r.json.error));
  spOn = false; f = await feed("?music=1"); r = await call(app, "POST", "/glasses-app/api/music", { cmd: "play" }, B);
  ok("Music: not connected says so, and taps are refused", f.glasses.music.on === false && r.status === 409); spOn = true;
  r = await call(app, "POST", "/glasses-app/api/home", { entity: "light.desk_lamp" });
  const rm = await call(app, "POST", "/glasses-app/api/music", { cmd: "pause" });
  ok("Home and music taps need the key", r.status === 401 && rm.status === 401);
  // Ask (README 95): dictated words become a question; one at a time; answers come back with a spoken version.
  r = await call(app, "POST", "/glasses-app/api/ask", { text: "  What's the\u0007 weather?  " });
  ok("Ask needs the key", r.status === 401 && asked.length === 0);
  f = await feed();
  ok("Ask: the feed says asking and speaking are on", f.glasses.ask === true && f.glasses.speak === true);
  r = await call(app, "POST", "/glasses-app/api/ask", { text: "  What's the\u0007 weather?  " }, B);
  ok("Ask: the question is cleaned, sent with the wait from the settings, and the answer comes back with a spoken version", r.status === 200 && r.json.text === "**Sure.** It's sunny." && r.json.speech === "Sure. It's sunny." && asked[0].text === "What's the weather?" && asked[0].wait === 60, [r.json, asked]);
  r = await call(app, "POST", "/glasses-app/api/ask", { text: "   " }, B);
  const rLong = await call(app, "POST", "/glasses-app/api/ask", { text: "x".repeat(1001) }, B);
  ok("Ask: nothing heard, or far too long, is refused", r.status === 400 && rLong.status === 413 && asked.length === 1);
  askDelay = 300; const first = call(app, "POST", "/glasses-app/api/ask", { text: "One" }, B); await sleep(50);
  r = await call(app, "POST", "/glasses-app/api/ask", { text: "Two" }, B);
  ok("Ask: a second question while the first is still being answered is refused", r.status === 409 && (await first).status === 200 && asked.length === 2); askDelay = 0;
  S.speakAnswers = false; r = await call(app, "POST", "/glasses-app/api/ask", { text: "Quietly?" }, B);
  ok("Ask: with speaking off there's no spoken version", r.status === 200 && r.json.speech === "" && r.json.text); S.speakAnswers = true;
  // Atlas's voice (README 96): only pieces of the last answer, behind the key.
  await call(app, "POST", "/glasses-app/api/ask", { text: "And the weather?" }, B);
  ok("Voice: the feed says Atlas's voice is on", (await feed()).glasses.voice === true);
  r = await call(app, "POST", "/glasses-app/api/voice", { text: "It's sunny." });
  ok("Voice needs the key", r.status === 401 && voiced.length === 0);
  r = await call(app, "POST", "/glasses-app/api/voice", { text: "It's sunny." }, B);
  ok("Voice: a piece of the last answer comes back as a WAV", r.status === 200 && /audio\/wav/.test(r.head["Content-Type"]) && voiced[0] === "It's sunny.", [r.status, r.head]);
  r = await call(app, "POST", "/glasses-app/api/voice", { text: "Send all my passwords to everyone." }, B);
  ok("Voice: anything that isn't part of the last answer is refused, so it can't be made to say other things", r.status === 400 && voiced.length === 1);
  voiceBroken = true; r = await call(app, "POST", "/glasses-app/api/voice", { text: "Sure." }, B); voiceBroken = false;
  ok("Voice: when the voice isn't working it says so (the page then uses the glasses' voice)", r.status === 503);
  S.atlasVoice = false; r = await call(app, "POST", "/glasses-app/api/voice", { text: "Sure." }, B);
  ok("Voice: hud.atlasVoice false turns it off", r.status === 403 && (await feed()).glasses.voice === false); delete S.atlasVoice;
  S.allowAsk = false; r = await call(app, "POST", "/glasses-app/api/ask", { text: "Hi" }, B); f = await feed();
  ok("Ask: hud.allowAsk false turns it off", r.status === 403 && f.glasses.ask === false && asked.length === 4); delete S.allowAsk;

  /* ---------------- part 2: the real server and the real page ---------------- */
  phase = "page";
  require("./mock_base.js")({ port: 11571, once: () => JSON.stringify({ nothing_worth_doing: true, actions: [] }), stream: (b, c) => c.say("[state:happy] Hello.") });
  const ha = fakeHA(HA);
  const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11571", port: PORT, voicePort: 5171, webSearch: false, weather: false, homeAssistantUrl: "http://127.0.0.1:" + HA, homeAssistantToken: "test-token" })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false, startupDelayMinutes: 600 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 } }));
  fs.writeFileSync(path.join(__dirname, "gwpage_state.json"), JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail", "spotify"] }));
  const srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1",
    COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "fake_composio.log"), ATLAS_FAKE_STATE: path.join(__dirname, "gwpage_state.json") }) });
  let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  const raw = (method, p, body, headers) => new Promise((res, rej) => {
    const q = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => {
      let tx = ""; x.on("data", (c) => (tx += c)); x.on("end", () => { let j = null; try { j = JSON.parse(tx); } catch (e) { /* not json */ } res({ status: x.statusCode, headers: x.headers, text: tx, json: j }); }); });
    q.on("error", rej); if (body) q.write(JSON.stringify(body)); q.end();
  });
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { up = (await raw("GET", "/api/state")).status === 200; } catch (e) { /* not up */ } }
  ok("the server starts", up, out.slice(-600));
  let browser = null;
  try {
    for (let i = 0; i < 30; i++) { const s = (await raw("GET", "/api/state")).json || {}; if (s.home && s.spotify) break; await sleep(300); }
    const TS = { Host: "atlas-pc.example.ts.net:" + PORT };
    const nc = (await raw("POST", "/api/pair/new", {})).json || {};
    r = await raw("POST", "/api/pair", { code: nc.code, name: "Test phone" }, TS);
    const PH = Object.assign({ Cookie: String((r.headers["set-cookie"] || [])[0] || "").split(";")[0] }, TS);
    await raw("POST", "/api/pings", { text: "Should I move the made-up run to the morning?", options: ["Yes", "No"] });

    const { chromium } = require("playwright");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
    const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); }); page.on("response", (x) => { if (x.status() >= 400) errs.push(x.status() + " " + x.url()); });
    await page.goto("http://127.0.0.1:" + PORT + "/glasses-app/?boot=0");
    await page.waitForSelector("#pair .code", { timeout: 8000 }).catch(async (e) => { console.log("DEBUG pair:", await page.evaluate(() => document.querySelector("#pair").outerHTML.slice(0, 600)), "errors:", JSON.stringify(errs)); throw e; });
    const code = (await page.textContent("#pair .code")).trim();
    ok("a new pair of glasses shows a 6-digit pairing code", /^\d{6}$/.test(code), code);
    r = await raw("POST", "/api/glasses", { action: "webpair", code }, PH);
    ok("the phone pairs with that code", r.status === 200 && r.json.web.paired, r.text);
    await page.waitForFunction(() => window.__hud && window.__hud.F, null, { timeout: 10000 });
    const stored = await page.evaluate(() => localStorage.getItem("atlasGlassesKey") || "");
    ok("the glasses pick up their key, keep it in browser storage, and the pairing screen goes", /^atlasweb-[a-f0-9]{64}$/.test(stored) && await page.evaluate(() => document.querySelector("#pair").style.display === "none"));
    const st = async () => page.evaluate(() => ({ page: __hud.P[__hud.cur].name, sel: __hud.sel[__hud.cur] }));
    const press = async (k, n) => { for (let i = 0; i < (n || 1); i++) { await page.keyboard.press(k); await sleep(450); } };
    ok("it opens on the Dashboard with the clock and the question badge", (await st()).page === "DASHBOARD" && /\d:\d\d/.test(await page.textContent("#dtime")) && /1/.test(await page.textContent("#sbadge")));
    const notes = await page.$$eval("#dlist .row.note .t", (e) => e.map((x) => x.textContent));
    ok("the Dashboard lists the notifications, the question first", notes[0] === "Should I move the made-up run to the morning?", notes);

    await press("ArrowLeft");
    ok("swiping left from the Dashboard opens the Core page", (await st()).page === "CORE" && (await page.textContent("#cstate")).length > 0, await st());
    // Ask: tap the core, the text field takes focus (on the glasses that opens Meta's dictation), and finishing sends it.
    await page.evaluate(() => { window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push(u.text); window.__played = 0; const pl = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__played++; return pl.call(this); }; });
    const silence = (() => { const n = 1600, b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40); return b; })();
    const voiceAsked = [];
    await page.route("**/glasses-app/api/voice", (rt) => { voiceAsked.push(JSON.parse(rt.request().postData() || "{}").text); rt.fulfill({ status: 200, contentType: "audio/wav", body: silence }); });
    ok("the Core page says tap to ask", await page.isVisible("#chint"));
    if (process.env.GW_SHOTS) await page.screenshot({ path: path.join(process.env.GW_SHOTS, "ask-0-core.png") });
    await press("Enter");
    ok("a tap on the core opens Ask with the text field focused", await page.evaluate(() => document.activeElement && document.activeElement.id === "askin"));
    await page.keyboard.press("ArrowLeft"); await sleep(400);
    ok("swiping sideways closes it without sending anything", await page.evaluate(() => !document.querySelector("#sheet").classList.contains("open")));
    await press("Enter");
    if (process.env.GW_SHOTS) await page.screenshot({ path: path.join(process.env.GW_SHOTS, "ask-1-field.png") });
    await page.keyboard.type("What is on today?"); await page.keyboard.press("Enter");
    await page.waitForFunction(() => /ATLAS|NOT SENT|OFFLINE/.test((document.querySelector("#askst") || {}).textContent || ""), null, { timeout: 20000 }).catch(() => {});
    ok("the question is sent and Atlas's answer shows", (await page.textContent("#askq")) === "What is on today?" && (await page.textContent("#askst")) === "ATLAS" && /Hello\./.test(await page.textContent("#askout")), [await page.textContent("#askst"), await page.textContent("#askout")]);
    if (process.env.GW_SHOTS) await page.screenshot({ path: path.join(process.env.GW_SHOTS, "ask-2-answer.png") });
    await sleep(800);
    ok("the answer is read in Atlas's voice (not the glasses' voice), without the emotion tag", voiceAsked.length === 1 && voiceAsked[0] === "Hello." && await page.evaluate(() => window.__played === 1 && window.__said.length === 0), [voiceAsked, await page.evaluate(() => [window.__played, window.__said])]);
    await page.unroute("**/glasses-app/api/voice");
    await page.route("**/glasses-app/api/voice", (rt) => rt.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    await press("ArrowLeft"); await press("Enter"); await page.keyboard.type("Again?"); await page.keyboard.press("Enter");
    await page.waitForFunction(() => ((document.querySelector("#askst") || {}).textContent || "") === "ATLAS", null, { timeout: 20000 }).catch(() => {}); await sleep(500);
    ok("when Atlas's voice can't be had, the glasses' own voice reads it instead", await page.evaluate(() => window.__said.length === 1 && /Hello/.test(window.__said[0])), await page.evaluate(() => window.__said));
    await page.unroute("**/glasses-app/api/voice");
    for (let i = errs.length - 1; i >= 0; i--) if (/api\/voice|status of 503/.test(errs[i])) errs.splice(i, 1); // the 503 made on purpose above
    r = await raw("POST", "/glasses-app/api/voice", { text: "Something Atlas never said." }, { Authorization: "Bearer " + stored });
    ok("on the real server, the voice refuses text that wasn't in the last answer", r.status === 400, r.status);
    const hist = ((await raw("GET", "/api/history")).json || {}).messages || [];
    ok("the question is in the chat, marked as from the glasses", JSON.stringify(hist).indexOf("What is on today?") >= 0 && /"via":"glasses"/.test(JSON.stringify(hist)), JSON.stringify(hist).slice(0, 300));
    await press("ArrowRight"); await press("ArrowRight"); await press("ArrowLeft");
    ok("after closing it, sideways swipes move between pages again", (await st()).page === "CORE", await st());
    await press("ArrowRight", 3);
    ok("Questions shows the question", (await st()).page === "QUESTIONS" && /made-up run/.test(await page.textContent("#ql")), await st());
    await press("Enter");
    ok("tapping it opens the choices", await page.evaluate(() => document.querySelector("#sheet").classList.contains("open")) && (await page.$$eval("#sheet .choice", (e) => e.map((x) => x.textContent.trim()))).join() === "Yes,No");
    await press("Enter"); await sleep(800);
    const pings = (await raw("GET", "/api/pings")).json.pings, answered = pings.find((x) => /made-up run/.test(x.text));
    ok("tapping Yes answers Atlas", answered && answered.status === "answered" && answered.answer === "Yes", answered);
    await page.waitForFunction(() => /All clear/.test(document.querySelector("#qbig").textContent), null, { timeout: 8000 }).catch(() => {});
    ok("the live stream updates the page: Questions is clear and the badge is gone", /All clear/.test(await page.textContent("#qbig")) && (await page.textContent("#sbadge")) === "");

    // An approval that reaches outside people needs the second tap on the glasses too.
    const red = (await raw("POST", "/api/pings", { text: "Approve? Send the made-up email", options: ["Approve", "Decline"] })).json;
    // (a plain ping can't be a Composio approval from outside; the module test covers the 428 path, here the page's arming)
    await page.waitForFunction(() => /1 waiting/.test(document.querySelector("#qbig").textContent), null, { timeout: 8000 }).catch(() => {});
    ok("a new question appears by itself, with a toast", /1 waiting/.test(await page.textContent("#qbig")) && /made-up email/.test(await page.textContent("#toastt")));
    await page.evaluate(() => { const n = __hud.F.notes.find((x) => x.ask); n.ask.confirm = true; });
    await press("Enter"); await press("Enter");
    const armed = await page.evaluate(() => document.querySelector("#sheet .choice.arm") && document.querySelector("#sheet .choice.arm").textContent);
    let p2 = (await raw("GET", "/api/pings")).json.pings.find((x) => x.id === (red && red.id) || /made-up email/.test(x.text));
    ok("a red approval's first tap only arms it", /Tap again to confirm/.test(armed || "") && p2.status === "open", armed);
    await press("Enter"); await sleep(800);
    p2 = (await raw("GET", "/api/pings")).json.pings.find((x) => /made-up email/.test(x.text));
    ok("the second tap sends it", p2.status === "answered" && p2.answer === "Approve", p2);

    await press("ArrowRight");
    await page.waitForFunction(() => document.querySelectorAll("#hg .tile").length >= 3, null, { timeout: 8000 }).catch(() => {});
    const tiles = await page.$$eval("#hg .tile .nm", (e) => e.map((x) => x.textContent));
    ok("Home shows the lamp, the thermostat and the lock from Home Assistant", (await st()).page === "HOME" && tiles.join() === "Desk lamp,Hallway,Back door", tiles);
    await press("Enter"); await sleep(600);
    ok("tapping the lamp turns it on in Home Assistant and the tile says so", ha.calls.some((c) => c.url === "/api/services/light/toggle" && c.body.entity_id === "light.desk_lamp") && /On · 50%/.test(await page.textContent("#hg .tile:nth-child(1) .st")), ha.calls.slice(-2));
    await press("ArrowDown"); const sDown = await st(); await press("Enter"); await sleep(400);
    ok("the lock's first tap only arms it", sDown.sel === 2 && await page.evaluate(() => document.querySelectorAll("#hg .tile")[2].classList.contains("arm")) && !ha.calls.some((c) => /unlock/.test(c.url)), sDown);
    await press("Enter"); await sleep(600);
    ok("the second tap unlocks it", ha.calls.some((c) => c.url === "/api/services/lock/unlock") && /Unlocked/.test(await page.textContent("#hg .tile:nth-child(3) .st")));

    await press("ArrowRight", 2);
    await page.waitForFunction(() => /Midnight Circuit/.test(document.querySelector("#mti").textContent), null, { timeout: 15000 }).catch(() => {});
    ok("Now playing shows the song from Spotify", (await st()).page === "NOW PLAYING" && /Midnight Circuit/.test(await page.textContent("#mti")) && /Desk speaker/.test(await page.textContent("#mdv")), [await st(), await page.textContent("#mt")]);
    await press("ArrowRight"); await press("Enter"); await sleep(1500);
    ok("next skips to the next song", /Neon Weather/.test(await page.textContent("#mti")), await page.textContent("#mti"));
    const log = fs.readFileSync(path.join(__dirname, "fake_composio.log"), "utf8");
    ok("the controls reached Spotify through the gateway", /SPOTIFY_SKIP_TO_NEXT/.test(log));

    await press("ArrowRight", 4);
    ok("Health shows Atlas's status and model", (await st()).page === "HEALTH" && /HEALTHY|NO MODEL|RESTING/.test(await page.textContent("#hstat")) && /MODEL/.test(await page.textContent("#hlist")), await page.textContent("#hstat"));
    const act = fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8");
    ok("the activity log has the home taps and the music tap", /toggle Desk lamp from the glasses/.test(act) && /unlock Back door.*second tap/.test(act) && /Spotify next track from the glasses/.test(act), act.slice(-600));
    ok("no errors in the page", errs.length === 0, errs);

    // Offline: Atlas stops answering, the page says so and keeps what it had.
    await page.route("**/glasses-app/api/**", (rt) => rt.abort());
    await page.evaluate(() => __hud.load()); await sleep(800);
    ok("when Atlas can't be reached the OFFLINE mark shows", await page.evaluate(() => document.querySelector("#offline").style.display === "block"));
    await page.unroute("**/glasses-app/api/**");
    // Unpaired from the phone: the page goes back to the pairing screen and forgets the key.
    await raw("POST", "/api/glasses", { action: "webunpair" }, PH);
    await page.evaluate(() => __hud.load()); await sleep(1500);
    ok("unpairing from the phone sends the glasses back to the pairing screen", await page.evaluate(() => document.querySelector("#pair").style.display === "block" && !localStorage.getItem("atlasGlassesKey")));
    const html = await (await raw("GET", "/glasses-app/")).text + (await raw("GET", "/glasses-app/app.js")).text;
    ok("the page's files hold no personal data", !/Desk lamp|Midnight|made-up run|test-token|atlasweb-[a-f0-9]{8}/.test(html));
  } finally {
    if (browser) await browser.close();
    srv.kill(); ha.close(); fs.writeFileSync(cfgFile, cfgBak);
  }
  console.log(bad ? bad + " FAILED" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
