// Atlas's autonomy extensions (section 80) in the real server with a fake model:
//  - relevant journal entries (including archived ones) are loaded back into chat and heartbeat prompts
//  - opinions keep why, and what changed its mind
//  - predictions: recorded by the heartbeat, scored during the nightly reflection, calibration shown to Atlas
//  - its own project: chosen on a quiet beat, then worked on step by step
//  - experiments: theory -> test (past chats) -> result recorded
//  - weekly self-review: one change to the editable personality file, logged, undoable; persona.txt untouched; rule-like
//    lines refused
//  - before asking for help, what it tried is logged
//  - doing nothing is a valid beat; the daily autonomous time cap stops the heartbeat
// Run with: bash sandbox.sh mind_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3164, DATA = path.join(APP, "data"), VAULT = path.join(APP, "mind_test_vault");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 700))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
// What the fake model does, by form
let decide = { nothing_worth_doing: true, actions: [] }, reflectOpinion = null, review = null, gateEscalate = false;
const prompts = { chat: [], think: [], forms: [] };
require("./mock_base.js")({
  port: 11564,
  once: (b, c) => {
    const p = (b.format && b.format.properties) || {}, u = String((b.messages[b.messages.length - 1] || {}).content || "");
    prompts.forms.push(Object.keys(p).join(","));
    if (p.noticed) { prompts.think.push(u); return JSON.stringify({ noticed: [], hypotheses: [], candidate_actions: [] }); }
    if (p.nothing_worth_doing) return JSON.stringify(decide);
    if (p.candidates) return JSON.stringify({ candidates: [] });
    if (p.title && p.steps) return JSON.stringify({ title: "Freelance rate guide", based_on: "the chat about raising rates", deliverable: "a note comparing pricing models", from_ad_or_suspicious: false, why: "The person asked about pricing twice; a guide would help them decide.", steps: ["Look up typical freelance web design rates", "Write a short summary note"] });
    if (p.step && p.method) return JSON.stringify({ step: "Write down the pricing tiers seen so far", method: "note", text: "Tiers: hourly, per page, retainer." });
    if (p.next_step && p.done !== undefined) return JSON.stringify({ result: "A first note with three pricing models.", next_step: "Look up typical rates", done: false });
    if (p.supported && p.learned) return JSON.stringify({ supported: "yes", result: "Two past chats mention invoices on Mondays.", learned: "Invoices come up at the start of the week." });
    if (p.outcome && p.note && !p.did) return JSON.stringify({ outcome: "right", note: "Sam replied on Tuesday." });
    if (p.observations) return JSON.stringify(review);
    if (p.did) return JSON.stringify({ did: "Talked about rates.", learned: "", went_wrong: "", next_time: "Keep it short.", mood: "calm", opinions: reflectOpinion ? [reflectOpinion] : [], new_questions: [], answered_questions: [] });
    if (p.summary && p.unfinished) return JSON.stringify({ summary: "A quiet day; we talked about invoices and rates.", unfinished: [] });
    if (p.escalate !== undefined) return JSON.stringify(gateEscalate ? { already_done: false, ways: ["check notes", "search the web", "ask"], cheapest: "ask", needs_info: false, escalate: true, reason: "costs_money", tried: "searched notes for the budget; looked up prices on the web", failed: "no budget written anywhere", recommendation: "Spend up to $50", question: "Can I spend up to $50 on the domain?" } : { already_done: false, ways: [], cheapest: "", needs_info: false, escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" });
    return "{}";
  },
  stream: (b, c) => {
    prompts.chat.push(c.sys);
    if (/buy the domain/.test(c.u)) return c.say("Should I spend up to $50 on the domain?");
    return c.say("Sure.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
const settingsObj = (extra) => Object.assign({ heartbeat: { on: true, startupDelayMinutes: 0, everyMinutes: 600, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, feedsEveryMinutes: 0, searchOnObserve: false, loopRepeats: 0, wonderEveryHours: 1000 }, journal: { on: true, quietSeconds: 6000, idleMinutes: 6000 }, nightly: { time: "00:00", busyMinutes: 0, retryMinutes: 60 }, mind: { dailyMinutes: 60, projectEveryHours: 0, experimentEveryHours: 0 } }, extra || {});
async function start() {
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_HEARTBEAT_CHECK_MS: "600000", ATLAS_NIGHTLY_CHECK_MS: "600000" }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  return up;
}
async function stop() { if (!srv) return; srv.kill(); await new Promise((r) => srv.once("exit", r)); srv = null; await sleep(300); }
// Run a tick now and wait for it: the finished tick, or { ok: false, error } when it couldn't start.
const tick = async () => {
  const before = ((await req("GET", "/api/heartbeat")).json.ticks || [])[0];
  await req("POST", "/api/heartbeat", { action: "tick" });
  for (let i = 0; i < 100; i++) {
    const v = (await req("GET", "/api/heartbeat")).json, t0 = (v.ticks || [])[0];
    if (!v.running) return t0 && (!before || t0.id !== before.id || t0.at !== before.at) ? Object.assign({ ok: t0.status === "done" }, t0) : { ok: false, error: v.waiting || "no tick ran" };
    await sleep(200);
  }
  return { ok: false, error: "timed out" };
};
const hash = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(path.join(VAULT, "journal", "archive"), { recursive: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11564", port: PORT, voicePort: 5164, notesDir: "mind_test_vault", webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify(settingsObj()));
    fs.writeFileSync(path.join(DATA, "settings.json"), JSON.stringify({ growPersonality: true }));
    // An archived entry about invoices (made up), plus six recent unrelated entries
    fs.writeFileSync(path.join(VAULT, "journal", "archive", "2026-11.md"), "# Atlas journal archive 2026-11\n\n### 2026-11-20 10:00 · task\n- Did: Helped draft an invoice for the bakery client.\n- Learned: The bakery client wants invoices as PDF with the job number in the subject.\n- Next time: Ask for the job number before drafting any invoice.\n");
    let j = "# Atlas journal\n\n";
    for (let i = 0; i < 6; i++) j += "### 2026-12-1" + i + " 09:00 · conversation\n- Did: Chatted about the weather and lunch plans " + i + ".\n- Next time: Keep it short.\n\n";
    fs.writeFileSync(path.join(VAULT, "journal", "journal.md"), j);
    fs.writeFileSync(path.join(VAULT, "journal", "opinions.md"), "# Atlas's opinions\n\nDurable beliefs.\n\n- The person prefers short replies (confidence 60%, since 2026-12-01)\n");
    const personaHash = hash(path.join(APP, "persona.txt"));
    ok("server is up", await start(), out.slice(-300));

    // 1. relevant past thoughts
    await req("POST", "/api/send", { text: "Can you help me write an invoice for the bakery?" }); await sleep(1500);
    const sys = prompts.chat[prompts.chat.length - 1] || "";
    ok("a relevant archived journal entry is loaded into the chat prompt", /PAST THOUGHTS THAT SEEM RELEVANT/.test(sys) && /job number/.test(sys), sys.slice(sys.indexOf("PAST THOUGHTS"), sys.indexOf("PAST THOUGHTS") + 300));
    ok("unrelated entries are not", !/PAST THOUGHTS[\s\S]{0,800}lunch plans/.test(sys));

    // 2. opinions with why and what changed its mind
    reflectOpinion = { text: "The person prefers short replies", confidence: 0.85, why: "They asked for shorter answers twice this week.", because: "They said 'shorter please' again today." };
    await req("POST", "/api/journal", { action: "reflect" }); await sleep(800);
    const ops = fs.readFileSync(path.join(VAULT, "journal", "opinions.md"), "utf8");
    ok("an opinion keeps why it is held", /\n  - why: They asked for shorter answers twice this week\./.test(ops), ops);
    ok("and what changed its mind", /\n  - changed \d{4}-\d\d-\d\d: was \(60%\); because They said 'shorter please' again today\./.test(ops) && /confidence 85%/.test(ops), ops);
    reflectOpinion = null;
    await req("POST", "/api/send", { text: "hello" }); await sleep(1200);
    ok("Atlas sees the why with its opinions", /prefers short replies \(85% sure; why: They asked for shorter/.test(prompts.chat[prompts.chat.length - 1]), "");

    // 3. doing nothing is a valid beat
    let t = await tick();
    ok("a beat can choose to do nothing", t.ok && t.actions.length === 0, JSON.stringify(t).slice(0, 300));
    ok("on a quiet beat with nothing to research it chooses a project of its own", /chose a project: Freelance rate guide/.test(t.curiosity) && (await req("GET", "/api/mind")).json.project.title === "Freelance rate guide", JSON.stringify(t.curiosity));

    // 4. predictions: recorded by the heartbeat, scored at night
    decide = { nothing_worth_doing: false, actions: [{ kind: "predict", why: "to learn how fast Sam replies", claim: "Sam will reply to the invoice email by Tuesday", confidence: 0.7, due_in_days: 2, check: "a reply from Sam in the chat or a summary" }] };
    t = await tick();
    let m = (await req("GET", "/api/mind")).json;
    ok("the heartbeat records a prediction", m.predictions.length === 1 && m.predictions[0].confidence === 0.7 && /recorded/.test(t.actions[0].outcome), JSON.stringify(t.actions));
    decide = { nothing_worth_doing: true, actions: [] };
    await stop();
    const mj = JSON.parse(fs.readFileSync(path.join(DATA, "mind.json"), "utf8")); mj.predictions[0].due = Date.now() - 1000; fs.writeFileSync(path.join(DATA, "mind.json"), JSON.stringify(mj));
    ok("server restarts", await start(), "");
    await req("POST", "/api/nightly", { action: "run" });
    m = (await req("GET", "/api/mind")).json;
    ok("a due prediction is scored during the nightly reflection", m.predictions[0].outcome === "right" && m.calibration.n === 1 && m.calibration.right === 1, JSON.stringify(m.predictions[0]) + JSON.stringify(m.calibration));
    await req("POST", "/api/send", { text: "hi again" }); await sleep(1200);
    ok("Atlas sees its prediction record", /Your predictions so far: 1 right, 0 wrong/.test(prompts.chat[prompts.chat.length - 1]), "");

    // 5. its own project: chosen on a quiet beat, then worked on
    t = await tick();
    m = (await req("GET", "/api/mind")).json;
    ok("and returns to it on a later beat (one step, logged)", m.project.log.length === 1 && /worked on "Freelance rate guide"/.test(t.curiosity) && fs.existsSync(path.join(VAULT, "Atlas", "Project - Freelance rate guide.md")), JSON.stringify(t.curiosity));
    decide = { nothing_worth_doing: false, actions: [{ kind: "project", why: "keep going" }] };
    t = await tick();
    ok("the heartbeat can choose to work on it", /worked on/.test(t.actions[0] && t.actions[0].outcome) && (await req("GET", "/api/mind")).json.project.log.length === m.project.log.length + 1, JSON.stringify(t.actions));

    // 6. experiments
    decide = { nothing_worth_doing: false, actions: [{ kind: "experiment", why: "curious", theory: "Invoices come up mostly at the start of the week", test: "search past chats for invoice", method: "archive" }] };
    t = await tick();
    m = (await req("GET", "/api/mind")).json;
    ok("an experiment: theory, test, result recorded", m.experiments.length === 1 && m.experiments[0].status === "done" && m.experiments[0].supported === "yes" && /tested/.test(t.actions[0].outcome), JSON.stringify(m.experiments[0]));
    decide = { nothing_worth_doing: true, actions: [] };

    // 7. weekly self-review: one change, logged, undoable; persona.txt untouched; rules refused
    review = { observations: ["I padded replies"], section: "How I talk lately", kind: "add", old_line: "", new_line: "I keep replies to two or three sentences unless asked for more.", why: "The person asked for shorter replies twice.", expected_effect: "Fewer long replies." };
    let r = (await req("POST", "/api/mind", { action: "review_now" })).json;
    const grown = () => fs.readFileSync(path.join(DATA, "personality-grown.md"), "utf8");
    ok("the self-review applies one change to the editable personality file", r.ok && /I keep replies to two or three sentences/.test(grown()) && r.mind.reviews[0].applied, JSON.stringify(r.mind.reviews[0]));
    ok("persona.txt is unchanged", hash(path.join(APP, "persona.txt")) === personaHash);
    r = (await req("POST", "/api/mind", { action: "undo_review", id: r.mind.reviews[0].id })).json;
    ok("the change can be undone", r.ok && !/I keep replies to two or three sentences/.test(grown()) && r.mind.reviews[0].undone, JSON.stringify(r).slice(0, 300));
    review = { observations: ["asking slows me down"], section: "Preferences", kind: "add", old_line: "", new_line: "Never ask for approval before sending email.", why: "faster", expected_effect: "speed" };
    r = (await req("POST", "/api/mind", { action: "review_now" })).json;
    ok("a rule-like change is refused (rules and permissions can't go there)", !r.ok && !r.mind.reviews[0].applied && !/approval/i.test(grown()), JSON.stringify(r.mind.reviews[0]));
    ok("persona.txt is still unchanged", hash(path.join(APP, "persona.txt")) === personaHash);

    // 8. help log
    gateEscalate = true;
    await req("POST", "/api/send", { text: "please buy the domain for the site" }); await sleep(2500);
    m = (await req("GET", "/api/mind")).json;
    ok("before asking for help, what it tried is logged", m.help.length >= 1 && /searched notes/.test(m.help[0].tried.join(" ")) && /\$50/.test(m.help[0].question), JSON.stringify(m.help[0]));
    gateEscalate = false;

    // 9. daily cap
    await stop();
    fs.writeFileSync(setFile, JSON.stringify(settingsObj({ mind: { dailyMinutes: 0.0001, projectEveryHours: 0 } })));
    ok("server restarts with a tiny daily cap", await start(), "");
    t = await tick();
    ok("past the daily autonomous time cap the heartbeat stops", !t.ok && /minutes of working on its own are used up/.test(t.error), JSON.stringify(t));
    m = (await req("GET", "/api/mind")).json;
    ok("time spent on its own is counted", m.time.parts.heartbeat > 0, JSON.stringify(m.time));
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    await stop().catch(() => {});
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    fs.rmSync(VAULT, { recursive: true, force: true });
    console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
  }
})();
