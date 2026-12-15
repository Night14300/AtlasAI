// The power switch (README 81): Atlas off = the server stays reachable, but chat, glasses, work sessions, the heartbeat and
// the nightly run are refused; status reads Offline / Healthy; the switch survives a restart; switching back on works.
// Run with: bash sandbox.sh power_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3166, DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 400))); };
function req(method, p, body, headers) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
let chats = 0;
require("./mock_base.js")({ port: 11566, once: () => JSON.stringify({ nothing_worth_doing: true, actions: [] }), stream: (b, c) => { chats++; c.say("Hello there."); } });

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function start() {
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_HEARTBEAT_CHECK_MS: "600000", ATLAS_NIGHTLY_CHECK_MS: "600000" }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  return up;
}
async function stop() { if (!srv) return; srv.kill(); await new Promise((r) => srv.once("exit", r)); srv = null; await sleep(300); }
const waitIdle = async () => { for (let i = 0; i < 50; i++) { const s = (await req("GET", "/api/state")).json; if (!s.busy) return true; await sleep(200); } return false; };

(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11566", port: PORT, voicePort: 5166, webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: true, startupDelayMinutes: 0, everyMinutes: 600, quietStart: "00:00", quietEnd: "00:00", skipIfChattedMinutes: 0, feedsEveryMinutes: 0 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 } }));
    ok("server starts", await start(), out.slice(-400));

    let r = await req("GET", "/api/power");
    ok("starts on and Healthy", r.json && r.json.on === true && r.json.status === "Healthy", r.body);
    ok("state carries the power status", ((await req("GET", "/api/state")).json.power || {}).status === "Healthy");
    r = await req("POST", "/api/send", { text: "hi" }); await waitIdle();
    ok("chat works while on", r.status === 200 && chats === 1, r.status + " " + chats);

    r = await req("POST", "/api/power", { on: "no" });
    ok("a bad request is refused", r.status === 400);
    r = await req("POST", "/api/power", { on: false });
    ok("switching off works and reads Offline", r.status === 200 && r.json.on === false && r.json.status === "Offline", r.body);
    await sleep(300);
    const st = (await req("GET", "/api/state")).json;
    ok("state says Offline and the models are put to rest", st.power.status === "Offline" && st.resting === true, JSON.stringify(st.power) + " resting " + st.resting);
    r = await req("POST", "/api/send", { text: "are you there?" });
    ok("chat is refused while off", r.status === 409 && r.json.off === true && /switched off/i.test(r.json.error), r.body);
    ok("nothing reached the model", chats === 1, chats);
    const hist = (await req("GET", "/api/history")).json.messages || [];
    ok("the refused message isn't added to the chat", !hist.some((m) => m.text === "are you there?"));
    r = await req("POST", "/api/session", { action: "start", goal: "organize the notes folder", minutes: 5 });
    ok("work sessions are refused while off", r.status !== 200 && /switched off/i.test(r.body), r.status + " " + r.body);
    r = await req("POST", "/api/heartbeat", { action: "tick" }); await sleep(500);
    const hb = (await req("GET", "/api/heartbeat")).json;
    ok("the heartbeat waits while off", !hb.running && /switched off/i.test(String(hb.waiting || (r.json && r.json.error) || "")), JSON.stringify({ waiting: hb.waiting, r: r.json }));
    const au = (await req("GET", "/api/autonomy")).json;
    ok("the autonomy kill switch itself is left alone", au.autonomyOn === true && au.power.on === false, JSON.stringify({ a: au.autonomyOn, p: au.power }));
    ok("the page itself still loads while off", (await req("GET", "/")).status === 200);

    await stop();
    ok("restarts while off", await start(), out.slice(-400));
    r = await req("GET", "/api/power");
    ok("stays off after a restart", r.json.on === false && r.json.status === "Offline", r.body);
    ok("chat still refused after the restart", (await req("POST", "/api/send", { text: "hello?" })).status === 409);

    r = await req("POST", "/api/power", { on: true });
    ok("switching on works and reads Healthy", r.status === 200 && r.json.on === true && r.json.status === "Healthy", r.body);
    r = await req("POST", "/api/send", { text: "welcome back" }); await waitIdle();
    ok("chat works again after switching on", r.status === 200 && chats === 2, r.status + " " + chats);
    const acts = fs.existsSync(path.join(DATA, "activity.jsonl")) ? fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8") : "";
    ok("the activity log records both switches", /switched off/.test(acts) && /switched on/.test(acts));
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    await stop();
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    fs.rmSync(DATA, { recursive: true, force: true });
    console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
  }
})();
