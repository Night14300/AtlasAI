// The Core / Mission / Memory / Board tabs in the control center and the phone app, in a real browser.
// Run: bash sandbox.sh views_ui_run.sh   (screenshots: views_*.png next to this file in the sandbox)
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const { chromium, devices } = require("playwright");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3143, BASE = "http://127.0.0.1:" + PORT;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 1800))); };
function req(method, p, body) {
  return new Promise((res) => { const r = http.request(BASE + p, { method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { try { res(JSON.parse(t)); } catch (e) { res(null); } }); }); r.on("error", () => res(null)); if (body) r.write(JSON.stringify(body)); r.end(); });
}
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8");
let srv = null, mock = null, out = "";
(async () => {
  let b = null;
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.rmSync(path.join(APP, "notes_ui_vault"), { recursive: true, force: true });
    fs.writeFileSync("fake_composio.log", ""); fs.writeFileSync("fake_state.json", "{}"); fs.writeFileSync("mock15.log", "");
    // a small made-up brain (README 83), already moved over from the memory note
    const T0 = Date.now(), mem = (id, text, type, region, s) => ({ id, text, type, region, s, born: T0 - 5 * 86400000, used: T0, uses: 2, src: "growth" });
    fs.writeFileSync(path.join(APP, "data", "brain.json"), JSON.stringify({ v: 1, migrated: T0 - 86400000, decayedAt: T0, neurons: [
      mem("n1", "Quinn is a freelance web designer.", "fact", "Work", 0.9), mem("n2", "Quinn's sister Ana lives in Boulder.", "fact", "People", 0.7),
      mem("n3", "I like it when Quinn thinks out loud while designing.", "feeling", "Work", 0.6), mem("n4", "Show two layout options, never five.", "lesson", "Work", 0.8),
      mem("n5", "Would Quinn like a weekly playlist from me?", "question", "Interests", 0.3), mem("n6", "Call the tool before saying something is done.", "self", "Me", 0.95),
      mem("n7", "Quinn runs on Saturday mornings.", "fact", "Routines", 0.5)],
      links: [["n1", "n3", 0.6, "design work"], ["n1", "n4", 0.7, "how Quinn chooses"], ["n3", "n4", 0.4, "working together"], ["n2", "n7", 0.3, "weekends"], ["n6", "n4", 0.4, "doing it right"]].map(([a, bb, w, why]) => ({ a, b: bb, w, why, born: T0, used: T0 })) }));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11499", port: PORT, voicePort: 5143, webSearch: false, notesDir: "notes_ui_vault", reservationName: "Quinn" })));
    mock = spawn(process.execPath, ["mock15.js"], { cwd: __dirname, stdio: "ignore" });
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "fake_composio.log"), ATLAS_FAKE_STATE: path.join(__dirname, "fake_state.json") }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); const s = await req("GET", "/api/state"); up = !!(s && s.online && s.model); }
    ok("server is up", up, out.slice(-300));
    for (let i = 0; i < 40; i++) { const s = await req("GET", "/api/composio/status"); if (s && s.refreshedAt) break; await sleep(400); }

    // seed: autonomy stopped so the queue holds still, tasks, and a checked board (the brain is seeded before the start)
    await req("POST", "/api/heartbeat", { action: "stop" });
    for (const [t, g] of [["Research invoice apps", "urgent"], ["Tidy the client notes", "normal"], ["Plan next week", "normal"], ["Look into a new mic", "later"]]) await req("POST", "/api/tasks", { action: "add", title: t, group: g, detail: g === "urgent" ? "Free ones, with recurring invoices" : "" });
    await req("POST", "/api/board", { action: "check" });
    for (let i = 0; i < 40; i++) { const v = await req("GET", "/api/board"); if (v && !v.checking && v.checkedAt) break; await sleep(300); }

    b = await chromium.launch();
    /* ---------- PC ---------- */
    const pc = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errs = [];
    pc.on("pageerror", (e) => errs.push(e.message));
    await pc.goto(BASE + "/"); await pc.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 20000 });
    const tabs = await pc.$$eval("#viewTabs [role=tab]", (x) => x.map((e) => e.textContent));
    ok("the PC has Core, Mission, Memory, Board, Sandbox, Copilot and Stack tabs above the core", tabs.length === 7 && /^Core/.test(tabs[0]) && /^Mission/.test(tabs[1]) && /^Memory/.test(tabs[2]) && /^Board/.test(tabs[3]) && /^Sandbox/.test(tabs[4]) && /^Copilot/.test(tabs[5]), JSON.stringify(tabs));
    await pc.waitForTimeout(2000);
    ok("the tabs show counts: 4 queued tasks, 4 board cards (2 emails, 2 to-dos)", /4/.test(await pc.textContent("#avtab-mission")) && /4/.test(await pc.textContent("#avtab-board")), (await pc.textContent("#avtab-mission")) + " " + (await pc.textContent("#avtab-board")));
    await pc.screenshot({ path: "views_pc_core.png" });

    await pc.click("#avtab-mission"); await pc.waitForSelector("#avpane-mission .av-group");
    ok("Mission hides the core and keeps the chat", await pc.evaluate(() => getComputedStyle(document.querySelector(".stage-wrap")).display === "none" && getComputedStyle(document.querySelector(".right")).display !== "none"));
    const order = await pc.$$eval("#avpane-mission .av-group", (g) => g.map((x) => x.dataset.g + ":" + x.querySelectorAll(".av-task").length));
    ok("the four priority groups with their tasks", order.join() === "urgent:1,high:0,normal:2,later:1", order.join());
    await pc.fill("#avpane-mission form input[type=text]", "Back up the laptop");
    await pc.selectOption("#avpane-mission form select", "high");
    await pc.click("#avpane-mission form button[type=submit]");
    await pc.waitForFunction(() => document.querySelector("#avpane-mission .av-group[data-g=high]").textContent.indexOf("Back up the laptop") >= 0, null, { timeout: 5000 }).catch(() => {});
    ok("adding a task from the form puts it in the chosen group", (await pc.textContent("#avpane-mission .av-group[data-g=high]")).indexOf("Back up the laptop") >= 0);
    // drag "Plan next week" from Normal into Urgent
    await pc.locator("#avpane-mission .av-group[data-g=normal] .av-task", { hasText: "Plan next week" }).dragTo(pc.locator("#avpane-mission .av-group[data-g=urgent]"), { sourcePosition: { x: 12, y: 10 } });
    await pc.waitForTimeout(800);
    ok("dragging a task to another group moves it", (await pc.textContent("#avpane-mission .av-group[data-g=urgent]")).indexOf("Plan next week") >= 0, await pc.textContent("#avpane-mission .av-group[data-g=urgent]"));
    await pc.screenshot({ path: "views_pc_mission.png", fullPage: false });

    // Memory: Atlas's brain, drawn on a canvas (README 83)
    await pc.click("#avtab-memory"); await pc.waitForSelector("#avpane-memory .av-brain canvas");
    await pc.waitForFunction(() => /^7Memories5Connections/.test(document.querySelector("#avpane-memory .av-bhud").textContent), null, { timeout: 5000 }).catch(() => {});
    ok("the brain shows its memories and connections", /^7Memories5Connections/.test(await pc.textContent("#avpane-memory .av-bhud")), await pc.textContent("#avpane-memory .av-bhud"));
    const lit = await pc.evaluate(() => { const c = document.querySelector("#avpane-memory canvas"), r = c.getBoundingClientRect(), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 120) n++; return { n, w: r.width, h: r.height }; });
    ok("the canvas fills the panel and has something drawn on it", lit.w > 500 && lit.h > 350 && lit.n > 200, JSON.stringify(lit));
    // tap around until a memory is under the pointer, as a person would
    const tapped = await pc.evaluate(() => { const c = document.querySelector("#avpane-memory canvas"), r = c.getBoundingClientRect(), card = document.querySelector("#avpane-memory .av-bcard");
      const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, bubbles: true, pointerType: "touch" }));
      for (let gx = 0.1; gx <= 0.9; gx += 0.015) for (let gy = 0.1; gy <= 0.9; gy += 0.015) { ev("pointerdown", r.left + r.width * gx, r.top + r.height * gy); ev("pointerup", r.left + r.width * gx, r.top + r.height * gy); if (!card.hidden) return card.querySelector(".tx").textContent; }
      return ""; });
    ok("tapping a memory opens its card in Atlas's words", tapped.length > 5, tapped);
    ok("the card offers That's wrong, Delete and Close", (await pc.$$eval("#avpane-memory .av-bcard .av-row .av-btn", (x) => x.map((e) => e.textContent))).join() === "That's wrong,Delete,Close");
    await pc.screenshot({ path: "views_pc_memory.png" });
    await pc.click("#avpane-memory .av-bcard .av-row .av-btn.danger"); await pc.click("#avpane-memory .av-bcard .av-row .av-btn.danger");
    await pc.waitForFunction(() => /^6Memories/.test(document.querySelector("#avpane-memory .av-bhud").textContent), null, { timeout: 5000 }).catch(() => {});
    const left = JSON.parse(fs.readFileSync(path.join(APP, "data", "brain.json"), "utf8")).neurons;
    ok("Delete (tapped twice) removes that memory from the brain", left.length === 6 && !left.some((n) => n.text === tapped) && /^6Memories/.test(await pc.textContent("#avpane-memory .av-bhud")), left.length);

    await pc.click("#avtab-board"); await pc.waitForSelector("#avpane-board .av-card");
    const cards = await pc.$$eval("#avpane-board .av-card .subj", (x) => x.map((e) => e.textContent));
    ok("the board shows the two important emails", cards.length === 2, JSON.stringify(cards));
    ok("and the to-dos", (await pc.$$eval("#avpane-board .av-todo", (x) => x.length)) === 2);
    const dana = pc.locator("#avpane-board .av-card", { hasText: "Contract for the new site" });
    await dana.getByRole("button", { name: "Respond" }).click();
    await dana.locator("textarea").fill("thursday works, contract back tonight");
    await dana.getByRole("button", { name: "Write reply" }).click();
    await dana.locator(".av-reply .to").waitFor({ timeout: 8000 });
    const draft = await dana.locator("textarea").inputValue();
    ok("Respond writes a professional draft you can edit", /Thursday works, contract back tonight/.test(draft) && /Best,\nQuinn/.test(draft), draft);
    ok("no email is sent before Send", !lines("fake_composio.log").some((x) => x.exec === "GMAIL_REPLY_TO_THREAD"));
    await pc.screenshot({ path: "views_pc_board.png" });
    await dana.getByRole("button", { name: "Send" }).click();
    ok("the first Send tap asks to confirm", /Send to Dana\?/.test(await dana.locator(".av-reply .av-btn").first().textContent()) && !lines("fake_composio.log").some((x) => x.exec === "GMAIL_REPLY_TO_THREAD"));
    await dana.getByRole("button", { name: /Send to Dana/ }).click();
    await pc.waitForFunction(() => document.querySelectorAll("#avpane-board .av-card").length === 1, null, { timeout: 8000 }).catch(() => {});
    ok("the second tap sends it and the card leaves the board", lines("fake_composio.log").filter((x) => x.exec === "GMAIL_REPLY_TO_THREAD").length === 1 && (await pc.$$eval("#avpane-board .av-card", (x) => x.length)) === 1);

    await pc.click("#avtab-core");
    await pc.waitForTimeout(500);
    const cv = await pc.evaluate(() => { const c = document.getElementById("core"); return { w: c.clientWidth, h: c.clientHeight }; });
    ok("back on Core the hologram has its size again", cv.w > 200 && cv.h > 200, JSON.stringify(cv));
    ok("no page errors on the PC", !errs.length, errs.join(" | "));

    /* ---------- phone ---------- */
    const ph = await (await b.newContext({ ...devices["Pixel 7"] })).newPage(), perr = [];
    ph.on("pageerror", (e) => perr.push(e.message));
    await ph.goto(BASE + "/m/"); await ph.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 20000 });
    await ph.waitForTimeout(800);
    await ph.screenshot({ path: "views_phone_core.png" });
    for (const t of ["mission", "memory", "board"]) {
      await ph.click("#avtab-" + t); await ph.waitForTimeout(900);
      const m = await ph.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth, chat: getComputedStyle(document.getElementById("composer")).display, core: getComputedStyle(document.querySelector(".left")).display }));
      ok("phone " + t + ": no sideways scrolling, core and chat hidden", m.sw <= m.w && m.chat === "none" && m.core === "none", JSON.stringify(m));
      await ph.screenshot({ path: "views_phone_" + t + ".png" });
    }
    await ph.click("#avtab-core"); await ph.waitForTimeout(400);
    ok("phone: Core brings the chat back", await ph.evaluate(() => getComputedStyle(document.getElementById("composer")).display !== "none"));
    ok("no page errors on the phone", !perr.length, perr.join(" | "));
  } catch (e) { ok("crashed", false, e.stack); }
  finally {
    if (b) await b.close();
    if (srv) srv.kill(); if (mock) mock.kill();
    fs.writeFileSync(cfgFile, cfgBak);
    fs.rmSync(path.join(APP, "notes_ui_vault"), { recursive: true, force: true });
    console.log(bad ? "\n" + bad + " FAILED" : "\nALL PASSED");
    process.exit(bad ? 1 : 0);
  }
})();
