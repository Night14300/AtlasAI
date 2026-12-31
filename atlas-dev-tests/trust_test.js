// The Trust Protocol in Atlas (README 102), with the real server, a pretend model and pretend services: which kind an action is, cards
// with Approve / Not now / Wrong, what lowers and raises a level, his own ideas, own and other people's events, and a damaged file.
// Run with: bash sandbox.sh trust_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3158, DATA = path.join(APP, "data"), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-trust-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 700))); };
const T = require(path.join(APP, "trust.js"));

// ---- which kind an action is
for (const [want, a] of [["todo_add", { slug: "TODOIST_CREATE_TASK", toolkit: "todoist", tier: "yellow" }], ["todo_finish", { slug: "TODOIST_CLOSE_TASK", toolkit: "todoist", tier: "yellow" }], ["todo_change", { slug: "TODOIST_UPDATE_TASK", toolkit: "todoist", tier: "yellow" }], ["event_add", { slug: "GOOGLECALENDAR_CREATE_EVENT", toolkit: "googlecalendar", tier: "yellow" }], ["event_change", { slug: "GOOGLECALENDAR_PATCH_EVENT", toolkit: "googlecalendar", tier: "yellow" }],
  ["mail_tidy", { slug: "GMAIL_CREATE_EMAIL_DRAFT", toolkit: "gmail", tier: "yellow" }], ["music", { slug: "SPOTIFY_PAUSE_PLAYBACK", toolkit: "spotify", tier: "yellow" }], ["idea_todo", { slug: "TODOIST_CREATE_TASK", toolkit: "todoist", tier: "yellow", self: true }], ["idea_event", { slug: "GOOGLECALENDAR_CREATE_EVENT", toolkit: "googlecalendar", tier: "yellow", self: true }],
  ["other", { slug: "NOTION_CREATE_PAGE", toolkit: "notion", tier: "yellow" }], ["other", { slug: "SPOTIFY_PAUSE_PLAYBACK", toolkit: "spotify", tier: "yellow", self: true }], ["send", { slug: "GMAIL_SEND_EMAIL", toolkit: "gmail", tier: "red" }], ["delete", { slug: "TODOIST_DELETE_TASK", toolkit: "todoist", tier: "red" }], ["people", { slug: "GOOGLECALENDAR_CREATE_EVENT", toolkit: "googlecalendar", tier: "red", reason: "it involves other people (attendees)" }], ["other", { slug: "X_FROB", toolkit: "x", tier: "red" }]]) ok("kind of " + a.slug + (a.self ? " (own idea)" : "") + " is " + want, T.kindOf(a) === want, T.kindOf(a));
const me = { creator: { self: true }, organizer: { self: true } }, own = (d) => T.ownEvents(d);
ok("events the person made in their own calendar are their own words", own({ accessRole: "owner", items: [me, me] }) && own({ accessRole: "owner", items: [] }) && own({ items: [Object.assign({ ownCalendar: true }, me)] }));
ok("invitations, others' calendars, mail events and anything unclear are not", !own({ accessRole: "owner", items: [me, { creator: { email: "x@example.com" }, organizer: { self: true } }] }) && !own({ accessRole: "reader", items: [me] }) && !own({ items: [me] }) && !own({ accessRole: "owner", items: [Object.assign({ eventType: "fromGmail" }, me)] }) && !own({ accessRole: "owner", items: [Object.assign({ ownCalendar: false }, me)] }) && !own(null) && !own({ text: "x" }));
ok("a to-do somebody else added counts as other people's text", T.othersTasks({ tasks: [{ user_id: "1", added_by_uid: "2" }] }) && !T.othersTasks({ tasks: [{ user_id: "1", added_by_uid: "1" }, { content: "x" }] }));
ok("guests are noticed", T.hasGuests({ attendees: [{ self: true }, { email: "x@example.com" }] }) && T.hasGuests({ organizer: { email: "x@example.com" } }) && !T.hasGuests({ attendees: [{ self: true }], organizer: { self: true } }));

