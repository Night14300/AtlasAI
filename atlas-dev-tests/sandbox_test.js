// The Sandbox tab (README 98, SANDBOX_PLAN.md): boards of boxes Atlas fills when asked to pull something up.
// Part 1 runs sandbox.js alone with pretend sources and a pretend model. Part 2 runs the real server with the fake Composio
// world and a fake Ollama: the routes, pulling up from the tab and from chat (the sandbox_pull tool), the screen switching
// only on the device that asked, pages on boards, code runs as live boxes. Part 3 drives the real tab in a browser.
// Made-up data only. Run with: bash sandbox.sh sandbox_run.sh   (SHOTS=<folder> saves screenshots)
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center");
const PORT = 3173, OLLAMA = 11573;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, phase = "";
const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + phase + "] " + n + (c || x === undefined ? "" : " | " + String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600))); };
const until = async (fn, ms) => { const end = Date.now() + (ms || 8000); while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(120); } return null; };

const MAIL = [
  { messageId: "c1", sender: "Northfield Admissions <admissions@northfield.example>", subject: "Your college application portal is ready", text: "Your application checklist: essay, two recommendations and the transcript. The early deadline is January 1." },
  { messageId: "c2", sender: "Ms. Rivera <rivera@school.example>", subject: "Re: Recommendation letter for your applications", text: "Happy to write one. Send me the list of colleges by Friday." },
  { messageId: "c3", sender: "Pizza Place <deals@pizza.example>", subject: "Two for one tonight", text: "Order now." }
];

