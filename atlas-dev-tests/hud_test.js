// The glasses HUD (README 82): /hud/* needs the glasses key; the feed carries the clock, weather, briefing, notifications
// (from the shared feed snapshots, read GREEN with source "hud", not more often than feedsEveryMinutes) and health;
// frames are 600x600 SVGs in every design with other people's text escaped; approvals can be answered from the glasses;
// the event stream says when something changed; power off shows Offline. Run with: bash sandbox.sh hud_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3167, DATA = path.join(APP, "data");
const LOG = path.join(__dirname, "fake_composio_hud.log"), STATE = path.join(__dirname, "fake_state_hud.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 500))); };
function req(method, p, body, headers) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t, type: x.headers["content-type"] || "" }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
// The briefing request is the one whose system text names the glasses display.
let briefAsks = 0, briefReply = "The design review starts at 3:00, and Dana is waiting on Saturday plans.";
require("./mock_base.js")({ port: 11567,
  once: (b, c) => { if (/smart-glasses display/.test(c.sys)) { briefAsks++; return briefReply; } return JSON.stringify({ nothing_worth_doing: true, actions: [] }); },
  stream: (b, c) => c.say("Hello.") });

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
const execs = () => { try { return fs.readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.exec); } catch (e) { return []; } };
let srv = null, out = "";
async function start() {
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_HEARTBEAT_CHECK_MS: "600000", ATLAS_NIGHTLY_CHECK_MS: "600000",
    COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: LOG, ATLAS_FAKE_STATE: STATE }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  return up;
}
async function stop() { if (!srv) return; srv.kill(); await new Promise((r) => srv.once("exit", r)); srv = null; await sleep(300); }
function events(key, ms) { // collect /hud/events frames for ms
  return new Promise((resolve) => {
    const got = []; const r = http.request({ host: "127.0.0.1", port: PORT, path: "/hud/events", headers: { Authorization: "Bearer " + key } }, (x) => {
      x.on("data", (c) => { String(c).split("\n\n").forEach((f) => { const m = /event: (\w+)\ndata: (.*)/.exec(f); if (m) got.push({ ev: m[1], d: JSON.parse(m[2]) }); }); });
    });
    r.on("error", () => resolve(got)); r.end();
    setTimeout(() => { r.destroy(); resolve(got); }, ms);
  });
}

