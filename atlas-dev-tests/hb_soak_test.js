// Heartbeat soak: the REAL model with the heartbeat turned up fast (default 6 BPM: a beat every 10 s) for SOAK_MIN minutes
// (default 30), against pretend services (fake_composio.js) and a pretend web search. Checks that fast beats are safe:
//   ticks never overlap; chat still comes first (a reply arrives promptly and a running tick gives way);
//   outside services are read at most once per feedsEveryMinutes per feed; pings don't repeat; the journal doesn't grow
//   every beat; something new mid-soak is still noticed; no server errors; memory stays flat.
//   ATLAS_BOX=track bash sandbox.sh hb_soak_run.sh      (SOAK_MIN=10 for a short run, SOAK_BPM=12 to go faster)
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3154, VAULT_NAME = "hb_soak_vault", VAULT = path.join(APP, VAULT_NAME);
const MIN = Number(process.env.SOAK_MIN) || 30, BPM = Number(process.env.SOAK_BPM) || 6, FEED_MIN = 15;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-soak-")), FAKE_LOG = path.join(TMP, "fake.log"), FAKE_STATE = path.join(TMP, "state.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, p, body, timeout) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, timeout: timeout || 30000, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const lines = (f) => { try { return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { return ""; } };
const DDG_PORT = 3198;
const ddg = http.createServer((q, s) => {
  if (q.url.startsWith("/page")) { s.writeHead(200, { "Content-Type": "text/html" }); return s.end("<html><title>Guide</title><body><p>A practical guide with a clear answer.</p></body></html>"); }
  let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => { s.writeHead(200, { "Content-Type": "text/html" }); s.end('<div class="result"><a class="result__a" href="http://127.0.0.1:' + DDG_PORT + '/page1">Result</a><a class="result__snippet">A useful summary.</a></div>'); });
});
ddg.listen(DDG_PORT, "127.0.0.1");

const WORLD = { events: [{ summary: "Dentist appointment", dayK: 1, h: 9, durH: 1 }, { summary: "Client call with Dana", dayK: 1, h: 9, m: 30, durH: 1 }], tasks: [{ content: "Pay the electricity bill", dueK: -2 }] };
const WORLD2 = Object.assign({}, WORLD, { unread: [{ sender: "Mom <mom@family.example>", subject: "Call me when you can, it's about Grandpa" }] });
const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok }); console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " | " + detail : "")); };

