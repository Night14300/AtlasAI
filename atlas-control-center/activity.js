"use strict";
/*
  The activity log: one readable line for everything Atlas does on its own (journal reflections, nightly consolidation, and
  later heartbeat ticks, ask-gate decisions and limits being hit). data/activity.jsonl, newest last; the control center shows it.
  Text only, kept short; never message bodies, email text or secrets.
*/
const fs = require("fs");

module.exports = function createActivity(o) {
  // o.file, o.maxKb (optional), o.scrub(text) (optional), o.onEntry(entry) (optional, for live updates)
  function log(kind, text, extra) {
    const e = Object.assign({ ts: Date.now(), kind: String(kind || "info"), text: String(o.scrub ? o.scrub(text) : text).replace(/\s+/g, " ").trim().slice(0, 400) }, extra || {});
    try {
      const max = Math.max(64, Number(o.maxKb) || 1024) * 1024;
      try { if (fs.statSync(o.file).size > max) fs.renameSync(o.file, o.file + ".1"); } catch (x) { /* no log yet */ }
      fs.appendFileSync(o.file, JSON.stringify(e) + "\n");
    } catch (x) { /* best effort */ }
    if (o.onEntry) { try { o.onEntry(e); } catch (x) { /* ignore */ } }
    return e;
  }
  function recent(n, kind) {
    let lines = [];
    try { lines = fs.readFileSync(o.file, "utf8").trim().split("\n"); } catch (e) { return []; }
    const out = [];
    for (let i = lines.length - 1; i >= 0 && out.length < (n || 100); i--) {
      try { const e = JSON.parse(lines[i]); if (!kind || e.kind === kind) out.push(e); } catch (e) { /* skip a broken line */ }
    }
    return out;
  }
  return { log, recent };
};
