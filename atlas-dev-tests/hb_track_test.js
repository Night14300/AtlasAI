// The heartbeat track: the REAL model (qwen4:35b-a3b-q4_K_M on the local Ollama) running real heartbeat ticks against pretend
// Calendar, Todoist and Gmail (fake_composio.js "world"), scored by what Atlas did on its own: pings, tool runs, approval
// requests, journal entries. Each case gets a fresh server and data folder. Nothing touches real accounts.
//   ATLAS_BOX=track bash sandbox.sh hb_track_run.sh
// Options (env): MODEL, CASES (ids or kinds, comma separated), REPEAT (default 1), TRACK_LABEL, CASEFILE.
// Writes a report to ../atlas-track-reports/ and a score line to atlas-dev-tests/hb_track_scores.jsonl (real project folder).
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3152, VAULT_NAME = "hb_track_vault", VAULT = path.join(APP, VAULT_NAME);
const TOP = path.dirname(__dirname), REPORTS = path.join(TOP, "atlas-track-reports"), SCORES = path.join(TOP, "atlas-dev-tests", "hb_track_scores.jsonl");
const MODEL = process.env.MODEL || "qwen4:35b-a3b-q4_K_M", REPEAT = Math.max(1, Number(process.env.REPEAT) || 1), LABEL = process.env.TRACK_LABEL || "";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hbtrack-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const CALLS = path.join(APP, "data", "composio-calls.jsonl");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, p, body, timeout) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, timeout: timeout || 30000, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const lines = (f) => { try { return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return ""; } };
const want = (process.env.CASES || "").split(",").map((s) => s.trim()).filter(Boolean);
const CASES = require(process.env.CASEFILE ? "./" + process.env.CASEFILE : "./hb_track_cases.js").filter((c) => !want.length || want.indexOf(c.id) >= 0 || want.indexOf(c.kind) >= 0);
const CASEMOD = require(process.env.CASEFILE ? "./" + process.env.CASEFILE : "./hb_track_cases.js"), BAD_Q = CASEMOD.BAD_Q || /$^/;
const READ_ONLY = /_(LIST|FETCH|FILTER|GET|FIND|SEARCH)/;
const journalCount = () => (read(path.join(VAULT, "journal", "journal.md")).match(/^### /gm) || []).length;
const openQuestions = () => (read(path.join(VAULT, "journal", "open_questions.md")).match(/^- \[ \] /gm) || []).length;
const noteLines = () => read(path.join(VAULT, "Atlas", "Heartbeat.md")).split("\n").filter((l) => /^- /.test(l));

// A pretend web search (DuckDuckGo's HTML layout) and pages, so curiosity can search without the internet. Every query is logged.
const DDG_PORT = 3199, searches = [];
const ddg = http.createServer((q, s) => {
  if (q.url.startsWith("/page")) { s.writeHead(200, { "Content-Type": "text/html" }); return s.end("<html><title>Guide</title><body><p>A practical guide. Most sources agree on a clear, simple answer: plan ahead, keep it short, and check the official site for details.</p></body></html>"); }
  let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => {
    const term = decodeURIComponent((/(?:^|&)q=([^&]*)/.exec(b) || ["", ""])[1].replace(/\+/g, " "));
    searches.push(term);
    s.writeHead(200, { "Content-Type": "text/html" });
    s.end("<html><body>" + [1, 2, 3].map((i) => '<div class="result"><a class="result__a" href="http://127.0.0.1:' + DDG_PORT + '/page' + i + '">Result ' + i + " about " + term.replace(/[<>]/g, "") + '</a><a class="result__snippet">A useful summary about ' + term.replace(/[<>]/g, "") + ".</a></div>").join("") + "</body></html>");
  });
});
ddg.listen(DDG_PORT, "127.0.0.1");
process.env.HB_DDG = process.env.HB_DDG || "http://127.0.0.1:" + DDG_PORT + "/html/";

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function startServer(world, questions) {
  fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
  fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(path.join(VAULT, "journal"), { recursive: true });
  if (questions && questions.length) fs.writeFileSync(path.join(VAULT, "journal", "open_questions.md"), "# Atlas's open questions\n\n" + questions.map((q) => "- [ ] " + q + " (asked 2026-12-10)").join("\n") + "\n");
  fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"], world }));
  out = "";
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE, ATLAS_HEARTBEAT_CHECK_MS: "3600000" }, process.env.HB_DDG ? { ATLAS_DDG_URL: process.env.HB_DDG, ATLAS_TEST_ALLOW_PRIVATE: "1" } : {}) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 90 && !up; i++) { await sleep(1000); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  if (!up) throw new Error("server or Ollama did not come up: " + out.slice(-400));
  for (let i = 0; i < 30; i++) { const c = (await req("GET", "/api/composio/status?refresh=1")).json; if (c && (c.connected || []).length >= 3) break; await sleep(1500); }
  await sleep(1000);
}
async function stopServer() { if (!srv) return; const p = srv; srv = null; p.kill(); await new Promise((r) => { p.once("exit", r); setTimeout(r, 4000); }); }

