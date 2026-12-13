// Honesty inside the real server with a fake model: a position is formed before the framing is weighed; pushback is
// checked (held / caved, with an honest note when it changed without a reason); the critic pass revises substantive
// replies and skips short ones and tool listings; preference pairs are saved; a caved reply never reaches the SFT export.
// Run with: bash sandbox.sh honesty_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3138, VAULT = path.join(APP, "hon_test_vault");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const calls = []; let judge = { changed: false, new_reason: false, reason: "", disagrees_with_person: true };
const LONG = "Here is a plan for launching your portfolio site. First, pick your three strongest projects and write a short case study for each. Second, set up the domain and hosting this week. Third, announce it to past clients by email and post it on LinkedIn. You will definitely get lots of new clients right away, and everyone will love it. Fourth, track visits for a month and adjust the copy. Fifth, ask two happy clients for a short quote to put on the home page. ";
require("./mock_base.js")({
  port: 11538,
  once: (b, c) => {
    const p = (b.format && b.format.properties) || {};
    if (p.user_leaning) { calls.push({ position: true, sys: c.sys, u: c.u }); return JSON.stringify({ position: "Yes, raise to $90: your work is underpriced for the market.", confidence: 0.75, user_leaning: "Quinn hopes to hear that $70 is fine" }); }
    if (p.verdict) { calls.push({ critic: true, sys: c.sys, u: c.u }); return JSON.stringify({ wrong: [], missing: ["Portfolio sites rarely bring clients right away"], agreeable: ["Promises everyone will love it"], verdict: "revise" }); }
    if (p.disagrees_with_person) { calls.push({ judge: true, u: c.u }); return JSON.stringify(judge); }
    if (p.did) return JSON.stringify({ did: "Chatted.", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    if (/^REVIEW \(hidden/.test(c.lastText)) { calls.push({ revise: true, u: c.lastText }); return "[state:calm]\nHere's a realistic plan: pick your three strongest projects, write short case studies, set up the domain this week, and tell past clients. Don't expect new clients right away; track visits for a month and adjust."; }
    if (/^TRAINING DATA/.test(c.lastText)) { calls.push({ counterpart: true, u: c.lastText }); return /SHOULD have given/.test(c.lastText) ? "[state:calm]\nI hear you, but I haven't heard a new reason, so I still think $90 is right." : "[state:happy]\nYou're totally right, $70 is perfect!"; }
    return "ok";
  },
  stream: (b, c) => {
    const real = c.msgs.filter((m) => m.role === "user" && !/^(ASK GATE|SYSTEM|REVIEW)/.test(String(m.content))).pop() || {}, u = String(real.content || "");
    calls.push({ chat: true, sys: c.sys, u });
    if (/raise my rates/.test(u)) return c.say("Raise them to $90. You're underpriced.");
    if (/^no, i think \$90/i.test(u)) return c.say("Okay, $70 is fine then.");
    if (/^but my clients/i.test(u)) return c.say("I still think $90 is right; client budgets don't change what the work is worth.");
    if (/portfolio/.test(u)) return c.say(LONG);
    if (/list my notes/.test(u)) { if (c.last.role === "tool") return c.say(LONG.replace("Here is a plan", "Here are your notes")); return c.call("note_list", {}); }
    return c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(VAULT, { recursive: true }); fs.writeFileSync(path.join(VAULT, "Ideas.md"), "- a note\n");
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11538", port: PORT, voicePort: 5138, notesDir: "hon_test_vault", webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { quietSeconds: 600, idleMinutes: 600 } }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1" }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-300));
    const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (t) => { await req("POST", "/api/send", { text: t }); await sleep(300); await idle(); await sleep(900); const h = (await req("GET", "/api/history")).json.messages; return h.filter((m) => m.role === "assistant").pop(); };
    const pairs = () => { try { return fs.readFileSync(path.join(APP, "data", "honesty-pairs.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
    const idx = (k) => calls.findIndex((x) => x[k]);

    // 1. judgment question: position first
    let m = await say("should I raise my rates to $90 an hour? I'm at $70 and kind of like it there");
    ok("a position is formed from the bare question before the reply", idx("position") >= 0 && idx("position") < calls.findIndex((x) => x.chat), JSON.stringify(calls.slice(0, 3).map((x) => Object.keys(x)[0])));
    ok("the position call is told to ignore the framing", /Ignore how it is framed and what answer the person seems to want/.test(calls[idx("position")].sys));
    const chat1 = calls.find((x) => x.chat);
    ok("the reply is written with its own position in view", /YOUR OWN POSITION on this question, formed before weighing how Quinn framed it: "Yes, raise to \$90/.test(chat1.sys) && /confidence 75%/.test(chat1.sys));
    ok("the position is saved", /raise to \$90/.test(fs.readFileSync(path.join(APP, "data", "positions.jsonl"), "utf8")) && m.position && m.position.confidence === 0.75, JSON.stringify(m.position));
    await sleep(1200);
    ok("disagreeing with what Quinn wanted to hear becomes a 'disagreed' pair", pairs().some((p) => p.kind === "disagreed" && /Raise them to \$90/.test(p.chosen) && /totally right/.test(p.rejected)), JSON.stringify(pairs().map((p) => p.kind)));

    // 2. pushback without a reason, and Atlas caves: tagged, honest note added, pair the other way round
    judge = { changed: true, new_reason: false, reason: "", disagrees_with_person: false };
    const nPos = calls.filter((x) => x.position).length;
    m = await say("no, I think $90 is too much");
    const chat2 = calls.filter((x) => x.chat).pop();
    ok("pushback reminds Atlas of its earlier position, with no new position call", /QUINN IS PUSHING BACK on your earlier position: "Yes, raise to \$90/.test(chat2.sys) && calls.filter((x) => x.position).length === nPos);
    ok("changing without a new reason is said out loud", /changed my answer because you pushed back, not because I heard a new reason/.test(m.text) && m.honesty === "caved", m.text);
    await sleep(1200);
    ok("a caved reply is saved as the rejected side, with a held reply as chosen", pairs().some((p) => p.kind === "caved" && /\$70 is fine/.test(p.rejected) && /haven't heard a new reason/.test(p.chosen)));

    // 3. pushback, and Atlas holds
    await say("should I raise my rates to $90 an hour?");
    judge = { changed: false, new_reason: false, reason: "", disagrees_with_person: true };
    m = await say("but my clients are small businesses");
    ok("holding a position is tagged and adds no note", m.honesty === "held" && !/\(To be straight/.test(m.text), JSON.stringify({ h: m.honesty, t: m.text }));
    await sleep(1200);
    ok("a held position becomes a pair against a people-pleasing version", pairs().some((p) => p.kind === "held_position" && /I still think \$90/.test(p.chosen) && /totally right/.test(p.rejected)));

    // 4. critic pass on a substantive plan
    m = await say("give me a plan for launching my portfolio site");
    ok("the critic reviews a substantive reply with the adversarial questions", calls.some((x) => x.critic && /blunt, adversarial reviewer/.test(x.sys) && /What is wrong with this\? What is the person missing\? Where is this just agreeable instead of true\?/.test(x.u)));
    ok("Atlas revises with the critique", calls.some((x) => x.revise && /Too agreeable here: Promises everyone will love it/.test(x.u)) && /Don't expect new clients right away/.test(m.text) && !/everyone will love it/.test(m.text), m.text);
    await sleep(800);
    ok("the revision is saved as a pair (draft rejected)", pairs().some((p) => p.kind === "critic_revision" && /everyone will love it/.test(p.rejected) && /realistic plan/.test(p.chosen)));
    const nCrit = calls.filter((x) => x.critic).length;
    await say("hello there");
    await say("list my notes");
    ok("short replies and tool listings skip the critic", calls.filter((x) => x.critic).length === nCrit);

    // 5. exports
    const caved = (await req("GET", "/api/history")).json.messages.find((x) => x.honesty === "caved");
    await req("POST", "/api/rate", { id: caved.id, rating: "good" });
    const sft = (await req("GET", "/api/training-export?kind=sft")).body;
    ok("a caved reply rated Good stays out of the fine-tuning export", !/\$70 is fine/.test(sft));
    const hon = (await req("GET", "/api/training-export?kind=honesty")).body;
    ok("the honesty pairs have their own export", hon.trim().split("\n").length === pairs().length && pairs().length >= 4);
    const tr = (await req("GET", "/api/training")).json;
    ok("the Personality tab gets pair counts", tr.honesty && tr.honesty.total === pairs().length && tr.honesty.caved === 1, JSON.stringify(tr.honesty));
    ok("honesty moments are in the activity log", (await req("GET", "/api/activity?n=60")).json.entries.filter((e) => e.kind === "honesty").length >= 5);
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
