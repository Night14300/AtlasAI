"use strict";
// The line to the Windows helper (helper.ps1 + helper.cs, README 103): started when it is first needed, one JSON line per command.
// Also the rules for which windows are off limits. Tests give their own helper with ATLAS_DESK_HELPER (a Node script).
const path = require("path"), { spawn, execFile } = require("child_process");

// Programs where a typed line or a click could run anything, change the PC's safety, or show secrets.
const BLOCKED = /^(powershell|powershell_ise|pwsh|cmd|conhost|openconsole|windowsterminal|wt|bash|mintty|wsl|ubuntu|regedit|mmc|taskmgr|msconfig|consent|credentialuibroker|logonui|lockapp|securityhealth\w*|sechealthui|systemsettings|msiexec|setup|installer|1password|bitwarden|keepass\w*|lastpass|dashlane|nordpass|protonpass|authy\w*|docker desktop|ollama\w*|mstsc|anydesk|teamviewer)$/i;
const BROWSER = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc)$/i;
// Money and sign-in places, by address or title.
const MONEY = /\b(bank(?:ing)?|credit union|paypal|venmo|cash ?app|zelle|coinbase|kraken|binance|robinhood|fidelity|schwab|vanguard|etrade|chase|wells ?fargo|bank ?of ?america|citi(?:bank)?|capital ?one|american ?express|amex|barclays|hsbc|wallet|irs)\b/i;
const OWN_PAGE = /\b(Atlas · Project Pleiades|Artisan|Project Eden)\b/;

// Programs he may not open, by their name in the Start menu.
const APP_BLOCK = /\b(powershell|terminal|command prompt|developer (?:command|power)|cmd|git bash|git cmd|wsl|ubuntu|python|node\.js|registry|regedit|task manager|services|computer management|disk (?:clean|part)\w*|run|uninstall|setup|installer|windows security|settings|control panel|administrative|remote desktop|atlas|artisan|ollama|docker|1password|bitwarden|keepass|system configuration|task scheduler|event viewer|local security)\b/i;

// Addresses inside this PC, the home network or the tailnet. Atlas's own control center is one, with the Approve buttons in it.
function privateHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h || (!h.includes(".") && !h.includes(":")) || /(^|\.)(localhost|local|lan|home|internal|intranet|home\.arpa|ts\.net)$/.test(h)) return true;
  if (h.includes(":")) return true; // a bare IPv6 address is never needed
  if (/^[\d.]+$|^0x/i.test(h)) return true; // nor a bare number address
  return false;
}
// "" = fine; otherwise why this window can't be used. url: its address, when it is a browser.
function offLimits(w, url) {
  if (!w) return "there is no such window";
  if (w.admin) return "\"" + w.title.slice(0, 60) + "\" runs as administrator, and those are off limits";
  if (BLOCKED.test(w.proc)) return w.proc + " is off limits (it could run anything, or holds secrets or safety settings)";
  if (w.proc === "explorer" && /^Run$/i.test(w.title)) return "the Run box is off limits";
  if (OWN_PAGE.test(w.title)) return "that is Atlas's or Artisan's own page, and the buttons there are only for the person";
  if (MONEY.test(w.title)) return "that looks like a bank, payment or money page";
  if (url) { const u = parse(url); if (u) { if (privateHost(u.hostname)) return "that page is on this PC or the home network"; if (MONEY.test(u.hostname.replace(/[.-]/g, " "))) return "that looks like a bank, payment or money page"; } }
  return "";
}
function parse(u) { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : "https://" + u); } catch (e) { return null; } }

// The program meant by "Fusion360", "vs code" or "illustrator": every word must be in its name (or its id: Fusion's says Fusion360). The
// closest name wins, and of two versions the newest.
const plain = (s) => String(s || "").toLowerCase().replace(/three[- ]sixty/g, "360").replace(/\bvs ?code\b/g, "visual studio code").replace(/([a-z])(\d)/g, "$1 $2").replace(/[^a-z0-9]+/g, " ").trim();
function pickApp(list, name) {
  const w = plain(name).replace(/\b(the|my|app|program|application|please)\b/g, " ").trim().split(/\s+/).filter(Boolean), want = w.join(" "), one = w.join(""); if (one.length < 2) return null;
  const rate = (a) => {
    const n = plain(a.name), id = plain(String(a.id).split("\\").pop().replace(/\.exe$/i, "")), has = (t, soft) => { const k = t.split(" "); return w.every((x) => k.includes(x) || (soft && x.length > 3 && k.some((y) => y.startsWith(x)))); };
    return n === want || n.replace(/ /g, "") === one ? 6 : n.replace(/( \d+)+$/, "") === want ? 5 : has(n) ? 4 : has(n + " " + id) ? 3 : n.replace(/ /g, "").includes(one) && one.length > 3 ? 2 : has(n, true) ? 1 : 0;
  }, v = (a) => Number((a.name.match(/\d+(?:\.\d+)?/g) || []).pop() || 0);
  return list.map((a) => [rate(a), a]).filter((x) => x[0]).sort((x, y) => y[0] - x[0] || (plain(x[1].name).replace(/ \d+/g, "") === plain(y[1].name).replace(/ \d+/g, "") ? v(y[1]) - v(x[1]) : x[1].name.length - y[1].name.length)).map((x) => x[1])[0] || null;
}