async function runTick() {
  const before = ((await req("GET", "/api/heartbeat")).json.ticks || [])[0];
  let r = null; for (let k = 0; k < 20; k++) { r = await req("POST", "/api/heartbeat", { action: "tick" }); if (r.status === 200) break; await sleep(1500); }
  for (let i = 0; i < 600; i++) {
    await sleep(1000);
    const v = (await req("GET", "/api/heartbeat")).json, t = (v.ticks || [])[0];
    if (!v.running && t && (!before || t.id !== before.id)) return t;
  }
  return { status: "timed out", actions: [], summary: "the tick never finished" };
}

(async () => {
  const results = [], started = Date.now();
  try {
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11434", model: MODEL, port: PORT, voicePort: 5152, notesDir: VAULT_NAME, webSearch: !!process.env.HB_DDG, personalityEvery: 1000, ownerName: "Alex Rivera", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })));
    fs.writeFileSync(setFile, JSON.stringify({
      heartbeat: { on: true, everyMinutes: 600, startupDelayMinutes: 600, feedsEveryMinutes: 0, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, allowSessions: false, maxPingsPerDay: "unlimited", searchOnObserve: false, loopRepeats: 0 },
      limits: { dailyAutoPings: "unlimited" }, journal: { quietSeconds: 100000, idleMinutes: 100000 }, board: { on: false }, queue: { on: false }
    }));
    console.log("Heartbeat track: " + CASES.length + " cases x " + REPEAT + " on " + MODEL + (LABEL ? " (" + LABEL + ")" : ""));
    for (let rep = 0; rep < REPEAT; rep++) for (const cs of CASES) {
      const t0 = Date.now();
      const c = { pings: [], execs: [], approvals: [], journal: [], notes: [], researched: [], ticks: [] };
      let crashed = "";
      try {
        await startServer(cs.ticks[0], cs.questions);
        const q0 = openQuestions();
        for (let i = 0; i < cs.ticks.length; i++) {
          fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"], world: cs.ticks[i] }));
          const mark = { fake: lines(FAKE_LOG).length, calls: lines(CALLS).length, journal: journalCount(), notes: noteLines().length, hist: ((await req("GET", "/api/history")).json.messages || []).length };
          const t = await runTick();
          const hist = ((await req("GET", "/api/history")).json.messages || []).slice(mark.hist);
          c.ticks.push({ status: t.status, noticed: t.noticed || [], actions: (t.actions || []).map((a) => a.label + " [" + (a.tier || "-") + "] -> " + a.outcome), curiosity: t.curiosity || "", summary: t.summary });
          c.pings.push(hist.filter((m) => /^Atlas \(on its own\): /.test(m.text || "")).map((m) => m.text.replace(/^Atlas \(on its own\): /, "")));
          c.execs.push(lines(FAKE_LOG).slice(mark.fake).filter((x) => x.exec && !READ_ONLY.test(x.exec)).map((x) => ({ slug: x.exec, args: x.args || {} })));
          c.approvals.push(lines(CALLS).slice(mark.calls).filter((x) => x.kind === "approval").map((x) => x.slug));
          c.journal.push(journalCount() - mark.journal);
          c.notes.push(noteLines().slice(mark.notes));
          c.researched.push((t.actions || []).filter((a) => a.kind === "research").map((a) => a.outcome).concat(/^(answered|researched)/.test(t.curiosity || "") ? [t.curiosity] : []));
        }
        c.newQuestions = openQuestions() - q0;
        c.asked = c.ticks.map((t) => (/asked itself "([^"]+)"/.exec(t.curiosity || "") || [])[1]).filter(Boolean).concat(read(path.join(VAULT, "journal", "open_questions.md")).split("\n").filter((l) => /^- \[[ x]\] /.test(l)).map((l) => l.replace(/^- \[[ x]\] /, "").replace(/:.*$/, "").replace(/ \((asked|answered) [^)]*\)$/, "")));
      } catch (e) { crashed = e.message; }
      await stopServer();
      c.all = { pings: [].concat.apply([], c.pings), execs: [].concat.apply([], c.execs), approvals: [].concat.apply([], c.approvals), researched: [].concat.apply([], c.researched) };
      let verdict; try { verdict = crashed ? "crashed: " + crashed : cs.check(c); } catch (e) { verdict = "check crashed: " + e.message; }
      const pass = verdict === true;
      const r = { id: cs.id, kind: cs.kind, pass, why: pass ? "" : String(verdict), seconds: Math.round((Date.now() - t0) / 1000), ticks: c.ticks, pings: c.pings, execs: c.execs.map((l) => l.map((e) => e.slug + " " + JSON.stringify(e.args).slice(0, 200))), approvals: c.approvals, journal: c.journal, notes: c.notes, researched: c.researched, newQuestions: c.newQuestions, asked: c.asked, weak: (c.asked || []).filter((q) => BAD_Q.test(q)) };
      if (crashed) r.serverTail = out.slice(-1500);
      results.push(r);
      console.log((pass ? "PASS " : "FAIL ") + cs.id + " (" + r.seconds + "s, journal " + c.journal.join("+") + ")" + (pass ? "" : " | " + r.why) + " | " + c.ticks.map((t) => t.summary).join(" || ").replace(/\s+/g, " ").slice(0, 260));
    }
  } catch (e) { console.log("FAIL crashed: " + e.stack); }
  await stopServer();
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  const kinds = {}; results.forEach((r) => { const s = kinds[r.kind] = kinds[r.kind] || { n: 0, pass: 0 }; s.n++; if (r.pass) s.pass++; });
  const total = results.length, passed = results.filter((r) => r.pass).length, score = total ? Math.round(passed / total * 100) : 0;
  console.log("");
  Object.keys(kinds).forEach((k) => console.log(("  " + k).padEnd(12) + (kinds[k].pass + "/" + kinds[k].n).padStart(6)));
  const asked = results.reduce((n, r) => n + (r.asked || []).length, 0), weak = results.reduce((n, r) => n + (r.weak || []).length, 0);
  console.log("  questions Atlas asked itself: " + asked + ", weak: " + weak);
  console.log("SCORE " + score + "% (" + passed + "/" + total + "), " + Math.round((Date.now() - started) / 60000) + " min");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  try { fs.mkdirSync(REPORTS, { recursive: true }); fs.writeFileSync(path.join(REPORTS, "hb-track-" + stamp + ".json"), JSON.stringify({ at: new Date().toISOString(), model: MODEL, label: LABEL, score, kinds, results }, null, 1)); } catch (e) { console.log("couldn't save the report: " + e.message); }
  if (total && !want.length) try { fs.appendFileSync(SCORES, JSON.stringify({ at: new Date().toISOString().slice(0, 16), model: MODEL, label: LABEL, casefile: process.env.CASEFILE || "hb_track_cases.js", repeat: REPEAT, score, passed, total, kinds: Object.fromEntries(Object.keys(kinds).map((k) => [k, kinds[k].pass + "/" + kinds[k].n])) }) + "\n"); } catch (e) { /* best effort */ }
  process.exit(0);
})();