(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(path.join(VAULT, "journal"), { recursive: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11434", model: "qwen4:35b-a3b-q4_K_M", port: PORT, voicePort: 5154, notesDir: VAULT_NAME, webSearch: true, personalityEvery: 1000, ownerName: "Alex Rivera", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: true, everyMinutes: 1 / BPM, startupDelayMinutes: 0, feedsEveryMinutes: FEED_MIN, quietStart: "00:00", quietEnd: "00:00", allowSessions: false, maxPingsPerDay: "unlimited" }, limits: { dailyAutoPings: "unlimited" }, journal: { quietSeconds: 100000, idleMinutes: 100000 }, board: { on: false }, queue: { on: false } }));
    fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"], world: WORLD }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: FAKE_LOG, ATLAS_FAKE_STATE: FAKE_STATE, ATLAS_HEARTBEAT_CHECK_MS: "1000", ATLAS_DDG_URL: "http://127.0.0.1:" + DDG_PORT + "/html/", ATLAS_TEST_ALLOW_PRIVATE: "1" }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 90 && !up; i++) { await sleep(1000); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    if (!up) throw new Error("server did not come up: " + out.slice(-400));
    console.log("Soak: " + MIN + " min at " + BPM + " BPM (a beat every " + Math.round(60 / BPM) + " s), feeds every " + FEED_MIN + " min");
    const t0 = Date.now(), end = t0 + MIN * 60000, chats = [], rss = [];
    let changed = 0, chatAt = [0.3, 0.6].map((f) => t0 + f * MIN * 60000);
    while (Date.now() < end) {
      await sleep(5000);
      if (!changed && Date.now() > t0 + MIN * 60000 * 0.45) { changed = Date.now(); fs.writeFileSync(FAKE_STATE, JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"], world: WORLD2 })); console.log("  (Mom's email arrives, minute " + Math.round((changed - t0) / 60000) + ")"); }
      if (chatAt.length && Date.now() > chatAt[0]) {
        chatAt.shift();
        // Wait for a tick to be running, then chat: the tick must give way and the reply must come promptly.
        for (let i = 0; i < 40; i++) { const v = (await req("GET", "/api/heartbeat")).json; if (v.running) break; await sleep(500); }
        const s0 = Date.now(); await req("POST", "/api/send", { text: "Quick one: what's 12 times 12?" });
        let done = false; for (let i = 0; i < 240 && !done; i++) { await sleep(500); const s = (await req("GET", "/api/state")).json; done = s && !s.busy && Date.now() - s0 > 1500; }
        chats.push(Math.round((Date.now() - s0) / 1000)); console.log("  chat answered in " + chats[chats.length - 1] + " s");
      }
      try { const h = (await req("GET", "/api/health")).json; if (h && h.memory && h.memory.rss) rss.push(h.memory.rss); } catch (e) { /* skip */ }
    }
    await req("POST", "/api/heartbeat", { action: "stop" }); await sleep(8000);
    // ---- evaluate
    const act = lines(path.join(APP, "data", "activity.jsonl")), ticks = act.filter((a) => a.kind === "heartbeat" && /^Tick \w+ (done|yielded|failed|out of time|loop stopped) in (\d+)s/.test(a.text)).map((a) => { const m = /^Tick (\w+) (\S+(?: of time| stopped)?) in (\d+)s/.exec(a.text); return { id: m[1], status: m[2], end: a.ts, start: a.ts - Number(m[3]) * 1000 - 999 }; });
    const nTicks = ticks.length, expected = MIN * BPM;
    check("ticks ran at speed", nTicks >= expected * 0.25, nTicks + " ticks in " + MIN + " min (" + (nTicks / MIN).toFixed(1) + "/min; " + BPM + " BPM wanted, but a beat never starts while one is running)");
    let overlaps = 0; for (let i = 1; i < ticks.length; i++) if (ticks[i].start < ticks[i - 1].end - 1500) overlaps++;
    check("ticks never overlap", overlaps === 0, overlaps + " overlap(s)");
    const statuses = ticks.reduce((m, t) => ((m[t.status] = (m[t.status] || 0) + 1), m), {});
    check("no failed ticks", !statuses.failed, JSON.stringify(statuses));
    const feedCalls = lines(FAKE_LOG).filter((x) => x.exec && /_(LIST|FILTER|FETCH)/.test(x.exec));
    const perFeed = feedCalls.reduce((m, x) => ((m[x.exec] = (m[x.exec] || 0) + 1), m), {}), maxReads = Math.ceil(MIN / FEED_MIN) + 1;
    check("services read at most once per " + FEED_MIN + " min per feed", Object.values(perFeed).every((n) => n <= maxReads), JSON.stringify(perFeed) + " (max " + maxReads + ")");
    const hist = ((await req("GET", "/api/history")).json.messages || []), pings = hist.filter((m) => /^Atlas \(on its own\): /.test(m.text || "")).map((m) => ({ ts: m.ts, text: m.text.slice(20) }));
    const billPings = pings.filter((p) => /bill|electric/i.test(p.text)).length, clashPings = pings.filter((p) => /dentist|dana|overlap|conflict/i.test(p.text)).length;
    check("pings don't repeat", billPings <= 1 && clashPings <= 1 && pings.length <= 4, pings.length + " ping(s): " + pings.map((p) => p.text.slice(0, 70)).join(" | "));
    check("noticed the new email at speed", pings.some((p) => p.ts >= changed && /mom|grandpa/i.test(p.text)), changed ? "" : "the world never changed");
    const journal = (read(path.join(VAULT, "journal", "journal.md")).match(/^### /gm) || []).length;
    check("journal doesn't grow every beat", journal <= 8, journal + " entries for " + nTicks + " ticks");
    const searches = lines(path.join(APP, "data", "activity.jsonl")).filter((a) => /curiosity/.test(a.text || "")).length;
    check("curiosity stays within its pace", searches <= Math.ceil(MIN / FEED_MIN) + 2, searches + " curiosity run(s)");
    check("chat comes first", chats.length === 2 && chats.every((s) => s <= 60), "replies in " + chats.join(" s, ") + " s");
    const yielded = statuses.yielded || 0;
    check("a running tick gave way to chat", yielded >= 1 || chats.length === 0, yielded + " tick(s) gave way");
    if (rss.length > 4) { const a = rss.slice(0, 3).reduce((x, y) => x + y, 0) / 3, b = rss.slice(-3).reduce((x, y) => x + y, 0) / 3; check("memory stays flat", b < a * 1.5 + 50e6, Math.round(a / 1e6) + " MB -> " + Math.round(b / 1e6) + " MB"); }
    const errs = (out.match(/TypeError|ReferenceError|Unhandled|ECONNRESET/g) || []).length;
    check("no server errors", errs === 0, errs + " error line(s)" + (errs ? ": " + out.split("\n").filter((l) => /TypeError|ReferenceError|Unhandled/.test(l)).slice(0, 3).join(" / ") : ""));
  } catch (e) { check("soak ran", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  await sleep(1500);
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(VAULT, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok).length;
  console.log("\n" + (failed ? failed + " FAILED" : "ALL PASSED") + " (" + results.length + " checks)");
  process.exit(failed ? 1 : 0);
})();