function req(method, p, body) { return new Promise((res, rej) => { const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j }); }); }); r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end(); }); }
const execs = (s) => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec === s);
let decide = { nothing_worth_doing: true, actions: [] };
require("./mock_base.js")({
  port: 11558,
  once: (b) => { const p = (b.format && b.format.properties) || {}; if (p.noticed) return JSON.stringify({ noticed: ["x"], hypotheses: [], candidate_actions: [] }); if (p.actions) return JSON.stringify(decide); if (p.did) return JSON.stringify({ did: "x", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] }); return "ok"; },
  stream: (b, c) => {
    const u = String(([...c.msgs].reverse().find((m) => m.role === "user" && !/^(SYSTEM|ASK GATE)/.test(String(m.content))) || {}).content || ""), t = c.last.role === "tool" ? String(c.last.content) : "", add = /add a task to (\w+)/.exec(u);
    if (/claim it: add bread to my to-do list/.test(u)) return c.say("I've added bread to your to-do list.");
    if (add) return t ? c.say(/did NOT happen/.test(t) ? "It's waiting for your OK." : "Added it.") : c.call("run_tool", { slug: "TODOIST_CREATE_TASK", arguments: { content: add[1] } });
    if (/rename standup/.test(u)) return /Update event|OK|Done/.test(t) ? c.say("Okay.") : t ? c.call("run_tool", { slug: "GOOGLECALENDAR_UPDATE_EVENT", arguments: { event_id: "ev1", summary: "Daily check-in" } }) : c.call("run_tool", { slug: "GOOGLECALENDAR_FIND_EVENT", arguments: { query: "standup" } });
    c.say("Okay.");
  }
});
const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json"); let srv = null, out = "";
async function boot() {
  try { srv && srv.kill(); } catch (e) { /* gone */ } await sleep(600); out = "";
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d)); let up = false;
  for (let i = 0; i < 40 && !up; i++) { await sleep(300); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  for (let i = 0; i < 20; i++) { const c = (await req("GET", "/api/composio/status?refresh=1")).json; if (c && (c.connected || []).length >= 3) break; await sleep(300); } return up;
}
(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11558", port: PORT, voicePort: 5158, notesDir: "trust_vault", webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { startupDelayMinutes: 600, everyMinutes: 600, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, searchOnObserve: false, curiosity: false, maxPingsPerDay: 10, feeds: [{ title: "To-dos", slug: "TODOIST_FILTER_TASKS", args: { query: "today" }, show: ["content"], empty: "Nothing due." }] }, journal: { quietSeconds: 6000, idleMinutes: 6000 }, board: { on: false }, queue: { on: false }, askGate: { on: false }, honesty: { critic: false, positions: false } }));
    const world = (x) => fs.writeFileSync(FAKE_STATE, JSON.stringify(Object.assign({ connected: ["todoist", "googlecalendar", "gmail"] }, x))); world({});
    ok("server is up", await boot(), out.slice(-300));
    const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(120); if (!(await req("GET", "/api/state")).json.busy) return; } };
    const hist = async () => (await req("GET", "/api/history")).json.messages, say = async (t) => { await req("POST", "/api/send", { text: t }); await sleep(250); await idle(); await sleep(60); return (await hist()).filter((m) => m.role === "assistant").pop() || {}; };
    const pings = async () => (await req("GET", "/api/pings")).json.pings.filter((p) => p.status === "open"), answer = async (p, choice) => { const r = await req("POST", "/api/pings/" + p.id + "/answer", { choice }); await sleep(350); return r; };
    const view = async () => (await req("GET", "/api/trust")).json, k = async (n) => (await view()).kinds.find((x) => x.kind === n), set = (kind, level) => req("POST", "/api/trust", { kind, level }), n = () => execs("TODOIST_CREATE_TASK").length;

    let v = await view(); const lv = Object.fromEntries(v.kinds.map((x) => [x.kind, x.level]));
    ok("he starts at: asked-for changes done and told, own ideas ask, the rest always asks", lv.todo_add === 2 && lv.event_change === 2 && lv.mail_tidy === 2 && lv.idea_todo === 1 && lv.idea_event === 1 && lv.send === 1 && lv.other === 1 && lv.read === 3, JSON.stringify(lv));
    ok("what isn't connected isn't listed", !("music" in lv) && !("home" in lv));
    let m = await say("add a task to paint"); const act = ((m.receipts || []).find((r) => r.act) || {}).act;
    ok("something asked for happens at once, with a receipt that can be marked wrong", n() === 1 && !!act && (await pings()).length === 0, JSON.stringify(m.receipts));
    let r = await req("POST", "/api/trust/wrong", { id: act }); ok("That was wrong: one level down, once", r.status === 200 && (await k("todo_add")).level === 1 && (await req("POST", "/api/trust/wrong", { id: act })).status === 409 && (await k("todo_add")).mistakes === 1 && (await k("todo_add")).target === 20);
    ok("the reply remembers it was marked", (await hist()).some((x) => (x.receipts || []).some((y) => y.act === act && y.wrong)));
    m = await say("add a task to weed"); let p = await pings();
    ok("now it asks, with Approve, Not now and Wrong", n() === 1 && p.length === 1 && p[0].options.join() === "Approve,Not now,Wrong" && /haven't let Atlas/.test(p[0].detail), JSON.stringify(p));
    await answer(p[0], "Approve"); ok("Approve does it and counts", n() === 2 && (await k("todo_add")).run === 1, JSON.stringify(await k("todo_add")));
    await say("add a task to rake"); await answer((await pings())[0], "Not now"); ok("Not now does nothing and changes nothing", n() === 2 && (await k("todo_add")).run === 1 && (await k("todo_add")).mistakes === 1);
    await say("add a task to mow"); r = await answer((await pings())[0], "Decline"); ok("an older page's Decline means Not now", r.status === 200 && (await k("todo_add")).run === 1 && n() === 2);
    await say("add a task to dig"); await answer((await pings())[0], "Wrong"); ok("Wrong does nothing and counts as a mistake", n() === 2 && (await k("todo_add")).run === 0 && (await k("todo_add")).mistakes === 2);

    await set("todo_add", 2); m = await say("add a task to sand"); await req("POST", "/api/rate", { id: m.id, rating: "bad" }); await req("POST", "/api/rate", { id: m.id, rating: "" }); await req("POST", "/api/rate", { id: m.id, rating: "bad" });
    ok("a Bad rating takes one level, once", (await k("todo_add")).level === 1 && (await k("todo_add")).mistakes === 3);
    await set("todo_add", 2); await say("add a task to iron"); await say("No, I said fold, not iron"); p = await pings();
    ok("a correction in words brings one question, and changes nothing by itself", p.length === 1 && /^Should I count that as a mistake: .*iron/.test(p[0].text) && (await k("todo_add")).level === 2, JSON.stringify(p));
    await say("that's wrong"); ok("it is asked once", (await pings()).length === 1); await answer(p[0], "Yes, count it"); ok("yes to it takes a level", (await k("todo_add")).level === 1);
    await set("todo_add", 2); await say("add a task to knit"); await say("wrong day"); await answer((await pings())[0], "No"); ok("no to it leaves the level", (await k("todo_add")).level === 2);

    await set("todo_add", 1); await say("add a task to bake"); await answer((await pings())[0], "Approve"); const run0 = (await k("todo_add")).run; await say("claim it: add bread to my to-do list");
    ok("claiming something that didn't happen starts the count over", run0 === 1 && (await k("todo_add")).run === 0, run0 + " " + JSON.stringify(await k("todo_add")));

    world({}); let x = execs("GOOGLECALENDAR_UPDATE_EVENT").length; await say("rename standup please"); p = await pings();
    ok("after events he can't tell are the person's own, a change is a card at level 2 too", p.length === 1 && execs("GOOGLECALENDAR_UPDATE_EVENT").length === x && (await k("event_change")).level === 2, JSON.stringify(p));
    await answer(p[0], "Approve"); ok("that card counts for changing events", (await k("event_change")).approved === 1 && execs("GOOGLECALENDAR_UPDATE_EVENT").length === x + 1);
    world({ ownEvents: true }); await say("rename standup please"); ok("after the person's own events he does it and tells", (await pings()).length === 0 && execs("GOOGLECALENDAR_UPDATE_EVENT").length === x + 2);

    // his own ideas
    const tick = async (task) => { decide = { nothing_worth_doing: false, actions: [{ kind: "tool", why: "x", slug: "TODOIST_CREATE_TASK", args: { content: task } }] }; const c = (await req("GET", "/api/heartbeat")).json.ticks.length; await req("POST", "/api/heartbeat", { action: "tick" }); for (let i = 0; i < 60; i++) { await sleep(200); const h = (await req("GET", "/api/heartbeat")).json; if (h.ticks.length > c && !h.running) return h.ticks[0]; } };
    await set("todo_add", 2); let c0 = n(); await tick("Own idea one"); p = await pings(); ok("his own idea is a card, whatever he may do when asked", n() === c0 && p.length === 1 && /own idea/.test(p[0].detail), JSON.stringify(p));
    await answer(p[0], "Approve"); ok("and it is earned apart", (await k("idea_todo")).run === 1 && (await k("todo_add")).run === 0 && n() === c0 + 1);
    await set("idea_todo", 2); await tick("Own idea two"); ok("allowed, he does it and says so", n() === c0 + 2 && (await hist()).some((y) => y.role === "event" && /on its own: .*Own idea two/.test(y.text) && (y.acts || []).length === 1));
    await say("that was a mistake"); p = await pings(); ok("correcting that in words asks about it too", p.length === 1 && /Own idea two/.test(p[0].text)); await answer(p[0], "No");

    // the off switch, ceilings
    await req("POST", "/api/heartbeat", { action: "stop" }); c0 = n(); await say("add a task to hike"); p = await pings(); ok("with the off switch on, everything asks", n() === c0 && p.length === 1 && /off switch/.test(p[0].detail), JSON.stringify(p)); await answer(p[0], "Not now"); await req("POST", "/api/heartbeat", { action: "start" });
    ok("nothing goes past its ceiling", (await set("send", 2)).status === 400 && (await set("other", 2)).status === 400 && (await set("todo_add", 3)).status === 400 && (await set("read", 1)).status === 400 && (await set("__proto__", 1)).status === 400);

    await sleep(500); // settings are saved with a short delay
    // asking for more freedom
    const file = path.join(DATA, "trust.json"), saved = JSON.parse(fs.readFileSync(file, "utf8")); saved.kinds.todo_add = { level: 1, run: 9, days: ["2027-1-1", "2027-1-2"], approved: 9 }; try { srv.kill(); } catch (e) { /* gone */ } await sleep(500); fs.writeFileSync(file, JSON.stringify(saved)); await boot();
    await say("add a task to swim"); await answer((await pings())[0], "Approve"); p = await pings(); ok("ten in a row over three days bring one card", p.length === 1 && /^Let me add to-dos you ask for/.test(p[0].text) && p[0].options.join() === "Approve,Not now" && (await k("todo_add")).level === 1, JSON.stringify(p));
    await answer(p[0], "Approve"); ok("only the yes raises it", (await k("todo_add")).level === 2);

    // a damaged file, and reset
    srv.kill(); await sleep(500); fs.writeFileSync(file, "{oops"); await boot(); v = await view(); ok("a damaged file means asking, not the starting levels", v.kinds.every((y) => y.kind === "read" || y.level === 1) && fs.readdirSync(DATA).some((f) => /^trust\.json\.damaged-/.test(f)), JSON.stringify(v.kinds.map((y) => y.level)));
    await set("event_add", 2); await req("POST", "/api/trust/reset", {}); ok("reset puts everything back to asking", (await view()).kinds.every((y) => y.kind === "read" || y.level === 1));
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(path.join(APP, "trust_vault"), { recursive: true, force: true }); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
})();
