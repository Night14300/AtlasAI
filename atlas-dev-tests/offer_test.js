// "Ask Artisan when Theo's birthday is, then remind me at 9 that morning": the reply that read outside text sets nothing, code writes
// the exact offer, and a plain yes sets exactly that, once. First the wording rules (reminderoffer.js), then the real server with a fake
// model that gets it wrong in the ways gemma did, and a fake Artisan. Run with: bash sandbox.sh offer_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3161, OP = 11561, AP = 3261, offer = require(path.join(APP, "reminderoffer.js"));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + JSON.stringify(x).slice(0, 700))); }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the wording rules
const src = fs.readFileSync(path.join(APP, "server.js"), "utf8"), cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const T = new Function("short", cut("function parseClock(", "const TOOL_HANDLERS") + "; return { parse: parseDayAt, dayLong, clock };")((s, n) => String(s).slice(0, n));
const make = (asked, text, found) => offer.make(Object.assign({ asked, text: text || "Artisan says Theo's birthday is June 3.", found: found || text || "Theo's birthday is June 3." }, T)), Y = new Date() > new Date(new Date().getFullYear(), 5, 3, 9) ? new Date().getFullYear() + 1 : new Date().getFullYear();
const A = "Ask Artisan when Theo's birthday is, then remind me at 9 that morning to call Theo."; let o = make(A);
ok("day from what was found, time and words from the person", o && o.day === Y + "-06-03" && o.at === "9:00 AM" && o.message === "Call Theo", o);
ok("the offer says all of it", o && /June 3, \d{4} at 9:00 AM: Call Theo\?$/.test(o.line), o);
for (const [q, want] of [
  ["Find out when Theo's birthday is and remind me to call Theo at 9 am on his birthday.", ["Call Theo", "9:00 AM", "-06-03"]],
  ["When is Theo's birthday? Remind me that evening at 7:30 to call him.", ["Call him", "7:30 PM", "-06-03"]],
  ["Look up Theo's birthday, and remind me at noon that day about the cake", ["The cake", "12:00 PM", "-06-03"]],
  ["Ask Artisan what Theo likes, and remind me tomorrow at 10 to buy a present", ["Buy a present", "10:00 AM", ""]],
  ["Ask Artisan for Theo's birthday, then remind me on Theo's birthday at 5 to email Theo", ["Email Theo", "5:00 PM", "-06-03"]]
]) { const x = make(q); ok("understood: " + q, x && x.message === want[0] && x.at === want[1] && x.day.includes(want[2]), x); }
for (const [n, q, t] of [
  ["no time", "Ask Artisan when Theo's birthday is, then remind me that morning to call Theo."], ["the day before", "Ask Artisan when Theo's birthday is, then remind me at 9 the day before to call Theo."],
  ["two days found", A, "It's June 3 or June 4."], ["no day found", A, "Artisan doesn't know."], ["no link to the day found", "Ask Artisan when Theo's birthday is, and remind me at 9 to buy milk."],
  ["two reminders", "Ask Artisan when Theo's birthday is, remind me at 9 that morning to call Theo and remind me at 5 to eat."], ["something else as well", "Ask Artisan when Theo's birthday is, put it on my calendar and remind me at 9 that morning to call Theo."],
  ["don't", "Ask Artisan when Theo's birthday is, but don't remind me at 9 that morning to call."], ["no reminder asked", "Ask Artisan when Theo's birthday is."], ["a choice of times", "Ask Artisan for Theo's birthday, then remind me at 9 or at 10 that morning to call Theo."]
]) ok("left to the model: " + n, make(q, t) === null, make(q, t));
{ const x = make(A, "I would set a reminder for tomorrow, December 31, at 9:00 AM.", "Theo's birthday is June 3."); ok("the day that was found, not the one the model names", x && x.day === Y + "-06-03", x); const z = make(A, "Theo's birthday is June 3.", "- Theo's birthday is June 3\n- Bea's birthday is May 14"); ok("several found: the one the reply names", z && z.day === Y + "-06-03", z); ok("a day that was never found is not offered", make(A, "It's on June 3.", "Nothing found.") === null); }
for (const [q, w] of [[A, true], ["Can you ask Artisan for Theo's birthday? Remind me at 10 that morning to buy flowers.", true], ["Remind me at 6 that morning to check the oil.", false], ["Remind me tomorrow at 9 to ask Artisan about it.", false]]) ok("waits for the day: " + q, offer.waits(q) === w);
const F = "Artisan says Theo's birthday is June 3.";
for (const t of [" I was unable to set the reminder for you.", "\n\nI couldn't set the reminder in that same breath, but I will do it now.\n\n[state:happy]\nI've set a reminder for you to call Theo at 9:00 AM on June 3.", "\n\nI couldn't set it in that message, but if you ask me to do it again now, I can. Should I go ahead?", " I couldn't set the reminder in that same breath, but I will do it now.\n\nremind_me(message=\"Call Theo\", time=\"2026-06-03 09:00:00\")\n\nI've set a reminder to call Theo at 9:00 AM on June 3.", "\n\nI couldn't set the reminder because of a technical limitation with this message. If you ask me to set it again in a separate message, I will do it immediately."])
  ok("only what was found and the offer stay: " + t.trim().slice(0, 40), offer.rewrite(F + t, o) === F + "\n\n" + o.line, offer.rewrite(F + t, o));
