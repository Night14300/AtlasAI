// Step 11 safeguards with the real server, a fake model, the fake Composio SDK and a fake web search: heartbeat loop
// protection (stop + journal note + resume), the daily cap on autonomous pings, a work session's web-search budget and
// loop protection, the per-session call limit, and the Autonomy panel's data (/api/autonomy). Run: bash sandbox.sh safeguards_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3140, VAULT = path.join(APP, "sg_test_vault"), JD = path.join(VAULT, "journal");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sg-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const rd = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return ""; } };

// ---- unit: the per-session call limit
{
  const L = { dailyCalls: 1000, dailyAutoCalls: 1000, perTickCalls: 2, perSessionCalls: 3, logMaxKb: 64 };
  const U = require(path.join(APP, "composio", "usage.js"))({ countsFile: path.join(TMP, "c.json"), logFile: path.join(TMP, "l.jsonl"), settings: () => L, scrub: (t) => t });
  for (let i = 0; i < 3; i++) U.count({ source: "session", tickId: "s-abc" });
  ok("a work session stops at perSessionCalls, not the smaller per-tick limit", /work session has used its limit of 3/.test(U.check({ source: "session", tickId: "s-abc" }) || "") && !U.check({ source: "session", tickId: "s-other" }));
}

let decide = { nothing_worth_doing: true, actions: [] }; const sessionPlan = []; const calls = [];
require("./mock_base.js")({
  port: 11540,
  extra: (url, b, r) => { if (url.indexOf("/ddg") === 0) { calls.push({ search: true }); r.setHeader("Content-Type", "text/html"); r.end('<div class="result"><a class="result__a" href="http://127.0.0.1:11540/p">T</a><a class="result__snippet">S</a></div>'); return true; } return false; },
  once: (b, c) => {
    const p = (b.format && b.format.properties) || {};
    if (p.noticed) return JSON.stringify({ noticed: ["x"], hypotheses: [], candidate_actions: [] });
    if (p.actions) return JSON.stringify(decide);
    if (p.next_query) return JSON.stringify({ answer: "", confidence: 0.1, source: "", next_query: "", note: "" });
    if (p.did) return JSON.stringify({ did: "Did something.", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    return "ok";
  },
  stream: (b, c) => {
    if (/WORK SESSION/.test(c.sys)) {
      if (c.last.role === "tool") return c.say("Progress made, step " + calls.length + ".");
      const step = sessionPlan.shift() || { name: "note_read", args: { title: "Same" } };
      calls.push({ sessionStep: step.name, last: String(c.last.content || "").slice(0, 300) });
      return c.call(step.name, step.args);
    }
    c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(VAULT, { recursive: true }); fs.writeFileSync(path.join(VAULT, "Same.md"), "same note\n");
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11540", port: PORT, voicePort: 5140, notesDir: "sg_test_vault", webSearch: true, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { startupDelayMinutes: 0, everyMinutes: 600, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, searchOnObserve: false, curiosity: false, maxPingsPerDay: 10 },
      limits: { dailyAutoPings: 1, sessionSearches: 2 }, journal: { quietSeconds: 600, idleMinutes: 600 }, askGate: { on: false }, honesty: { critic: false, positions: false } }));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"] }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE, ATLAS_DDG_URL: "http://127.0.0.1:11540/ddg", ATLAS_TEST_ALLOW_PRIVATE: "1", ATLAS_HEARTBEAT_CHECK_MS: "400" }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-300));
    const hb = async () => (await req("GET", "/api/heartbeat")).json;
    const waitTicks = async (n) => { for (let i = 0; i < 80; i++) { const v = await hb(); if (v.ticks.length >= n && !v.running) return v; await sleep(250); } return hb(); };
    await waitTicks(1); // the scheduled tick at start (nothing to do)

    // ---- heartbeat: the daily autonomous ping cap, then loop protection
    decide = { nothing_worth_doing: false, actions: [{ kind: "notify", why: "a", text: "First heartbeat ping." }] };
    await req("POST", "/api/heartbeat", { action: "tick" }); await waitTicks(2);
    decide = { nothing_worth_doing: false, actions: [{ kind: "notify", why: "b", text: "Second heartbeat ping." }] };
    await req("POST", "/api/heartbeat", { action: "tick" }); await waitTicks(3);
    const lim = (await req("GET", "/api/activity?n=80")).json.entries.filter((e) => e.kind === "limit");
    ok("past the daily cap, an autonomous ping shows in the app without buzzing the phone", lim.some((e) => /Daily cap of 1 autonomous pings reached: a heartbeat ping/.test(e.text)) && (await req("GET", "/api/history")).json.messages.some((m) => /Second heartbeat ping/.test(m.text)), lim.map((e) => e.text).join(" | "));

    decide = { nothing_worth_doing: false, actions: [{ kind: "note", why: "x", text: "Check the same thing again." }] };
    for (let i = 0; i < 3; i++) { await req("POST", "/api/heartbeat", { action: "tick" }); await waitTicks(4 + i); await sleep(300); }
    let v = await hb();
    ok("choosing the same action 3 times in a row stops the heartbeat", v.ticks[0].status === "loop stopped" && v.loopPausedUntil > Date.now() && /Loop protection paused the heartbeat/.test(v.waiting || ""), JSON.stringify({ s: v.ticks[0].status, w: v.waiting }));
    ok("with a journal note", /Loop protection: I chose the same action \(note: Check the same thing again\.\) 3 times/.test(rd(path.join(JD, "journal.md"))), rd(path.join(JD, "journal.md")).slice(-400));
    const n0 = v.ticks.length; await sleep(1500);
    ok("no scheduled tick runs while paused", (await hb()).ticks.length === n0);
    await req("POST", "/api/heartbeat", { action: "resume" });
    ok("Resume restarts it", !(await hb()).loopPausedUntil);

    // ---- the Autonomy panel's data
    decide = { nothing_worth_doing: false, actions: [{ kind: "tool", why: "x", slug: "TODOIST_CREATE_TASK", args: { content: "Something for the panel" } }] };
    await req("POST", "/api/heartbeat", { action: "tick" }); await waitTicks(n0 + 1); await sleep(300);
    const a = (await req("GET", "/api/autonomy")).json;
    ok("/api/autonomy has the kill switch, loop status and last tick", a.autonomyOn === true && a.heartbeat && a.heartbeat.ticks.length >= 1 && "loopPausedUntil" in a.heartbeat);
    ok("queued approvals are listed with their buttons", a.approvals.some((p) => /Something for the panel/.test(p.text) && p.options.join() === "Approve,Not now,Wrong"), JSON.stringify(a.approvals.slice(0, 1)));
    ok("ask-gate stats, connection health, usage and the ping cap are there", a.gate && "checked" in a.gate && a.connections.connected.length === 3 && a.connections.reconnect.length === 0 && a.usage.limits.dailyCalls > 0 && a.pings.cap === 1 && a.pings.today === 1, JSON.stringify({ c: a.connections, p: a.pings }));
    const ap = a.approvals.find((p) => /Something for the panel/.test(p.text));
    await req("POST", "/api/pings/" + ap.id + "/answer", { choice: "Decline" });
    ok("an approval answered from the panel leaves the list", !(await req("GET", "/api/autonomy")).json.approvals.some((p) => p.id === ap.id));

    // ---- a work session: web-search budget, then loop protection
    sessionPlan.push({ name: "web_search", args: { query: "one" } }, { name: "web_search", args: { query: "two" } }, { name: "web_search", args: { query: "three" } });
    const s = await req("POST", "/api/session", { action: "start", goal: "Research something with many searches", minutes: 5 });
    ok("a work session starts", s.status === 200, s.body);
    for (let i = 0; i < 80 && (await req("GET", "/api/session")).json.current; i++) await sleep(250);
    const steps = calls.filter((x) => x.sessionStep);
    ok("the session's third search is refused by its budget of 2", calls.filter((x) => x.search).length === 2, calls.filter((x) => x.search).length + " searches");
    const past = (await req("GET", "/api/session")).json.past[0];
    ok("repeating the same call 3 times ends the session (loop protection)", past && past.status === "loop", JSON.stringify(past && { status: past.status, turns: past.turns }));
    ok("with a journal note and a log line", /Loop protection ended the work session "Research something with many searches": I kept repeating note_read/.test(rd(path.join(JD, "journal.md"))) && (await req("GET", "/api/activity?n=80")).json.entries.some((e) => e.kind === "loop" && /Work session stopped/.test(e.text)));
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