(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA); try { fs.unlinkSync(LOG); } catch (e) { /* none */ }
    fs.writeFileSync(STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"], world: {
      events: [{ summary: "Design review", inH: 1, durH: 1 }, { summary: "Tea & <cake> \"party\"", inH: 3 }],
      tasks: [{ id: "x1", content: "Renew car registration", dueK: 0 }, { id: "x2", content: "Return library books", dueK: -2 }],
      unread: [{ sender: "Dana Ruiz <dana@example.com>", subject: "Saturday plans?", agoH: 0.2 }] } }));
    // An approval waiting from before the start (made-up).
    fs.writeFileSync(path.join(DATA, "pings.json"), JSON.stringify([{ id: "pg1", text: "Send the invoice email to Robin?", options: ["Approve", "Decline"], status: "open", ts: Date.now() - 60000 }]));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11567", port: PORT, voicePort: 5167, webSearch: false, weather: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: true, startupDelayMinutes: 600, everyMinutes: 30, quietStart: "00:00", quietEnd: "00:00", feedsEveryMinutes: 15 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 }, hud: { briefingMinutes: 0 } }));
    ok("server starts", await start(), out.slice(-400));

    // ----- the key
    ok("no key is refused", (await req("GET", "/hud/feed")).status === 401);
    ok("a wrong key is refused", (await req("GET", "/hud/feed", null, { Authorization: "Bearer atlas-nope" })).status === 401);
    const key = ((await req("POST", "/api/glasses", { action: "key" })).json || {}).key;
    ok("a glasses key can be made", /^atlas-/.test(key || ""), key);
    const A = { Authorization: "Bearer " + key };
    const execs0 = execs().length;

    // ----- the feed
    let f = (await req("GET", "/hud/feed", null, A)).json || {};
    ok("the feed has the clock, health and a briefing", f.clock && /\d:\d\d/.test(f.clock.time) && f.health && f.health.status === "HEALTHY" && typeof f.briefing.text === "string", JSON.stringify(f).slice(0, 400));
    ok("weather switched off shows as none, not an error", f.weather === null, JSON.stringify(f.weather));
    ok("the waiting approval comes first", f.notes[0] && f.notes[0].ping === "pg1" && f.notes[0].m === "APPROVE" && f.notes[0].k === "atlas", JSON.stringify(f.notes[0]));
    for (let i = 0; i < 25 && !(f.notes || []).some((n) => n.k === "cal"); i++) { await sleep(400); f = (await req("GET", "/hud/feed", null, A)).json; }
    const ks = (f.notes || []).map((n) => n.k + ":" + n.t);
    ok("calendar, to-dos and unread email arrive", ks.some((x) => x === "cal:Design review") && ks.some((x) => x === "todo:Renew car registration") && ks.some((x) => /^mail:Dana Ruiz: Saturday plans\?$/.test(x)), ks.join(" | "));
    ok("an overdue to-do says OVERDUE, one due today says TODAY", (f.notes.find((n) => n.t === "Return library books") || {}).m === "OVERDUE" && (f.notes.find((n) => n.t === "Renew car registration") || {}).m === "TODAY", JSON.stringify(f.notes));
    ok("the sender's address isn't shown, only the name", !JSON.stringify(f.notes).includes("example.com"));
    const ran = execs().slice(execs0);
    ok("only read tools were run for the HUD", ran.length >= 3 && ran.every((x) => /_(FILTER_TASKS|EVENTS_LIST|FETCH_EMAILS)$/.test(x.exec)), ran.map((x) => x.exec).join(","));
    const calls = fs.existsSync(path.join(DATA, "composio-calls.jsonl")) ? fs.readFileSync(path.join(DATA, "composio-calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
    ok("they are logged as HUD reads (autonomous)", calls.length && calls.every((c) => c.source === "hud"), calls.map((c) => c.source).join(","));
    const n1 = execs().length;
    for (let i = 0; i < 3; i++) await req("GET", "/hud/feed", null, A);
    await sleep(800);
    ok("looking again soon doesn't call the services again", execs().length === n1, execs().length - n1);

    // ----- the briefing
    for (let i = 0; i < 25 && f.briefing.source !== "atlas"; i++) { await sleep(400); f = (await req("GET", "/hud/feed", null, A)).json; }
    ok("Atlas writes the briefing from the facts", f.briefing.source === "atlas" && f.briefing.text === briefReply && briefAsks >= 1, JSON.stringify(f.briefing) + " asks " + briefAsks);

    // ----- frames
    let r = await req("GET", "/hud/frame.svg?tab=dashboard", null, A);
    ok("a dashboard frame is a 600x600 SVG", r.status === 200 && /image\/svg\+xml/.test(r.type) && /<svg[^>]*width="600" height="600"/.test(r.body), r.status + " " + r.type);
    ok("the frame shows the approval and the briefing", /Send the invoice email to Robin/.test(r.body) && /design review starts/.test(r.body), r.body.slice(0, 200));
    let allOk = true, bodies = [];
    for (const d of ["core", "frame", "arc", "glance"]) for (const t of ["dashboard", "health"]) {
      const x = await req("GET", "/hud/frame.svg?design=" + d + "&tab=" + t + "&sel=" + f.notes.findIndex((n) => /^Tea/.test(n.t)), null, A); bodies.push(x.body);
      if (x.status !== 200 || !/^<svg/.test(x.body) || !/<\/svg>$/.test(x.body)) allOk = false;
    }
    ok("every design draws both tabs", allOk);
    const raw = bodies.join("");
    ok("other people's text is escaped in the frames", !/<cake>/.test(raw) && !/Tea & </.test(raw) && /Tea &amp; &lt;cake&gt;/.test(raw), (raw.match(/Tea[^<]{0,40}/) || [""])[0] + " notes " + f.notes.map((n) => n.t).join(" / "));
    ok("the health tab says Healthy", /HEALTHY/.test((await req("GET", "/hud/frame.svg?tab=health", null, A)).body));
    ok("a bad design or tab falls back instead of failing", (await req("GET", "/hud/frame.svg?design=nope&tab=nope&sel=abc", null, A)).status === 200);
    ok("the control center can preview it without the key", (await req("GET", "/api/hud/frame.svg?tab=health")).status === 200 && (await req("GET", "/api/hud")).json.health.status === "HEALTHY");
    ok("the Visor address still works with the same key", (await req("GET", "/v1/models", null, A)).status === 200);

    // ----- answering an approval, and the event stream
    const evp = events(key, 4000);
    await sleep(600);
    r = await req("POST", "/hud/answer", { ping: "pg1", choice: "Maybe" }, A);
    ok("an answer that isn't one of the options is refused", r.status === 400, r.body);
    ok("answering needs the key", (await req("POST", "/hud/answer", { ping: "pg1", choice: "Decline" })).status === 401);
    r = await req("POST", "/hud/answer", { ping: "pg1", choice: "Decline" }, A);
    ok("an approval can be answered on the glasses", r.status === 200 && r.json.ok === true, r.body);
    const ev = await evp;
    ok("the event stream says hello and then that something changed", ev.length >= 2 && ev.every((e) => e.ev === "hud") && ev[0].d.v !== ev[ev.length - 1].d.v, JSON.stringify(ev));
    f = (await req("GET", "/hud/feed", null, A)).json;
    ok("the answered approval leaves the HUD", !f.notes.some((n) => n.ping === "pg1"));
    const acts = fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8");
    ok("the answer is in the activity log", acts.split("\n").filter(Boolean).some((l) => /Answered "Decline" on the glasses/.test(JSON.parse(l).text || "")), acts.slice(-300));

    // ----- power
    await req("POST", "/api/power", { on: false }); await sleep(300);
    f = (await req("GET", "/hud/feed", null, A)).json;
    ok("switched off, the HUD says Offline", f.health.status === "OFFLINE" && f.health.task === "Switched off" && /switched off/i.test(f.briefing.text) && f.health.beat.next === "OFF", JSON.stringify(f.health) + " " + f.briefing.text);
    await req("POST", "/api/power", { on: true });
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    await stop();
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    for (const x of [LOG, STATE]) { try { fs.unlinkSync(x); } catch (e) { /* none */ } }
    fs.rmSync(DATA, { recursive: true, force: true });
    console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
  }
})();
