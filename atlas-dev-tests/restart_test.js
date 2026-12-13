const http = require("http"), { spawnSync } = require("child_process");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body, port) {
  return new Promise((res) => {
    const r = http.request({ host: "127.0.0.1", port: port || 3121, path, method, timeout: 2000, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ status: x.statusCode, json: j }); }); });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", () => res({ status: 0 })); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const boot = async () => { const r = await req("GET", "/api/state"); return r.json && r.json.boot; };
async function newBoot(old, ms) { const t = Date.now(); while (Date.now() - t < (ms || 15000)) { const b = await boot(); if (b && b !== old) return b; await sleep(200); } return null; }

(async () => {
  const b0 = await boot(); ok("Atlas starts under the watchdog", !!b0);
  let r = await req("POST", "/api/restart", {}); ok("restart is accepted", r.status === 200 && r.json.ok, r.status);
  const b1 = await newBoot(b0); ok("restart brings up a new server", !!b1);
  for (let i = 0; i < 40; i++) { r = await req("POST", "/api/session", { action: "start", goal: "organize things", minutes: 5 }); if (r.status === 200) break; await sleep(200); } // the model list loads just after startup
  ok("a work session starts", r.status === 200, r.status);
  r = await req("POST", "/api/restart", {}); ok("restart warns during a work session", r.status === 409 && r.json.needsForce && /work session/.test(r.json.error), JSON.stringify(r.json));
  ok("the warning did not restart it", (await boot()) === b1);
  r = await req("POST", "/api/restart", { force: true }); ok("restart anyway works", r.status === 200, r.status);
  const b2 = await newBoot(b1); ok("forced restart brings up a new server", !!b2);
  await req("GET", "/watchdog-fail", null, 11499);
  const b3 = await newBoot(b2, 15000); await req("GET", "/watchdog-ok", null, 11499);
  ok("the watchdog restarts a server that stops answering", !!b3);
  await sleep(2500); const pid = spawnSync("powershell.exe", ["-NoProfile", "-Command", "(Get-NetTCPConnection -State Listen -LocalPort 3121).OwningProcess"], { encoding: "utf8" }).stdout.trim();
  spawnSync("taskkill", ["/PID", pid, "/F"], { stdio: "ignore" });
  const b4 = await newBoot(b3, 15000); ok("the watchdog restarts a crashed server", !!b4, "pid " + pid);
  console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
})();
