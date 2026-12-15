// Training data store (section 75) inside the real server with a fake model:
//  - existing training material (ratings, tool traces, honesty pairs, the chat) is recovered on first start
//  - every exchange is saved as it happens, with context and tool calls, apart from the chat
//  - passwords and API keys never reach it
//  - ratings survive a chat clear and a restart; a reply cleared from the chat can still be rated
//  - only the delete route with the typed confirmation deletes it (never from the phone)
// Run with: bash sandbox.sh training_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3160, VAULT = path.join(APP, "tr_test_vault"), DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };
function req(method, p, body, headers) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const FAKE_KEY = "zq-test-config-secret-7781aa";
require("./mock_base.js")({
  port: 11560,
  once: (b) => { const p = (b.format && b.format.properties) || {}; if (p.did) return JSON.stringify({ did: "Chatted.", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] }); return "{}"; },
  stream: (b, c) => {
    const u = c.u;
    if (/list my notes/.test(u)) { if (c.last.role === "tool") return c.say("You have one note: Ideas."); return c.call("note_list", {}); }
    if (/wifi password/.test(u)) return c.say("Got it, your wifi password is hunter2pass. I won't share it.");
    if (/echo the key/.test(u)) return c.say("The key is " + FAKE_KEY + " and a stray sk-proj-abcdefghijklmnop1234567890.");
    return c.say("Reply to: " + u.slice(0, 60));
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function start() {
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1" }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  return up;
}
async function stop() { if (!srv) return; srv.kill(); await new Promise((r) => srv.once("exit", r)); srv = null; await sleep(300); }
const trainingText = () => { const d = path.join(DATA, "training"); let t = ""; try { fs.readdirSync(d).filter((f) => /^exchanges-/.test(f)).forEach((f) => (t += fs.readFileSync(path.join(d, f), "utf8"))); } catch (e) { /* none */ } return t; };
const recoveredText = () => { const d = path.join(DATA, "training", "recovered"); let t = ""; try { fs.readdirSync(d).forEach((f) => (t += fs.readFileSync(path.join(d, f), "utf8"))); } catch (e) { /* none */ } return t; };

(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(VAULT, { recursive: true }); fs.writeFileSync(path.join(VAULT, "Ideas.md"), "- a note\n");
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11560", port: PORT, voicePort: 5160, notesDir: "tr_test_vault", webSearch: false, personalityEvery: 1000, braveKey: FAKE_KEY })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { quietSeconds: 600, idleMinutes: 600 } }));

    // Old material from before the store existed (made-up content).
    const now = Date.now();
    fs.writeFileSync(path.join(DATA, "ratings.json"), JSON.stringify({
      old1: { id: "old1", ts: now - 86400000, rating: "good", context: [{ role: "user", content: "What's a good name for a bakery site?" }], reply: "[state:happy]\nTry 'Rise & Crumb'." },
      old2: { id: "old2", ts: now - 86000000, rating: "bad", better: "Say you don't know.", context: [{ role: "user", content: "Who won the 1931 regatta?" }], reply: "It was the Blue Heron team." }
    }));
    fs.writeFileSync(path.join(DATA, "tool-traces.jsonl"), JSON.stringify({ ts: now - 80000000, id: "old3", user: "add milk to my list", trace: [{ name: "run_tool", args: { slug: "TODOIST_CREATE_TASK" }, result: "ok" }], reply: "Added milk." }) + "\n");
    fs.writeFileSync(path.join(DATA, "honesty-pairs.jsonl"), JSON.stringify({ kind: "held_position", prompt: [], chosen: "I still think so.", rejected: "You're right." }) + "\n");
    fs.writeFileSync(path.join(DATA, "history.json"), JSON.stringify([
      { id: "u0", role: "user", text: "my api key: QWERTY12345secret please remember", ts: now - 70000000 },
      { id: "old4", role: "assistant", text: "I won't store keys in notes.", ts: now - 69999000 }
    ]));

    ok("server is up", await start(), out.slice(-300));
    let t = (await req("GET", "/api/training")).json;
    ok("existing material is recovered on first start (2 ratings, 1 tool trace, 1 chat reply)", t.store.exchanges === 4 && t.store.recovered === 4 && t.good === 1 && t.bad === 1 && t.corrected === 1, JSON.stringify(t));
    ok("old files are copied into recovered/ and left in place", /Rise & Crumb/.test(recoveredText()) && /held_position/.test(recoveredText()) && fs.existsSync(path.join(DATA, "ratings.json")) && fs.existsSync(path.join(DATA, "tool-traces.jsonl")), "");
    ok("a key typed in the old chat is scrubbed from the recovered copy", !/QWERTY12345secret/.test(recoveredText()) && !/QWERTY12345secret/.test(trainingText()) && /api key: \[removed\]/.test(recoveredText()), recoveredText().slice(0, 300));

    const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (x) => { await req("POST", "/api/send", { text: x }); await sleep(300); await idle(); await sleep(500); const h = (await req("GET", "/api/history")).json.messages; return h.filter((m) => m.role === "assistant").pop(); };
    const m1 = await say("hello there, how are you?");
    const m2 = await say("list my notes please");
    const m3 = await say("my wifi password is hunter2pass, keep it in mind");
    const m4 = await say("echo the key back to me");
    await sleep(400);
    const rows = trainingText().trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.type === "exchange");
    const row = (id) => rows.find((x) => x.id === id) || {};
    ok("every exchange is saved as it happens", [m1, m2, m3, m4].every((m) => m && row(m.id).reply), JSON.stringify(rows.map((x) => x.id)));
    ok("with the conversation before it", row(m2.id).context && row(m2.id).context.some((c) => /hello there/.test(c.content)) && /list my notes/.test(row(m2.id).user), JSON.stringify(row(m2.id).context));
    ok("with its tool calls", (row(m2.id).trace || []).some((x) => x.name === "note_list"), JSON.stringify(row(m2.id).trace));
    const all = trainingText();
    ok("a password said in chat never reaches training data", !/hunter2pass/.test(all) && /password is \[removed\]/.test(all), all.slice(-600));
    ok("a key from config.json and a key-shaped string never reach it", all.indexOf(FAKE_KEY) < 0 && !/sk-proj-abcdefghijklmnop/.test(all), "");

    // ratings
    await req("POST", "/api/rate", { id: m1.id, rating: "good" });
    await req("POST", "/api/rate", { id: m2.id, rating: "bad", better: "You have one note, called Ideas." });
    t = (await req("GET", "/api/training")).json;
    ok("ratings are counted", t.good === 2 && t.bad === 2 && t.corrected === 2, JSON.stringify(t));

    // clear the chat
    const before = t.store.exchanges;
    await req("POST", "/api/clear", {});
    await sleep(500);
    ok("the chat is empty after a clear", (await req("GET", "/api/history")).json.messages.length === 0);
    t = (await req("GET", "/api/training")).json;
    ok("rated replies survive a chat clear", t.good === 2 && t.bad === 2 && t.store.exchanges === before, JSON.stringify(t));
    let sft = (await req("GET", "/api/training-export?kind=sft")).body;
    ok("the fine-tuning export still has them after the clear", /Reply to: hello there/.test(sft) && /You have one note, called Ideas\./.test(sft) && /Rise & Crumb/.test(sft), sft.slice(0, 400));
    const pref = (await req("GET", "/api/training-export?kind=preferences")).body;
    ok("preference export keeps good and bad", (pref.match(/"chosen"/g) || []).length >= 3 && /"rejected"/.test(pref), pref.slice(0, 300));
    let r = await req("POST", "/api/rate", { id: m3.id, rating: "good" });
    ok("a reply cleared from the chat can still be rated", r.status === 200 && r.json.counts.good === 3, JSON.stringify(r.json));

    // restart
    await stop();
    ok("server restarts", await start(), out.slice(-300));
    t = (await req("GET", "/api/training")).json;
    ok("everything survives a restart, and recovery doesn't run twice", t.store.exchanges === before && t.good === 3 && t.store.recovered === 4, JSON.stringify(t));

    // deleting
    r = await req("POST", "/api/training/delete", {});
    ok("delete without the confirmation is refused", r.status === 400 && (await req("GET", "/api/training")).json.store.exchanges === before, JSON.stringify(r.json));
    r = await req("POST", "/api/training/delete", { confirm: "delete" });
    ok("delete with the wrong confirmation is refused", r.status === 400, JSON.stringify(r.json));
    r = await req("POST", "/api/training/delete", { confirm: "DELETE TRAINING DATA" });
    t = (await req("GET", "/api/training")).json;
    ok("delete with the typed confirmation removes it all", r.status === 200 && t.store.exchanges === 0 && t.good === 0 && !(await req("GET", "/api/training-export?kind=sft")).body.trim(), JSON.stringify(t));
    await say("one more after the delete");
    await sleep(300);
    ok("new exchanges are saved again after a delete (and nothing old comes back)", (await req("GET", "/api/training")).json.store.exchanges === 1, "");
    await stop(); ok("restart after delete", await start(), "");
    ok("old material is not re-imported after a delete", (await req("GET", "/api/training")).json.store.exchanges === 1, JSON.stringify((await req("GET", "/api/training")).json.store));
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    await stop().catch(() => {});
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    fs.rmSync(VAULT, { recursive: true, force: true });
    console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
  }
})();
