// The Copilot's shortcut keys with the real Windows helper: still held after a while (they were lost within seconds until 2026-12-31),
// and a real press arrives. Uses keys nobody has: ctrl+alt+shift+F8/F9/F11. Windows only.
const { spawn } = require("child_process"), path = require("path"), zz = (m) => new Promise((r) => setTimeout(r, m)); let bad = 0;
const ok = (n, c, x) => { console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " | " + JSON.stringify(x))); if (!c) bad++; };
if (process.platform !== "win32") { console.log("PASS skipped: Windows only"); process.exit(0); }
const PS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"], p = spawn("powershell", [...PS, path.join(__dirname, "atlas-control-center", "desk", "helper.ps1"), "ctrl+alt+shift+f8", "ctrl+alt+shift+f9", "ctrl+alt+shift+f11"]), q = spawn("powershell", [...PS, path.join(__dirname, "held.ps1")]);
let n = 0, cb = null, b = "", got = 0; const ev = []; q.stdout.on("data", (d) => { if (cb) { const c = cb; cb = null; c(String(d).trim()); } }); const ask = (t) => new Promise((r) => { cb = r; q.stdin.write(t + "\n"); });
p.stdout.setEncoding("utf8"); p.stdout.on("data", (d) => { b += d; let i; while ((i = b.indexOf("\n")) >= 0) { const j = JSON.parse(b.slice(0, i)); b = b.slice(i + 1); if (j.event) ev.push(j); else got++; } });
const end = () => { p.kill(); q.kill(); console.log(bad ? bad + " FAILED" : "all passed"); process.exit(bad ? 1 : 0); }; setTimeout(() => { ok("in time", false); end(); }, 55000);
(async () => {
  while (!ev.length) await zz(100); ok("the helper gets the keys", ev[0].stopKey && ev[0].lookKey && ev[0].askKey, ev[0]);
  for (let i = 0; i < 150; i++) { p.stdin.write(JSON.stringify({ id: ++n, cmd: i % 2 ? "windows" : "idle" }) + "\n"); await zz(60); } while (got < n) await zz(100);
  const h = await ask("held"); ok("and still has them after " + n + " requests", h === "True,True,True", h);
  let idle = 0; for (let i = 0; i < 25 && idle < 2000; i++) { idle = Number(await ask("idle")); if (idle < 2000) await zz(1000); } // not while someone is typing
  if (idle < 2000) console.log("PASS (presses skipped: somebody is using the PC)"); else { await ask("press 119"); await zz(400); await ask("press 120"); await zz(600); const e = ev.slice(1).map((x) => x.event).join(); ok("real presses arrive", e === "stop,look", ev); }
  end();
})();
