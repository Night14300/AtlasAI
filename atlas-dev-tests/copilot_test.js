// Phases 1-4 inside the real server, with a fake model and the fake Composio SDK: forget / update_memory, receipts and the
// reply's action trace, date arguments sent back to fix, an empty reply asked again, a tool call written as text, answer
// buttons in the chat, the misses log and lessons, clean tool use kept as training data, /api/health, and per-skill trust.
// Run with: bash sandbox.sh copilot_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3144, VAULT_NAME = "copilot_vault", VAULT = path.join(APP, VAULT_NAME);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-copilot-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const execs = () => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec);
const memNote = () => { try { return fs.readFileSync(path.join(VAULT, "Atlas Memory.md"), "utf8"); } catch (e) { return ""; } };

let lastSys = "", lastOpts = null;
const QWEN = "qwen4:35b-a3b-q4_K_M";
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const nextDow = (dow) => { const d = new Date(); d.setDate(d.getDate() + (((dow - d.getDay() + 7) % 7) || 7)); return ymd(d); };
const realUser = (c) => String(([...c.msgs].reverse().find((m) => m.role === "user" && !/^(SYSTEM|ASK GATE)/.test(String(m.content))) || {}).content || "");
require("./mock_base.js")({
  port: 11544, models: [{ name: "llama3.1:8b", size: 4.9e9 }, { name: QWEN, size: 3.6e10 }],
  once: (b) => { const p = (b.format && b.format.properties) || {}; if (p.did) return JSON.stringify({ did: "x", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] }); if (p.already_done) return JSON.stringify({ already_done: true, ways: [], cheapest: "", needs_info: false, escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" }); return "ok"; },
  stream: (b, c) => {
    lastSys = c.sys; lastOpts = { model: b.model, temperature: (b.options || {}).temperature, think: b.think };
    const u = realUser(c), lastTool = c.last.role === "tool" ? String(c.last.content) : "", note = /^SYSTEM NOTE/.test(String(c.last.content || ""));
    if (/forget the aisle/.test(u)) return c.call("forget", { fact: "aisle seats on trains" });
    // Memory claims with no tool behind them (Qwen 4, 2026-12-29)
    const checked = /^SYSTEM CHECK/.test(String(c.last.content || ""));
    if (/drop the window seats/.test(u)) return checked ? c.call("forget", { fact: "window seats on planes" }) : c.say("Done \u2014 I removed \"Prefers window seats on planes\" from memory.");
    if (/stubborn forget/.test(u)) return c.say("Done \u2014 that's removed from memory.");
    if (/note in your memory that teal/.test(u)) return checked ? c.call("remember", { fact: "Likes teal", category: "Preferences" }) : c.say("Done. I've saved that you like teal.");
    if (/note that green is best/.test(u)) return checked ? c.call("remember", { fact: "Favorite color is green", category: "Preferences" }) : c.say("Done \u2014 saved \"Favorite color is green\" to memory under Preferences.");
    // A follow-up to a calendar answer that never said "event" or "meeting"
    if (/anything on for tomorrow/.test(u)) return lastTool ? c.say("Yes, one thing: a planning review at 10.") : c.call("run_tool", { slug: "GOOGLECALENDAR_FIND_EVENT", arguments: { query: "review" } });
    if (/^and today\?/i.test(u)) return lastTool ? c.say("RESULT two things.") : checked ? c.call("run_tool", { slug: "GOOGLECALENDAR_FIND_EVENT", arguments: { query: "standup" } }) : c.say("Today came back with nothing.");
    if (/forget zebras/.test(u)) return c.call("forget", { fact: "zebras at the zoo" });
    if (/theo is a pilot/.test(u)) return c.call("update_memory", { old: "Theo works as a chef", fact: "Cousin Theo is a pilot" });
    if (/remember maya/.test(u)) return c.call("remember", { fact: "Sister Maya is a nurse", category: "People" });
    if (/calendar today/.test(u)) {
      if (/^Not run: timeMin/.test(lastTool)) return c.call("run_tool", { slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: new Date().toISOString().slice(0, 10) + "T00:00:00-08:00" } });
      if (lastTool) return c.say("You have a standup and lunch today.");
      return c.call("run_tool", { slug: "GOOGLECALENDAR_EVENTS_LIST", arguments: { timeMin: 1734153600000 } });
    }
    if (/say something empty/.test(u)) return note ? c.say("Here I am.") : c.raw("");
    if (/leak a thought/.test(u)) return note ? c.say("The answer.") : c.raw(":thought \u9a71\u52a8 I need to know the owner first.");
    if (/start with thought/.test(u)) return c.say("Thought you might like this: the answer.");
    if (/say only slashes/.test(u)) return note ? c.say("Here it is.") : c.raw("//");
    if (/add ink as text/.test(u)) return lastTool ? c.say("Added it.") : c.raw('luna-run-tool {"slug":"TODOIST_CREATE_TASK","arguments":{"content":"Buy printer ink"}} [state:happy] Added.');
    if (/pencil in coffee/.test(u)) {
      const thu = nextDow(4), fri = nextDow(5);
      if (/^Not run: start_datetime/.test(lastTool)) return c.call("run_tool", { slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: { summary: "Coffee", start_datetime: thu + "T08:30:00-08:00", end_datetime: thu + "T09:00:00-08:00" } });
      if (lastTool) return c.say("Added coffee on Thursday.");
      return c.call("run_tool", { slug: "GOOGLECALENDAR_CREATE_EVENT", arguments: { summary: "Coffee", start_datetime: fri + "T08:30:00-08:00", end_datetime: fri + "T09:00:00-08:00" } });
    }
    if (/add milk to my to-do list/.test(u)) {
      if (/^SYSTEM CHECK/.test(String(c.last.content || ""))) return c.call("run_tool", { slug: "TODOIST_CREATE_TASK", arguments: { content: "Milk" } });
      if (lastTool) return c.say("Added milk.");
      return c.say("I've added milk to your to-do list.");
    }
    // "I've checked your calendar..." with no lookup (2026-12-20): one hidden nudge, then the real search
    if (/when is the made-up concert/.test(u)) {
      if (/^SYSTEM CHECK: you said you checked/.test(String(c.last.content || ""))) return c.call("run_tool", { slug: "GOOGLECALENDAR_FIND_EVENT", arguments: { query: "concert" } });
      if (lastTool) return c.say("It's on your calendar.");
      return c.say("I've checked your calendar and your Todoist tasks, and I also searched your emails, but I couldn't find anything about it.");
    }
    if (/stubborn lookup claim/.test(u)) return c.say("I looked through your calendar and there is nothing there.");
    if (/ask me to pick/.test(u)) return c.call("ask_user", { question: "Which one?", options: ["Red", "Blue"] });
    if (/add a task to water/.test(u)) return lastTool ? c.say("Added it.") : c.call("run_tool", { slug: "TODOIST_CREATE_TASK", arguments: { content: "Water the plants" } });
    if (/rename standup/.test(u)) {
      if (/Update event|approval|Waiting/i.test(lastTool)) return c.say("Done.");
      if (lastTool) return c.call("run_tool", { slug: "GOOGLECALENDAR_UPDATE_EVENT", arguments: { event_id: "ev1", summary: "Daily check-in" } });
      return c.call("run_tool", { slug: "GOOGLECALENDAR_FIND_EVENT", arguments: { query: "standup" } });
    }
    c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function boot(seedTraces) {
  try { srv && srv.kill(); } catch (e) { /* gone */ } await sleep(600);
  if (seedTraces) { const L = []; for (let i = 0; i < 25; i++) L.push(JSON.stringify({ ts: Date.now() - i * 60000, id: "seed" + i, user: "add to my calendar", trace: [{ name: "run_tool", args: { slug: "GOOGLECALENDAR_CREATE_EVENT" }, result: "ok" }], reply: "Added." })); fs.appendFileSync(path.join(APP, "data", "tool-traces.jsonl"), L.join("\n") + "\n"); }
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
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11544", port: PORT, voicePort: 5144, notesDir: VAULT_NAME, webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { quietSeconds: 6000, idleMinutes: 6000 }, board: { on: false }, queue: { on: false } }));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"] }));
    ok("server is up", await boot(false), out.slice(-300));
    const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (t) => { await req("POST", "/api/send", { text: t }); await sleep(300); await idle(); const h = (await req("GET", "/api/history")).json.messages; return h.filter((m) => m.role === "assistant").pop() || {}; };

    // memory: forget, update_memory, no match, remember with a receipt and a trace
    for (const f of ["Prefers aisle seats on trains", "Cousin Theo works as a chef"]) await req("POST", "/api/memory", { action: "add", text: f, category: "Other" });
    let m = await say("please forget the aisle seats thing");
    ok("forget removes the matching fact", !/aisle/i.test(memNote()) && /theo/i.test(memNote()), memNote());
    ok("forget shows a receipt", (m.receipts || []).some((r) => r.kind === "done" && /Removed from memory/.test(r.text)), JSON.stringify(m.receipts));
    m = await say("theo is a pilot now");
    ok("update_memory changes the fact in place", /Cousin Theo is a pilot/.test(memNote()) && !/chef/.test(memNote()), memNote());
    await req("POST", "/api/memory", { action: "add", text: "Prefers window seats on planes", category: "Other" });
    m = await say("drop the window seats one");
    ok("a false 'removed from memory' is caught and the fact is really removed", !/window/i.test(memNote()) && (m.trace || []).some((t) => t.name === "forget"), memNote() + " | " + m.text);
    m = await say("stubborn forget");
    ok("a false 'removed' that is repeated is replaced with the truth", /didn't actually remove that/.test(m.text), m.text);
    m = await say("note that green is best");
    ok("'Done, saved to memory' without 'I' is caught and really saved", /green/i.test(memNote()) && (m.trace || []).some((t) => t.name === "remember"), memNote() + " | " + m.text);
    m = await say("note in your memory that teal is nice");
    ok("a false save that never says 'memory' is caught when the person asked for one", /teal/i.test(memNote()) && (m.trace || []).some((t) => t.name === "remember"), memNote() + " | " + m.text);
    await say("anything on for tomorrow?"); m = await say("And today?");
    ok("a follow-up to a calendar answer must look again", /RESULT two things/.test(m.text), m.text);
    ok("other models keep their own temperature", lastOpts.model === "llama3.1:8b" && lastOpts.temperature === undefined, JSON.stringify(lastOpts));
    await req("POST", "/api/model", { model: QWEN }); await say("hello there");
    ok("Qwen 4 chats at temperature 0.6 with light thinking", lastOpts.model === QWEN && lastOpts.temperature === 0.6 && lastOpts.think === "low", JSON.stringify(lastOpts));
    await req("POST", "/api/model", { model: "llama3.1:8b" });
    m = await say("forget zebras");
    ok("forget with no match changes nothing and says what is closest", /Nothing was changed: no memory matched/.test(m.text) && /Cousin Theo is a pilot/.test(m.text), m.text);
    m = await say("remember maya");
    ok("remember gives a receipt", (m.receipts || []).some((r) => /Saved to memory: Sister Maya is a nurse/.test(r.text)), JSON.stringify(m.receipts));
    ok("the reply's trace shows remember really ran (so later turns see it)", (m.trace || []).some((t) => t.name === "remember"), JSON.stringify(m.trace));

    // dates: a timestamp is sent back to fix, and only the fixed call runs
    const e0 = execs().length;
    m = await say("what's on my calendar today");
    const ev = execs().slice(e0).filter((x) => x.exec === "GOOGLECALENDAR_EVENTS_LIST");
    ok("a timestamp date is refused before it runs, and the fixed call runs once", ev.length === 1 && typeof ev[0].args.timeMin === "string" && /T00:00:00/.test(ev[0].args.timeMin), JSON.stringify(ev));

    // empty reply: asked once more
    m = await say("say something empty");
    ok("an empty reply is asked again instead of going silent", m.text === "Here I am.", m.text);
    m = await say("say only slashes");
    ok("a reply with no words (just \"//\") is asked again too", m.text === "Here it is.", m.text);
    m = await say("leak a thought");
    ok("a leaked thinking block (\":thought ... I need to...\") is never shown; asked again", m.text === "The answer.", m.text);
    m = await say("start with thought");
    ok("a real reply starting with \"Thought\" is kept", /^Thought you might like this/.test(m.text), m.text);

    // a tool call written as text still runs
    const e1 = execs().length;
    m = await say("add ink as text");
    ok("a call written as text ('luna-run-tool {...}') runs for real", execs().slice(e1).some((x) => x.exec === "TODOIST_CREATE_TASK" && x.args.content === "Buy printer ink"), JSON.stringify(execs().slice(e1)));

    // the weekday the person said must match the date sent
    const e2 = execs().length;
    m = await say("pencil in coffee this Thursday at 8:30am");
    const cr = execs().slice(e2).filter((x) => x.exec === "GOOGLECALENDAR_CREATE_EVENT");
    ok("a date on the wrong weekday is sent back, and only the Thursday one is created", cr.length === 1 && cr[0].args.start_datetime.indexOf(nextDow(4)) === 0, JSON.stringify(cr));
    ok("the model left out the time zone (hidden among the optional inputs), so this PC's zone was filled in", cr.length === 1 && cr[0].args.timezone === Intl.DateTimeFormat().resolvedOptions().timeZone, JSON.stringify(cr));

    // "I've added it" with no tool call: the repaired claim check makes Atlas really do it
    const e3 = execs().length;
    m = await say("add milk to my to-do list");
    ok("a false 'I've added' about the to-do list is caught and the task really gets added", execs().slice(e3).some((x) => x.exec === "TODOIST_CREATE_TASK" && x.args.content === "Milk"), m.text + " | " + JSON.stringify(execs().slice(e3)));
    ok("and the catch is in the misses log", (await req("GET", "/api/misses")).json.misses.some((x) => x.kind === "claimed_change"));

    // "I checked your calendar" with no lookup: Atlas is sent to really look
    const e4 = execs().length;
    m = await say("when is the made-up concert");
    ok("a claimed calendar check that never happened is caught and the calendar really gets searched", execs().slice(e4).some((x) => x.exec === "GOOGLECALENDAR_FIND_EVENT") && /on your calendar/.test(m.text || ""), m.text + " | " + JSON.stringify(execs().slice(e4)));
    ok("and that catch is in the misses log", (await req("GET", "/api/misses")).json.misses.some((x) => x.kind === "claimed_lookup"));
    m = await say("stubborn lookup claim");
    ok("a claimed check that still never happens is replaced by an honest line", /didn't manage to check your calendar/.test(m.text || "") && !/nothing there/.test(m.text || ""), m.text);

    // composio change receipt
    m = await say("add a task to water the plants");
    ok("an outside change gets a done receipt", (m.receipts || []).some((r) => r.kind === "done" && /Todoist/.test(r.text)), JSON.stringify(m.receipts));

    // answer buttons in the chat
    m = await say("ask me to pick a color");
    ok("a question carries its answer buttons into the chat", m.ask && m.ask.length === 1 && m.ask[0].options.join() === "Red,Blue", JSON.stringify(m.ask));
    if (m.ask) { const r = await req("POST", "/api/pings/" + m.ask[0].id + "/answer", { choice: "Blue" }); ok("answering from the chat answers the card", r.status === 200 && r.json.ping && r.json.ping.answer === "Blue" || r.status === 200, r.body.slice(0, 200)); }

    // misses, lessons, health, training data
    const mi = (await req("GET", "/api/misses")).json.misses.map((x) => x.kind);
    ok("the misses log has the empty reply", mi.indexOf("empty_reply") >= 0, mi.join());
    await sleep(61000); // lessons are cached for a minute
    await say("hello there");
    ok("the system prompt carries lessons from recent misses", /Lessons from your own recent mistakes[^]*empty/.test(lastSys), lastSys.slice(-600));
    const h = (await req("GET", "/api/health")).json;
    ok("health reports the model, services, heartbeat and today's misses", h && h.model.online && h.services.connected.length === 3 && h.heartbeat && h.misses.today >= 1 && typeof h.upSeconds === "number", JSON.stringify(h).slice(0, 400));
    const tr = (await req("GET", "/api/training-export?kind=tools")).body.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    ok("clean tool use is exported as training examples", tr.some((x) => x.messages.some((mm) => mm.tool_calls && mm.tool_calls[0].function.name === "remember")) && tr.some((x) => JSON.stringify(x).indexOf("TODOIST_CREATE_TASK") >= 0), tr.length + " examples");
    ok("a reply a check had to fix is not training data", !tr.some((x) => JSON.stringify(x).indexOf("say something empty") >= 0));

    // trust: off -> a change after reading the calendar needs approval
    let sk = (await req("GET", "/api/skills")).json;
    ok("skills start untrusted with trust off", sk.trust.on === false && sk.skills.memory.level !== "trusted", JSON.stringify(sk));
    let p0 = ((await req("GET", "/api/pings")).json.pings || []).length, x0 = execs().length;
    await say("rename standup to daily check-in");
    ok("trust off: renaming after reading the calendar asks for approval", ((await req("GET", "/api/pings")).json.pings || []).length > p0 && !execs().slice(x0).some((x) => x.exec === "GOOGLECALENDAR_UPDATE_EVENT"), JSON.stringify(execs().slice(x0)));
    // trust on with 25 clean calendar uses -> the calendar is trusted and its own update runs
    ok("server restarts with calendar history", await boot(true));
    sk = (await req("POST", "/api/skills", { on: true })).json;
    ok("the calendar becomes trusted after enough clean uses, and trust can be switched on", sk.trust.on === true && sk.skills.calendar.level === "trusted", JSON.stringify(sk.skills.calendar));
    x0 = execs().length;
    await say("rename standup to daily check-in");
    ok("trust on: a trusted skill updates its own event without asking", execs().slice(x0).some((x) => x.exec === "GOOGLECALENDAR_UPDATE_EVENT"), JSON.stringify(execs().slice(x0)));
    sk = (await req("POST", "/api/skills", { on: false })).json;
    ok("trust switches back off", sk.trust.on === false);
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
