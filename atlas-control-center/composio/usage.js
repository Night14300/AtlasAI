"use strict";
/*
  Usage limits and the call log for the Composio gateway.

  Counted: tool runs and tool searches (what Composio bills). Not counted: schema, toolkit and connection lookups.
  Limits (atlas-settings.json, "limits"):
    dailyCalls      all counted calls in one day (chat, the person's own screens, approvals, autonomous work)
    dailyAutoCalls  calls Atlas makes on its own (heartbeat, morning summary) in one day
    perTickCalls    calls in one heartbeat tick
    perSessionCalls calls in one work session
  Over a limit the call is refused before anything is sent.
  Atlas Hub calls (opts.hub: a service on Atlas's own connector) are not billed by anyone, so dailyCalls and dailyAutoCalls
  (which keep Composio inside its free plan) don't apply to them. They have one big runaway guard instead
  (hubDailyCalls), and the per-tick and per-session limits still apply, because those stop a stuck loop.

  The log (data/composio-calls.jsonl, one JSON object per line) records time, kind, tool, tier, outcome, duration and who
  asked. Arguments are logged by NAME only, never their values, so email text, addresses, titles and searches stay out.
*/
const fs = require("fs");

const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 160);
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const AUTO = { auto: true, heartbeat: true, morning: true, session: true, hud: true, leaveby: true }; // work Atlas does without someone waiting on it

module.exports = function createUsage(o) {
  // o.countsFile, o.logFile, o.settings() -> limits section, o.scrub(text) -> text without secrets
  let c = { day: "", total: 0, auto: 0, hub: 0, ticks: {}, refused: 0 };
  try { c = Object.assign(c, JSON.parse(fs.readFileSync(o.countsFile, "utf8"))); } catch (e) { /* first run */ }
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { fs.writeFileSync(o.countsFile + ".tmp", JSON.stringify(c)); fs.renameSync(o.countsFile + ".tmp", o.countsFile); } catch (e) { /* counts are best effort */ } }, 200);
  }
  function roll() { if (c.day !== today()) { c = { day: today(), total: 0, auto: 0, hub: 0, ticks: {}, refused: 0 }; save(); } }

  // null when the call may go ahead, otherwise the reason it can't.
  function check(opts) {
    roll(); opts = opts || {};
    const L = o.settings();
    if (opts.hub) { const H = Number(L.hubDailyCalls) || 5000; if ((c.hub || 0) >= H) return "Atlas has made " + H + " calls through Atlas Hub today, its runaway guard (atlas-settings.json, limits.hubDailyCalls). It resets at midnight."; }
    else if (c.total - (c.hub || 0) >= L.dailyCalls) return "Atlas has used its daily limit of " + L.dailyCalls + " calls to outside services (set in atlas-settings.json, limits). It resets at midnight.";
    if (!opts.hub && AUTO[opts.source] && c.auto >= L.dailyAutoCalls) return "Atlas has used its daily limit of " + L.dailyAutoCalls + " calls for work it does on its own. It resets at midnight.";
    const sessionRun = String(opts.tickId || "").indexOf("s-") === 0, perRun = sessionRun ? (Number(L.perSessionCalls) || 150) : L.perTickCalls;
    if (opts.tickId && (c.ticks[opts.tickId] || 0) >= perRun) return sessionRun ? "This work session has used its limit of " + perRun + " calls to outside services (atlas-settings.json, limits.perSessionCalls)." : "This round of autonomous work has used its limit of " + perRun + " calls.";
    return null;
  }
  function count(opts) {
    roll(); opts = opts || {};
    c.total++; if (opts.hub) c.hub = (c.hub || 0) + 1; else if (AUTO[opts.source]) c.auto++;
    if (opts.tickId) { c.ticks[opts.tickId] = (c.ticks[opts.tickId] || 0) + 1; const keys = Object.keys(c.ticks); if (keys.length > 60) delete c.ticks[keys[0]]; }
    save();
  }
  function refused() { roll(); c.refused++; save(); }

  // One line in the call log. Argument VALUES are never written, only their names.
  function log(e) {
    const line = {
      ts: Date.now(), kind: e.kind, slug: e.slug || null, tier: e.tier || null, ok: !!e.ok, code: e.code || (e.ok ? "ok" : "error"),
      ms: e.ms == null ? null : Math.round(e.ms), source: e.source || "chat", tick: e.tickId || null,
      args: e.args && typeof e.args === "object" ? Object.keys(e.args).slice(0, 30) : undefined,
      error: e.ok ? undefined : short(o.scrub(e.error || ""), 160), via: e.via || undefined
    };
    try {
      const max = Math.max(64, Number(o.settings().logMaxKb) || 2048) * 1024;
      try { if (fs.statSync(o.logFile).size > max) fs.renameSync(o.logFile, o.logFile + ".1"); } catch (x) { /* no log yet */ }
      fs.appendFileSync(o.logFile, JSON.stringify(line) + "\n");
    } catch (x) { /* the log is best effort; a failed write never stops a call */ }
  }
  // The newest entries, for the control center.
  function recent(n) {
    try { return fs.readFileSync(o.logFile, "utf8").trim().split("\n").slice(-(n || 50)).map((l) => JSON.parse(l)).reverse(); } catch (e) { return []; }
  }
  function stats() { roll(); const L = o.settings(); return { day: c.day, total: c.total, auto: c.auto, hub: c.hub || 0, refused: c.refused, limits: { dailyCalls: L.dailyCalls, dailyAutoCalls: L.dailyAutoCalls, perTickCalls: L.perTickCalls, perSessionCalls: L.perSessionCalls, hubDailyCalls: Number(L.hubDailyCalls) || 5000 } }; }
  return { check, count, refused, log, recent, stats, isAuto: (s) => !!AUTO[s] };
};
