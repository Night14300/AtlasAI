// Sandbox tab S1: the design mock-up. Renders a made-up "College applications" board with the real renderer
// (public/shared/sandbox.js + sandbox.css) at PC and phone sizes and saves screenshots. All data here is made up.
//   bash sandbox.sh sandbox_design_run.sh        (SHOTS=<folder> to choose where the pictures go)
const fs = require("fs"), path = require("path");
const APP = [path.join(__dirname, "atlas-control-center"), path.join(__dirname, "..", "atlas-control-center")].find((p) => fs.existsSync(path.join(p, "server.js")));
const OUT = process.env.SHOTS || path.join(__dirname, "sandbox-shots");
const H = 3600000, D = 24 * H, now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const day = (k) => new Date(now + k * D).toISOString().slice(0, 10);
let n = 0; const bx = (kind, title, source, at, data) => ({ id: "b" + (++n), kind, title, source, at, v: 1, data });

const BOARD = {
  id: "demo1", title: "College applications", query: "pull up everything we have on my college applications", created: now - 3 * D, updated: now - 60000, v: 9,
  boxes: [
    bx("summary", "Summary", "Atlas", now - 60000, { about: "Two applications are in progress. Northfield University's early deadline is the nearest, and its essay draft is done but not reviewed. Lakeside College still needs the second recommendation letter.", next: ["Send the essay draft for review by " + day(3), "Northfield early deadline " + day(12), "Ask for the second recommendation letter"], missing: ["No financial aid forms found yet", "Lakeside's portfolio rules weren't in any email"], sources: { mail: { found: 4 }, todos: { found: 3 }, events: { found: 2 }, memories: { found: 3 }, chats: { found: 2 }, notes: { found: 1 }, pages: { found: 0 } } }),
    bx("stat", "At a glance", "Atlas", now - 60000, { value: "3", label: "deadlines in the next month" }),
    bx("email", "Your application portal is ready", "Gmail", now - 2 * D, { from: "Northfield Admissions", fromEmail: "admissions@northfield.example", subject: "Your application portal is ready", date: now - 2 * D, text: "Hi, thanks for starting your application. Your portal now shows the checklist: essay, two recommendations and the transcript request. The early deadline is in two weeks." }),
    bx("email", "Recommendation letter", "Gmail", now - 5 * D, { from: "Ms. Rivera", fromEmail: "rivera@school.example", subject: "Re: Recommendation letter", date: now - 5 * D, text: "Happy to write one. Send me the list of schools and the deadlines by Friday and I will have it in next week." }),
    bx("todo", "To-dos", "Todoist", now - H, { items: [{ content: "Finish the Northfield essay", due: "in 3 days", dueDate: day(3) }, { content: "Send transcript request", due: "yesterday", dueDate: day(-1), overdue: true }, { content: "Ask Mr. Chen for a second letter", due: "", dueDate: "" }] }),
    bx("event", "Calendar", "Calendar", now - H, { items: [{ summary: "Campus tour, Lakeside College", start: iso(now + 6 * D + 10 * H), location: "Lakeside visitor center" }, { summary: "Northfield early deadline", start: day(12), allDay: true }] }),
    bx("memory", "Memories", "Brain", now - 2 * H, { items: [{ text: "They want to study design, and Northfield's program is their first choice.", s: 0.82 }, { text: "They worry most about the essay sounding too formal.", s: 0.55 }, { text: "Lakeside asked for a portfolio of five pieces.", s: 0.4 }] }),
    bx("chat", "Chat, " + day(-4), "Past chats", now - 4 * D, { day: day(-4), lines: [{ role: "user", ts: now - 4 * D, text: "Can you help me outline the essay about the robotics club?" }, { role: "assistant", ts: now - 4 * D + 60000, text: "Sure. Start with the night the arm failed before the showcase, then what you changed, then what it taught you." }] }),
    bx("page", "Application timeline", "Atlas", now - 30000, { id: "0123456789abcdef", size: 14200, status: "ready", built: true }),
    bx("note", "College list", "Notes", now - 6 * D, { name: "College list", text: "1. Northfield University (design, early)\n2. Lakeside College (portfolio)\n3. Harbor State (safety)" }),
    bx("code", "Run", "Docker", now - 10 * 60000, { mode: "run", command: "python gpa_calc.py --weighted", status: "pass", exitCode: 0, ms: 420, stdout: "Weighted GPA: 3.87\nUnweighted GPA: 3.62\n" })
  ]
};
const LIST = { on: true, current: "demo1", boards: [{ id: "demo1", title: "College applications", count: BOARD.boxes.length, updated: BOARD.updated }, { id: "demo2", title: "Car insurance", count: 6, updated: now - 2 * D }] };
const PAGE = "<!doctype html><html><body style=\"margin:0;font:14px system-ui;background:#fff;color:#222\"><div style=\"padding:16px\"><h3 style=\"margin:0 0 10px\">Application timeline</h3>" +
  [["Essay review", 3], ["Transcript request", 5], ["Campus tour", 6], ["Northfield early deadline", 12], ["Lakeside deadline", 30]].map((x) => "<div style=\"display:flex;gap:10px;align-items:center;margin:6px 0\"><b style=\"width:70px;color:#c45a10\">" + day(x[1]).slice(5) + "</b><div style=\"height:8px;width:" + x[1] * 8 + "px;background:#f08a3c\"></div><span>" + x[0] + "</span></div>").join("") + "</div></body></html>";

