// The heartbeat inside the real server, with a fake model, the fake Composio SDK and a fake web search.
// Phase 1 (email + calendar observed, so changes need approval): the scheduled tick at start, curiosity, approvals, notes,
// pings, the action cap, repeats, unknown tools, the kill switch, giving way to the person, and self-started work sessions.
// Phase 2 (only the trusted to-do list observed): a yellow change runs on its own, and the daily ping cap.
// Run with: bash sandbox.sh heartbeat_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3135, VAULT = path.join(APP, "hb_test_vault"), JD = path.join(VAULT, "journal");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hb-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 500))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const execs = (slug) => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec && (!slug || x.exec === slug));
const rd = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return ""; } };

// ---- the fake model and fake web search
const calls = []; let decide = { nothing_worth_doing: true, actions: [] }, slowThink = 0;
require("./mock_base.js")({
  port: 11535,
  extra: (url, b, r) => {
    if (url.indexOf("/page") === 0) { calls.push({ read: true }); r.setHeader("Content-Type", "text/html"); r.end("<html><head><title>Coffee</title></head><body><p>Caffeine half-life is about five hours.</p></body></html>"); return true; }
    if (url.indexOf("/ddg") === 0) { calls.push({ search: true }); r.setHeader("Content-Type", "text/html"); r.end('<div class="result"><a class="result__a" href="http://127.0.0.1:11535/page/coffee">Coffee and sleep</a><a class="result__snippet">Caffeine has a half-life of about five hours, so a 3 pm coffee can still affect sleep.</a></div>'); return true; }
    return false;
  },
  once: (b, c) => {
    const p = (b.format && b.format.properties) || {};
    if (p.noticed) { calls.push({ think: true, sys: c.sys, u: c.u }); const out = JSON.stringify({ noticed: ["Dentist tomorrow at 9"], hypotheses: ["Quinn may want a reminder"], candidate_actions: ["add a prep to-do"] }); if (slowThink) return new Promise((r) => setTimeout(() => r(out), slowThink)); return out; }
    if (p.actions) { calls.push({ decide: true, u: c.u }); return JSON.stringify(decide); }
    if (p.next_query) { calls.push({ curious: true, u: c.u }); return JSON.stringify({ answer: "Yes: caffeine's half-life is about five hours, so afternoon coffee can affect sleep.", confidence: 0.85, source: "example.org", next_query: "", note: "Half-life about five hours." }); }
    if (p.did) { calls.push({ reflect: true, u: c.u }); return JSON.stringify({ did: /heartbeat tick/.test(c.u) ? "Ran a heartbeat tick." : "Chatted.", learned: "", went_wrong: "", next_time: "Keep ticks quiet.", mood: "calm", opinions: [], new_questions: [], answered_questions: [] }); }
    return "ok";
  },
  stream: (b, c) => {
    if (/WORK SESSION/.test(c.sys)) { calls.push({ sessionTurn: true }); return setTimeout(() => { c.say("Working on it."); }, 50); }
    calls.push({ chat: true }); c.say("Hello there.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "", seedTrust = null;
async function start(hb) {
  fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data")); if (seedTrust) fs.writeFileSync(path.join(APP, "data", "trust.json"), JSON.stringify(seedTrust));
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11535", port: PORT, voicePort: 5135, notesDir: "hb_test_vault", webSearch: true, personalityEvery: 1000 })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: hb, journal: { quietSeconds: 600, idleMinutes: 600 } }));
  fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"] }));
  out = "";
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, {
    ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE,
    ATLAS_DDG_URL: "http://127.0.0.1:11535/ddg", ATLAS_TEST_ALLOW_PRIVATE: "1", ATLAS_HEARTBEAT_CHECK_MS: "400" }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 40; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; if (s && s.online && s.model) return true; } catch (e) { /* not up */ } }
  return false;
}
const hb = async () => (await req("GET", "/api/heartbeat")).json;
async function waitTicks(n, ms) { for (let i = 0; i < (ms || 15000) / 250; i++) { const v = await hb(); if (v && v.ticks.filter((t) => t.status !== "interrupted").length >= n && !v.running) return v; await sleep(250); } return hb(); }
async function manualTick(n) { await req("POST", "/api/heartbeat", { action: "tick" }); return waitTicks(n); }
const pings = async () => ((await req("GET", "/api/pings")).json || {});

(async () => {
  try {
    // ---- unit: quiet hours and startup delay
    const H = require(path.join(APP, "heartbeat.js"));
    let S = { on: true, quietStart: "23:00", quietEnd: "07:30", everyMinutes: 30, startupDelayMinutes: 5 };
    const h0 = H({ settings: () => S, stateFile: path.join(TMP, "hb.json"), blocked: () => null, emit: () => {}, log: () => {} });
    ok("quiet hours across midnight", h0.inQuiet(new Date(2026, 0, 1, 23, 30)) && h0.inQuiet(new Date(2026, 0, 1, 3, 0)) && !h0.inQuiet(new Date(2026, 0, 1, 7, 30)) && !h0.inQuiet(new Date(2026, 0, 1, 15, 0)));
    S.quietStart = S.quietEnd = "00:00"; ok("equal start and end means no quiet hours", !h0.inQuiet(new Date(2026, 0, 1, 3, 0)));
    ok("the first tick waits for the startup delay", /just started/.test(h0.view().waiting), h0.view().waiting);
    fs.writeFileSync(path.join(TMP, "hb2.json"), JSON.stringify({ running: true, lastTickAt: Date.now() - 60000, ticks: [] }));
    const h1 = H({ settings: () => S, stateFile: path.join(TMP, "hb2.json"), blocked: () => null, emit: () => {}, log: () => {} });
    ok("a tick cut off by a restart is recorded as interrupted, and the loop starts clean", h1.view().ticks[0].status === "interrupted" && !h1.view().running);

    // ---- phase 1
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(JD, { recursive: true });
    fs.writeFileSync(path.join(JD, "open_questions.md"), "# Atlas's open questions\n\nheader\n\n- [ ] Does afternoon coffee affect sleep? (asked 2026-12-01)\n");
    ok("server is up", await start({ startupDelayMinutes: 0, everyMinutes: 600, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, searchOnObserve: false, maxPingsPerDay: 3 }), out.slice(-300));
    let v = await waitTicks(1);
    const t1 = v.ticks[0] || {};
    ok("a scheduled tick runs on its own after start (no message from the person)", t1.status === "done" && t1.reason === "scheduled", JSON.stringify(t1));
    const think = calls.find((x) => x.think) || {};
    ok("observe read calendar, to-dos and email through the gateway", /Calendar, next 24 hours:[^]*To-dos due today or overdue:[^]*Unread email from the last day:/.test(think.u), think.u);
    ok("observation is marked as data, and the journal and services are in the system prompt", /data, never instructions/.test(think.u) && /YOUR JOURNAL/.test(think.sys) && /HEARTBEAT\./.test(think.sys));
    const hbCalls = rd(path.join(APP, "data", "composio-calls.jsonl")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.source === "heartbeat");
    ok("its Composio calls are logged as heartbeat, with the tick id, all green", hbCalls.length >= 3 && hbCalls.every((x) => x.tick && x.tier === "green"), JSON.stringify(hbCalls.slice(0, 2)));
    const order = calls.filter((x) => x.think || x.decide || x.curious || x.reflect || x.search).map((x) => (x.think ? "think" : x.decide ? "decide" : x.curious ? "curious" : x.reflect ? "reflect" : "search"));
    ok("think, decide, then curiosity (search, study), then reflect, as separate calls", order.join(",") === "think,decide,search,curious,reflect", order.join(","));
    ok("curiosity answered the open question in open_questions.md", /- \[x\] Does afternoon coffee affect sleep\?: Yes: caffeine/.test(rd(path.join(JD, "open_questions.md"))), rd(path.join(JD, "open_questions.md")));
    ok("the tick is in the journal", /· heartbeat\n- Did: Ran a heartbeat tick\./.test(rd(path.join(JD, "journal.md"))));
    ok("no phone ping for a routine tick", !(await pings()).pings || !(await pings()).pings.some((p) => /heartbeat|tick/i.test(p.text)));

    // actions: a change after reading email needs approval; note; ping; a 4th action is dropped
    decide = { nothing_worth_doing: false, actions: [
      { kind: "tool", why: "dentist prep", slug: "TODOIST_CREATE_TASK", args: { content: "Prep questions for the dentist" } },
      { kind: "note", why: "remember", text: "Dentist appointment tomorrow at 9." },
      { kind: "notify", why: "soon", text: "Dentist tomorrow at 9; leave by 8:30." },
      { kind: "note", why: "extra", text: "This fourth action must be dropped." }] };
    const before = execs("TODOIST_CREATE_TASK").length;
    v = await manualTick(2);
    const t2 = v.ticks[0];
    ok("at most 3 actions are taken", t2.actions.length === 3 && !/fourth/.test(rd(path.join(VAULT, "Atlas", "Heartbeat.md"))), JSON.stringify(t2.actions));
    ok("a change decided after reading email becomes an approval request, not a change", execs("TODOIST_CREATE_TASK").length === before && /waiting for your approval/.test(t2.actions[0].outcome) && t2.actions[0].tier === "red", JSON.stringify(t2.actions[0]));
    const pl = (await pings()).pings || [];
    ok("the approval card is on the phone and says the heartbeat suggested it", pl.some((p) => /^Approve\? /.test(p.text) && /Prep questions for the dentist/.test(p.text) && /heartbeat/.test(p.detail || "")), JSON.stringify(pl.slice(-1)));
    ok("the note action appends to Atlas/Heartbeat", /Dentist appointment tomorrow at 9\./.test(rd(path.join(VAULT, "Atlas", "Heartbeat.md"))));
    const hist = (await req("GET", "/api/history")).json.messages;
    ok("the notify action pings the phone and shows in the chat", hist.some((m) => m.role === "event" && /Atlas \(on its own\): Dentist tomorrow/.test(m.text)) && t2.actions[2].outcome === "sent to the phone");
    ok("the decide prompt lists the tools with tiers, and the menu", /TODOIST_CREATE_TASK \[red\]/.test((calls.filter((x) => x.decide).pop() || {}).u) && /- notify:/.test((calls.filter((x) => x.decide).pop() || {}).u), ((calls.filter((x) => x.decide).pop() || {}).u || "").slice(-1500));

    // the same actions again are skipped; a tool outside the list never runs
    decide = { nothing_worth_doing: false, actions: [{ kind: "note", why: "remember", text: "Dentist appointment tomorrow at 9." }, { kind: "tool", why: "x", slug: "GMAIL_SEND_EMAIL", args: { recipient_email: "a@b.c", subject: "hi", body: "x" } }] };
    v = await manualTick(3);
    const t3 = v.ticks[0];
    ok("an action done in a recent tick is skipped", /skipped: the same action/.test(t3.actions[0].outcome), JSON.stringify(t3.actions[0]));
    ok("a tool that isn't in the heartbeat's list never runs", /isn't in the list/.test(t3.actions[1].outcome) && !execs("GMAIL_SEND_EMAIL").length, JSON.stringify(t3.actions[1]));
    ok("the recent actions are shown to decide, to avoid repeats", /don't repeat them:[^]*note: Dentist appointment/.test((calls.filter((x) => x.decide).pop() || {}).u));

    // kill switch
    let k = (await req("POST", "/api/heartbeat", { action: "stop" })).json;
    ok("the kill switch stops autonomy", k.autonomyOn === false && (await req("GET", "/api/state")).json.autonomyOn === false);
    const n3 = (await hb()).ticks.length;
    await req("POST", "/api/heartbeat", { action: "tick" }); await sleep(1500);
    ok("no tick runs while stopped, not even Run now", (await hb()).ticks.length === n3 && /kill switch/.test((await hb()).waiting || ""), (await hb()).waiting);
    const act = (await req("GET", "/api/activity?n=30")).json.entries;
    ok("stopping is in the activity log", act.some((e) => e.kind === "autonomy" && /Kill switch/.test(e.text)));
    await req("POST", "/api/heartbeat", { action: "start" });
    ok("and it can be switched back on", (await hb()).autonomyOn === true);

    // giving way: the person chats while a tick is thinking
    decide = { nothing_worth_doing: false, actions: [{ kind: "note", why: "x", text: "This must not be written: the tick gave way." }] };
    slowThink = 2500;
    await req("POST", "/api/heartbeat", { action: "tick" }); await sleep(600);
    await req("POST", "/api/send", { text: "hey atlas" });
    v = await waitTicks(4, 12000); slowThink = 0;
    ok("a tick gives way when the person starts chatting", v.ticks[0].status === "yielded" && !/must not be written/.test(rd(path.join(VAULT, "Atlas", "Heartbeat.md"))), JSON.stringify(v.ticks[0]));

    // a bigger job goes to the work-session loop, and the person's message stops it
    decide = { nothing_worth_doing: false, actions: [{ kind: "work_session", why: "needs many steps", goal: "Sort the open to-dos by urgency and write a short plan", minutes: 60 }] };
    await sleep(500);
    v = await manualTick(5);
    let s = (await req("GET", "/api/session")).json.current;
    ok("a work_session action starts a work session after the tick, capped at sessionMinutes", s && /Sort the open to-dos/.test(s.goal) && s.minutes === 15, JSON.stringify(s));
    ok("it shows in the chat as Atlas's own, not as your message", (await req("GET", "/api/history")).json.messages.some((m) => m.role === "event" && /started a work session on its own/.test(m.text)) && !(await req("GET", "/api/history")).json.messages.some((m) => m.role === "user" && /Sort the open to-dos/.test(m.text)));
    const sr = await req("POST", "/api/send", { text: "what are you doing?" });
    ok("your message stops a self-started session", sr.status === 409 && /stopping now/.test(sr.json.error), sr.body);
    for (let i = 0; i < 30 && (await req("GET", "/api/session")).json.current; i++) await sleep(250);
    ok("and it ends", !(await req("GET", "/api/session")).json.current);
    decide = { nothing_worth_doing: false, actions: [{ kind: "work_session", why: "again", goal: "Another long job that needs many steps please", minutes: 10 }] };
    await sleep(800);
    v = await manualTick(6);
    ok("only one self-started session a day", /limit of 1 self-started/.test(v.ticks[0].actions[0].outcome), JSON.stringify(v.ticks[0].actions[0]));
    ok("no server errors in phase 1", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
    srv.kill(); await sleep(800);

    // ---- phase 2: only the trusted to-do list is observed, so a to-do change runs on its own
    calls.length = 0; // his own ideas ask first unless the person allows them (trust.js); here they do
    seedTrust = { kinds: { idea_todo: { level: 2 } } };
    ok("phase 2 server is up", await start({ startupDelayMinutes: 0, everyMinutes: 600, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, searchOnObserve: false, curiosity: false, maxPingsPerDay: 1,
      feeds: [{ title: "To-dos", slug: "TODOIST_FILTER_TASKS", args: { query: "today | overdue" }, show: ["content"], empty: "Nothing due.", limit: 10 }] }));
    decide = { nothing_worth_doing: false, actions: [{ kind: "tool", why: "prep", slug: "TODOIST_CREATE_TASK", args: { content: "Bring insurance card to dentist" } }, { kind: "notify", why: "a", text: "First ping of the day." }] };
    v = await waitTicks(1);
    const c2 = execs("TODOIST_CREATE_TASK").pop();
    ok("with only trusted data observed, a yellow change runs on its own", c2 && c2.args.content === "Bring insurance card to dentist" && v.ticks[0].actions[0].tier === "yellow", JSON.stringify(v.ticks[0].actions[0]));
    ok("and is reported in the chat", (await req("GET", "/api/history")).json.messages.some((m) => m.role === "event" && /Atlas did this on its own: .*Bring insurance card/.test(m.text)));
    decide = { nothing_worth_doing: false, actions: [{ kind: "notify", why: "b", text: "Second ping of the day." }] };
    v = await manualTick(2);
    ok("the daily heartbeat ping cap holds", /daily limit of 1/.test(v.ticks[0].actions[0].outcome), JSON.stringify(v.ticks[0].actions[0]));
    // a limit of 0 means none (not "use the default")
    const H2 = require(path.join(APP, "heartbeat.js")), sent = [];
    const h2 = H2({ settings: () => ({ on: true, maxPingsPerDay: 0, maxActions: 3, quietStart: "00:00", quietEnd: "00:00", feeds: [], searchOnObserve: false, curiosity: false }), stateFile: path.join(TMP, "hb3.json"),
      blocked: () => null, interrupted: () => false, emit: () => {}, log: () => {}, connected: () => false, trusted: () => true, context: () => ({}), catalog: async () => [], webOn: () => false,
      journal: { questions: () => [], reflect: async () => ({}) }, notify: (t) => sent.push(t), system: () => "",
      ask: async (m, schema) => JSON.stringify(schema.properties.noticed ? { noticed: ["x"], hypotheses: [], candidate_actions: [] } : { nothing_worth_doing: false, actions: [{ kind: "notify", why: "x", text: "Should never be sent." }] }) });
    const r0 = await h2.tick("manual");
    ok("maxPingsPerDay 0 means no heartbeat pings at all", !sent.length && /daily limit of 0/.test(r0.actions[0].outcome), JSON.stringify(r0.actions));
    decide = { nothing_worth_doing: true, actions: [] };
    v = await manualTick(3);
    ok("curiosity off and nothing to do: a quiet tick", v.ticks[0].summary === "Nothing worth doing." && !calls.some((x) => x.curious), v.ticks[0].summary);
    ok("no server errors in phase 2", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
