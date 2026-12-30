// LIVE heartbeat: the real model (qwen4:35b-a3b-q4_K_M) and the real Composio account, in the sandbox copy. Read-only by design: the
// observation includes email and calendar, so any change a tick picks becomes an approval request in the SANDBOX's data
// (never sent to the phone, never approved); work sessions are off. Run with: bash sandbox.sh heartbeat_live_run.sh
const http = require("http"), fs = require("fs"), path = require("path");
const PORT = 3136, APP = path.join(__dirname, "atlas-control-center");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x === undefined ? "" : " | " + String(x).slice(0, 700))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const hb = async () => (await req("GET", "/api/heartbeat")).json;
async function waitTicks(n, ms) { for (let i = 0; i < ms / 1000; i++) { const v = await hb(); if (v && v.ticks.length >= n && !v.running) return v; await sleep(1000); } return hb(); }
function show(t) {
  console.log("  status " + t.status + " in " + Math.round(t.ms / 1000) + "s, composio calls " + t.calls + ", searches " + t.searches);
  console.log("  noticed: " + (t.noticed.join(" | ") || "-"));
  t.actions.forEach((a) => console.log("  action: " + a.label + " [" + (a.tier || "-") + "] -> " + a.outcome + (a.why ? "  (why: " + a.why + ")" : "")));
  if (t.curiosity) console.log("  curiosity: " + t.curiosity);
}

(async () => {
  for (let i = 0; i < 40; i++) { await sleep(500); try { const s = (await req("GET", "/api/state")).json; if (s && s.online && s.model) break; } catch (e) { /* not up */ } }
  let v = await waitTicks(1, 300000);
  const t1 = v.ticks[0] || {};
  ok("1. a scheduled tick ran on its own with the real model and accounts", t1.status === "done", JSON.stringify(t1).slice(0, 400));
  if (t1.actions) show(t1);
  await sleep(1000);
  await req("POST", "/api/heartbeat", { action: "tick" });
  v = await waitTicks(2, 300000);
  const t2 = v.ticks[0] || {};
  ok("2. a second tick (Run now) finished", t2.status === "done" && t2.id !== t1.id, JSON.stringify(t2).slice(0, 400));
  if (t2.actions) show(t2);
  const L = fs.readFileSync(path.join(APP, "data", "composio-calls.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const runs = L.filter((x) => x.kind === "run");
  ok("3. every Composio call it ran was a green read, logged as heartbeat with a tick id", runs.length > 0 && runs.every((x) => x.tier === "green" && x.source === "heartbeat" && x.tick), JSON.stringify(runs.map((x) => x.slug + ":" + x.tier + ":" + x.source)));
  ok("4. it stayed inside the per-tick call limit", runs.length <= 2 * 25, runs.length + " calls");
  const jr = fs.readFileSync(path.join(APP, "hb_live_vault", "journal", "journal.md"), "utf8");
  ok("5. both ticks were reflected in the journal", (jr.match(/· heartbeat/g) || []).length >= 2, jr.slice(-600));
  console.log("---- journal entries ----\n" + jr.split(/\n(?=### )/).slice(1).join("\n"));
  const pend = ((await req("GET", "/api/pings")).json.pings || []).filter((p) => p.status === "open");
  console.log("approval requests left in the sandbox (never approved): " + (pend.map((p) => p.text).join(" | ") || "none"));
  const act = (await req("GET", "/api/activity?n=40")).json.entries.reverse();
  console.log("---- activity ----\n" + act.map((e) => e.kind + ": " + e.text).join("\n"));
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