(async () => {
  const { chromium } = require("playwright");
  fs.mkdirSync(OUT, { recursive: true });
  const css = fs.readFileSync(path.join(APP, "public/shared/sandbox.css"), "utf8"), js = fs.readFileSync(path.join(APP, "public/shared/sandbox.js"), "utf8");
  const html = "<!doctype html><html><head><meta charset=utf-8><meta name=viewport content=\"width=device-width, initial-scale=1\"><style>:root{--display:'Arial Narrow',system-ui,sans-serif;--mono:Consolas,ui-monospace,monospace;color-scheme:dark}html,body{margin:0;background:#04080e;color:#d3ecf5;font:14px var(--mono)}#p{padding:14px;display:grid}</style><style>" + css + "</style></head><body><section id=p></section>" +
    "<script>window.AtlasClient={on:function(){},api:function(p){return Promise.resolve(p.indexOf('?id=')>0?Object.assign({},window.LIST,{board:window.BOARD}):window.LIST);}};window.LIST=" + JSON.stringify(LIST) + ";window.BOARD=" + JSON.stringify(BOARD) + ";</script><script>" + js + "</script>" +
    "<script>var s=window.AtlasSandbox(document.getElementById('p'),{pageBase:'http://mock.page/'});s.show();</script></body></html>";
  const browser = await chromium.launch();
  let ok = true;
  for (const [name, w, h] of [["pc", 1400, 1000], ["phone", 390, 844]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: name === "phone" ? 2 : 1 });
    const errs = []; page.on("pageerror", (e) => errs.push(e.message));
    await page.route("http://mock.page/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: PAGE }));
    await page.setContent(html, { waitUntil: "load" });
    await page.waitForSelector(".sbx-box.k-page iframe");
    await page.waitForTimeout(800);
    const boxes = await page.$$eval(".sbx-box", (l) => l.length);
    const file = path.join(OUT, "sandbox-mockup-" + name + ".png");
    await page.screenshot({ path: file, fullPage: true });
    console.log((boxes === BOARD.boxes.length && !errs.length ? "ok   " : "FAIL ") + name + ": " + boxes + " boxes" + (errs.length ? ", errors: " + errs.join("; ") : "") + " -> " + file);
    if (boxes !== BOARD.boxes.length || errs.length) ok = false;
    await page.close();
  }
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
