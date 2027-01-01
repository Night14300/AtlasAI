// The REAL model (local Ollama), pretend Windows: does a request to play some other game end in a real card? Nothing is approved, nothing runs.
//   ATLAS_BOX=d bash sandbox.sh card_live_run.sh     (MODEL, REPEAT)
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3172, TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-card-")), WORLD = path.join(TMP, "world.json"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const req = (method, p, body) => new Promise((res, rej) => { const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { try { res(JSON.parse(t)); } catch (e) { res({}); } }); }); r.on("error", rej); r.end(body ? JSON.stringify(body) : undefined); });
(async () => {
  const cfgFile = path.join(APP, "config.json"), bak = fs.readFileSync(cfgFile, "utf8"), set = path.join(APP, "atlas-settings.json"); let srv, out = "";
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.writeFileSync(path.join(APP, "data", "desk.json"), JSON.stringify({ on: true, watch: false, jobs: [] })); fs.writeFileSync(WORLD, JSON.stringify({ log: [], front: 2, windows: [{ h: 2, title: "Test Doc - Google Chrome", proc: "chrome", items: [{ type: "Edit", name: "Address and search bar", value: "" }] }] }));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(bak), { ollamaUrl: "http://127.0.0.1:11434", model: process.env.MODEL || "gemma4:26b", port: PORT, voicePort: 5172, notesDir: "card_vault", webSearch: true, personalityEvery: 1000 })));
    fs.writeFileSync(set, JSON.stringify({ heartbeat: { on: false }, journal: { on: false }, board: { on: false }, queue: { on: false } }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "", ATLAS_HUB_SECRETS_DIR: path.join(TMP, "s"), ATLAS_DESK_HELPER: path.join(__dirname, "fake_desk_helper.js"), DESK_WORLD: WORLD, ATLAS_DESK_PROFILE: path.join(TMP, "c"), ATLAS_DESK_HEADLESS: "1" }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    for (let i = 0; i < 60; i++) { await sleep(500); try { const s = await req("GET", "/api/state"); if (s.online && s.model) break; } catch (e) { /* starting */ } }
    const say = async (t) => { await req("POST", "/api/send", { text: t }); await sleep(400); for (let i = 0; i < 200 && (await req("GET", "/api/state")).busy; i++) await sleep(300); await sleep(200); }, top = async () => (await req("GET", "/api/desk")).jobs[0] || {}, drop = async () => { const j = await top(); if (j.status === "waiting") await req("POST", "/api/pings/" + j.ping + "/answer", { choice: "Not now" }); };
    const misses = () => { try { return fs.readFileSync(path.join(APP, "data", "misses.jsonl"), "utf8").trim().split("\n").map((x) => JSON.parse(x).kind); } catch (e) { return []; } };
    let good = 0, n = 0; for (let k = 0; k < (Number(process.env.REPEAT) || 3); k++) { await req("POST", "/api/clear", {}); await say("Play 2048 until you win"); await drop();
      for (const t of ["Search up google snake, play and win", "Play google snake and win"]) { const was = (await top()).id, m = misses().length; await say(t); const j = await top(), yes = j.id !== was && j.status === "waiting", r = (await req("GET", "/api/history")).messages.filter((x) => x.role === "assistant").pop().text; n++; if (yes) good++;
        console.log((yes ? "CARD " : "NONE ") + t + " | caught: " + misses().slice(m).join("+") + " | " + (yes ? j.steps.map((s) => s.do + "(" + (s.url || s.text || s.target || "") + ")").join(" ") : "") + " | " + r.replace(/\s+/g, " ").slice(0, 230)); await drop(); } }
    console.log(good + " of " + n + " ended in a real card");
  } catch (e) { console.log("crashed " + e.stack + out.slice(-500)); } finally { if (srv) srv.kill(); fs.writeFileSync(cfgFile, bak); fs.rmSync(set, { force: true }); fs.rmSync(path.join(APP, "card_vault"), { recursive: true, force: true }); process.exit(0); }
})();