module.exports = function createWindows(o) {
  // o.settings() -> the desk settings; o.onKey("stop"|"look"); o.log(text)
  let proc = null, buf = "", n = 0, starting = null, apps = null; const wait = new Map(), keys = { stop: false, look: false, ask: false, mic: false };
  function start() {
    if (starting) return starting;
    starting = new Promise((resolve, reject) => {
      const fake = process.env.ATLAS_DESK_HELPER, s = o.settings();
      proc = fake ? spawn(process.execPath, [fake], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true })
        : spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "helper.ps1"), s.stopKey || "", s.lookKey || "", s.askKey || "", s.micKey || ""], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      const me = proc; let err = ""; const timer = setTimeout(() => { reject(new Error("The Windows helper didn't start.")); try { me.kill(); } catch (e) { /* gone */ } }, 30000);
      if (proc.stderr) proc.stderr.on("data", (d) => { err = (err + d).slice(-600); });
      proc.stdin.on("error", () => {}); proc.stdout.setEncoding("utf8"); buf = "";
      proc.stdout.on("data", (d) => {
        buf += d; let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1); let j; try { j = JSON.parse(line); } catch (e) { continue; }
          if (j.event === "ready") { clearTimeout(timer); keys.stop = !!j.stopKey; keys.look = !!j.lookKey; keys.ask = !!j.askKey; keys.mic = !!j.micKey; if (o.onKey) o.onKey("ready", j); resolve(); }
          else if (j.event) { if (o.onKey) o.onKey(j.event, j); } else { const w = wait.get(j.id); if (w) { wait.delete(j.id); clearTimeout(w.timer); w.done(j); } }
        }
      });
      const gone = () => { clearTimeout(timer); if (proc === me) { proc = null; starting = null; } for (const w of wait.values()) { clearTimeout(w.timer); w.done({ ok: false, error: "The Windows helper stopped." }); } wait.clear(); reject(new Error("The Windows helper didn't start." + (err ? " " + err.replace(/\s+/g, " ").slice(0, 200) : ""))); };
      proc.on("exit", gone); proc.on("error", gone);
    });
    starting.catch(() => { starting = null; }); return starting;
  }
  async function ask(cmd, x, ms) {
    await start(); const id = ++n;
    return new Promise((resolve) => { const timer = setTimeout(() => { wait.delete(id); resolve({ ok: false, error: "The Windows helper didn't answer." }); }, ms || 20000); wait.set(id, { done: resolve, timer }); proc.stdin.write(JSON.stringify(Object.assign({ id, cmd }, x)) + "\n"); });
  }
  const must = async (...a) => { const r = await ask(...a); if (!r.ok) throw new Error(r.error || "That didn't work."); return r; };
  const list = async () => (await must("windows")).windows;
  // The window the person most likely means: the one in front, or the first behind Atlas's own page.
  async function current(h) { const l = await list(); if (h) return l.find((w) => w.h === Number(h)) || null; return l.find((w) => !w.min && !offLimits(w)) || null; }
  function startApps() { // names and ids of what is in the Start menu
    if (process.env.ATLAS_DESK_HELPER) return ask("apps").then((r) => r.apps || []);
    if (apps && Date.now() - apps.at < 600000) return Promise.resolve(apps.list);
    return new Promise((resolve) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"], { windowsHide: true, timeout: 30000, maxBuffer: 4e6 }, (e, out) => { let l = []; try { l = [].concat(JSON.parse(out)).map((x) => ({ name: x.Name, id: x.AppID })); } catch (x) { /* none */ } if (l.length) apps = { at: Date.now(), list: l }; resolve(l); }));
  }
  async function findApp(name) { const hit = pickApp((await startApps()).filter((a) => a.id && !APP_BLOCK.test(a.name) && !/^https?:|\.(bat|cmd|ps1|vbs|msc|chm|url|html?|txt)$/i.test(a.id)), name); if (!hit) throw new Error("There is no program called \"" + name + "\" that Atlas may open."); return hit; }
  const start1 = async (hit) => { if (process.env.ATLAS_DESK_HELPER) await must("launch", { app: hit.id }); else spawn("explorer.exe", ["shell:AppsFolder\\" + hit.id], { stdio: "ignore", detached: true, windowsHide: false }).unref(); };
  // Asked for in chat: it is started and that's it. Big programs take half a minute to show a window, so nobody waits for one.
  async function launch(name) { const hit = await findApp(name); await start1(hit); return hit.name; }
  async function openApp(name) {
    const hit = await findApp(name);
    const before = new Set((await list()).map((w) => w.h));
    await start1(hit);
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 350)); const w = (await list()).find((x) => !before.has(x.h) && !x.min); if (w) { await new Promise((r) => setTimeout(r, 700)); return { app: hit.name, win: w }; } }
    const words = hit.name.toLowerCase().split(/\s+/).filter((x) => x.length > 3), w = (await list()).find((x) => words.some((y) => (x.title + " " + x.proc).toLowerCase().includes(y))); // it was open already
    if (w) { await ask("front", { h: w.h }); return { app: hit.name, win: w }; } throw new Error(hit.name + " didn't open a window.");
  }
  return { ask, must, list, current, startApps, openApp, launch, start, keys: () => Object.assign({ running: !!proc }, keys), stop() { if (proc) { try { proc.stdin.end(); } catch (e) { /* gone */ } const p = proc; setTimeout(() => { try { p.kill(); } catch (e) { /* gone */ } }, 1500).unref(); proc = null; starting = null; } } };
};
Object.assign(module.exports, { pickApp, APP_BLOCK, offLimits, privateHost, MONEY, BROWSER, parse });
