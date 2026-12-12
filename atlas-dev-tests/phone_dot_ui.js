// The phone app's header dot: green when the PC and the model are online, red when not. Regression test for a second
// `var connEl` (the Connections panel) that overwrote the header element, so the dot stayed red while the text said
// "Connected". Run: bash sandbox.sh phone_dot_ui_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const { chromium, devices } = require("playwright");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3141, BASE = "http://127.0.0.1:" + PORT;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const get = (p) => new Promise((res) => http.get(BASE + p, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { try { res(JSON.parse(t)); } catch (e) { res(null); } }); }).on("error", () => res(null)));

require("./mock_base.js")({ port: 11541, once: () => "ok", stream: (b, c) => c.say("Hello.") });

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8");
let srv = null, out = "";
(async () => {
  let b = null;
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11541", port: PORT, voicePort: 5141, webSearch: false })));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "" }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); const s = await get("/api/state"); up = !!(s && s.online && s.model); }
    ok("server is up with the model online", up, out.slice(-300));

    b = await chromium.launch();
    const ctx = await b.newContext({ ...devices["Pixel 7"] }), m = await ctx.newPage(), errs = [];
    m.on("pageerror", (e) => errs.push(e.message));
    await m.goto(BASE + "/m/"); await m.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true && window.AtlasClient.online, null, { timeout: 20000 });
    await m.waitForFunction(() => document.getElementById("connText").textContent === "Connected", null, { timeout: 10000 }).catch(() => {});
    const dot = await m.evaluate(() => {
      const c = document.getElementById("conn"), i = c.querySelector("i"), probe = document.createElement("span");
      probe.style.color = getComputedStyle(document.documentElement).getPropertyValue("--ok"); document.body.appendChild(probe);
      const okColor = getComputedStyle(probe).color; probe.remove();
      return { text: document.getElementById("connText").textContent, on: c.dataset.on, bg: getComputedStyle(i).backgroundColor, okColor, panelOn: document.getElementById("connections").dataset.on };
    });
    ok("the header says Connected", dot.text === "Connected", dot.text);
    ok("the header dot is marked on", dot.on === "1", JSON.stringify(dot));
    ok("the dot is the green --ok color", dot.bg === dot.okColor, JSON.stringify(dot));
    ok("the Connections panel isn't touched by the header code", dot.panelOn === undefined, JSON.stringify(dot));
    await m.screenshot({ path: path.join(__dirname, "phone_dot.png"), clip: { x: 0, y: 0, width: 412, height: 70 } });
    ok("no page errors", errs.length === 0, errs.join(" | "));
  } catch (e) { ok("crashed", false, e.stack); }
  try { b && (await b.close()); } catch (e) { /* closed */ }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak);
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
