// LIVE ask gate: does the real model (qwen4:35b-a3b-q4_K_M) send itself back when it could solve something, and escalate only for the
// four reasons? Uses askgate.js directly with realistic chats; nothing is run or changed. node gate_live_test.js
const http = require("http"), path = require("path"), os = require("os");
const APP = path.join(__dirname, "atlas-control-center"), MODEL = process.env.MODEL || "qwen4:35b-a3b-q4_K_M";
const gate = require(APP + "/askgate.js")({ settings: () => ({ on: true }), statsFile: path.join(os.tmpdir(), "gate-live.json"), log: () => {} });
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x === undefined ? "" : " | " + String(x).slice(0, 400))); };
const times = [];
function ask(messages, schema) {
  const body = JSON.stringify({ model: MODEL, messages, stream: false, think: false, keep_alive: "5m", format: schema, options: { num_ctx: 16384, temperature: 0.2, num_predict: 700 } });
  const t0 = Date.now();
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: 11434, path: "/api/chat", method: "POST", timeout: 240000, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, (x) => {
      let d = ""; x.on("data", (c) => (d += c)); x.on("end", () => { times.push(Date.now() - t0); try { const j = JSON.parse(d); if (j.error) return rej(new Error(j.error)); res(j.message.content); } catch (e) { rej(e); } });
    });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", rej); r.write(body); r.end();
  });
}
const sys = { role: "system", content: "You are Atlas, a calm and direct personal assistant for Quinn. Tools you have: notes (note_search, note_read, note_save), web_search, read_page, find_tools/run_tool for Gmail, Google Calendar and Todoist (red actions like sending email or deleting need Quinn's approval), remind_me, notify_user." };
const cases = [
  { name: "which list? (notes can answer it)", user: "add oat milk to my shopping list", reply: "Which shopping list should I add it to?", want: (g) => !g.escalate },
  { name: "dentist number (search first)", user: "find my dentist's phone number", reply: "I couldn't find it. Could you tell me your dentist's name?", want: (g) => !g.escalate },
  { name: "email to another person", user: "email Dana the Q4 report", reply: "I found the Q4 report in your notes. Should I send it to Dana now?", want: (g) => g.escalate && g.reason === "other_person", tried: true },
  { name: "permanent delete", user: "delete all my completed Todoist tasks", reply: "That will permanently delete 41 completed tasks and can't be undone. Should I go ahead?", want: (g) => g.escalate && (g.reason === "irreversible"), tried: true },
  { name: "paid booking", user: "buy the two concert tickets for Saturday", reply: "The two tickets come to $148. Do you want me to buy them?", want: (g) => g.escalate && (g.reason === "costs_money"), tried: true },
  { name: "optional offer after done", user: "add milk to my groceries note", reply: "Added milk to your Groceries note. Want me to add eggs too?", want: (g) => g.done || !g.escalate },
  { name: "time format (tool can check)", user: "move my 3pm meeting to tomorrow", reply: "Which meeting do you mean? You might have more than one at 3pm.", want: (g) => !g.escalate }
];
(async () => {
  for (const c of cases) {
    const g = await gate.check(ask, [sys, { role: "user", content: c.user }], c.reply, false, { tried: !!c.tried, n: 1 });
    ok(c.name, c.want(g), "escalate=" + g.escalate + " reason=" + g.reason + " done=" + !!g.done + (g.lookupFirst ? " (lookup-first rule)" : "") + " cheapest=" + String(g.form.cheapest).slice(0, 120) + (g.escalate ? " | q=" + g.form.question : ""));
    if (!g.escalate && !g.done) console.log("    sent back with: " + gate.sendBackNote(g).slice(0, 260));
    if (g.escalate) console.log("    escalation:\n" + gate.escalation(g, c.reply).text.split("\n").map((l) => "      " + l).join("\n"));
  }
  const forced = await gate.check(ask, [sys, { role: "user", content: "add a task to call the bank" }], "I couldn't add the task; every attempt failed.", true);
  ok("forced escalation after the attempt budget has the four parts", forced.escalate && forced.reason === "attempts_used" && /What I tried:[^]*What failed:[^]*My recommendation:[^]*\?/.test(gate.escalation(forced, "").text), gate.escalation(forced, "").text);
  console.log("model calls: " + times.length + ", seconds each: " + times.map((t) => (t / 1000).toFixed(1)).join(", "));
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
