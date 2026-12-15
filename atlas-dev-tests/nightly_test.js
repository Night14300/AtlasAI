// Daily fresh chat (section 76) inside the real server with a fake model:
//  - a missed night is caught up at start
//  - a failed reflection keeps the whole chat (nothing archived, nothing cleared) and retries
//  - the server killed in the middle of a run loses nothing
//  - it never clears while the person is mid-conversation
//  - on success: transcript archived in full, summary saved, chat cleared, open items and pending approvals carried over
//  - rated replies survive the nightly clear; the summary reaches the prompt; transcript_search finds old details
//  - a manual Clear archives the transcript too
// Run with: bash sandbox.sh nightly_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3161, VAULT = path.join(APP, "ni_test_vault"), DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 700))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
let mode = "fail", summaryCalls = 0, lastSys = "", toolResult = "";
require("./mock_base.js")({
  port: 11561,
  once: async (b) => {
    const p = (b.format && b.format.properties) || {};
    if (p.summary && p.unfinished) {
      summaryCalls++;
      if (mode === "fail") return "not json at all";
      if (mode === "slow") { await sleep(8000); return "{}"; }
      return JSON.stringify({ summary: "We picked the name Rise & Crumb for the bakery site and booked a call with Dana for Thursday.", unfinished: ["Send Dana the draft homepage"] });
    }
    return "ok";
  },
  stream: (b, c) => {
    lastSys = c.sys;
    if (/bakery name/.test(c.u)) { if (c.last.role === "tool") { toolResult = c.lastText; return c.say("It was Rise & Crumb."); } return c.call("transcript_search", { query: "bakery name" }); }
    return c.say("Sure.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function start() {
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_NIGHTLY_CHECK_MS: "700" }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  return up;
}
async function stop(hard) { if (!srv) return; if (hard) srv.kill("SIGKILL"); else srv.kill(); await new Promise((r) => srv.once("exit", r)); srv = null; await sleep(400); }
const hist = async () => (await req("GET", "/api/history")).json.messages;
const view = async () => (await req("GET", "/api/days")).json;
const files = () => { try { return fs.readdirSync(path.join(DATA, "transcripts")).filter((f) => /\.json$/.test(f)); } catch (e) { return []; } };
const waitFor = async (fn, ms) => { for (let i = 0; i < (ms || 15000) / 300; i++) { if (await fn()) return true; await sleep(300); } return false; };

(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(VAULT, { recursive: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11561", port: PORT, voicePort: 5161, notesDir: "ni_test_vault", webSearch: false, personalityEvery: 1000 })));
    const d = new Date(Date.now() - 5 * 60000), hhmm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { on: false }, nightly: { time: hhmm, retryMinutes: 0.05, busyMinutes: 30 } }));
    // Yesterday's chat (the PC was off at the nightly time): made-up content.
    const t0 = Date.now() - 20 * 3600000, H = [
      { id: "m1", role: "user", text: "Let's pick a bakery name for the client site", ts: t0 },
      { id: "m2", role: "assistant", text: "How about Rise & Crumb?", ts: t0 + 60000, tag: "happy" },
      { id: "m3", role: "user", text: "Love it. Also book a call with Dana Thursday at 2", ts: t0 + 120000 },
      { id: "m4", role: "assistant", text: "Booked the call with Dana for Thursday at 2 PM.", ts: t0 + 180000 }
    ];
    fs.writeFileSync(path.join(DATA, "history.json"), JSON.stringify(H));
    fs.writeFileSync(path.join(DATA, "pings.json"), JSON.stringify([{ id: "p1", text: "Approve? Send the invoice email to a client", options: ["Approve", "Decline"], status: "open", ts: t0 + 200000, actionLabel: "Send the invoice email" }]));
    fs.writeFileSync(path.join(DATA, "settings.json"), JSON.stringify({ growPersonality: false }));

    // 1. failing reflection, caught up at start
    ok("server is up", await start(), out.slice(-300));
    await waitFor(async () => summaryCalls >= 1);
    await sleep(800);
    let v = (await view()).nightly;
    ok("a missed night is caught up right after start", summaryCalls >= 1, JSON.stringify(v));
    ok("a failed reflection is recorded with a retry planned", v.tries >= 1 && /didn't|valid JSON/.test(v.lastError) && v.nextTryAt > 0, JSON.stringify(v));
    let h = await hist();
    ok("a failed reflection keeps the whole chat", ["m1", "m2", "m3", "m4"].every((id) => h.some((m) => m.id === id)), JSON.stringify(h.map((m) => m.id)));
    ok("nothing is archived or summarized after a failure", files().length === 0 && !fs.existsSync(path.join(DATA, "days.json")), files().join(","));
    await req("POST", "/api/rate", { id: "m2", rating: "good" });
    const n1 = summaryCalls; await waitFor(async () => summaryCalls > n1, 10000);
    ok("it retries by itself", summaryCalls > n1, String(summaryCalls));

    // 2. killed in the middle of a run
    mode = "slow"; const n2 = summaryCalls; await waitFor(async () => summaryCalls > n2, 10000);
    await stop(true);
    const raw = JSON.parse(fs.readFileSync(path.join(DATA, "history.json"), "utf8"));
    ok("the server killed mid-run loses nothing", ["m1", "m2", "m3", "m4"].every((id) => raw.some((m) => m.id === id)), JSON.stringify(raw.map((m) => m.id)));

    // 3. mid-conversation: a message from a minute ago
    raw.push({ id: "m5", role: "user", text: "quick question about the logo", ts: Date.now() - 60000 }, { id: "m6", role: "assistant", text: "Go ahead.", ts: Date.now() - 55000 });
    fs.writeFileSync(path.join(DATA, "history.json"), JSON.stringify(raw));
    mode = "ok"; const n3 = summaryCalls;
    ok("server restarts", await start(), out.slice(-300));
    await sleep(3500);
    v = (await view()).nightly; h = await hist();
    ok("it doesn't clear while the person is mid-conversation", h.length === 6 && summaryCalls === n3 && /mid-conversation/.test(v.lastResult), JSON.stringify(v.lastResult));
    await stop();

    // 4. quiet again: success
    const raw2 = JSON.parse(fs.readFileSync(path.join(DATA, "history.json"), "utf8")); raw2.forEach((m) => { if (m.id === "m5") m.ts = Date.now() - 50 * 60000; if (m.id === "m6") m.ts = Date.now() - 49 * 60000; });
    fs.writeFileSync(path.join(DATA, "history.json"), JSON.stringify(raw2));
    ok("server restarts again", await start(), out.slice(-300));
    await waitFor(async () => (await view()).nightly.lastOkAt > 0, 15000);
    v = await view(); h = await hist();
    ok("the run succeeds once you're quiet", v.nightly.lastOkAt > 0 && v.nightly.tries === 0, JSON.stringify(v.nightly));
    const arch = files().map((f) => JSON.parse(fs.readFileSync(path.join(DATA, "transcripts", f), "utf8")).messages).flat();
    ok("the full transcript is archived (every message)", ["m1", "m2", "m3", "m4", "m5", "m6"].every((id) => arch.some((m) => m.id === id)), JSON.stringify(arch.map((m) => m.id)));
    const days = JSON.parse(fs.readFileSync(path.join(DATA, "days.json"), "utf8"));
    ok("the day summary is saved", days.length === 1 && /Rise & Crumb/.test(days[0].summary) && days[0].unfinished[0] === "Send Dana the draft homepage", JSON.stringify(days));
    ok("the chat is cleared", !h.some((m) => /^m\d$/.test(m.id)), JSON.stringify(h.map((m) => m.id)));
    const carry = h.find((m) => m.carryOver);
    ok("unfinished tasks carry over", carry && /Send Dana the draft homepage/.test(carry.text), carry && carry.text);
    ok("pending approvals carry over, answerable in the chat", carry && /Send the invoice email/.test(carry.text) && carry.ask && carry.ask[0].id === "p1", JSON.stringify(carry && carry.ask));
    ok("the approval itself is untouched", (await req("GET", "/api/pings")).json.pings.some((p) => p.id === "p1" && p.status === "open"), "");
    const t = (await req("GET", "/api/training")).json;
    ok("a rated reply survives the nightly clear", t.good === 1 && /Rise & Crumb/.test((await req("GET", "/api/training-export?kind=sft")).body), JSON.stringify(t));
    const n4 = summaryCalls; await sleep(2500);
    ok("it runs once per night, not again", summaryCalls === n4, String(summaryCalls - n4));

    // 5. using the past
    await req("POST", "/api/send", { text: "what was the bakery name we picked?" });
    await waitFor(async () => { const x = await hist(); return /It was Rise & Crumb/.test((x[x.length - 1] || {}).text || ""); }, 8000);
    ok("the day summary is in Atlas's prompt", /Earlier days/.test(lastSys) && /Rise & Crumb for the bakery/.test(lastSys), lastSys.slice(0, 200));
    ok("transcript_search finds the old detail", /How about Rise & Crumb\?/.test(toolResult) && /Day \d{4}-\d{2}-\d{2}/.test(toolResult), toolResult.slice(0, 300));
    const dl = (await view()).days, one = (await req("GET", "/api/days/" + dl[0].key)).json;
    ok("past days can be listed and read", dl.length >= 1 && one.messages.some((m) => m.id === "m2") && /Rise/.test(one.summary), JSON.stringify(dl));

    // 6. manual clear archives too
    const before = (await hist()).map((m) => m.id);
    await req("POST", "/api/clear", {}); await sleep(300);
    const arch2 = files().map((f) => JSON.parse(fs.readFileSync(path.join(DATA, "transcripts", f), "utf8")).messages).flat();
    ok("a manual Clear archives the transcript before clearing", before.every((id) => arch2.some((m) => m.id === id)) && (await hist()).length === 0, "");
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    await stop().catch(() => {});
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    fs.rmSync(VAULT, { recursive: true, force: true });
    console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
  }
})();
