// The heartbeat at a fast BPM, inside the real server with a fake model and the fake Composio SDK:
// beats every second never overlap, outside services are read once and reused (feedsEveryMinutes), every beat sends a
// "beat" event for the core's pulse, and the BPM route only takes 1/60 to 60. Run with: bash sandbox.sh bpm_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3139;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-bpm-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 500))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const execs = () => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec);
let thinks = 0, running = 0, overlap = false;
require("./mock_base.js")({
  port: 11539,
  once: (b) => {
    const p = (b.format && b.format.properties) || {};
    if (p.noticed) { thinks++; running++; if (running > 1) overlap = true; setTimeout(() => running--, 300); return JSON.stringify({ noticed: [], hypotheses: [], candidate_actions: [] }); }
    if (p.actions) return JSON.stringify({ nothing_worth_doing: true, actions: [] });
    if (p.did) return JSON.stringify({ did: "Ran a tick.", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    return "ok";
  },
  stream: (b, c) => c.say("Hello.")
});
const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11539", port: PORT, voicePort: 5139, notesDir: "bpm_test_vault", webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: true, everyMinutes: 1 / 60, feedsEveryMinutes: 15, startupDelayMinutes: 0, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, curiosity: false, searchOnObserve: false }, journal: { quietSeconds: 6000, idleMinutes: 6000 } }));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"] }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-300));
    // listen for beat events the way the phone and PC do
    let beats = 0;
    http.get({ host: "127.0.0.1", port: PORT, path: "/api/events" }, (res) => { res.setEncoding("utf8"); res.on("data", (d) => { beats += (d.match(/^event: beat$/gm) || []).length; }); });
    const v0 = (await req("GET", "/api/heartbeat")).json;
    ok("the view reports 60 BPM for one beat a second", Math.round(v0.bpm) === 60 && v0.feedsEveryMinutes === 15, JSON.stringify({ bpm: v0.bpm, f: v0.feedsEveryMinutes }));
    // the first beat waits for the first check (60 s by default); start one now, then the loop keeps going every second
    await req("POST", "/api/heartbeat", { action: "tick" });
    await sleep(9000);
    const v = (await req("GET", "/api/heartbeat")).json, feedReads = execs().length;
    ok("at 60 BPM several beats ran in 9 seconds", thinks >= 4, thinks + " beats");
    ok("beats never overlap", !overlap);
    ok("Gmail, Calendar and Todoist were read once, then reused (feedsEveryMinutes)", feedReads > 0 && feedReads <= 3, feedReads + " reads for " + thinks + " beats");
    ok("each beat sends a beat event for the core's pulse", beats >= thinks - 1 && beats > 2, beats + " events, " + thinks + " beats");
    ok("ticks are recorded", (v.ticks || []).length >= 3, (v.ticks || []).length);
    // the slider's route
    let r = await req("POST", "/api/heartbeat", { action: "bpm", bpm: 120 });
    ok("faster than 60 BPM is refused", r.status === 400, r.status);
    r = await req("POST", "/api/heartbeat", { action: "bpm", bpm: 1 / 120 });
    ok("slower than one beat an hour is refused", r.status === 400, r.status);
    r = await req("POST", "/api/heartbeat", { action: "bpm", bpm: 1 / 30 });
    const saved = JSON.parse(fs.readFileSync(setFile, "utf8")).heartbeat.everyMinutes;
    ok("1/30 BPM saves a beat every 30 minutes", r.status === 200 && Math.abs(saved - 30) < 0.001 && Math.abs(r.json.bpm - 1 / 30) < 1e-6, saved);
    const n = thinks; await sleep(3500);
    ok("after slowing down, no more beats run", thinks === n, (thinks - n) + " extra");
    r = await req("POST", "/api/heartbeat", { action: "bpm", bpm: 60 });
    ok("60 BPM is accepted", r.status === 200 && Math.abs(JSON.parse(fs.readFileSync(setFile, "utf8")).heartbeat.everyMinutes - 1 / 60) < 0.0001);
    const act = (await req("GET", "/api/activity?n=30")).json.entries.map((e) => e.text);
    ok("speed changes are in the activity log", act.some((t) => /Heartbeat set to 1\/30 BPM \(every 30 minutes\)/.test(t)) && act.some((t) => /Heartbeat set to 60 BPM \(every second\)/.test(t)), act.filter((t) => /Heartbeat set/.test(t)).join(" | "));
    await req("POST", "/api/heartbeat", { action: "bpm", bpm: 1 / 30 });
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-600));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(path.join(APP, "bpm_test_vault"), { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
