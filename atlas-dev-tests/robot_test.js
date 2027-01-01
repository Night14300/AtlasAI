// Robot checks (README 115): Atlas asks for the person, waits, and goes on by himself. Real server, pretend model, pretend Windows, a real
// headless Chrome on made-up pages that show a check until this test says "a person did it". Nothing real is touched.
// Run with: bash sandbox.sh robot_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3171, DATA = path.join(APP, "data"), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-robot-")), WORLD = path.join(TMP, "world.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900))); };
const R = require(path.join(APP, "desk/robot.js"));

ok("a fetched page: checks are noticed, articles, errors and plain blocks aren't", R.inHtml(403, { "cf-mitigated": "challenge" }, "") && R.inHtml(403, {}, "<title>Just a moment...</title>") && R.inHtml(200, {}, "<p>Please verify you are a human</p>") && !R.inHtml(200, {}, "<title>CAPTCHA history</title>" + "The box says I'm not a robot. ".repeat(100)) && !R.inHtml(404, {}, "<title>Not found</title>") && !R.inHtml(403, {}, "Sorry, you have been blocked"));
ok("buttons that answer a check are known by name, others aren't", ["I'm not a robot", "Verify you are human", "I am human"].every((x) => R.NAME.test(x)) && !["Robots and toys", "Human resources", "Verify email", "Send"].some((x) => R.NAME.test(x)));

/* ---- pages with a check, until done[name] is set ---- */
const done = {}, touched = [], opened = {}; let sent = 0;
const site = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), p = u.pathname.slice(1), long = (t) => "<main>" + (t + " ").repeat(60) + "</main>"; r.setHeader("Content-Type", "text/html");
  if (p === "touched") { touched.push(u.search); return r.end(""); } if (p === "state") return r.end(done[u.searchParams.get("n")] ? "1" : "");
  const wall = (n) => "<title>Just a moment...</title><h1>localhost</h1><p>Verify you are human by completing the action below.</p><button onclick=\"fetch('/touched?wall')\">I'm not a robot</button><script>setInterval(()=>fetch('/state?n=" + n + "').then(x=>x.text()).then(t=>t&&location.reload()),200)</script>";
  opened[p] = (opened[p] || 0) + 1;
  if (/^(shop|other|third|blocked|blocked2|blocked3|late|stopme)$/.test(p) && !done[p]) { r.statusCode = 403; return r.end(wall(p)); }
  if (p === "brief") { const n = opened[p]; return r.end(n > 1 ? "<title>Brief</title>" + long("All fine.") : "<title>Just a moment...</title>Checking your browser before you go on.<script>setTimeout(()=>location.reload(),500)</script>"); }
  if (p === "search") { if (!done.search) return r.end("<title>Duck</title><p>Unfortunately, bots use DuckDuckGo too. Please complete the following challenge.</p><script>setInterval(()=>fetch('/state?n=search').then(x=>x.text()).then(t=>t&&location.reload()),200)</script>"); const L = "http://localhost:" + site.address().port; return r.end("<title>Results</title><a href='" + L + "/one'>Quiet keyboards compared this year</a><br><a href='" + L + "/third'>The best silent keyboards tested</a>"); }
  if (p === "one") return r.end("<title>Quiet keyboards</title>" + long("The Hush 80 costs 79 dollars."));
  if (p === "article") return r.end("<title>About CAPTCHAs</title>" + long("The box asks you to verify you are a human and says I'm not a robot."));
  if (p === "form") return r.end("<title>Contact</title><form action=/sent><label>Message <textarea name=m></textarea></label><label><input type=checkbox id=c> I'm not a robot</label><button>Send message</button></form>" + long("Write to us.") + "<script>c.onclick=()=>fetch('/touched?box');setInterval(()=>fetch('/state?n=form').then(x=>x.text()).then(t=>{if(t)c.checked=true}),200)</script>");
  if (p === "sent") { sent++; return r.end("<title>Sent</title>Thank you"); }
  if (p === "stubborn") return r.end("<title>Odd page</title>Please verify you are human. Or not.");
  r.end("<title>" + p + "</title>" + long("The price at " + p + " is 42 dollars."));
});
let plans = {}, told = [];
require("./mock_base.js")({ port: 11571, models: [{ name: "gemma4:26b", size: 1.8e10 }], caps: () => ["completion", "tools", "vision"],
  once: (b) => { const s = String(b.messages[0].content), u = String(b.messages[b.messages.length - 1].content);
    if (/^You plan steps/.test(s)) { const k = Object.keys(plans).find((x) => String(b.messages[1].content).includes("asks: " + x)); return JSON.stringify({ goal: k, approach: "", steps: plans[k] || [], problem: "" }); }
    if (/^You match a description/.test(s)) { const t = /: "(.*)"\?$/.exec(u)[1].toLowerCase(); return JSON.stringify({ number: u.split("\n").filter((x) => /^\d+\. /.test(x)).findIndex((x) => x.toLowerCase().includes(t.split(" ")[0])) + 1 }); }
    if (/^Pick the search/.test(s)) return JSON.stringify({ numbers: [1, 2] }); if (/^You take notes/.test(s)) return "- a useful fact"; if (/^You write up/.test(s)) return "Found it [1]."; return "ok"; },
  stream: (b, c) => { const m = [...c.msgs].reverse().find((x) => x.role === "user" && !/^SYSTEM/.test(String(x.content))), u = String((m || {}).content || ""), g = /read page (\S+)/.exec(u), t = c.last.role === "tool" ? String(c.last.content) : ""; if (g && !t) return c.call("read_page", { url: g[1] }); if (t) { told.push(t); return c.say("Read."); } c.say("Okay."); } });

