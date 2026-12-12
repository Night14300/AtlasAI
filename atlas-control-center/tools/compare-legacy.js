"use strict";
/*
  Step 5 side-by-side check: the SAME read through Atlas's old built-in code and through the Composio gateway, on the real
  accounts. Read-only. Prints only counts and how well the two agree, never the content of tasks, events or email.
    node tools/compare-legacy.js
  Temporary: deleted with the old code at the end of Step 5.
*/
const fs = require("fs"), path = require("path"), os = require("os");
const root = path.join(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
const S = require(path.join(root, "settings.js")).DEFAULTS;
const tiers = require(path.join(root, "composio", "tiers.js"))({ settings: () => S.tiers, overridesFile: path.join(root, "tier-overrides.json") });
const G = require(path.join(root, "composio", "gateway.js"))({ apiKey: () => cfg.composioApiKey || process.env.COMPOSIO_API_KEY || "", settings: () => S.composio, tiers, tierSettings: () => S.tiers, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "atlas-cmp-")) });
const dataDir = path.join(root, "data");
const todoist = require(path.join(root, "todoist.js"))({ cfg });
const google = require(path.join(root, "google.js"))({ cfg, dataDir });
const calendar = require(path.join(root, "calendar.js"))({ cfg, google });
const mail = require(path.join(root, "mail.js"))({ cfg, google, dataDir, notes: { read: () => null, list: () => [] }, createPing: () => ({}), closePing: () => {}, addMessage: () => {} });

const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/\s+/g, " ").trim();
function collect(data, test) { const out = []; (function w(v) { if (!v || typeof v !== "object") return; if (Array.isArray(v)) return v.forEach(w); if (test(v)) out.push(v); else Object.values(v).forEach(w); })(data); return out; }
function agree(name, a, b) {
  const A = new Set(a), B = new Set(b), both = a.filter((x) => B.has(x)).length;
  const ok = A.size === B.size && both === A.size;
  console.log((ok ? "SAME " : "DIFF ") + name + " | old code: " + A.size + ", Composio: " + B.size + ", in both: " + both + (ok ? "" : " (only old: " + a.filter((x) => !B.has(x)).length + ", only Composio: " + b.filter((x) => !A.has(x)).length + ")"));
  return ok;
}
async function timed(fn) { const t = Date.now(); const v = await fn(); return [v, Date.now() - t]; }

(async () => {
  // ---- Todoist: the same filters
  for (const f of ["today | overdue", "7 days", "p1 | p2 | p3 | p4"]) {
    const [old, t1] = await timed(() => todoist.list(f, true).catch((e) => ({ error: e.message })));
    const [neu, t2] = await timed(() => G.execute("TODOIST_FILTER_TASKS", { query: f, limit: 200 }));
    if (old.error || !neu.ok) { console.log("FAIL Todoist \"" + f + "\" | old: " + (old.error || "ok") + " | Composio: " + (neu.error || "ok")); continue; }
    const oldIds = old.lines.map((l) => (/\[([^\]]+)\]/.exec(String(l)) || [])[1]).filter(Boolean); // old lines are "- [id] content | #project"
    const newT = collect(neu.data, (v) => typeof v.content === "string" && v.id);
    agree("Todoist tasks for \"" + f + "\" (" + t1 + " ms vs " + t2 + " ms)", oldIds, newT.map((t) => String(t.id)));
  }

  // ---- Calendar: today and the next 7 days, primary calendar
  const from = new Date(); from.setHours(0, 0, 0, 0); const to = new Date(from.getTime() + 7 * 86400000);
  const [oldCal, c1] = await timed(() => calendar.list({ days: 7 }, true).catch((e) => ({ error: e.message })));
  const [newCal, c2] = await timed(() => G.execute("GOOGLECALENDAR_EVENTS_LIST", { calendarId: "primary", timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: true, orderBy: "startTime", maxResults: 250 }));
  if (oldCal.error || !newCal.ok) console.log("FAIL Calendar | old: " + (oldCal.error || "ok") + " | Composio: " + (newCal.error || "ok"));
  else {
    const key = (title, start) => norm(title) + "@" + String(start || "").slice(0, 10);
    const day = (d) => (d instanceof Date ? d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") : String(d || ""));
    const oldK = oldCal.events.map((e) => key(e.title, day(e.s))); // the old code keeps the start as a Date in "s"
    const newE = collect(newCal.data, (v) => v.start && (v.summary !== undefined || v.id) && v.status !== "cancelled");
    agree("Calendar events, 7 days, primary (" + c1 + " ms vs " + c2 + " ms)", oldK, newE.map((e) => key(e.summary, (e.start.dateTime || e.start.date))));
    console.log("     (events on other calendars are " + (oldCal.events.some((e) => !e.mine) ? "included" : "not included") + " in the old code's list)");
  }

  // ---- Gmail: the same searches
  for (const q of ["is:unread newer_than:2d", "in:inbox newer_than:7d", "category:promotions newer_than:3d"]) {
    const [old, m1] = await timed(() => mail.search(q, 15, { full: true }).catch((e) => ({ error: e.message })));
    const [neu, m2] = await timed(() => G.execute("GMAIL_FETCH_EMAILS", { query: q, max_results: 15 }));
    if (old.error || !neu.ok) { console.log("FAIL Gmail \"" + q + "\" | old: " + (old.error || "ok") + " | Composio: " + (neu.error || "ok")); continue; }
    const newM = collect(neu.data, (v) => (v.messageId || v.id) && (v.subject !== undefined || v.sender !== undefined || v.messageTimestamp !== undefined));
    agree("Gmail \"" + q + "\", first 15 (" + m1 + " ms vs " + m2 + " ms)", old.map((m) => m.id), newM.map((m) => m.messageId || m.id));
  }
  console.log("Call cost: one Composio call per line above (" + 7 + " in all).");
})().catch((e) => { console.log("CRASH " + String(e && e.message).replace(/\b(?:ak|uak|oak)_[A-Za-z0-9_-]{6,}/g, "[key]")); process.exit(1); });
