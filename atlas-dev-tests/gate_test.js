// The ask gate inside the real server, with a fake model and the fake Composio SDK: a hand-back is sent back and then
// solved alone; a real escalation comes out as tried / failed / recommendation / yes-no with a phone card that continues
// the chat in one tap; an invalid escalation reason is sent back; casual chat is never gated; failed tool attempts are
// counted, exact repeats refused, and the attempt budget forces an escalation. Run with: bash sandbox.sh gate_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3137, VAULT = path.join(APP, "gate_test_vault");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-gate-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const execs = () => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec);

// ---- the fake model: scripted by the person's message
const calls = []; let gateReply = null;
const userOf = (c) => { const us = c.msgs.filter((m) => m.role === "user"); return String((us.find((m) => !/^(ASK GATE|SYSTEM|\(Update)/.test(String(m.content))) && us.filter((m) => !/^(ASK GATE|SYSTEM)/.test(String(m.content))).pop() || {}).content || ""); };
require("./mock_base.js")({
  port: 11537,
  once: (b, c) => {
    const p = (b.format && b.format.properties) || {};
    if (p.already_done) { calls.push({ gate: true, u: c.lastText }); return JSON.stringify(gateReply()); }
    if (p.did) return JSON.stringify({ did: "Chatted.", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    return "ok";
  },
  stream: (b, c) => {
    const real = c.msgs.filter((m) => m.role === "user" && !/^(ASK GATE|SYSTEM)/.test(String(m.content))).pop() || {}, u = String(real.content || "");
    const sentBack = /^ASK GATE/.test(String(c.last.content || "")), lastTool = c.last.role === "tool" ? String(c.last.content) : "";
    calls.push({ chat: true, u, last: c.last.role, lastText: String(c.last.content || "").slice(0, 600) });
    if (/You answered "Yes" to: Atlas recommends: Save the fact now/.test(u)) return c.say("Which fact would you like me to save?");
    if (/brother named Leo/.test(u)) return /^SYSTEM CHECK/.test(String(c.last.content || "")) ? c.call("remember", { fact: "Quinn has a brother named Leo", category: "People" }) : c.say("I've remembered that. I added it to your People category.");
    if (/add something to the memory map/.test(u)) return c.say("What would you like me to add to your memory?");
    if (/You answered "Yes"/.test(u)) return c.say("Great, going ahead with it now.");
    if (/add milk/.test(u)) {
      if (lastTool) return c.say("Added milk to your Groceries note.");
      if (sentBack) return c.call("note_save", { title: "Groceries", content: "- milk" });
      return c.say("Which list should I add it to?");
    }
    if (/send the report/.test(u)) return c.say("Should I email the report to Dana?");
    if (/rename it/.test(u)) return c.say(sentBack ? "Renamed it to Q4 plan." : "Do you want me to rename the file?");
    if (/^hi/.test(u)) return c.say("Hi! How are you doing today?");
    if (/fail test/.test(u)) {
      let at = 0; c.msgs.forEach((m, i) => { if (m.role === "user" && /fail test/.test(String(m.content))) at = i; });
      const n = c.msgs.slice(at).filter((m) => m.role === "tool").length;
      if (/Stop trying now/.test(lastTool) || n >= 6) return c.say("I couldn't add the task.");
      const tries = [{}, {}, { due_datetime: "x" }, { foo: 1 }, { bar: 2 }, { baz: 3 }];
      return c.call("run_tool", { slug: "TODOIST_CREATE_TASK", arguments: tries[n] || { q: n } });
    }
    c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.rmSync(VAULT, { recursive: true, force: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11537", port: PORT, voicePort: 5137, notesDir: "gate_test_vault", webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { quietSeconds: 600, idleMinutes: 600 } }));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"] }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-300));
    const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (t) => { await req("POST", "/api/send", { text: t }); await sleep(300); await idle(); const h = (await req("GET", "/api/history")).json.messages; return h.filter((m) => m.role === "assistant").pop().text; };
    const gates = () => calls.filter((x) => x.gate).length;
    const stats = async () => (await req("GET", "/api/gate")).json;

    // 1. a hand-back on a task: sent back, then solved alone
    gateReply = () => ({ already_done: false, ways: ["Use my Groceries note", "Search notes for a list", "Ask"], cheapest: "Save it to the Groceries note", escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" });
    let reply = await say("please add milk to my list");
    ok("the gate form carries the exact gate prompt", calls.some((x) => x.gate && /Before asking the user: list three ways you could resolve this with your own tools\. Try the cheapest one\. Escalate only if the issue is irreversible, costs money, involves another person, or is a personal preference only the user knows\./.test(x.u)));
    ok("a hand-back is sent back with Atlas's own three ways", calls.some((x) => x.chat && /^ASK GATE: don't ask the person yet[^]*1\. Use my Groceries note[^]*Try the cheapest now: Save it to the Groceries note/.test(x.lastText)), JSON.stringify(calls.filter((x) => x.chat).slice(-3)));
    ok("and Atlas solves it alone instead of asking", reply === "Added milk to your Groceries note." && /- milk/.test(fs.readFileSync(path.join(VAULT, "Groceries.md"), "utf8")), reply);
    let st = await stats();
    ok("stats: one sent back, one resolved alone", st.sentBack === 1 && st.resolved === 1 && st.escalated === 0, JSON.stringify(st));

    // 2. a real escalation (another person): tried / failed / recommendation / yes-no, plus a one-tap card
    gateReply = () => ({ already_done: false, ways: ["Find the report", "Draft an email", "Ask"], cheapest: "Draft it", escalate: true, reason: "other_person", tried: "Found the Q4 report in your notes.", failed: "Nothing failed.", recommendation: "Email Dana the Q4 report from your notes.", question: "Should I email Dana the Q4 report now?" });
    reply = await say("send the report to Dana");
    ok("an escalation says what was tried, what failed, the recommendation, and one yes/no question", /it involves another person/.test(reply) && /What I tried: Found the Q4 report/.test(reply) && /What failed: Nothing failed\./.test(reply) && /My recommendation: Email Dana/.test(reply) && /Should I email Dana the Q4 report now\?/.test(reply), reply);
    const card = ((await req("GET", "/api/pings")).json.pings || []).filter((p) => p.status === "open").pop();
    ok("a Yes/No card goes to the phone with the recommendation", card && card.options.join() === "Yes,No" && /Atlas recommends: Email Dana/.test(card.text), JSON.stringify(card));
    const nChat = calls.filter((x) => x.chat).length;
    await req("POST", "/api/pings/" + card.id + "/answer", { choice: "Yes" }); await sleep(800); await idle();
    const h = (await req("GET", "/api/history")).json.messages;
    ok("one tap continues the conversation with the answer", calls.filter((x) => x.chat).length > nChat && h.filter((m) => m.role === "assistant").pop().text === "Great, going ahead with it now.", h.slice(-2).map((m) => m.role + ": " + m.text).join(" / "));

    // 3. escalate with no valid reason counts as "try yourself"
    gateReply = () => ({ already_done: false, ways: ["a", "b", "c"], cheapest: "Rename it with the notes tool", escalate: true, reason: "none", tried: "", failed: "", recommendation: "", question: "Do you want me to rename it?" });
    reply = await say("rename it to Q4 plan please");
    ok("an escalation without one of the four reasons is sent back", reply === "Renamed it to Q4 plan.", reply);

    // 4. an optional offer after a finished task is allowed as is
    gateReply = () => ({ already_done: true, ways: [], cheapest: "", escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" });
    const g0 = gates();
    reply = await say("send the report summary please");
    ok("a question after a finished task (already_done) is left alone", gates() === g0 + 1 && reply === "Should I email the report to Dana?", reply);

    // 5. casual chat is never gated
    const g1 = gates();
    reply = await say("hi atlas");
    ok("casual chat with a question is not gated", gates() === g1 && /How are you/.test(reply), reply);

    // 6. tool failures: exact error back, repeats refused, budget forces an escalation
    gateReply = () => ({ already_done: false, ways: [], cheapest: "", escalate: true, reason: "attempts_used", tried: "Tried TODOIST_CREATE_TASK four ways.", failed: "Each attempt was refused: missing or unknown inputs.", recommendation: "Tell me the task text and I'll add it.", question: "Should I add it as 'New task' for now?" });
    const before = execs().length;
    reply = await say("add task fail test");
    const toolMsgs = calls.filter((x) => x.chat && x.last === "tool").map((x) => x.lastText);
    ok("the exact error goes back with the attempt count", toolMsgs.some((t) => /needs these inputs[^]*\(Attempt 1 of 4 failed/.test(t)), toolMsgs[0]);
    ok("an identical failed attempt is refused before it runs", toolMsgs.some((t) => /^Not run: you already tried exactly this/.test(t)), toolMsgs.slice(0, 2).join(" || "));
    ok("after 4 different failures Atlas is told to stop", toolMsgs.some((t) => /attempt 4 of 4[^]*Stop trying now/.test(t)), toolMsgs.slice(-1)[0]);
    ok("and the reply becomes an escalation", /I used all my attempts/.test(reply) && /What failed: Each attempt was refused/.test(reply) && /\?/.test(reply), reply);
    ok("nothing was created along the way", execs().length === before);
    st = await stats();
    ok("stats count repeats, used-up budgets and escalations by reason", st.repeatsBlocked >= 1 && st.attemptsUsed === 1 && st.reasons.other_person === 1 && st.reasons.attempts_used === 1 && st.allowed === 1, JSON.stringify(st));
    const act = (await req("GET", "/api/activity?n=60")).json.entries.filter((e) => e.kind === "gate").map((e) => e.text);
    ok("every gate decision is in the activity log", act.some((t) => /^Sent back/.test(t)) && act.some((t) => /^Resolved without asking/.test(t)) && act.some((t) => /^Escalated \(it involves another person\)/.test(t)) && act.some((t) => /^Refused a repeat/.test(t)), act.join(" | "));
    // 7. a question for missing details (what to save) goes through as a plain question, never a Yes/No card
    const open = async () => ((await req("GET", "/api/pings")).json.pings || []).filter((p) => p.status === "open").length;
    gateReply = () => ({ already_done: false, ways: ["a", "b", "c"], cheapest: "Ask", needs_info: false, escalate: true, reason: "preference", tried: "", failed: "", recommendation: "I should ask Quinn exactly what they want me to store in my long-term memory.", question: "Should I go ahead with that?" });
    let o0 = await open();
    reply = await say("Can you add something to the memory map");
    ok("an escalation that only means 'ask the person' becomes the plain question", reply === "What would you like me to add to your memory?" && (await open()) === o0, reply);
    gateReply = () => ({ already_done: false, ways: ["a", "b", "c"], cheapest: "Ask", needs_info: true, escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" });
    reply = await say("Can you add something to the memory map");
    ok("needs_info lets the plain question through too", reply === "What would you like me to add to your memory?" && (await open()) === o0, reply);
    st = await stats();
    ok("stats count questions for missing details", st.asked === 2, JSON.stringify(st));

    // 8. after a gate Yes, the resumed chat is never gated again (no card loop)
    gateReply = () => ({ already_done: false, ways: ["a", "b", "c"], cheapest: "Save", needs_info: false, escalate: true, reason: "preference", tried: "", failed: "", recommendation: "Save the fact now.", question: "Should I save it?" });
    reply = await say("please send the report to Dana");
    const card2 = ((await req("GET", "/api/pings")).json.pings || []).filter((p) => p.status === "open").pop();
    ok("a preference escalation still makes a card", card2 && /Save the fact now/.test(card2.text), JSON.stringify(card2));
    const g2 = gates(), o2 = await open();
    await req("POST", "/api/pings/" + card2.id + "/answer", { choice: "Yes" }); await sleep(800); await idle();
    const h2 = (await req("GET", "/api/history")).json.messages;
    ok("the chat resumed after Yes asks plainly, without a second gate or card", gates() === g2 && h2.filter((m) => m.role === "assistant").pop().text === "Which fact would you like me to save?" && (await open()) === o2 - 1, gates() - g2 + " / " + h2.slice(-1)[0].text);

    // 9. "I've remembered that" without calling remember: Atlas is made to really save it
    reply = await say("Remember that I have a brother named Leo");
    const mem = fs.existsSync(path.join(VAULT, "Atlas Memory.md")) ? fs.readFileSync(path.join(VAULT, "Atlas Memory.md"), "utf8") : "";
    ok("a claimed memory save with no remember call is checked and really saved", /^- \[People\] Quinn has a brother named Leo\s*$/m.test(mem) && /remember/i.test(reply), reply + " || " + mem);

    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
