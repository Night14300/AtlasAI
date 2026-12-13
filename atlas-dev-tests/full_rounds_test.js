// Full access mode has no step limit. Run with: bash sandbox.sh p_run.sh  (M=mock13.js T=full_rounds_test.js)
const http = require("http"), fs = require("fs");
const PORT = 3121, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ status: x.statusCode, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const log = (u) => (fs.existsSync("mock13.log") ? fs.readFileSync("mock13.log", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => !u || x.u === u);
const busy = async () => (await req("GET", "/api/state")).json.busy;
const lastReply = async () => { const h = (await req("GET", "/api/history")).json.messages; const m = h[h.length - 1]; return m && m.role === "assistant" ? m.text : ""; };
async function ask(text, ms) {
  const n0 = (await req("GET", "/api/history")).json.messages.length;
  await req("POST", "/api/send", { text });
  const t = Date.now();
  while (Date.now() - t < (ms || 60000)) { await sleep(150); if (!(await busy()) && (await req("GET", "/api/history")).json.messages.length > n0 + 1) break; }
  return lastReply();
}

(async () => {
  fs.writeFileSync("mock13.log", ""); await sleep(500);
  let reply = await ask("long task 20");
  ok("normal mode still stops at 5 steps", /Final answer without tools after 5 steps/.test(reply), reply);

  await req("POST", "/api/fullaccess", { on: true });
  reply = await ask("long task 100", 120000);
  ok("full access runs past the old limit of 40 until the task is done", /Finished after 100 steps/.test(reply), reply);
  const L = log("long task 100");
  ok("the model is told there is no step limit", L.length && L.every((x) => x.nolimit), JSON.stringify(L[0]));
  ok("tools stay available on every step", L.every((x) => x.tools > 0));
  ok("old steps are trimmed so the context stays bounded", L.some((x) => x.trimmed) && Math.max.apply(null, L.map((x) => x.msgs)) < 200, "max messages " + Math.max.apply(null, L.map((x) => x.msgs)));

  reply = await ask("same call");
  const S = log("same call");
  ok("repeating the same call gets a warning", S.some((x) => x.told), JSON.stringify(S.map((x) => x.n)));
  ok("a model stuck on one call is made to answer", /Final answer without tools/.test(reply) && S.length <= 8, reply + " after " + S.length + " calls");

  await req("POST", "/api/send", { text: "endless" });
  const t = Date.now(); while (log("endless").length < 60 && Date.now() - t < 60000) await sleep(100);
  ok("an endless task keeps going", log("endless").length >= 60 && await busy(), log("endless").length);
  await req("POST", "/api/stop");
  const t2 = Date.now(); while ((await busy()) && Date.now() - t2 < 10000) await sleep(100);
  const after = log("endless").length; await sleep(1500);
  ok("Stop ends it", !(await busy()) && log("endless").length === after, after + " then " + log("endless").length);
  const r3 = await ask("long task 3"); ok("Atlas answers normally after a stop", /Finished after 3 steps/.test(r3), r3);

  await req("POST", "/api/fullaccess", { on: false });
  console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
})().catch((e) => { console.log("ERROR", e); process.exit(1); });