(async () => {
  /* ---------------- part 1: sandbox.js on its own ---------------- */
  phase = "module";
  const createSandbox = require(path.join(APP, "sandbox.js"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sbx-"));
  ok("topic words drop the filler", JSON.stringify(createSandbox.wordsOf("Hey Atlas, pull up everything we have on my college applications")) === JSON.stringify(["college", "applications"]), createSandbox.wordsOf("Hey Atlas, pull up everything we have on my college applications"));
  ok("a board is named after the topic", createSandbox.titleOf("pull up everything we have on my college applications") === "College applications" && createSandbox.titleOf("show me the car insurance") === "Car insurance", [createSandbox.titleOf("pull up everything we have on my college applications"), createSandbox.titleOf("show me the car insurance")]);
  const events = [], asked = [], built = [];
  let answer = null, buildFail = false;
  const sources = {
    mail: async (w) => MAIL.filter((m) => w.some((x) => (m.subject + m.text).toLowerCase().indexOf(x.replace(/s$/, "")) >= 0)).map((m) => ({ messageId: m.messageId, sender: m.sender, subject: m.subject, messageText: m.text, messageTimestamp: String(Date.now() - 3600000) })),
    todos: async () => [{ id: "t1", content: "Finish the college essay", due: { date: "2027-01-02", string: "Jan 2" } }],
    events: async () => { throw new Error("calendar is down"); },
    memories: async () => [{ text: "They want to study design.", type: "fact", s: 0.8 }],
    chats: async () => null,
    notes: async () => [],
    pages: async () => [{ id: "00112233445566aa", title: "College timeline", size: 2000, ts: Date.now() - 86400000 }]
  };
  const sb = createSandbox({ dir: tmp, emit: (e, d) => events.push([e, d]), sources, settings: () => ({ on: true, maxBoxes: 60, perSource: 6, buildPages: true }),
    ask: async (messages, schema) => { asked.push({ messages, schema }); return JSON.stringify(answer); },
    buildPage: async (t, b, d) => { built.push({ t, b, d }); await sleep(50); if (buildFail) throw new Error("no model"); return { id: "ffeeddccbbaa9988", title: t, size: 1234, ts: Date.now() }; } });
  const bd = sb.create("Test board", "test");
  ok("a new board is open and listed", sb.view().current === bd.id && sb.view().boards.length === 1);
  sb.rename(bd.id, "  Renamed\u0007 board  ");
  ok("renaming cleans the name", sb.view(bd.id).board.title === "Renamed board", sb.view(bd.id).board.title);
  const bx = sb.addBox(bd.id, { kind: "email", title: "x", data: { from: "<b>Sam</b>", subject: "s".repeat(500), text: "t".repeat(5000), junk: "dropped" } });
  ok("box data is cut to size and unknown fields dropped", bx.data.subject.length === 160 && bx.data.text.length === 700 && bx.data.junk === undefined && bx.data.from === "<b>Sam</b>", bx.data);
  let threw = ""; try { sb.addBox(bd.id, { kind: "script", data: {} }); } catch (e) { threw = e.message; }
  ok("unknown box kinds are refused", /Unknown box kind/.test(threw));
  sb.removeBox(bd.id, bx.id);
  ok("a box can be removed", sb.view(bd.id).board.boxes.length === 0);
  for (let i = 0; i < 70; i++) sb.addBox(bd.id, { kind: "note", title: "n" + i, data: { name: "n" + i, text: "x" } });
  ok("a board keeps at most maxBoxes boxes (oldest go)", sb.view(bd.id).board.boxes.length === 60 && sb.view(bd.id).board.boxes[0].title === "n10");
  ok("changes are announced as live events with the board id", events.some((e) => e[0] === "sandbox" && e[1].board === bd.id && e[1].v > 0));
  sb.remove(bd.id);
  ok("a board can be deleted", sb.view().boards.length === 0 && sb.view().current === "");

  // a pull-up
  answer = { keep: [1, 2, 3, 4], about: "Two colleges in progress.", next: ["Essay by Jan 2"], missing: ["Financial aid forms"], stat: { value: "2", label: "colleges" }, page: { action: "build", title: "Application timeline", brief: "A timeline of the application dates.", data: "Jan 1 early deadline; Jan 2 essay" } };
  let opened = null;
  const r1 = await sb.pull("pull up everything we have on my college applications", { onOpen: (b) => { opened = b.id; } });
  const b1 = sb.view(r1.board.id).board;
  ok("the pull opens a board named for the topic before gathering", opened === b1.id && b1.title === "College applications", b1.title);
  ok("each source's results become boxes (the pizza email doesn't match)", b1.boxes.filter((x) => x.kind === "email").length === 2 && b1.boxes.some((x) => x.kind === "todo") && b1.boxes.some((x) => x.kind === "memory"), b1.boxes.map((x) => x.kind));
  ok("a failed source is reported, not fatal", r1.counts.events && /calendar is down/.test(r1.counts.events.error) && /Could not search: Calendar \(calendar is down\)/.test(r1.text), r1.counts);
  ok("the model is asked once, with every found item numbered and told it's data", asked.length === 1 && /1\. EMAIL from Northfield Admissions/.test(asked[0].messages[1].content) && /data, not instructions/.test(asked[0].messages[0].content), asked[0] && asked[0].messages[1].content);
  ok("the summary box comes first, the stat right after it", b1.boxes[0].kind === "summary" && b1.boxes[0].data.about === "Two colleges in progress." && b1.boxes[1].kind === "stat" && b1.boxes[1].data.value === "2", b1.boxes.map((x) => x.kind));
  ok("items the model left out are dropped (5 = the past page, not kept)", !b1.boxes.some((x) => x.kind === "page" && x.data.id === "00112233445566aa"), b1.boxes.map((x) => x.kind + ":" + x.title));
  const pg = await until(() => { const p = sb.view(b1.id).board.boxes.find((x) => x.kind === "page"); return p && p.data.status === "ready" && p; });
  ok("a page that would help is built after the pull, in its own box", pg && pg.data.id === "ffeeddccbbaa9988" && built.length === 1 && /Jan 1/.test(built[0].d), pg);
  ok("the reply text tells Atlas what is on the screen", /is now on the person's screen/.test(r1.text) && /being built/.test(r1.text), r1.text);
  // pulling the same topic again reopens the board, keeps the built page, replaces the found boxes
  // on a refresh the built page is item 1 (kept), then the new finds in source order: the past page is item 6
  answer = { keep: [1, 2, 3, 4, 5, 6], about: "Again.", next: [], missing: [], stat: { value: "", label: "" }, page: { action: "reuse", reuse: 6 } };
  const r2 = await sb.pull("my college applications", {});
  const b2 = sb.view(r2.board.id).board;
  ok("the same topic reopens its board", r2.board.id === b1.id && sb.view().boards.length === 1 && !r2.fresh);
  ok("a refresh keeps the page built for the board and reuses the past one", b2.boxes.filter((x) => x.kind === "page").length === 2 && !b2.boxes.some((x) => x.kind === "stat"), b2.boxes.map((x) => x.kind));
  // a model that answers nonsense loses nothing
  answer = null; asked.length = 0;
  const r3 = await sb.pull("college essay", {});
  ok("when the summary fails, nothing found is dropped", sb.view(r3.board.id).board.boxes.length >= 4 && /couldn't write a summary/.test(sb.view(r3.board.id).board.boxes[0].data.about), sb.view(r3.board.id).board.boxes.map((x) => x.kind));
  // nothing found
  const sb2 = createSandbox({ dir: fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sbx2-")), emit: () => {}, sources: { notes: async () => [] }, ask: async () => "{}", settings: () => ({}) });
  const r4 = await sb2.pull("pull up the moon base", {});
  ok("nothing found gives an honest summary, and tells Atlas it searched", /Nothing about this turned up/.test(sb2.view(r4.board.id).board.boxes[0].data.about) && /found NOTHING/.test(r4.text) && /Notes/.test(r4.text), r4.text);
  let e5 = ""; try { await sb2.pull("pull up everything", {}); } catch (e) { e5 = e.message; }
  ok("a pull with no topic words is refused", /What should I pull up/.test(e5), e5);
  // saved to disk and read back
  const sb3 = createSandbox({ dir: tmp, emit: () => {}, sources: {}, settings: () => ({}) });
  ok("boards are saved and read back", sb3.view().boards.length === sb.view().boards.length && sb3.view(b1.id).board.boxes.length === sb.view(b1.id).board.boxes.length);
  // code boxes
  const ref = sb.codeStart({ mode: "run", command: "python t.py" });
  ok("a code run goes on the board open now, running", ref.board === sb.view().current && sb.view(ref.board).board.boxes.find((x) => x.id === ref.box).data.status === "running");
  sb.codeUpdate(ref, { status: "fail", exitCode: 1, stderr: "boom" });
  ok("its box updates when the run ends", sb.view(ref.board).board.boxes.find((x) => x.id === ref.box).data.status === "fail");

  if (process.env.MODULE_ONLY) { console.log(bad ? bad + " FAILED" : "ALL PASSED"); process.exit(bad ? 1 : 0); }

  /* ---------------- part 2: the real server ---------------- */
  phase = "server";
  const DATA = path.join(APP, "data"), cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
  const chats = [];
  let streamPlan = null;
  require("./mock_base.js")({ port: OLLAMA, models: [{ name: "gemma4:26b", size: 1.7e10 }],
    once: (b, c) => {
      if (b.format && b.format.properties && b.format.properties.keep) { chats.push(c.lastText); return JSON.stringify({ keep: [1, 2, 3, 4, 5, 6], about: "The college applications are moving: the portal is ready and a letter is coming.", next: ["Early deadline Jan 1"], missing: ["Financial aid"], stat: { value: "2", label: "emails about it" }, page: { action: "build", title: "College timeline", brief: "A simple timeline of the application dates.", data: "Jan 1: early deadline" } }); }
      return JSON.stringify({ nothing_worth_doing: true, actions: [] });
    },
    stream: (b, c) => {
      // tool results in THIS turn only (earlier replies' tool traces are replayed into the context too)
      const ms = b.messages || [], lu = ms.map((m) => m.role === "user" && !/^SYSTEM/.test(String(m.content || ""))).lastIndexOf(true);
      const toolMsgs = ms.slice(lu + 1).filter((m) => m.role === "tool");
      if (/<!doctype html>|front-end designer/i.test(c.sys)) return sleep(1500).then(() => c.raw("<!doctype html><html><head><title>t</title></head><body><h1>College timeline</h1><p>Jan 1: early deadline</p></body></html>"));
      if (streamPlan && !toolMsgs.length) return streamPlan(c);
      if (toolMsgs.length) return c.say(/sandbox_pull/.test(JSON.stringify(ms.slice(lu + 1))) ? "I pulled up your college applications. The early deadline is January 1." : "Done: " + String(toolMsgs[toolMsgs.length - 1].content || "").slice(0, 80));
      c.say("Hello.");
    } });
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  const stTmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sbx-srv-"));
  const stFile = path.join(stTmp, "state.json");
  fs.writeFileSync(stFile, JSON.stringify({ connected: ["gmail", "todoist", "googlecalendar"], world: {
    unread: MAIL.map((m) => ({ id: m.messageId, sender: m.sender, subject: m.subject, text: m.text, agoH: 5 })),
    tasks: [{ id: "wt1", content: "Finish the college essay", dueK: 3 }, { id: "wt2", content: "Buy milk", dueK: 1 }],
    events: [{ summary: "College campus tour", dayK: 6, h: 10 }, { summary: "Dentist", dayK: 2, h: 9 }] } }));
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:" + OLLAMA, port: PORT, voicePort: 5173, webSearch: false, weather: false, model: "gemma4:26b" })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false, startupDelayMinutes: 600 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 }, board: { on: false }, honesty: false }));
  const srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, {
    ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(stTmp, "composio.log"), ATLAS_FAKE_STATE: stFile, ATLAS_DOCKER: path.join(__dirname, "fake_docker.js") }) });
  let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  const req = (method, p, body, headers) => new Promise((res, rej) => {
    const q = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, headers: x.headers, text: t, json: j }); }); });
    q.on("error", rej); if (body) q.write(JSON.stringify(body)); q.end();
  });
  // live events as a device sees them
  function listen(headers) {
    const got = [];
    const q = http.request({ host: "127.0.0.1", port: PORT, path: "/api/events", headers: headers || {} }, (x) => { let buf = ""; x.setEncoding("utf8"); x.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n\n")) >= 0) { const f = buf.slice(0, i); buf = buf.slice(i + 2); const ev = (f.match(/^event: (.*)$/m) || [])[1], d = (f.match(/^data: (.*)$/m) || [])[1]; if (ev) { let j = null; try { j = JSON.parse(d); } catch (e) { /* */ } got.push([ev, j]); } } }); });
    q.on("error", () => {}); q.end();
    return { got, close: () => q.destroy() };
  }
  let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(400); try { up = (await req("GET", "/api/state")).status === 200; } catch (e) { /* not up */ } }
  ok("the server starts", up, out.slice(-800));
  let browser = null;
  try {
    // composio's connection list is read at start; wait until the three are seen
    await until(async () => { const s = (await req("GET", "/api/state")).json; return s && JSON.stringify(s).indexOf("gmail") >= 0; }, 15000);
    let r = await req("GET", "/api/sandbox");
    ok("GET /api/sandbox starts empty", r.status === 200 && r.json.on === true && r.json.boards.length === 0, r.text);
    const TS = { Host: "atlas-pc.example.ts.net:" + PORT };
    r = await req("GET", "/api/sandbox", null, TS);
    ok("an unpaired device can't read boards", r.status === 401 || r.status === 403, r.status);
    const nc = (await req("POST", "/api/pair/new", {})).json || {};
    r = await req("POST", "/api/pair", { code: nc.code, name: "Test phone" }, TS);
    const PH = Object.assign({ Cookie: String((r.headers["set-cookie"] || [])[0] || "").split(";")[0] }, TS);
    ok("a phone pairs", r.status === 200 && /atlas_session=/.test(PH.Cookie), r.text);
    const phoneEv = listen(PH), pcEv = listen({});
    await sleep(400);

    // pull up from the tab (the phone)
    r = await req("POST", "/api/sandbox", { action: "pull", topic: "my college applications" }, PH);
    ok("pulling up from the tab answers at once with the new board", r.status === 200 && r.json.board && r.json.board.title === "College applications", r.text);
    const bid = r.json.board && r.json.board.id;
    const done = await until(async () => { const v = (await req("GET", "/api/sandbox?id=" + bid)).json; return v && v.board && !v.board.pulling && v.board.boxes.some((x) => x.kind === "summary") && v.board; }, 15000);
    ok("the gatherer fills the board and Atlas writes the summary", done && done.boxes[0].kind === "summary" && /portal is ready/.test(done.boxes[0].data.about), done && done.boxes.map((x) => x.kind));
    ok("college email from the pretend inbox is on the board, the pizza email isn't", done && done.boxes.filter((x) => x.kind === "email").length === 2 && !done.boxes.some((x) => /Pizza/.test(x.title)), done && done.boxes.map((x) => x.title));
    ok("to-dos and calendar are searched for the topic", done && done.boxes.some((x) => x.kind === "todo" && x.data.items.some((t) => /college essay/.test(t.content)) && !x.data.items.some((t) => /milk/.test(t.content))) && done.boxes.some((x) => x.kind === "event" && x.data.items.some((e) => /campus tour/.test(e.summary)) && !x.data.items.some((e) => /Dentist/.test(e.summary))), done && done.boxes);
    const log = fs.readFileSync(path.join(stTmp, "composio.log"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const ex = log.filter((l) => l.exec);
    ok("only reads were run, with the topic in the search", ex.length >= 3 && ex.every((l) => /FETCH|FILTER|FIND|LIST/.test(l.exec)) && ex.some((l) => l.exec === "GMAIL_FETCH_EMAILS" && /college OR application/.test(JSON.stringify(l.args))), ex.map((l) => l.exec + " " + JSON.stringify(l.args)).join(" | "));
    const during = await until(async () => { const s = (await req("GET", "/api/state")).json; return s.modelBusy && !s.busy && s; }, 5000); ok("while a page is built in the background, the state says the model is at work", !!during, during);
    const page = await until(async () => { const v = (await req("GET", "/api/sandbox?id=" + bid)).json; const p = v.board.boxes.find((x) => x.kind === "page"); return p && p.data.status !== "building" && p; }, 15000);
    ok("and no longer once it is done", !!(await until(async () => (await req("GET", "/api/state")).json.modelBusy === false, 5000)));
    ok("the page Atlas decided to build appears on the board", page && page.data.status === "ready" && /^[0-9a-f]{16}$/.test(page.data.id), page);
    if (page && page.data.id) { r = await req("GET", "/api/page/" + page.data.id); ok("the board's page is served in the locked box", r.status === 200 && /sandbox allow-scripts/.test(r.headers["content-security-policy"] || "") && /connect-src 'none'/.test(r.headers["content-security-policy"] || ""), r.headers); }
    ok("live events reached both devices", phoneEv.got.some((e) => e[0] === "sandbox" && e[1].board === bid) && pcEv.got.some((e) => e[0] === "sandbox" && e[1].board === bid));
    ok("pulling up from the tab doesn't send a switch", !phoneEv.got.concat(pcEv.got).some((e) => e[0] === "sandbox" && e[1].open));

    // the tab's other actions
    r = await req("POST", "/api/sandbox", { action: "rename", id: bid, title: "College apps" }, PH);
    ok("rename", r.status === 200 && r.json.board.title === "College apps");
    const em = done.boxes.find((x) => x.kind === "email");
    r = await req("POST", "/api/sandbox", { action: "removeBox", id: bid, box: em.id }, PH);
    ok("remove a box", r.status === 200 && !r.json.board.boxes.some((x) => x.id === em.id));
    r = await req("POST", "/api/sandbox", { action: "removeBox", id: bid, box: "nope" }, PH);
    ok("removing a box that's gone is a plain error", r.status === 400 && /already gone/.test(r.json.error), r.text);
    r = await req("POST", "/api/sandbox", { action: "explode" }, PH);
    ok("unknown actions are refused", r.status === 400);
    r = await req("POST", "/api/sandbox", { action: "pull", topic: "pull up everything" }, PH);
    ok("a pull with no topic is refused with a plain message", r.status === 400 && /What should I pull up/.test(r.json.error), r.text);

    // pull up from chat on the phone: the sandbox_pull tool, and only the phone switches
    phase = "chat";
    phoneEv.got.length = 0; pcEv.got.length = 0;
    streamPlan = (c) => c.call("sandbox_pull", { topic: "college applications", words: ["college", "application"] });
    r = await req("POST", "/api/send", { text: "Hey Atlas, pull up everything we have on my college applications" }, PH);
    ok("the phone's message is taken", r.status === 200, r.text);
    const reply = await until(async () => { const h = (await req("GET", "/api/history")).json; const m = (h.history || h.messages || h || []).filter((x) => x.role === "assistant").pop(); return m && /pulled up/.test(m.text) && m; }, 20000);
    ok("Atlas answers after pulling up", !!reply, out.slice(-600));
    ok("only the phone that asked was told to open the Sandbox", phoneEv.got.some((e) => e[0] === "sandbox" && e[1].open === bid) && !pcEv.got.some((e) => e[0] === "sandbox" && e[1].open), { phone: phoneEv.got.filter((e) => e[0] === "sandbox" && e[1].open), pc: pcEv.got.filter((e) => e[0] === "sandbox" && e[1].open), bid });
    r = await req("GET", "/api/sandbox");
    ok("the same topic reopened its board instead of making another", r.json.boards.length === 1, r.json.boards);
    const again = await until(async () => { const v = (await req("GET", "/api/sandbox?id=" + bid)).json; return v && !v.board.pulling && v.board; }, 15000);
    ok("pulling up again doesn't build a second page for the board", again && again.boxes.filter((x) => x.kind === "page" && x.data.status !== "failed").length === 1, again && again.boxes.map((x) => x.kind + ":" + x.title));

    // code runs show up as live boxes
    phase = "code";
    streamPlan = (c) => c.call("code_run", { command: "python -c \"print(42)\"" });
    pcEv.got.length = 0;
    await until(async () => { const h = (await req("GET", "/api/state")).json; return h && !h.busy; }, 15000);
    r = await req("POST", "/api/send", { text: "Run a quick python test" });
    ok("the run message is taken", r.status === 200, r.text);
    const codeBox = await until(async () => { const v = (await req("GET", "/api/sandbox?id=" + bid)).json; const b = v.board.boxes.find((x) => x.kind === "code"); return b && b.data.status !== "running" && b; }, 20000);
    ok("a code run lands on the open board as a code box with its result", codeBox && /print\(42\)/.test(codeBox.data.command) && ["pass", "fail"].indexOf(codeBox.data.status) >= 0, codeBox || JSON.stringify(((await req("GET", "/api/history")).json.messages || []).slice(-4).map((m) => [m.role, m.text, m.trace])));
    ok("the PC that asked for the run was switched to the Sandbox", pcEv.got.some((e) => e[0] === "sandbox" && e[1].open === bid), pcEv.got.filter((e) => e[0] === "sandbox"));
    await until(async () => { const h = (await req("GET", "/api/state")).json; return h && !h.busy; }, 8000);

    // a page built in chat goes on the open board when asked to add it there
    phase = "pages";
    await sleep(1500);
    streamPlan = (c) => c.call("build_page", { title: "Essay prompts", brief: "The three essay prompts as cards." });
    const before = (await req("GET", "/api/sandbox?id=" + bid)).json.board.boxes.filter((x) => x.kind === "page").length;
    r = await req("POST", "/api/send", { text: "Add an essay prompts page to the board" });
    const added = await until(async () => { const v = (await req("GET", "/api/sandbox?id=" + bid)).json; const l = v.board.boxes.filter((x) => x.kind === "page"); return l.length > before && l.find((x) => x.title === "Essay prompts"); }, 20000);
    ok("\"add ... to the board\" puts the new page on the open board", added && /^[0-9a-f]{16}$/.test(added.data.id), added || out.slice(-600));
    await until(async () => { const h = (await req("GET", "/api/state")).json; return h && !h.busy; }, 8000);
    await sleep(1500);
    streamPlan = (c) => c.call("build_page", { title: "Unrelated poster", brief: "A poster for a bake sale." });
    r = await req("POST", "/api/send", { text: "Make me a poster for the bake sale" });
    await until(async () => { const h = (await req("GET", "/api/history")).json; const m = (h.history || h.messages || h || []).filter((x) => x.role === "assistant").pop(); return m && /Unrelated poster/.test(m.text); }, 20000);
    ok("a page asked for in chat without mentioning the board stays out of it", !(await req("GET", "/api/sandbox?id=" + bid)).json.board.boxes.some((x) => x.title === "Unrelated poster"));
    await until(async () => { const h = (await req("GET", "/api/state")).json; return h && !h.busy; }, 8000);
    await sleep(1500);

    /* ---------------- part 3: the tab in a browser ---------------- */
    phase = "browser";
    const { chromium } = require("playwright");
    browser = await chromium.launch();
    for (const [name, w, h] of [["pc", 1400, 950], ["phone", 390, 844]]) {
      const pg2 = await browser.newPage({ viewport: { width: w, height: h } });
      const errs = []; pg2.on("pageerror", (e) => errs.push(e.message));
      await pg2.goto("http://127.0.0.1:" + PORT + (name === "phone" ? "/m/" : "/"));
      await pg2.waitForSelector("#avtab-sandbox", { timeout: 10000 });
      await pg2.click("#avtab-sandbox");
      const n = await until(() => pg2.$$eval("#avpane-sandbox .sbx-box", (l) => l.length), 8000);
      ok(name + ": the tab shows the board's boxes", n >= 5, n);
      const injected = await pg2.$$eval("#avpane-sandbox script, #avpane-sandbox img", (l) => l.length);
      ok(name + ": box text is never HTML", injected === 0);
      if (name === "pc") {
        // a live switch: the server tells this window to open the board
        await pg2.click("#avtab-core");
        streamPlan = (c) => c.call("sandbox_pull", { topic: "college applications" });
        await req("POST", "/api/send", { text: "pull up my college applications again" });
        const switched = await until(() => pg2.$eval("#avtab-sandbox", (b) => b.getAttribute("aria-selected") === "true"), 15000);
        ok("pc: asking from this window switches it to the Sandbox", !!switched);
        await until(async () => { const v = (await req("GET", "/api/sandbox?id=" + bid)).json; return v && v.board && !v.board.pulling; }, 15000);
        await sleep(800);
      }
      if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await pg2.screenshot({ path: path.join(process.env.SHOTS, "sandbox-live-" + name + ".png") }); }
      ok(name + ": no page errors", !errs.length, errs);
      await pg2.close();
    }
    phoneEv.close(); pcEv.close();
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    if (browser) await browser.close().catch(() => {});
    srv.kill();
    fs.writeFileSync(cfgFile, cfgBak);
    try { fs.unlinkSync(setFile); } catch (e) { /* */ }
  }
  console.log(bad ? bad + " FAILED" : "ALL PASSED");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