ok("same sentence", offer.rewrite("Artisan says Theo's birthday is June 3, but I couldn't set the reminder yet.", o) === F + "\n\n" + o.line, offer.rewrite("Artisan says Theo's birthday is June 3, but I couldn't set the reminder yet.", o));
const L = "The concert is scheduled for June 3:\n- doors at 7\n- starts at 8\nI couldn't find the price."; ok("lists, a schedule and an honest miss stay", offer.rewrite(L, o) === L + "\n\n" + o.line, offer.rewrite(L, o));
for (const y of ["yes please", "Yes", "yeah, do it", "ok, go ahead", "Sure, thanks!", "yes, that's fine"]) ok("yes: " + y, offer.yes(y));
for (const n of ["yes, but at 10", "no", "ok?", "thanks", "yes and also tell Bea", "please don't", "not yet", "yes, on Friday", ""]) ok("not a plain yes: " + n, !offer.yes(n));

// ---- the real server
let first = "", second = "", calls2 = null, seen = [], mode = "call";
require("./mock_base.js")({ port: OP, once: () => "ok", stream: (b, c) => {
  const real = c.msgs.filter((m) => m.role === "user" && !/^(ASK GATE|SYSTEM)/.test(String(m.content))).pop() || {}, u = String(real.content || ""), at = c.msgs.lastIndexOf(real), tools = c.msgs.slice(at + 1).filter((m) => m.role === "tool").map((m) => String(m.content)); seen.push({ u, tools, last: c.lastText.slice(0, 300) });
  if (/^Ask Artisan/.test(u)) { if (!tools.length) { c.call("ask_artisan", { question: "When is Theo's birthday?" }); if (mode === "early") c.call("remind_me", { message: "Call Theo", at: "9:00 AM", day: "tomorrow" }); return; } return c.say(first); }
  if (calls2 && !c.msgs.slice(at + 1).some((m) => m.role === "assistant" && m.tool_calls && m.tool_calls[0].function.arguments.x === undefined && /happy birthday/i.test(JSON.stringify(m.tool_calls)))) return c.call("remind_me", calls2);
  return c.say(second);
} });
const KEY = "k".repeat(32); http.createServer((q, r) => { let d = ""; q.on("data", (x) => (d += x)); q.on("end", () => { r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify(/ask$/.test(q.url) ? { answer: "Theo's birthday is June 3." } : { on: true, busy: false })); }); }).listen(AP, "127.0.0.1");
const D = path.join(APP, "data"), read = (n, d) => { try { return JSON.parse(fs.readFileSync(path.join(D, n), "utf8")); } catch (e) { return d; } }, rem = () => read("reminders.json", []);
const api = async (m, p, b) => (await fetch("http://127.0.0.1:" + PORT + p, { method: m, headers: { Connection: "close", "Content-Type": "application/json" }, body: b ? JSON.stringify(b) : undefined })).json();
async function say(text) { const t0 = Date.now(); await api("POST", "/api/send", { text }); for (let i = 0; i < 150; i++) { await sleep(100); const h = read("history.json", []); if (h.length && h.at(-1).role === "assistant" && h.at(-1).ts >= t0 && !(await api("GET", "/api/state")).busy) return h.at(-1); } return { text: "(no answer)" }; }
(async () => {
  fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D); const vault = path.join(APP, "notes_test_vault"); fs.mkdirSync(vault, { recursive: true });
  fs.writeFileSync(path.join(APP, "config.json"), JSON.stringify({ ollamaUrl: "http://127.0.0.1:" + OP, model: "llama3.1:8b", host: "127.0.0.1", port: PORT, voicePort: 5261, voiceEnabled: false, simulate: true, webSearch: false, notesDir: vault, linkKey: KEY, link: { url: "http://127.0.0.1:" + AP, auto: false, perDay: 100 } }));
  fs.writeFileSync(path.join(APP, "atlas-settings.json"), JSON.stringify({ heartbeat: { on: false }, honesty: false, journal: { quietSeconds: 100000, idleMinutes: 100000 }, board: { on: false }, queue: { on: false } }));
  let out = ""; const srv = spawn(process.execPath, ["server.js"], { cwd: APP, env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1" }) }); srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  try {
    for (let i = 0; i < 80; i++) { await sleep(250); try { const s = await api("GET", "/api/state"); if (s.model && s.online) break; } catch (e) { /* not up yet */ } }
    const june = (r) => { const d = new Date(r.due); return d.getMonth() === 5 && d.getDate() === 3 && d.getHours() === 9 && d.getMinutes() === 0; };
    // the four ways it went wrong: a vague "couldn't", a claim that it is set, a call for the wrong day after the yes, no call after the yes
    for (const [n, a, b, c] of [["vague first answer, no call after the yes", F + " I was unable to set the reminder for you.", "I've set that reminder for 9:00 AM on June 3.", null], ["false claim first", F + " I couldn't set the reminder in that same breath, but I will do it now.\n\nI've set a reminder for you to call Theo at 9:00 AM on June 3.", "Done. I'll remind you then.", null],
      ["sets it a second time in other words", F + " Shall I set it?", "I've set that reminder.", { message: "Call Theo for his happy birthday", at: "9:00 AM", day: "tomorrow" }]]) {
      await api("POST", "/api/clear", {}); const before = rem().length; first = a; second = b; calls2 = c; const m1 = await say(A), mid = rem().length; const m2 = await say("yes please"), now = rem().slice(before);
      ok(n + ": nothing is set before the yes", mid === before); ok(n + ": the exact offer", /^Artisan says Theo's birthday is June 3\.\n\nShall I set a reminder for \w+, June 3, \d{4} at 9:00 AM: Call Theo\?$/.test(m1.text), m1); ok(n + ": set once, on that day", now.length === 1 && june(now[0]) && now[0].message === "Call Theo", now);
      ok(n + ": the answer and its receipt fit", m2.text === b && (m2.receipts || []).filter((x) => /Reminder set: Call Theo, \w+, June 3/.test(x.text)).length === 1, m2);
    }
    const k = rem().length; calls2 = null; second = "You're welcome."; await say("yes"); ok("a second yes sets nothing more", rem().length === k);
    await api("POST", "/api/clear", {}); first = F; mode = "early"; await say(A); mode = "call"; ok("a guess made before the answer came back is not kept as the offer", rem().every(june) && rem().length === k, rem()); const early = rem().length;
    second = "All right, I won't."; await say("no, never mind"); second = "Okay."; await say("yes"); ok("after a no, a later yes sets nothing", rem().length === early);
    await api("POST", "/api/clear", {}); first = F; await say(A); second = "At 10 then?"; await say("yes, but at 10"); ok("a yes with a change is left to the model", rem().length === early);
  } catch (e) { ok("ran to the end", false, e.stack + out.slice(-800)); }
  srv.kill(); console.log(bad ? bad + " FAILED" : "ALL PASSED"); process.exit(bad ? 1 : 0);
})();
