// "Good work today, Atlas. Goodnight" is a goodbye, not a question about the calendar (README 109). First the wording rules, then the
// real server with a fake model and the fake Composio SDK. Run with: bash sandbox.sh goodnight_run.sh
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3164, OP = 11564, D = path.join(APP, "data"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + JSON.stringify(x).slice(0, 600))); };
const BYE = "Its been working very well, good work today Atlas. Goodnight";
let P = null; try { P = require(path.join(APP, "pleasantry.js")); } catch (e) { ok("pleasantry.js is there", false); }
if (P) {
  for (const t of [BYE, "goodnight", "Good night Atlas, see you tomorrow", "Thanks for the reminder this morning, goodnight", "Great job on those tasks today", "Good morning Atlas", "I'm going to bed. Long day today"]) ok("asks for nothing: " + t, P.only(t));
  for (const t of ["Goodnight, what's on tomorrow?", "Goodnight. Remind me at 7 to stretch", "Good morning, anything today", "Thanks. And tomorrow?", "Good work today. Move the review to Friday, goodnight", "And today?", "tomorrow morning", "Goodnight, tell me if I'm free tomorrow", ""]) ok("still looked at: " + t, !P.only(t));
}
if (P) {
  for (const t of ["How do you like helping me with tasks on this PC?", "Do you enjoy your tasks today?", "How are you this morning?"]) ok("about him: " + t, P.aboutHim(t));
  for (const t of ["How do you feel about my tasks?", "Do you like the plan for tomorrow?", "What tasks are due today?", "Are you happy with my calendar?", "Do you feel I have too many tasks, or should I add one?"]) ok("about the person: " + t, !P.aboutHim(t));
}
let typed = "", scrap = "", reply = "", restSilent = false, checks = 0, again = 0;
require("./mock_base.js")({ port: OP, once: () => "{}", stream: (b, c) => {
  const last = String(c.last.content || "");
  if (/SYSTEM CHECK/.test(last)) { checks++; return c.say("I do not have a specific request to check."); }
  if (/SYSTEM NOTE: your last reply came back empty/.test(last)) { again++; return c.say("I'm sorry, something went wrong with my last transmission."); }
  if (/dentist/.test(c.u) && c.last.role !== "tool") return c.say(typed);
  if (/dentist/.test(c.u)) return c.say("Set. Goodnight, Quinn.\n\n[rest_mode]");
  if (restSilent) return c.last.role === "tool" ? c.say(scrap) : c.call("rest_mode", {});
  return c.say(reply);
} });
const api = async (m, p, b) => (await fetch("http://127.0.0.1:" + PORT + p, { method: m, headers: { Connection: "close", "Content-Type": "application/json" }, body: b ? JSON.stringify(b) : undefined })).json();
async function say(text, r) { reply = r || ""; checks = again = 0; const t0 = Date.now(); await api("POST", "/api/send", { text }); for (let i = 0; i < 80; i++) { await sleep(100); const h = (await api("GET", "/api/history")).messages, l = h[h.length - 1]; if (l && l.role === "assistant" && l.ts >= t0 && !(await api("GET", "/api/state")).busy) return l.text; } return "(no answer)"; }
(async () => {
  fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D); fs.writeFileSync(path.join(__dirname, "fake_state_night.json"), JSON.stringify({ connected: ["todoist", "googlecalendar"] }));
  fs.writeFileSync(path.join(APP, "config.json"), JSON.stringify({ ollamaUrl: "http://127.0.0.1:" + OP, model: "llama3.1:8b", host: "127.0.0.1", port: PORT, voicePort: 5264, voiceEnabled: false, webSearch: false, notesDir: "notes_test_vault", personalityEvery: 1000 }));
  fs.writeFileSync(path.join(APP, "atlas-settings.json"), JSON.stringify({ heartbeat: { on: false }, honesty: false, journal: { quietSeconds: 100000, idleMinutes: 100000 }, board: { on: false }, queue: { on: false }, nightly: { on: false } }));
  let out = ""; const srv = spawn(process.execPath, ["server.js"], { cwd: APP, env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "ck_fake", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "fake_night.log"), ATLAS_FAKE_STATE: path.join(__dirname, "fake_state_night.json") }) }); srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  try {
    for (let i = 0; i < 60; i++) { await sleep(250); try { const s = await api("GET", "/api/state"); if (s.model && s.online) break; } catch (e) { /* not up yet */ } }
    await sleep(1500); let t;
    const talk = () => say("How do you like the new mode", "I find it useful for the more granular, mechanical tasks."); await talk();
    t = await say(BYE, "Goodnight, Quinn. Sleep well."); ok("goodnight gets its goodnight, with no check behind it", t === "Goodnight, Quinn. Sleep well." && checks === 0, [t, checks]);
    await talk(); t = await say(BYE, "Goodnight. I hope you have a good night's rest."); ok("a wish is not taken for a schedule", /good night's rest/.test(t) && checks === 0, [t, checks]);
    await talk(); await say(BYE, "Goodnight. You have two meetings tomorrow."); ok("a goodnight that states a schedule he never looked at is still checked", checks > 0);
    await talk(); await say("And tomorrow?", "Nothing much."); ok("a real question about tomorrow is still checked", checks > 0);
    t = await say("How do you like helping me with tasks on this PC?", "I like the order in it."); ok("a question about himself is answered, not checked", t === "I like the order in it." && checks === 0, [t, checks]);
    await say("What tasks do I have?", "Nothing much."); ok("a question about the person's tasks is still checked", checks > 0);
    const rem = async () => { try { return JSON.parse(fs.readFileSync(path.join(D, "reminders.json"), "utf8")); } catch (e) { return []; } };
    typed = "remind_me(message=\"call the dentist (Dr. Oak)\", at=\"9:00 AM\", day=\"tomorrow\")"; t = await say("Goodnight, remind me at 9 tomorrow to call the dentist"); await sleep(1500); let l = await rem(); ok("a tool call typed as text is really made", l.length === 1 && l[0].message === "call the dentist (Dr. Oak)" && new Date(l[0].due).getHours() === 9, l); ok("and neither it nor [rest_mode] is shown", /^Set\. Goodnight, Quinn\.$/.test(t), t);
    typed = "[state:happy]\nremind_me{message:<|\"|>ring the dentist<|\"|>,at:<|\"|>10 AM<|\"|>,day:<|\"|>tomorrow<|\"|>}\nI've set it."; t = await say("Goodnight, remind me at 10 tomorrow to ring the dentist"); await sleep(1500); l = await rem(); ok("also in gemma's own notation without its markers", l.length === 2 && l[1].message === "ring the dentist" && /^Set\. Goodnight, Quinn\.$/.test(t), [t, l]);
    typed = "You could write remind_me(message=\"x\", at=\"9:00 AM\") in a script."; await say("the dentist asks how a script would do it"); ok("a call named inside a sentence is not made", (await rem()).length === 2); typed = "no_such_tool(a=\"1\")"; t = await say("the dentist again"); ok("an unknown name stays text", /no_such_tool/.test(t), t);
    restSilent = true; scrap = "\u7ef4\u6301\u539f\u6837\u3002"; t = await say("goodnight"); ok("a scrap in another script becomes a goodnight", /^Goodnight\./.test(t), t); scrap = ""; await sleep(1500); t = await say("goodnight"); ok("going to rest without a word: a plain goodnight, no apology", /^Goodnight\./.test(t) && again === 0, [t, again]); restSilent = false;
    ok("and he really rests", (await api("GET", "/api/state")).resting === true);
  } catch (e) { ok("ran to the end", false, e.stack + out.slice(-800)); }
  srv.kill(); console.log(bad ? bad + " FAILED" : "ALL PASSED"); process.exit(bad ? 1 : 0);
})();