let srv = null, out = "";
const req = (method, p, body) => new Promise((res, rej) => { const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, text: t }); }); }); r.on("error", rej); r.end(body ? JSON.stringify(body) : undefined); });
(async () => {
  const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
  try {
    await new Promise((r) => site.listen(0, "127.0.0.1", r)); const H = "localhost:" + site.address().port, L = "http://" + H; fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
    fs.writeFileSync(WORLD, JSON.stringify({ log: [], front: 2, windows: [{ h: 2, title: "Shopping - Notes", proc: "notes", items: [{ type: "Edit", name: "Text", value: "milk" }] }] }));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11571", model: "gemma4:26b", port: PORT, voicePort: 5171, notesDir: "robot_vault", webSearch: true, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ desk: { pauseMs: 20, robotGraceMs: 1000, robotMinutes: 0.2, searchUrl: "http://127.0.0.1:" + site.address().port + "/search?q=", searchBackup: L + "/backup?q=" }, heartbeat: { on: false }, journal: { on: false } }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_TEST_ALLOW_PRIVATE: "1", COMPOSIO_API_KEY: "", ATLAS_HUB_SECRETS_DIR: path.join(TMP, "secrets"), ATLAS_DESK_HELPER: path.join(__dirname, "fake_desk_helper.js"), DESK_WORLD: WORLD, ATLAS_DESK_PROFILE: path.join(TMP, "chrome"), ATLAS_DESK_HEADLESS: "1", ATLAS_DESK_TEST_HOST: "127.0.0.1:" + site.address().port + "," + H }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    const until = async (f, ms) => { for (let i = 0; i < (ms || 15000) / 80; i++) { const x = await f().catch(() => null); if (x) return x; await sleep(80); } return null; };
    ok("server is up", await until(async () => { const s = (await req("GET", "/api/state")).json; return s.online && s.model; }, 20000), out.slice(-300));
    const D = async () => (await req("GET", "/api/desk")).json, all = async () => (await req("GET", "/api/pings")).json.pings, card = (t, ms) => until(async () => (await all()).find((p) => p.status === "open" && p.text.includes(t)), ms), ans = (p, c) => req("POST", "/api/pings/" + p.id + "/answer", { choice: c });
    const start = async (task, l) => { plans[task] = l; const r = await req("POST", "/api/desk/plan", { task }), j = r.json && r.json.jobs && r.json.jobs.find((x) => x.id === r.json.job); if (!j) { ok("a plan for " + task, false, r.text); return "none"; } await ans({ id: j.ping }, "Approve"); return j.id; };
    const job = async (id) => (await D()).jobs.find((x) => x.id === id), end = (id, ms) => until(async () => { const j = await job(id); return !/waiting|running/.test(j.status) && j; }, ms || 25000), idle = () => until(async () => !(await req("GET", "/api/state")).json.busy);
    const ask = async (t) => { told = []; await req("POST", "/api/send", { text: t }); };
    const SAYS = "has a robot check";

    await ask("read page " + L + "/blocked3"); await idle(); ok("Copilot off: no ping, and he knows why the page couldn't be read", /robot check/.test(told[0]) && /Copilot switched on/.test(told[0]) && !(await all()).length, told);
    await req("POST", "/api/desk/switch", { on: true }); await req("POST", "/api/desk/watch", { on: false });

    /* a job in his browser */
    let id = await start("price at the shop", [{ do: "web_open", url: L + "/shop" }, { do: "web_read", text: "the price" }]), p = await card(SAYS);
    ok("a robot check on a page: he pings and says what to do", p && /only you can do it/.test(p.text) && /goes on by himself/.test(p.text) && p.options.join() === "I've done it,Stop", p);
    let j = await job(id); ok("the job waits and says for what", j.status === "running" && /Waiting for you: a robot check/.test(j.note), j); await sleep(1500); ok("he touches nothing on the page", !touched.length && !(await job(id)).steps.some((s) => s.state === "done"), touched);
    done.shop = 1; j = await end(id); ok("once the person has done it he goes on by himself and finishes, without a tap", j && j.status === "done" && /shop/.test(j.steps[0].note), j); p = (await all()).find((x) => x.id === p.id); ok("and the ping closes itself", p && p.status === "answered" && p.answer === "Done", p);
    id = await start("read two quick pages", [{ do: "web_open", url: L + "/brief" }, { do: "web_open", url: L + "/article" }, { do: "web_read", text: "history" }]); j = await end(id); ok("a check that goes away by itself and an article about checks: no ping", j.status === "done" && !(await all()).some((x) => x.ts > j.at && x.text.includes(SAYS)), j);

    /* search, and pages found by it */
    id = await start("quiet keyboards", [{ do: "web_research", text: "quiet keyboards", pages: 2 }]); p = await card(SAYS); ok("a check on the search page: he asks instead of switching sites", p && /Skip this page/.test(p.options[1]) && !opened.backup, p); done.search = 1;
    const p2 = await until(async () => (await all()).find((x) => x.status === "open" && x.id !== (p || {}).id && x.text.includes(SAYS))); ok("after it he searches on, and asks again for a page that wants its own check", !!p2); if (p2) await ans(p2, "Skip this page"); j = await end(id); ok("skipping that page: he uses the others", j.status === "done" && /Read 1 page/.test(j.steps[0].note) && !/Wikipedia/.test(j.steps[0].note), j);

    /* a box in a form */
    id = await start("write to them", [{ do: "web_open", url: L + "/form" }, { do: "web_type", target: "Message", text: "Hello" }, { do: "web_click", target: "Send message" }]); p = await card(SAYS); j = await job(id); ok("a box in a form: he fills in first and asks before sending", p && j.steps[1].state === "done" && !sent && !touched.length, [p, j]); done.form = 1;
    p = await card("Really press"); ok("then sending still needs its own yes", p && !sent); if (p) await ans(p, "Yes, do it"); j = await end(id); ok("and it is sent once", j.status === "done" && sent === 1, j);
    touched.length = 0; delete done.form; id = await start("tick it", [{ do: "web_open", url: L + "/form" }, { do: "web_click", target: "I'm not a robot" }]); p = await card(SAYS); await sleep(500); ok("told to tick the box himself, he still leaves it to the person", p && !touched.length, touched); done.form = 1; j = await end(id); ok("and counts it once they did", j.status === "done" && /You did the robot check/.test(j.steps[1].note) && !touched.length, j);

    /* not done, stopped, mistaken */
    id = await start("odd page", [{ do: "web_open", url: L + "/stubborn" }, { do: "web_read", text: "x" }]); p = await card(SAYS); if (p) await ans(p, "I've done it"); p = await card("I still see a robot check"); ok("said done but still there: he asks once more", !!p); if (p) await ans(p, "Go on anyway"); j = await end(id); ok("and takes their word then, without asking again", j.steps[0].state === "done" && !/skipped|in time/.test(j.result), j);
    id = await start("stop me", [{ do: "web_open", url: L + "/stopme" }]); p = await card(SAYS); await req("POST", "/api/desk/stop", {}); j = await end(id); ok("Stop ends the waiting and closes the ping", j.status === "stopped" && !(await all()).some((x) => x.status === "open"), j);
    id = await start("too late", [{ do: "web_open", url: L + "/late" }]); p = await card(SAYS); j = await end(id, 20000); ok("nobody comes: the job ends and says so", j && j.status === "failed" && /in time/.test(j.result) && !(await all()).some((x) => x.status === "open"), j);

    /* pages he reads for a chat reply, without a browser */
    await ask("read page " + L + "/blocked"); p = await card("shows Atlas a robot check"); ok("in chat: he asks before he opens the page in his browser", p && opened.blocked === 1 && p.options.join() === "Open it,Skip", [p, opened.blocked]); if (p) await ans(p, "Open it"); p = await card(SAYS); ok("then shows the check", !!p); done.blocked = 1; await idle();
    ok("and answers from the page", told.some((t) => /Page text from .*untrusted/.test(t) && /price at blocked is 42 dollars/.test(t)), told);
    await ask("read page " + L + "/blocked2"); p = await card("shows Atlas a robot check"); if (p) await ans(p, "Skip"); await idle(); ok("skipped: the page isn't opened and he is told", told.some((t) => /You skipped the robot check/.test(t)) && opened.blocked2 === 1, [told, opened.blocked2]);
    await ask("read page " + L + "/blocked3"); p = await card("shows Atlas a robot check"); await req("POST", "/api/stop", {}); const closed = await until(async () => !(await all()).some((x) => x.status === "open")); ok("Stop in the chat closes the question, and his browser is free again", closed && (await idle()) && opened.blocked3 === 2); id = await start("after it", [{ do: "web_open", url: L + "/one" }]); ok("the next job runs", (await end(id)).status === "done");
    ok("nothing ever pressed a check", !touched.length, touched); ok("no errors in the server", !/TypeError|ReferenceError|Unhandled/.test(out), out.slice(-600));
  } catch (e) { ok("crashed", false, e.stack + out.slice(-400)); }
  finally { if (srv) { await req("POST", "/api/desk/switch", { on: false }).catch(() => {}); await sleep(600); srv.kill(); } site.close(); fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true }); fs.rmSync(path.join(APP, "robot_vault"), { recursive: true, force: true }); await sleep(300); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* Chrome still closing */ } console.log(bad ? "\n" + bad + " FAILED" : "\nALL PASSED"); process.exit(bad ? 1 : 0); }
})();
