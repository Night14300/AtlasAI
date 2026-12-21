// Direct controls (../TOOLS_PLAN.md) inside the real server, with a fake model and the fake Composio SDK: the calendar
// tools are offered and named in the prompt, read the calendar for a day / a moment / by words, add an event with the
// date worked out in code, change and cancel events found by words (approval, nothing runs), say plainly when nothing
// matches, count as a real lookup for the honesty checks, leave a receipt, and disappear with chat.direct off.
// Run with: bash sandbox.sh direct_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3175, VAULT_NAME = "direct_vault", VAULT = path.join(APP, VAULT_NAME);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-direct-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 700))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, text: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const execs = () => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec);
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const nextDow = (dow) => { const d = new Date(); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7)); return d; }; // "friday": today counts
const realUser = (c) => String(([...c.msgs].reverse().find((m) => m.role === "user" && !/^(SYSTEM|ASK GATE)/.test(String(m.content))) || {}).content || "");

let lastSys = "", lastTools = [];
require("./mock_base.js")({
  port: 11575,
  once: (b) => { const p = (b.format && b.format.properties) || {}; if (p.did) return JSON.stringify({ did: "x", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] }); if (p.already_done) return JSON.stringify({ already_done: true, ways: [], cheapest: "", needs_info: false, escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" }); return "ok"; },
  stream: (b, c) => {
    lastSys = c.sys; lastTools = (b.tools || []).map((t) => t.function && t.function.name);
    const u = realUser(c), lastTool = c.last.role === "tool" ? String(c.last.content) : "";
    const step = (args, name) => (lastTool ? c.say("RESULT: " + lastTool) : c.call(name || "calendar_find", args));
    if (/^dt day/.test(u)) return step({ when: "tomorrow" });
    if (/^dt moment/.test(u)) return step({ when: "tomorrow at 10:30" });
    if (/^dt words/.test(u)) return step({ search: "lunch" });
    if (/^dt add guests/.test(u)) return step({ title: "Call with Priya", start: "friday 9am", guests: ["priya@example.com"] }, "calendar_add");
    if (/^dt add/.test(u)) return step({ title: "Dentist", start: "friday 3pm", minutes: 45, place: "Made-up Dental" }, "calendar_add");
    if (/^dt bad time/.test(u)) return step({ title: "Thing", start: "whenever works" }, "calendar_add");
    if (/^dt shift/.test(u)) return step({ which: "planning review", shift_minutes: 60 }, "calendar_change");
    if (/^dt nothing/.test(u)) return step({ which: "dentist cleaning" }, "calendar_delete");
    if (/^dt cancel/.test(u)) return step({ which: "lunch with Sam" }, "calendar_delete");
    if (/^tt today/.test(u)) return step({}, "todo_find");
    if (/^tt search/.test(u)) return step({ search: "rent" }, "todo_find");
    if (/^tt overdue/.test(u)) return step({ show: "overdue" }, "todo_find");
    if (/^tt add/.test(u)) return step({ task: "Buy printer ink", due: "friday", priority: "urgent" }, "todo_add");
    if (/^tt done/.test(u)) return step({ which: "call mom" }, "todo_done");
    if (/^tt change/.test(u)) return step({ which: "pay rent", due: "friday" }, "todo_change");
    if (/^tt none/.test(u)) return step({ which: "walk the dog" }, "todo_done");
    if (/^tt delete/.test(u)) return step({ which: "pay rent" }, "todo_delete");
    if (/^et find/.test(u)) return step({}, "email_find");
    if (/^et from/.test(u)) return step({ from: "Sam" }, "email_find");
    if (/^et read/.test(u)) return step({ which: "Sam's email" }, "email_read");
    if (/^et draft noaddr/.test(u)) return step({ to: "Priya", body: "Hi Priya" }, "email_draft");
    if (/^et draft/.test(u)) return step({ reply_to: "Sam", body: "Friday works for me!" }, "email_draft");
    if (/^et send/.test(u)) return step({ to: "jo@example.com", subject: "Hello", body: "Just testing." }, "email_send");
    if (/^mt now/.test(u)) return step({}, "music_now");
    if (/^mt pause/.test(u)) return step({ action: "pause" }, "music_control");
    if (/^mt vol/.test(u)) return step({ action: "volume", volume: 20 }, "music_control");
    if (/^mt play/.test(u)) return step({ search: "paper comets" }, "music_play");
    if (/^tr time/.test(u)) return step({ to: "Cafe Nero", from: "12 Made-Up Lane" }, "travel_time");
    if (/^gt list/.test(u)) return step({ repo: "made-up-robot" }, "github_find");
    if (/^gt issue/.test(u)) return step({ repo: "made-up-robot", title: "LED blinks twice at startup" }, "github_issue");
    if (/^rt guess/.test(u)) return step({ slug: "GMAIL_READ_EMAIL", arguments: { which: "Sam" } }, "run_tool");
    if (/^rt nothing/.test(u)) return step({ slug: "GMAIL_FROBNICATE", arguments: {} }, "run_tool");
    if (/^dt honest/.test(u)) return lastTool ? c.say("I checked your calendar: the planning review is tomorrow.") : c.call("calendar_find", { when: "tomorrow" });
    c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function boot(settingsObj) {
  try { srv && srv.kill(); } catch (e) { /* gone */ } await sleep(800);
  fs.writeFileSync(setFile, JSON.stringify(settingsObj));
  out = "";
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  for (let i = 0; i < 20; i++) { const c = (await req("GET", "/api/composio/status?refresh=1")).json; if (c && (c.connected || []).length >= 3) break; await sleep(500); }
  return up;
}
(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data")); fs.rmSync(VAULT, { recursive: true, force: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11575", port: PORT, voicePort: 5175, notesDir: VAULT_NAME, webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail", "google_maps", "spotify", "github"] }));
    const base = { heartbeat: { on: false }, journal: { quietSeconds: 6000, idleMinutes: 6000 }, board: { on: false }, queue: { on: false }, sandbox: { on: false } };
    ok("server is up", await boot(base), out.slice(-300));
    const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (t) => { await req("POST", "/api/send", { text: t }); await sleep(300); await idle(); const h = (await req("GET", "/api/history")).json.messages; return h.filter((m) => m.role === "assistant").pop() || {}; };

    let m = await say("dt day");
    ok("the four calendar tools are offered to the model", ["calendar_find", "calendar_add", "calendar_change", "calendar_delete"].every((n) => lastTools.indexOf(n) >= 0), lastTools.join(","));
    ok("the prompt names them for Google Calendar and sends only other things to find_tools", /Call these tools directly[^\n]*\n(- [^\n]*\n)*- Google Calendar: calendar_find, calendar_add, calendar_change, calendar_delete\n/.test(lastSys) && /Use find_tools only for something those tools can't do\./.test(lastSys) && !/To use [^\n]*: call find_tools/.test(lastSys), (lastSys.match(/OUTSIDE SERVICES[\s\S]{0,900}/) || [""])[0]);
    const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
    let e = execs().filter((x) => x.exec === "GOOGLECALENDAR_EVENTS_LIST").pop();
    ok("\"tomorrow\" becomes tomorrow's range in code, local time with its offset", e && e.args.timeMin.indexOf(ymd(tmr) + "T00:00:00") === 0 && /[+-]\d\d:\d\d$/.test(e.args.timeMin), JSON.stringify(e));
    ok("the answer lists tomorrow's event as a readable line with weekday, time and id", /Planning review/.test(m.text) && new RegExp(tmr.toLocaleDateString("en-US", { weekday: "long" })).test(m.text) && /10:00 AM to 11:00 AM/.test(m.text) && /\[id ev3\]/.test(m.text) && !/Lunch with Sam/.test(m.text), m.text);

    m = await say("dt moment");
    ok("a moment (\"tomorrow at 10:30\") says busy, and with what", /At 10:30 AM: BUSY with Planning review/.test(m.text), m.text);

    m = await say("dt words");
    e = execs().filter((x) => x.exec === "GOOGLECALENDAR_FIND_EVENT").pop();
    ok("words search with the service's own find tool", e && e.args.query === "lunch" && /Lunch with Sam/.test(m.text) && /at Cafe Nero/.test(m.text), JSON.stringify(e) + " | " + m.text);

    let x0 = execs().length;
    m = await say("dt add");
    e = execs().slice(x0).find((x) => x.exec === "GOOGLECALENDAR_CREATE_EVENT");
    const fri = nextDow(5);
    ok("calendar_add works out \"friday 3pm\" and the end from minutes, in local time", e && e.args.start_datetime.indexOf(ymd(fri) + "T15:00:00") === 0 && e.args.end_datetime.indexOf(ymd(fri) + "T15:45:00") === 0 && e.args.summary === "Dentist", JSON.stringify(e));
    ok("the time zone is filled in, and inputs the tool doesn't have are dropped and told", e && e.args.timezone && !("location" in e.args) && /couldn't take the place/.test(m.text), JSON.stringify(e) + " | " + m.text);
    ok("an added event leaves a done receipt", (m.receipts || []).some((r) => r.kind === "done" && /Calendar/.test(r.text)), JSON.stringify(m.receipts));

    x0 = execs().length;
    m = await say("dt add guests");
    ok("guests make it an invitation: an approval, nothing created", !execs().slice(x0).some((x) => x.exec === "GOOGLECALENDAR_CREATE_EVENT") && /approval/i.test(m.text), m.text);

    x0 = execs().length;
    m = await say("dt bad time");
    ok("a time it can't read is sent back plainly, nothing created", !execs().slice(x0).some((x) => x.exec === "GOOGLECALENDAR_CREATE_EVENT") && /isn't a day or time I can read/.test(m.text), m.text);

    x0 = execs().length;
    m = await say("dt shift");
    const upd = execs().slice(x0).find((x) => /GOOGLECALENDAR_(UPDATE|PATCH)_EVENT/.test(x.exec));
    const startKey = upd && (upd.args.start_time || upd.args.start_datetime);
    ok("calendar_change finds \"planning review\" by words and moves it an hour (or asks first)", (upd && upd.args.event_id === "ev3" && startKey.indexOf(ymd(tmr) + "T11:00:00") === 0) || (!upd && /approval/i.test(m.text) && /Planning review/.test(m.text)), JSON.stringify(upd) + " | " + m.text);

    x0 = execs().length;
    m = await say("dt nothing");
    ok("nothing matching: says so plainly, nothing asked or deleted", /No event matches "dentist cleaning"/.test(m.text) && !execs().slice(x0).some((x) => /DELETE/.test(x.exec)) && !/approval/i.test(m.text), m.text);

    x0 = execs().length;
    m = await say("dt cancel");
    ok("calendar_delete finds lunch with Sam and asks for approval (red), nothing deleted", !execs().slice(x0).some((x) => /DELETE/.test(x.exec)) && /RED action|approval/i.test(m.text) && /Lunch with Sam|Delete event/i.test(m.text), m.text);

    // ---- to-dos (T3)
    m = await say("tt today");
    ok("the five to-do tools are offered and named in the prompt for Todoist", ["todo_find", "todo_add", "todo_done", "todo_change", "todo_delete"].every((n) => lastTools.indexOf(n) >= 0) && /- Todoist: todo_find, todo_add, todo_done, todo_change, todo_delete/.test(lastSys), lastTools.join(","));
    ok("todo_find (default) lists today's and overdue tasks, overdue marked, with ids", /Pay rent - due [^\n]*\[id t1\]/.test(m.text) && /Call mom - due [^\n]* - OVERDUE/.test(m.text), m.text);
    m = await say("tt search rent");
    ok("todo_find by words finds only the matching task", /Pay rent/.test(m.text) && !/Call mom/.test(m.text), m.text);
    m = await say("tt overdue");
    ok("todo_find overdue shows only late tasks", /Call mom/.test(m.text) && !/Pay rent/.test(m.text), m.text);
    x0 = execs().length;
    m = await say("tt add");
    e = execs().slice(x0).find((x) => x.exec === "TODOIST_CREATE_TASK");
    ok("todo_add passes the words for the due date and turns \"urgent\" into Todoist's priority 4", e && e.args.content === "Buy printer ink" && e.args.due_string === "friday" && e.args.priority === 4 && /Added to the to-do list: Buy printer ink/.test(m.text), JSON.stringify(e) + " | " + m.text);
    x0 = execs().length;
    m = await say("tt done");
    e = execs().slice(x0).find((x) => x.exec === "TODOIST_CLOSE_TASK");
    ok("todo_done finds \"call mom\" by words and checks it off", e && e.args.task_id === "t2" && /Checked off: Call mom/.test(m.text), JSON.stringify(e) + " | " + m.text);
    x0 = execs().length;
    m = await say("tt change");
    e = execs().slice(x0).find((x) => x.exec === "TODOIST_UPDATE_TASK");
    ok("todo_change finds \"pay rent\" and moves its due date", e && e.args.task_id === "t1" && e.args.due_string === "friday", JSON.stringify(e) + " | " + m.text);
    x0 = execs().length;
    m = await say("tt none");
    ok("no matching task: says so, nothing checked off", /No open task matches "walk the dog"/.test(m.text) && !execs().slice(x0).some((x) => x.exec === "TODOIST_CLOSE_TASK"), m.text);
    x0 = execs().length;
    m = await say("tt delete");
    ok("todo_delete asks for approval, nothing deleted", !execs().slice(x0).some((x) => x.exec === "TODOIST_DELETE_TASK") && /approval|RED action/i.test(m.text), m.text);

    // ---- email, music, travel, GitHub (T4)
    m = await say("et find");
    ok("every direct tool is offered with all six services connected", ["email_find", "email_read", "email_draft", "email_send", "music_now", "music_control", "music_play", "travel_time", "github_find", "github_issue"].every((n) => lastTools.indexOf(n) >= 0), lastTools.join(","));
    e = execs().filter((x) => x.exec === "GMAIL_FETCH_EMAILS").pop();
    ok("email_find (no words) reads the recent inbox without promotions, as readable lines with ids", e && /in:inbox/.test(e.args.query) && /-category:promotions/.test(e.args.query) && /From Sam Lee <sam@example.com>[^\n]*"Lunch\?"[^\n]*\[id m1\]/.test(m.text) && m.text.split("\n").length < 20, JSON.stringify(e) + " | " + m.text.slice(0, 400));
    m = await say("et from");
    e = execs().filter((x) => x.exec === "GMAIL_FETCH_EMAILS").pop();
    ok("email_find from someone writes Gmail's from: search", e && /from:Sam/.test(e.args.query) && /Sam Lee/.test(m.text), JSON.stringify(e));
    m = await say("et read");
    ok("email_read finds Sam's email by words and returns its whole text", execs().some((x) => x.exec === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID" && x.args.message_id === "m1") && /lunch on Friday at noon/.test(m.text) && /Subject: Lunch\?/.test(m.text), m.text);
    x0 = execs().length;
    m = await say("et draft");
    e = execs().slice(x0).find((x) => x.exec === "GMAIL_CREATE_EMAIL_DRAFT");
    // reading Sam's email (other people's words) first means the draft needs approval, like any change after reading them
    ok("email_draft as a reply: address from Sam's email, \"Re:\" subject; a draft or (after reading his email) an approval, never sent", ((e && e.args.recipient_email === "sam@example.com" && e.args.subject === "Re: Lunch?" && /NOT sent/.test(m.text)) || (!e && /approval/i.test(m.text) && /recipient_email: sam@example.com, subject: Re: Lunch\?/.test(m.text))) && !execs().slice(x0).some((x) => /SEND|REPLY_TO/.test(x.exec)), JSON.stringify(e) + " | " + m.text);
    x0 = execs().length;
    m = await say("et draft noaddr");
    ok("no address for a name: says so and asks, nothing drafted", /don't have an email address for "Priya"/.test(m.text) && !execs().slice(x0).some((x) => x.exec === "GMAIL_CREATE_EMAIL_DRAFT"), m.text);
    x0 = execs().length;
    m = await say("et send");
    ok("email_send only asks for approval; nothing is sent", !execs().slice(x0).some((x) => /GMAIL_SEND_EMAIL/.test(x.exec)) && /approval|RED action/i.test(m.text), m.text);
    m = await say("mt now");
    ok("music_now says the song, artist, device and volume", /Playing: "Midnight Circuit" by The Made-Up Band, on Desk speaker at volume \d+%/.test(m.text), m.text);
    x0 = execs().length;
    m = await say("mt pause");
    ok("music_control pause pauses", execs().slice(x0).some((x) => x.exec === "SPOTIFY_PAUSE_PLAYBACK") && /paused/.test(m.text), m.text);
    x0 = execs().length;
    m = await say("mt vol");
    ok("music_control volume sets 20%", execs().slice(x0).some((x) => x.exec === "SPOTIFY_SET_PLAYBACK_VOLUME" && x.args.volume_percent === 20), JSON.stringify(execs().slice(x0)));
    x0 = execs().length;
    m = await say("mt play");
    ok("music_play searches and plays the first song found", execs().slice(x0).some((x) => x.exec === "SPOTIFY_SEARCH_FOR_ITEM") && execs().slice(x0).some((x) => x.exec === "SPOTIFY_START_RESUME_PLAYBACK" && JSON.stringify(x.args.uris) === '["spotify:track:madeup1"]') && /Paper Comets/.test(m.text), JSON.stringify(execs().slice(x0)) + " | " + m.text);
    m = await say("tr time");
    e = execs().filter((x) => x.exec === "GOOGLE_MAPS_GET_ROUTE").pop();
    ok("travel_time gives minutes and miles", e && e.args.origin_address === "12 Made-Up Lane" && e.args.destination_address === "Cafe Nero" && /about 25 minutes in current traffic, 13 miles/.test(m.text), JSON.stringify(e) + " | " + m.text);
    m = await say("gt list");
    e = execs().filter((x) => x.exec === "GITHUB_LIST_REPOSITORY_ISSUES").pop();
    ok("github_find works out the owner from the repo name and lists its issues", e && e.args.owner === "test-user" && e.args.repo === "made-up-robot" && /#3 Wheel motor stalls on carpet/.test(m.text), JSON.stringify(e) + " | " + m.text);
    x0 = execs().length;
    m = await say("gt issue");
    const gi = execs().slice(x0).find((x) => x.exec === "GITHUB_CREATE_AN_ISSUE");
    ok("github_issue (public) asks for approval first, with the owner filled in", !gi && /approval|RED action/i.test(m.text), JSON.stringify(gi) + " | " + m.text);

    m = await say("rt guess");
    ok("run_tool with a made-up Gmail slug and email_read's inputs runs email_read and says so", /done with email_read/.test(m.text) && /lunch on Friday at noon/.test(m.text), m.text);
    m = await say("rt nothing");
    ok("a made-up slug it can't place names the direct tools instead of a dead end", /There is no tool called GMAIL_FROBNICATE\. For Gmail call these directly: email_find, email_read, email_draft, email_send/.test(m.text), m.text);

    m = await say("dt honest");
    const mi = (await req("GET", "/api/misses")).json.misses.map((x) => x.kind);
    ok("calendar_find counts as really looking: \"I checked your calendar\" is not flagged", /planning review/.test(m.text) && mi.indexOf("claimed_lookup") < 0, mi.join(",") + " | " + m.text);

    // the switch: chat.direct off -> the tools are gone and the prompt sends the calendar through find_tools again
    ok("server restarts with chat.direct off", await boot(Object.assign({}, base, { chat: { direct: false } })), out.slice(-300));
    await say("hello there");
    ok("with chat.direct off the calendar tools are not offered", lastTools.indexOf("calendar_find") < 0 && lastTools.indexOf("find_tools") >= 0, lastTools.join(","));
    ok("and the prompt sends Google Calendar through find_tools", /To use [^\n]*Google Calendar[^\n]*: call find_tools/.test(lastSys) && !/calendar_find/.test(lastSys), (lastSys.match(/OUTSIDE SERVICES[\s\S]{0,700}/) || [""])[0]);
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
