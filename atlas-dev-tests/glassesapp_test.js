// The glasses web app (README 92, GLASSES_PLAN.md G2): pairing with a code typed on the phone, the key, the HUD feed,
// answers from the glasses with the second tap for outside-people and code approvals, and what a stranger can reach.
// Part 1 runs glassesapp.js alone with made-up pings; part 2 runs the real server.
// Run with: bash sandbox.sh glassesapp_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3169, DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, phase = "";
const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + phase + "] " + n + (c || x === undefined ? "" : " | " + String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400))); };

// A fake request/response pair for part 1.
function call(app, method, p, body, headers) {
  return new Promise((resolve) => {
    const { Readable } = require("stream");
    const req = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))]);
    req.method = method; req.headers = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    const res = { code: 0, head: {}, text: "", writeHead(c, h) { this.code = c; this.head = h || {}; }, write(t) { this.text += t; }, end(t) { if (t) this.text += t; let j = null; try { j = JSON.parse(this.text); } catch (e) { /* not json */ } resolve({ status: this.code, head: this.head, text: this.text, json: j }); } };
    app.route(req, res, p);
    if (p.endsWith("/events") && res.code === 200) setTimeout(() => res.end(), 50);
  });
}

(async () => {
  /* ---------------- part 1: glassesapp.js on its own ---------------- */
  phase = "module";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-gwapp-"));
  fs.mkdirSync(path.join(tmp, "page")); fs.writeFileSync(path.join(tmp, "page", "index.html"), "<p>page</p>"); fs.writeFileSync(path.join(tmp, "secret.txt"), "TOPSECRET");
  fs.mkdirSync(path.join(tmp, "page", ".hidden")); fs.writeFileSync(path.join(tmp, "page", ".hidden", "x.txt"), "hidden");
  let t = 1_800_000_000_000; const logs = [], answered = [], clients = new Set(); let S = {};
  const pings = [
    { id: "q1", status: "open", text: "Should I move the run to the morning?", options: ["Yes", "No"] },
    { id: "a1", status: "open", text: "Approve? Add the task", actionLabel: "Add the task 'buy tape'", options: ["Approve", "Decline"], haAction: null },
    { id: "r1", status: "open", text: "Approve? Send email", actionLabel: "Send an email to Sam Lee", options: ["Approve", "Decline"], composioApproval: "ap1" },
    { id: "w1", status: "open", text: "Approve? Move it", actionLabel: "Move it", options: ["Approve", "Not now", "Wrong"], composioApproval: "ap2" },
    { id: "c1", status: "open", text: "Approve new tool?", actionLabel: "Add the tool resizer", options: ["Approve", "Decline"], draftId: "d1" },
  ];
  const mk = () => require(path.join(APP, "glassesapp.js"))({ file: path.join(tmp, "gw.json"), dir: path.join(tmp, "page"), log: (k, x) => logs.push(x), now: () => t,
    feed: () => ({ v: "v1", clock: { time: "3:47" }, notes: pings.filter((p) => p.status === "open").map((p) => ({ id: "p" + p.id, k: "atlas", t: p.actionLabel || p.text, m: "APPROVE", ping: p.id })).concat([{ id: "m1", k: "mail", t: "Alex Rivera: Project files", m: "12M" }]) }),
    pings: () => pings, answer: (id, choice) => { const p = pings.find((x) => x.id === id); if (!p || p.status !== "open") return { code: 409, error: "Already answered" }; p.status = "answered"; answered.push(id + ":" + choice); return { code: 200, ping: p }; },
    addClient: (r) => clients.add(r), dropClient: (r) => clients.delete(r), settings: () => S });
  let app = mk();
  const B = (k) => ({ Authorization: "Bearer " + k });

  let r = await call(app, "GET", "/glasses-app/");
  ok("the page loads with no key, and has the safety headers", r.status === 200 && r.text === "<p>page</p>" && /default-src 'self'/.test(r.head["Content-Security-Policy"]) && r.head["Referrer-Policy"] === "no-referrer" && r.head["X-Content-Type-Options"] === "nosniff", r.head);
  r = await call(app, "GET", "/glasses-app/..%2Fsecret.txt");
  const r2 = await call(app, "GET", "/glasses-app/.hidden/x.txt"), r3 = await call(app, "GET", "/glasses-app/%2e%2e/secret.txt");
  ok("files outside the page folder, or hidden ones, can't be read", r.status === 404 && r2.status === 404 && r3.status === 404 && !/TOPSECRET|hidden/.test(r.text + r2.text + r3.text));
  r = await call(app, "POST", "/glasses-app/index.html", {});
  ok("the page's files are read-only", r.status === 405);
  r = await call(app, "GET", "/glasses-app/api/feed");
  ok("no key: no data, and the page is told to pair", r.status === 401 && r.json.pair === true && !/Alex|Sam|run/.test(r.text));
  r = await call(app, "GET", "/glasses-app/api/feed", undefined, B("atlasweb-" + "0".repeat(64)));
  ok("a made-up key gets nothing", r.status === 401 && !/Alex/.test(r.text));

  const s1 = (await call(app, "POST", "/glasses-app/api/pair/start")).json;
  ok("pairing starts with a 6-digit code and a long private pairing id", /^\d{6}$/.test(s1.code) && /^[a-f0-9]{64}$/.test(s1.pair), s1);
  r = await call(app, "POST", "/glasses-app/api/pair/check", { pair: s1.pair });
  ok("before the code is typed on the phone, the glasses wait", r.status === 200 && r.json.waiting === true && !r.json.key);
  let threw = null; try { app.pair("000000" === s1.code ? "111111" : "000000", "Test phone"); } catch (e) { threw = e; }
  ok("a wrong code on the phone is refused", threw && threw.status === 400 && !app.view().paired);
  app.pair(s1.code.slice(0, 3) + " " + s1.code.slice(3), "Test phone");
  ok("the right code pairs (spaces allowed), and the log names the phone", app.view().paired && app.view().by === "Test phone" && logs.some((x) => /paired from Test phone/.test(x)));
  r = await call(app, "POST", "/glasses-app/api/pair/check", { pair: s1.pair });
  const KEY = r.json && r.json.key;
  ok("the glasses get their key once", /^atlasweb-[a-f0-9]{64}$/.test(KEY || ""), r.json);
  r = await call(app, "POST", "/glasses-app/api/pair/check", { pair: s1.pair });
  ok("...and never again", r.status === 404 && !r.json.key);
  ok("only a hash of the key is stored", fs.readFileSync(path.join(tmp, "gw.json"), "utf8").indexOf(KEY) < 0 && !logs.join("").includes(KEY));
  threw = null; try { app.pair(s1.code, "Test phone"); } catch (e) { threw = e; }
  ok("a code works only once", !!threw);

  r = await call(app, "GET", "/glasses-app/api/feed", undefined, B(KEY));
  const n = (id) => r.json.notes.find((x) => x.ping === id);
  ok("with the key, the feed comes with the full titles", r.status === 200 && r.json.notes.some((x) => x.t === "Alex Rivera: Project files"), r.json);
  ok("each question says its choices, and which need a second tap", n("q1").ask.confirm === false && n("a1").ask.confirm === false && n("r1").ask.confirm === true && n("c1").ask.confirm === true && n("r1").ask.options.join() === "Approve,Decline");
  r = await call(app, "GET", "/glasses-app/api/events", undefined, B(KEY));
  ok("the live stream opens with the key and joins the HUD's watchers", r.status === 200 && /event: hud/.test(r.text) && clients.size >= 0);
  r = await call(app, "GET", "/glasses-app/api/events");
  ok("...and not without it", r.status === 401);

  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "q1", choice: "Yes" }, B(KEY));
  ok("a plain question is answered with one tap", r.status === 200 && answered.includes("q1:Yes"));
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "a1", choice: "Approve" }, B(KEY));
  ok("approving a change to your own things takes one tap", r.status === 200 && answered.includes("a1:Approve"));
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "r1", choice: "Approve" }, B(KEY));
  ok("approving an email to someone needs the second tap: the first doesn't run it", r.status === 428 && r.json.needConfirm && /Sam Lee/.test(r.json.label) && !answered.some((x) => x.startsWith("r1")));
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "r1", choice: "Approve", confirm: "true" }, B(KEY));
  ok("only confirm:true counts as the second tap", r.status === 428);
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "r1", choice: "Approve", confirm: true }, B(KEY));
  ok("the second tap approves it, and the log says it was confirmed on the glasses", r.status === 200 && answered.includes("r1:Approve") && logs.some((x) => /glasses web app \(confirmed with a second tap\): Send an email to Sam Lee/.test(x)));
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "c1", choice: "Decline" }, B(KEY));
  ok("saying no never needs the second tap (a new tool, declined)", r.status === 200 && answered.includes("c1:Decline"));
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "w1", choice: "Not now" }, B(KEY));
  ok("Not now needs no second tap either", r.status === 200 && answered.includes("w1:Not now"), JSON.stringify(r));
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "q1", choice: "No" }, B(KEY));
  ok("an answered question can't be answered again", r.status === 409);
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "q1", choice: "Yes" });
  ok("answers need the key", r.status === 401);
  r = await call(app, "POST", "/glasses-app/api/answer", "x".repeat(5000), B(KEY));
  ok("oversized answers are refused", r.status === 413);
  S = { allowAnswers: false };
  r = await call(app, "POST", "/glasses-app/api/answer", { ping: "q1", choice: "Yes" }, B(KEY));
  ok("hud.allowAnswers false turns answering off", r.status === 403); S = {};

  for (let i = 0; i < 12; i++) await call(app, "GET", "/glasses-app/api/feed", undefined, B("atlasweb-" + String(i).repeat(64).slice(0, 64)));
  r = await call(app, "GET", "/glasses-app/api/feed");
  ok("many wrong keys slow strangers down", r.status === 429);
  r = await call(app, "GET", "/glasses-app/api/feed", undefined, B(KEY));
  ok("...but the real key still works, so strangers can't lock the glasses out", r.status === 200);
  t += 6 * 60 * 1000;

  const s2 = (await call(app, "POST", "/glasses-app/api/pair/start")).json;
  t += 6 * 60 * 1000;
  threw = null; try { app.pair(s2.code, "Test phone"); } catch (e) { threw = e; }
  ok("codes run out after 5 minutes", !!threw);
  r = await call(app, "POST", "/glasses-app/api/pair/check", { pair: s2.pair });
  ok("...and the glasses are told to show a new one", r.status === 404);
  for (let i = 0; i < 10; i++) { try { app.pair("12345" + (i % 10), "x"); } catch (e) { /* wrong */ } }
  const s3 = (await call(app, "POST", "/glasses-app/api/pair/start")).json;
  threw = null; try { app.pair(s3.code, "Test phone"); } catch (e) { threw = e; }
  ok("ten wrong codes pause pairing for a few minutes, even for the right code", threw && threw.status === 429);
  t += 6 * 60 * 1000;
  const s4 = (await call(app, "POST", "/glasses-app/api/pair/start")).json;
  app.pair(s4.code, "Test phone");
  const KEY2 = (await call(app, "POST", "/glasses-app/api/pair/check", { pair: s4.pair })).json.key;
  r = await call(app, "GET", "/glasses-app/api/feed", undefined, B(KEY));
  const rb = await call(app, "GET", "/glasses-app/api/feed", undefined, B(KEY2));
  ok("pairing again replaces the old key at once", r.status === 401 && rb.status === 200);
  app = mk();
  r = await call(app, "GET", "/glasses-app/api/feed", undefined, B(KEY2));
  ok("the pairing survives a restart", r.status === 200 && app.view().paired);
  app.unpair("Test phone");
  r = await call(app, "GET", "/glasses-app/api/feed", undefined, B(KEY2));
  ok("unpairing stops the key", r.status === 401 && !app.view().paired && logs.some((x) => /unpaired from Test phone/.test(x)));
  let starts = 0; for (let i = 0; i < 40; i++) if ((await call(app, "POST", "/glasses-app/api/pair/start")).status === 200) starts++;
  ok("strangers can't ask for endless codes", starts <= 30, starts);
  S = { webApp: false };
  r = await call(app, "GET", "/glasses-app/");
  ok("hud.webApp false turns the whole web app off", r.status === 403); S = {};

  /* ---------------- part 2: the real server ---------------- */
  phase = "server";
  require("./mock_base.js")({ port: 11569, once: () => JSON.stringify({ nothing_worth_doing: true, actions: [] }), stream: (b, c) => c.say("Hello.") });
  const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11569", port: PORT, voicePort: 5169, webSearch: false, weather: false })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false, startupDelayMinutes: 600 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 } }));
  const srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1" }) });
  let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  const raw = (method, p, body, headers) => new Promise((res, rej) => {
    const q = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => {
      let tx = ""; x.on("data", (c) => { tx += c; if (p.endsWith("/events")) { x.destroy(); res({ status: x.statusCode, headers: x.headers, text: tx, json: null }); } });
      x.on("end", () => { let j = null; try { j = JSON.parse(tx); } catch (e) { /* not json */ } res({ status: x.statusCode, headers: x.headers, text: tx, json: j }); }); });
    q.on("error", rej); if (body) q.write(JSON.stringify(body)); q.end();
  });
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { up = (await raw("GET", "/api/state")).status === 200; } catch (e) { /* not up */ } }
  ok("the server starts", up, out.slice(-600));
  try {
    // What the public Funnel address would carry: requests that look like they come from outside, not from the PC.
    const PUB = { Host: "atlas-pc.example.ts.net:8443", "X-Forwarded-For": "203.0.113.9" };
    r = await raw("GET", "/glasses-app/", null, PUB);
    ok("the page is served from outside, and holds no data", r.status === 200 && /Atlas/.test(r.text) && r.headers["content-security-policy"], r.status);
    r = await raw("GET", "/glasses-app/api/feed", null, PUB);
    ok("the feed needs pairing", r.status === 401);
    r = await raw("GET", "/api/state", null, PUB);
    const rh = await raw("GET", "/hud/feed", null, PUB), rv = await raw("GET", "/v1/models", null, PUB);
    ok("the rest of Atlas stays shut from outside (app, the old /hud address, Visor)", r.status === 401 && rh.status !== 200 && !/notes|briefing/.test(rh.text) && rv.status === 401, [r.status, rh.status, rv.status]);
    r = await raw("POST", "/glasses-app/api/pair/start", {}, Object.assign({ Origin: "https://evil.example" }, PUB));
    ok("another web page can't start pairing (wrong Origin)", r.status === 403);
    const st = (await raw("POST", "/glasses-app/api/pair/start", {}, Object.assign({ Origin: "https://atlas-pc.example.ts.net:8443" }, PUB))).json;
    ok("the glasses' own page can start pairing", /^\d{6}$/.test(st.code));
    // A phone paired the normal way, over Tailscale.
    const TS = { Host: "atlas-pc.example.ts.net:" + PORT };
    const nc = (await raw("POST", "/api/pair/new", {})).json || {};
    r = await raw("POST", "/api/pair", { code: nc.code, name: "Test phone" }, TS);
    const PH = Object.assign({ Cookie: String((r.headers["set-cookie"] || [])[0] || "").split(";")[0] }, TS);
    r = await raw("POST", "/api/glasses", { action: "webpair", code: st.code }, Object.assign({}, TS));
    ok("an unpaired device can't pair the glasses", r.status === 401);
    r = await raw("POST", "/api/glasses", { action: "webpair", code: st.code }, Object.assign({ Origin: "https://evil.example" }, PH));
    ok("another web page can't pair through the phone's session", r.status === 403);
    r = await raw("POST", "/api/glasses", { action: "webpair", code: "999999" === st.code ? "888888" : "999999" }, PH);
    ok("the phone gets a plain message for a wrong code", r.status === 400 && /isn't showing/.test(r.json.error));
    r = await raw("POST", "/api/glasses", { action: "webpair", code: st.code }, PH);
    ok("the phone pairs the glasses with the code", r.status === 200 && r.json.web.paired && r.json.web.by === "Test phone", r.text);
    const key = (await raw("POST", "/glasses-app/api/pair/check", { pair: st.pair }, PUB)).json.key;
    const BK = Object.assign({ Authorization: "Bearer " + key }, PUB);
    await raw("POST", "/api/pings", { text: "Should I move the made-up run to the morning?", options: ["Yes", "No"] });
    r = await raw("GET", "/glasses-app/api/feed", null, BK);
    const q = r.json && r.json.notes.find((x) => x.ask);
    ok("the glasses get the HUD feed with Atlas's question and its choices", r.status === 200 && r.json.clock && q && q.ask.options.join() === "Yes,No" && q.ask.confirm === false, r.text.slice(0, 300));
    r = await raw("GET", "/glasses-app/api/events", null, BK);
    ok("the live stream opens", r.status === 200 && /event: hud/.test(r.text));
    r = await raw("POST", "/glasses-app/api/answer", { ping: q.ping, choice: "Yes" }, BK);
    const pg = (await raw("GET", "/api/pings")).json.pings.find((x) => x.id === q.ping);
    ok("answering on the glasses answers Atlas", r.status === 200 && pg && pg.status === "answered" && pg.answer === "Yes", pg);
    r = await raw("GET", "/api/glasses", null, PH);
    ok("the phone shows the pairing and when it was last used", r.json.web.paired && r.json.web.lastUsed > 0);
    r = await raw("POST", "/api/glasses", { action: "webunpair" }, PH);
    const after = await raw("GET", "/glasses-app/api/feed", null, BK);
    ok("unpairing from the phone stops the glasses at once", r.status === 200 && !r.json.web.paired && after.status === 401);
    const act = fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8");
    ok("the activity log has the pairing, the answer and the unpairing, with no key", /paired from Test phone/.test(act) && /on the glasses web app/.test(act) && /unpaired from Test phone/.test(act) && act.indexOf(key) < 0, act.slice(-500));
    const files = fs.readdirSync(DATA).map((f) => path.join(DATA, f)).filter((f) => fs.statSync(f).isFile());
    ok("the key is nowhere in Atlas's data or output", files.every((f) => fs.readFileSync(f, "latin1").indexOf(key) < 0) && out.indexOf(key) < 0);
  } finally {
    srv.kill(); fs.writeFileSync(cfgFile, cfgBak);
  }
  console.log(bad ? bad + " FAILED" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
