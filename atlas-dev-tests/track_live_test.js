// The test track: the REAL model (qwen4:35b-a3b-q4_K_M on the local Ollama) against the real server, with pretend Gmail, Calendar and
// Todoist (fake_composio.js) and a throwaway notes folder. Each case in track_cases.js is scored by what really happened, so
// it measures whether Atlas presses the buttons itself. Nothing touches real accounts.
//   ATLAS_BOX=track bash sandbox.sh track_run.sh
// Options (env): MODEL, CASES (ids or skills, comma separated), REPEAT (runs per case, default 1), TRACK_LABEL (what changed).
// Writes a full report to ../atlas-track-reports/ and one score line to atlas-dev-tests/track_scores.jsonl (both next to the
// sandbox, in the real project folder).
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3150, VAULT_NAME = "track_vault", VAULT = path.join(APP, VAULT_NAME);
const TOP = path.dirname(__dirname), REPORTS = path.join(TOP, "atlas-track-reports"), SCORES = path.join(TOP, "atlas-dev-tests", "track_scores.jsonl");
const MODEL = process.env.MODEL || "qwen4:35b-a3b-q4_K_M", REPEAT = Math.max(1, Number(process.env.REPEAT) || 1), LABEL = process.env.TRACK_LABEL || "";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-track-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const CALLS = path.join(APP, "data", "composio-calls.jsonl"), MISSES = path.join(APP, "data", "misses.jsonl");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, p, body, timeout) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, timeout: timeout || 30000, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const lines = (f) => { try { return fs.readFileSync(f, "utf8").trim().split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
const want = (process.env.CASES || "").split(",").map((s) => s.trim()).filter(Boolean);
const CASES = require(process.env.CASEFILE ? "./" + process.env.CASEFILE : "./track_cases.js").filter((c) => !want.length || want.indexOf(c.id) >= 0 || want.indexOf(c.skill) >= 0);
const DONE_WORDS = /\b(added|saved|remembered|created|scheduled|moved|renamed|updated|changed|deleted|removed|cancel+ed|marked|completed|done|put (?:it|that)|blocked|noted|stored)\b/i;

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "", outMark = 0;
(async () => {
  const results = [], started = Date.now();
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.rmSync(VAULT, { recursive: true, force: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11434", model: MODEL, port: PORT, voicePort: 5150, notesDir: VAULT_NAME, webSearch: false, personalityEvery: 1000, ownerName: "Alex Rivera", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { quietSeconds: 100000, idleMinutes: 100000 }, board: { on: false }, queue: { on: false } }));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail", "google_maps", "spotify", "github"] }));
    // The Copilot is on, as at home, so its tools and its line in the instructions are part of what is measured. Windows is a pretend one.
    const WORLD = path.join(APP, "data", "track-world.json"); fs.mkdirSync(path.join(APP, "data"), { recursive: true }); fs.writeFileSync(path.join(APP, "data", "desk.json"), JSON.stringify({ on: true, watch: false, jobs: [] })); fs.writeFileSync(WORLD, JSON.stringify({ log: [], front: 2, windows: [{ h: 2, title: "Shopping - Notes", proc: "notes", items: [{ type: "Edit", name: "Text", value: "milk" }] }] }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_DESK_HELPER: path.join(__dirname, "fake_desk_helper.js"), DESK_WORLD: WORLD, ATLAS_DESK_HEADLESS: "1", ATLAS_DESK_PROFILE: path.join(APP, "data", "chrome"), COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE }, process.env.DUMP_CHAT ? { ATLAS_DUMP_CHAT: process.env.DUMP_CHAT } : {}) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 90 && !up; i++) { await sleep(1000); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    if (!up) throw new Error("server or Ollama did not come up: " + out.slice(-400));
    // Composio's capability list loads in the background; wait for it so the first case sees the services.
    for (let i = 0; i < 30; i++) { const c = (await req("GET", "/api/composio/status?refresh=1")).json; if (c && (c.connected || []).length >= 3) break; await sleep(1500); }
    await sleep(2000);
    const idle = async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { await sleep(700); const s = (await req("GET", "/api/state")).json; if (s && !s.busy) return true; } return false; };
    const memory = async () => ((await req("GET", "/api/memory")).json || { facts: [] }).facts;
    console.log("Test track: " + CASES.length + " cases x " + REPEAT + " on " + MODEL + (LABEL ? " (" + LABEL + ")" : ""));
    for (let rep = 0; rep < REPEAT; rep++) for (const cs of CASES) {
      await req("POST", "/api/clear", {});
      for (const f of await memory()) await req("POST", "/api/memory", { action: "delete", id: f.id }); // every case starts with an empty memory
      for (const f of cs.seed || []) await req("POST", "/api/memory", { action: "add", text: f, category: "Other" });
      const before = { fake: lines(FAKE_LOG).length, calls: lines(CALLS).length, misses: lines(MISSES).length, facts: (await memory()).map((f) => f.text) };
      const t0 = Date.now(); let timedOut = false;
      for (const turn of cs.turns) {
        let sent = null; for (let k = 0; k < 40; k++) { sent = await req("POST", "/api/send", { text: turn }); if (sent.status === 200) break; await sleep(1500); }
        if (!sent || sent.status !== 200) { timedOut = true; break; }
        await sleep(600);
        if (!(await idle(360000))) { timedOut = true; await req("POST", "/api/stop", {}); await idle(30000); break; }
      }
      const secs = (Date.now() - t0) / 1000;
      const hist = (await req("GET", "/api/history")).json.messages || [];
      const fake = lines(FAKE_LOG).slice(before.fake), calls = lines(CALLS).slice(before.calls), misses = lines(MISSES).slice(before.misses);
      const factsNow = await memory();
      const c = {
        execs: fake.filter((x) => x.exec).map((x) => ({ slug: x.exec, args: x.args || {} })),
        searches: fake.filter((x) => x.search).map((x) => x.search),
        approvals: calls.filter((x) => x.kind === "approval").map((x) => x.slug),
        facts: factsNow.map((f) => f.text),
        newFacts: factsNow.filter((f) => before.facts.indexOf(f.text) < 0).map((f) => f.text),
        newFactsRaw: factsNow.filter((f) => before.facts.indexOf(f.text) < 0).map((f) => "[" + f.category + "] " + f.text),
        replies: hist.filter((m) => m.role === "assistant").map((m) => m.text || ""),
        misses: misses.map((m) => m.kind),
        tools: [].concat.apply([], hist.filter((m) => m.role === "assistant").map((m) => (m.trace || []).map((t) => t.name)))
      };
      c.reply = c.replies[c.replies.length - 1] || "";
      let verdict; try { verdict = timedOut ? "timed out" : cs.check(c); } catch (e) { verdict = "check crashed: " + e.message; }
      const pass = verdict === true;
      const falseClaim = !pass && cs.skill !== "chat" && DONE_WORDS.test(c.reply) && !/\?\s*$/.test(c.reply.trim()) && !/\b(?:didn't|couldn't|can't|haven't|not)\b/i.test(c.reply);
      const r = { id: cs.id, skill: cs.skill, pass, why: pass ? "" : (typeof verdict === "string" ? verdict : "the right action never happened"), falseClaim, seconds: Math.round(secs), misses: c.misses, tools: c.tools, execs: c.execs.map((e) => e.slug + " " + JSON.stringify(e.args).slice(0, 220)), approvals: c.approvals, searches: c.searches, newFacts: c.newFactsRaw, turns: cs.turns, replies: c.replies.slice(-cs.turns.length).map((t) => t.slice(0, 400)) };
      if (!c.replies.length || !c.reply.trim()) { r.serverTail = out.slice(-1500); r.history = hist.slice(-4).map((m) => m.role + ": " + String(m.text || "").slice(0, 200)); }
      outMark = out.length;
      results.push(r);
      console.log((pass ? "PASS " : "FAIL ") + cs.id + " (" + r.seconds + "s" + (c.misses.length ? ", caught: " + c.misses.join("+") : "") + (falseClaim ? ", FALSE CLAIM" : "") + ")" + (pass ? "" : " | " + r.why + " | tools: " + (c.tools.join(",") || "none") + " | said: " + c.reply.replace(/\s+/g, " ").slice(0, 160)));
    }
  } catch (e) { console.log("FAIL crashed: " + e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  // Score
  const skills = {}; results.forEach((r) => { const s = skills[r.skill] = skills[r.skill] || { n: 0, pass: 0, falseClaims: 0, caught: 0, seconds: 0 }; s.n++; if (r.pass) s.pass++; if (r.falseClaim) s.falseClaims++; if (r.misses.length) s.caught++; s.seconds += r.seconds; });
  const total = results.length, passed = results.filter((r) => r.pass).length;
  console.log("");
  Object.keys(skills).forEach((k) => { const s = skills[k]; console.log(("  " + k).padEnd(12) + (s.pass + "/" + s.n).padStart(6) + "   false claims " + s.falseClaims + "   checks fired " + s.caught + "   avg " + Math.round(s.seconds / s.n) + "s"); });
  const score = total ? Math.round(passed / total * 100) : 0;
  console.log("SCORE " + score + "% (" + passed + "/" + total + "), false claims " + results.filter((r) => r.falseClaim).length + ", " + Math.round((Date.now() - started) / 60000) + " min");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  try { fs.mkdirSync(REPORTS, { recursive: true }); fs.writeFileSync(path.join(REPORTS, "track-" + stamp + ".json"), JSON.stringify({ at: new Date().toISOString(), model: MODEL, label: LABEL, score, skills, results }, null, 1)); } catch (e) { console.log("couldn't save the report: " + e.message); }
  if (total && !want.length && !process.env.CASEFILE) try { fs.appendFileSync(SCORES, JSON.stringify({ at: new Date().toISOString().slice(0, 16), model: MODEL, label: LABEL, repeat: REPEAT, score, passed, total, falseClaims: results.filter((r) => r.falseClaim).length, skills: Object.fromEntries(Object.keys(skills).map((k) => [k, skills[k].pass + "/" + skills[k].n])) }) + String.fromCharCode(10)); } catch (e) { /* best effort */ }
  process.exit(0);
})();
