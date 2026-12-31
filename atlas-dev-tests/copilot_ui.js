// The new interface pieces in a real browser (PC and phone): grouped tabs, Ctrl+K, Health, the BPM slider and the core's
// pulse, receipts, answer buttons in the chat, the live status line, quieter rating buttons, and Skills and trust.
// Run: bash sandbox.sh copilot_ui_run.sh   (screenshots: copilot_*.png next to this file in the sandbox)
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const { chromium, devices } = require("playwright");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3145, BASE = "http://127.0.0.1:" + PORT, VAULT_NAME = "copilot_ui_vault";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 800))); };
function req(method, p, body) {
  return new Promise((res) => { const r = http.request(BASE + p, { method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { try { res(JSON.parse(t)); } catch (e) { res(null); } }); }); r.on("error", () => res(null)); if (body) r.write(JSON.stringify(body)); r.end(); });
}
const realUser = (c) => String(([...c.msgs].reverse().find((m) => m.role === "user" && !/^(SYSTEM|ASK GATE)/.test(String(m.content))) || {}).content || "");
require("./mock_base.js")({
  port: 11545,
  // "take your time": a reply that really takes 1.8 s, streamed by hand (so the live status line has time to show)
  extra: (url, b, r) => {
    if (url !== "/api/chat" || !b.stream) return false;
    const u = String(([...(b.messages || [])].reverse().find((m) => m.role === "user") || {}).content || "");
    if (!/take your time/.test(u)) return false;
    r.setHeader("Content-Type", "application/x-ndjson");
    setTimeout(() => { r.write(JSON.stringify({ message: { role: "assistant", content: "[state:neutral]\nThere you go." } }) + "\n"); r.write(JSON.stringify({ done: true }) + "\n"); r.end(); }, 1800);
    return true;
  },
  once: (b) => {
    const p = (b.format && b.format.properties) || {};
    if (p.noticed) return JSON.stringify({ noticed: [], hypotheses: [], candidate_actions: [] });
    if (p.actions) return JSON.stringify({ nothing_worth_doing: true, actions: [] });
    if (p.did) return JSON.stringify({ did: "x", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    if (p.already_done) return JSON.stringify({ already_done: true, ways: [], cheapest: "", needs_info: false, escalate: false, reason: "none", tried: "", failed: "", recommendation: "", question: "" });
    return "ok";
  },
  stream: (b, c) => {
    const u = realUser(c), lastTool = c.last.role === "tool";
    if (/remember maya/.test(u)) return c.call("remember", { fact: "Sister Maya is a nurse", category: "People" });
    if (/ask me to pick/.test(u)) return c.call("ask_user", { question: "Which color?", options: ["Red", "Blue"] });
    if (/add a task/.test(u)) return lastTool ? c.say("Added it.") : c.call("run_tool", { slug: "TODOIST_CREATE_TASK", arguments: { content: "Water the plants" } });
    if (/take your time/.test(u)) return new Promise((r) => setTimeout(r, 1800)).then(() => c.say("There you go."));
    c.say("Hello.");
  }
});
const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  let b = null;
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11545", port: PORT, voicePort: 5145, webSearch: false, notesDir: VAULT_NAME, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: true, startupDelayMinutes: 0, skipIfChattedMinutes: 0, quietStart: "00:00", quietEnd: "00:00", curiosity: false, searchOnObserve: false }, journal: { quietSeconds: 6000, idleMinutes: 6000 }, board: { on: false }, queue: { on: false } }));
    fs.writeFileSync("copilot_state.json", JSON.stringify({ connected: ["todoist", "googlecalendar", "gmail"] }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "copilot_fake.log"), ATLAS_FAKE_STATE: path.join(__dirname, "copilot_state.json") }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); const s = await req("GET", "/api/state"); up = !!(s && s.online && s.model); }
    ok("server is up", up, out.slice(-300));
    for (let i = 0; i < 30; i++) { const s = await req("GET", "/api/composio/status?refresh=1"); if (s && (s.connected || []).length >= 3) break; await sleep(400); }

    b = await chromium.launch();
    /* ---------- PC ---------- */
    const pc = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errs = [];
    pc.on("pageerror", (e) => errs.push(e.message));
    await pc.goto(BASE + "/"); await pc.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 20000 });
    const groups = await pc.$$eval(".chathead .tgroup", (g) => g.map((x) => x.getAttribute("aria-label") + ":" + x.querySelectorAll("button").length));
    ok("the PC tabs are grouped: Atlas, Services, Setup", groups.join() === "Atlas:5,Services:5,Setup:5", groups.join());
    // Ctrl+K -> Health
    await pc.keyboard.press("Control+k"); await pc.waitForSelector(".kpal:not([hidden]) input");
    await pc.keyboard.type("health"); await pc.keyboard.press("Enter");
    await pc.waitForSelector("#hlPanel:not([hidden]) .hl-item", { timeout: 8000 }).catch(() => {});
    const hl = await pc.$$eval("#hlGrid .hl-item b", (x) => x.map((e) => e.textContent));
    ok("Ctrl+K finds Health and the panel lists what Atlas depends on", hl.length >= 6 && hl.some((t) => /Model/.test(t)) && hl.some((t) => /Services/.test(t)), hl.join(" | "));
    await pc.screenshot({ path: "copilot_pc_health.png" });
    await pc.click("#hlBtn"); // close Health so the chat is in view
    // receipts, live status, rating buttons, answer buttons
    await pc.fill("#msg", "please remember maya"); await pc.keyboard.press("Enter");
    await pc.waitForSelector(".msg.atlas .receipt.done", { timeout: 10000 }).catch(() => {});
    ok("a receipt chip shows what Atlas really did", /Saved to memory: Sister Maya is a nurse/.test(await pc.$eval(".msg.atlas:last-of-type .receipts", (e) => e.textContent).catch(() => "")), await pc.$eval("#log", (e) => e.textContent.slice(-300)).catch(() => ""));
    const op = await pc.$eval(".msg.atlas .rate", (e) => getComputedStyle(e).opacity).catch(() => "?");
    ok("on the PC the rating buttons stay hidden until you point at the reply", op === "0", op);
    await pc.fill("#msg", "take your time"); await pc.keyboard.press("Enter");
    const st = await pc.waitForSelector(".livestatus", { timeout: 3000 }).then(() => true).catch(() => false);
    ok("a live status line shows while Atlas works", st);
    await pc.waitForFunction(() => !document.querySelector(".livestatus"), null, { timeout: 8000 }).catch(() => {});
    ok("the status line goes away when the reply is in", !(await pc.$(".livestatus")));
    await pc.fill("#msg", "ask me to pick a color"); await pc.keyboard.press("Enter");
    await pc.waitForSelector(".askbtn", { timeout: 10000 }).catch(() => {});
    const btns = await pc.$$eval(".askbtn", (x) => x.map((e) => e.textContent));
    ok("the question's answer buttons are in the chat", btns.join() === "Red,Blue", btns.join());
    const txt = await pc.$eval(".msg.atlas:last-of-type .txt", (e) => e.textContent).catch(() => "");
    ok("the message no longer says to look for a card", !/card on your phone/.test(txt), txt);
    await pc.screenshot({ path: "copilot_pc_chat.png" });
    await pc.click(".askbtn:has-text('Blue')");
    await pc.waitForSelector(".askdone", { timeout: 5000 }).catch(() => {});
    ok("tapping an answer answers the card and shows it", /You answered: Blue/.test(await pc.$eval(".askdone", (e) => e.textContent).catch(() => "")));
    const pings = (await req("GET", "/api/pings")).pings || [];
    ok("the card is answered on the server too", pings.some((p) => p.text === "Which color?" && p.answer === "Blue"), JSON.stringify(pings.map((p) => [p.text, p.answer])));
    // Autonomy: BPM slider, pulse, skills
    await pc.click("#auBtn"); await pc.waitForSelector("#auBpm .av-bpm input[type=range]");
    ok("the Autonomy tab has the BPM slider at every 30 minutes", /1\/30 BPM/.test(await pc.$eval("#auBpm .av-bpm-top", (e) => e.textContent)) && (await pc.$eval("#auBpm input", (e) => e.value)) === "2");
    await pc.focus("#auBpm input"); await pc.keyboard.press("End"); await sleep(1200);
    let hb = await req("GET", "/api/heartbeat");
    ok("moving the slider to the end sets 60 BPM", Math.round(hb.bpm) === 60 && /60 BPM/.test(await pc.$eval("#auBpm .av-bpm-top", (e) => e.textContent)), JSON.stringify({ bpm: hb.bpm }));
    ok("at a fast speed the slider explains what is reused", /read at most every 15 minutes/.test(await pc.$eval("#auBpm .av-bpm-note", (e) => e.textContent)));
    await pc.screenshot({ path: "copilot_pc_autonomy.png" });
    await pc.click("#auBpm button:has-text('Back to every 30 minutes')"); await sleep(1000);
    hb = await req("GET", "/api/heartbeat");
    ok("'Back to every 30 minutes' resets it", Math.abs(hb.everyMinutes - 30) < 0.01, hb.everyMinutes);
    const sk = await pc.$$eval("#skGrid .sk-item", (x) => x.length);
    ok("Autonomy shows four skills, and the Trust list with a level for each kind (README 102)", sk === 4 && (await pc.$$eval("#trKinds .tr-row", (x) => x.length)) > 5 && !(await pc.$("#skTrust")), sk);
    await pc.click("#viewTabs button:has-text('Core')").catch(() => {});
    await req("POST", "/api/heartbeat", { action: "tick" });
    const pulse = await pc.waitForFunction(() => window.AtlasHolo && window.AtlasHolo.beating() && document.documentElement.dataset.beat, null, { timeout: 8000 }).then(() => true).catch(() => false);
    ok("a heartbeat runs the core's beat animation", pulse);
    if (pulse) await pc.screenshot({ path: "copilot_pc_pulse.png" });
    const over = await pc.waitForFunction(() => !window.AtlasHolo.beating() && !document.documentElement.dataset.beat, null, { timeout: 60000 }).then(() => true).catch(() => false);
    ok("the beat animation ends when the heartbeat ends", over);
    ok("no page errors on the PC", !errs.length, errs.join(" | "));

    /* ---------- phone ---------- */
    const ph = await (await b.newContext(Object.assign({}, devices["iPhone 13"]))).newPage(), perrs = [];
    ph.on("pageerror", (e) => perrs.push(e.message));
    await ph.goto(BASE + "/m/"); await ph.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 20000 });
    await ph.waitForSelector(".receipt.done", { timeout: 8000 }).catch(() => {});
    ok("the phone shows the same receipts", await ph.$$eval(".receipt.done", (x) => x.length) >= 1);
    ok("and the answered question", /You answered: Blue/.test(await ph.$eval(".askdone", (e) => e.textContent).catch(() => "")));
    const pop = await ph.$eval(".msg.atlas .rate", (e) => getComputedStyle(e).opacity).catch(() => "?");
    ok("on the phone the rating buttons are dim, not hidden", Number(pop) > 0 && Number(pop) < 0.6, pop);
    await ph.click("#gear"); await ph.waitForSelector("#settings:not([hidden]) #auBpm input", { timeout: 5000 }).catch(() => {});
    ok("phone Settings has the heartbeat speed slider", /BPM/.test(await ph.$eval("#auBpm .av-bpm-top", (e) => e.textContent).catch(() => "")));
    const wide = await ph.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok("no sideways scrolling on the phone", !wide);
    await ph.$eval("#auBpm", (e) => e.scrollIntoView());
    await ph.screenshot({ path: "copilot_phone_settings.png" });
    ok("no page errors on the phone", !perrs.length, perrs.join(" | "));
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-600));
  } catch (e) { ok("crashed", false, e.stack); }
  try { b && await b.close(); } catch (e) { /* closed */ }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(path.join(APP, VAULT_NAME), { recursive: true, force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
