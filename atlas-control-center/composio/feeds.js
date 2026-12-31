"use strict";
/*
  Feeds: read-only snapshots from connected services, described as data in atlas-settings.json instead of per-service code.
  A feed is { title, slug, args, show, empty, limit, count }:
    slug   a Composio tool (it must be GREEN: feeds never change anything; the gateway refuses anything else)
    args   its inputs; {todayStart} {todayEnd} {tomorrowStart} {tomorrowEnd} {now} {in24h} are filled in as timestamps
    itemsAt  optional: where the list of items is in the result (like "items"); otherwise the top-level list is used
    show   which fields of each item to print, in order (dates and times are shown in local time)
    empty  the line to show when nothing comes back; limit: most items listed; count: a word for the phone ping ("event")
  Used by the morning summary now, and by the heartbeat's observe step later.
*/
const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 200);

function stamps(now) {
  const d = now || new Date(), day = (k) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
  return { todayStart: day(0).toISOString(), todayEnd: day(1).toISOString(), tomorrowStart: day(1).toISOString(), tomorrowEnd: day(2).toISOString(), now: d.toISOString(), in24h: new Date(d.getTime() + 86400000).toISOString() };
}
function fill(v, st) {
  if (typeof v === "string") return v.replace(/\{(todayStart|todayEnd|tomorrowStart|tomorrowEnd|now|in24h)\}/g, (m, k) => st[k]);
  if (Array.isArray(v)) return v.map((x) => fill(x, st));
  if (v && typeof v === "object") { const o = {}; Object.keys(v).forEach((k) => { o[k] = fill(v[k], st); }); return o; }
  return v;
}
// The result's list of items: the list at itemsAt ("items", "data.tasks") when the feed names one, otherwise the SHALLOWEST
// list of objects (the top-level one), longest first among equals. Deeper lists are parts of an item, like an event's
// attendees, and must never be taken for the items themselves.
function itemsOf(data, itemsAt) {
  let best = null, bestDepth = 99;
  if (itemsAt) { const v = String(itemsAt).split(".").reduce((x, k) => (x == null ? x : x[k]), data); best = Array.isArray(v) ? v : []; }
  else (function walk(v, depth) {
    if (!v || typeof v !== "object" || depth > 5) return;
    if (Array.isArray(v)) {
      if (v.some((x) => x && typeof x === "object" && !Array.isArray(x)) && (depth < bestDepth || (depth === bestDepth && v.length > best.length))) { best = v; bestDepth = depth; }
      return; // never look inside a list's items for another list
    }
    Object.values(v).forEach((x) => walk(x, depth + 1));
  })(data, 0);
  return (best || []).filter((x) => x && typeof x === "object" && x.status !== "cancelled");
}
const t12 = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
// A start time, with the weekday when it isn't today (a "next 24 hours" list crosses midnight).
const when = (d) => (d.toDateString() === new Date().toDateString() ? "" : d.toLocaleDateString("en-US", { weekday: "short" }) + " ") + t12(d);
// One value for display: calendar-style {dateTime|date}, task-style due {string|date}, "Name <addr>" senders, plain text.
function show(v) {
  if (v == null || v === "") return "";
  if (typeof v === "object" && !Array.isArray(v)) {
    if (v.dateTime) { const d = new Date(v.dateTime); return isNaN(d) ? short(v.dateTime, 30) : when(d); }
    if (v.date && !v.string) return "All day";
    if (v.string) return short(v.string, 40);
    if (v.date) return short(v.date, 20);
    return "";
  }
  if (Array.isArray(v)) return v.map(show).filter(Boolean).join(", ");
  const s = String(v);
  // A sender shows as "Name (domain)": the domain helps tell a real person or company from a lookalike or a scam.
  if (/^.{1,80}<[^>@\s]+@[^>\s]+>$/.test(s.trim())) { const dom = (/@([^>\s]+)>/.exec(s) || ["", ""])[1]; const name = short(s.replace(/<[^>]*>/g, "").replace(/["']/g, ""), 60); return name ? name + (dom ? " (" + short(dom, 40) + ")" : "") : s; }
  return short(s, 120);
}
function line(item, fields) {
  return (fields || []).map((f) => {
    const v = show(f.split(".").reduce((x, k) => (x == null ? x : x[k]), item));
    // An event's start also shows when it ends ("10:00 AM to 11:00 AM"), so two events that overlap can be seen to.
    if (f === "start" && v && item.end && item.end.dateTime && item.start && item.start.dateTime) { const e = new Date(item.end.dateTime); if (!isNaN(e)) return v + " to " + t12(e); }
    return v;
  }).filter(Boolean).join("  ");
}

// The same shown values, one per field, plus a sortable start time (the HUD lays them out itself instead of parsing lines).
function fields(item, list) {
  const out = {};
  (list || []).forEach((f) => { const v = show(f.split(".").reduce((x, k) => (x == null ? x : x[k]), item)); if (v) out[f] = v; });
  const st = item.start && (item.start.dateTime || item.start.date), due = item.due && (item.due.datetime || item.due.date);
  // A date with no time ("2026-12-14") is a local day; Date.parse would read it as UTC midnight (the day before, out west).
  const local = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : Date.parse(s || ""); };
  const t = local(st || due) || Number(item.messageTimestamp) || 0;
  if (t) out._at = t;
  if (item.due && item.due.date && !item.due.datetime) out._allDay = true;
  if (item.start && item.start.date && !item.start.dateTime) out._allDay = true;
  return out;
}

module.exports = function createFeeds(o) {
  // o.gateway; o.connected(toolkit) -> true when the service is connected; o.foreign(data) -> it holds things somebody else wrote
  async function read(feed, now, source, tickId) {
    const toolkit = String(feed.slug || "").split("_")[0].toLowerCase();
    if (!o.connected(toolkit)) return { skipped: true };
    const r = await o.gateway.execute(feed.slug, fill(feed.args || {}, stamps(now)), { maxTier: "green", source: source || "auto", tickId });
    if (!r.ok) return { title: feed.title, error: r.error, lines: [feed.title + ": couldn't read it (" + short(r.error, 140) + ")"] };
    const items = itemsOf(r.data, feed.itemsAt), lim = Number(feed.limit) || 12;
    const lines = items.slice(0, lim).map((it) => line(it, feed.show)).filter(Boolean);
    if (items.length > lim) lines.push("and " + (items.length - lim) + " more");
    return { title: feed.title, toolkit, foreign: !!(o.foreign && o.foreign(r.data)), count: items.length, lines: lines.length ? lines : [feed.empty || "Nothing."], rows: items.slice(0, lim).map((it) => fields(it, feed.show)) };
  }
  return { read, stamps, fill, itemsOf, line, fields };
};
