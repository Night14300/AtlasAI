"use strict";
/*
  What Atlas can do through Composio right now. Asked again on start and every few minutes (later: every heartbeat),
  so connecting a new account in Composio makes its tools available on the next refresh with no code or config change.

  It provides:
    - a short capability summary for the system prompt (never full schemas)
    - which services Atlas may reach through find_tools / run_tool
    - cached tool schemas, the optional pinned tools, and a compact form of tool results for a small model
*/
const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 200);
// The first sentence, and never cut mid-word: a long one ends at a word with "…".
function firstSentence(s, n) {
  n = n || 110;
  const t = short(s, 400), m = /^(.{20,}?[.!?])\s/.exec(t + " "), one = m ? m[1] : t;
  if (one.length <= n) return one;
  const cut = one.slice(0, n), sp = cut.lastIndexOf(" ");
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, "") + "…";
}

module.exports = function createCapabilities(o) {
  // o.gateway; o.settings() -> composio section; o.mode(toolkit) -> "legacy" | "composio"
  let state = { at: 0, error: null, connected: [], reconnect: [], pinned: [], services: [] };
  const about = new Map();   // toolkit slug -> { name, line }
  const schemas = new Map(); // tool slug -> { at, res }
  let busy = null;

  async function schemaOf(slug) {
    slug = String(slug || "").trim().toUpperCase();
    const hit = schemas.get(slug), ttl = o.settings().schemaCacheMinutes * 60000;
    if (hit && Date.now() - hit.at < ttl) return hit.res;
    const res = await o.gateway.getToolSchema(slug);
    if (res.ok) { schemas.set(slug, { at: Date.now(), res }); if (schemas.size > 300) schemas.delete(schemas.keys().next().value); }
    return res;
  }

  async function refresh() {
    if (busy) return busy;
    busy = (async () => {
      const conns = await o.gateway.listConnections();
      if (!conns.ok) { state = Object.assign({}, state, { at: Date.now(), error: conns.error }); return state; }
      // Test hook (sandbox only): pretend these services' sign-ins expired, to check the reconnect warning end to end.
      const fakeExpired = String(process.env.ATLAS_TEST_EXPIRED || "").toLowerCase().split(",").filter(Boolean);
      if (fakeExpired.length) conns.data.forEach((c) => { if (fakeExpired.indexOf(c.toolkit) >= 0) { c.state = "expired"; c.status = "EXPIRED"; } });
      const tks = await o.gateway.listToolkits({ connected: true, all: true });
      const names = {}; if (tks.ok) tks.data.forEach((t) => { names[t.slug] = t.name; });
      const active = Array.from(new Set(conns.data.filter((c) => c.state === "active").map((c) => c.toolkit))).sort();
      for (const slug of Array.from(new Set(conns.data.map((c) => c.toolkit).filter(Boolean)))) {
        if (about.has(slug)) continue;
        const i = await o.gateway.toolkitInfo(slug);
        about.set(slug, { name: (i.ok && i.data.name) || names[slug] || slug, line: i.ok ? firstSentence(i.data.description) : "" });
      }
      const connected = active.map((slug) => ({ slug, name: (about.get(slug) || {}).name || names[slug] || slug, line: (about.get(slug) || {}).line || "", mode: o.mode(slug) }));
      // A service needs reconnecting when it has an expired or failed account and no working one.
      const reconnect = Array.from(new Set(conns.data.filter((c) => (c.state === "expired" || c.state === "failed") && active.indexOf(c.toolkit) < 0).map((c) => c.toolkit))).sort()
        .map((slug) => ({ slug, name: (about.get(slug) || {}).name || names[slug] || slug }));
      const pinned = [];
      for (const slug of (o.settings().pinnedTools || []).slice(0, 8)) {
        const sc = await schemaOf(slug);
        if (sc.ok && active.indexOf(sc.data.toolkit) >= 0 && o.mode(sc.data.toolkit) === "composio") pinned.push(sc.data);
      }
      // Every service with any account, with its best state (active wins), for the Connections panel.
      const RANK = { active: 5, "waiting for sign-in": 4, paused: 3, expired: 2, failed: 1, unknown: 0 }, best = {};
      conns.data.forEach((c) => { if (!best[c.toolkit] || (RANK[c.state] || 0) > (RANK[best[c.toolkit]] || 0)) best[c.toolkit] = c.state; });
      const services = Object.keys(best).sort().map((slug) => ({ slug, name: (about.get(slug) || {}).name || names[slug] || slug, state: best[slug], mode: o.mode(slug), line: (about.get(slug) || {}).line || "" }));
      state = { at: Date.now(), error: null, connected, reconnect, pinned, services };
      return state;
    })();
    try { return await busy; } finally { busy = null; }
  }

  // Services Atlas reaches with find_tools / run_tool (connected, and not still on the old built-in code).
  function usable() { return state.connected.filter((c) => c.mode === "composio"); }
  function usableSlugs() { return usable().map((c) => c.slug); }

  function promptBlock() {
    if (!state.at) return "";
    const use = usable(), old = state.connected.filter((c) => c.mode !== "composio");
    if (!use.length && !state.reconnect.length) return "";
    const L = ["OUTSIDE SERVICES (through Composio). Connected: " + (state.connected.map((c) => c.name).join(", ") || "none") + "."];
    // Services with direct controls (TOOLS_PLAN.md) are reached by their own plain tools; only the rest need find_tools.
    const dir = (c) => (o.direct ? o.direct(c.slug) : []) || [];
    const direct = use.filter((c) => dir(c).length), viaFind = use.filter((c) => !dir(c).length);
    if (direct.length) L.push("Call these tools directly. They are always there for you; never say you can't reach these services:");
    direct.forEach((c) => L.push("- " + c.name + ": " + dir(c).join(", ")));
    viaFind.forEach((c) => L.push("- " + c.name + (c.line ? ": " + c.line : "")));
    if (old.length) L.push("For " + old.map((c) => c.name).join(", ") + " use your built-in tools, not find_tools.");
    if (direct.length) L.push("Use find_tools only for something those tools can't do" + (viaFind.length ? ", and for " + viaFind.map((c) => c.name).join(", ") : "") + ".");
    if (viaFind.length) L.push("To use " + viaFind.map((c) => c.name).join(", ") + ": call find_tools with a few words about the task, pick the best slug from the result, then call run_tool with that slug and arguments using exactly the input names find_tools showed. Never guess a slug. If run_tool reports an error, read it and fix the arguments or try another tool. list_connections shows what is connected." + (state.pinned.length ? " Some tools are also offered directly by their slug." : ""));
    const how = viaFind.length ? "run_tool" : "the tool";
    if (use.length) L.push((viaFind.length ? "Every tool has a tier, shown by find_tools. " : "") + "Reading just happens. Changes to the person's own data (adding, updating, completing, drafting) happen, and you must say what you changed. Anything that sends, deletes, involves other people or costs money is RED: it does not happen; the person gets an approval request, so say it is waiting for their OK and never that it was done or sent. When the person asks for a change, actually call " + how + "; never say something was changed unless " + how + " said so in this reply.");
    if (state.reconnect.length) L.push("Needs reconnecting (tell the person if they ask for it): " + state.reconnect.map((c) => c.name).join(", ") + ".");
    return L.join("\n");
  }

  // Tool results can be huge (whole emails, long lists). Keep what a small model needs, within maxResultChars.
  function compact(data, maxChars) {
    const limit = maxChars || o.settings().maxResultChars;
    const SKIP = /^(?:raw|payload|html|htmlBody|body_html|bodyHtml|attachments?Data|thumbnail|icon|logo|etag|kind|selfLink|iCalUID|sequence|nextSyncToken|next_sync_token|display_url|reminders|conferenceData|hangoutLink)$/i;
    // In a long list, each item keeps only the fields that identify it, so many more items fit (a task that is
    // item 40 must not vanish just because the list is long).
    const KEY = /^(?:id|\w+_id|\w+Id|content|title|name|summary|subject|snippet|from|sender|to|due|due_date|due_string|deadline|start|end|date|status|priority|labels?|completed|is_completed|checked)$/i;
    function slim(x) {
      if (!x || typeof x !== "object" || Array.isArray(x)) return x;
      const o2 = {}; Object.keys(x).forEach((k) => { if (KEY.test(k)) o2[k] = x[k]; });
      return Object.keys(o2).length ? o2 : x;
    }
    // Calendar times can come back in UTC ("2026-12-23T02:30:00Z" is the evening of the 22nd in US time zones). A small model
    // reads the date straight off that string and names the wrong day, so each {dateTime} is rewritten in this PC's own
    // time with its offset, plus the weekday and clock time in words. The event's own timeZone is dropped: it is only
    // the zone the event was typed in, and showing it beside a local time misleads.
    const pad = (n) => String(n).padStart(2, "0");
    function localTime(s) {
      if (typeof s !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(s) || !/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s)) return null;
      const d = new Date(s); if (isNaN(d)) return null;
      const off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-", a = Math.abs(off);
      const iso = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + sign + pad(Math.floor(a / 60)) + ":" + pad(a % 60);
      const words = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) + ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      return { iso, words };
    }
    // tight: every list longer than 3 items is cut down to identifying fields (used when the full result is too long)
    function walk(v, depth, tight) {
      if (v == null || v === "") return undefined;
      if (typeof v === "string") { if (/^[A-Za-z0-9+/=_-]{400,}$/.test(v)) return "(encoded data left out)"; return v.length > 1500 ? v.slice(0, 1500) + "… (cut)" : v; }
      if (typeof v !== "object") return v;
      if (depth > 6) return "(nested data left out)";
      if (Array.isArray(v)) {
        const long = v.length > (tight ? 3 : 15), MAX = 150;
        const items = v.slice(0, MAX).map((x) => walk(long ? slim(x) : x, depth + 1, tight)).filter((x) => x !== undefined);
        if (long) items.unshift("(" + v.length + " items in all" + (v.length > MAX ? ", first " + MAX + " shown" : "") + "; each shows only its main fields)");
        return items.length ? items : undefined;
      }
      const out = {};
      const lt = localTime(v.dateTime);
      if (lt) { out.dateTime = lt.iso; out.localTime = lt.words + " (the person's local time)"; }
      Object.keys(v).forEach((k) => { if (SKIP.test(k) || (lt && (k === "dateTime" || k === "timeZone"))) return; const w = walk(v[k], depth + 1, tight); if (w !== undefined && !(Array.isArray(w) && !w.length) && !(typeof w === "object" && !Array.isArray(w) && !Object.keys(w).length)) out[k] = w; });
      return Object.keys(out).length ? out : undefined;
    }
    let text = JSON.stringify(walk(data, 0, false) || {});
    if (text.length > limit) text = JSON.stringify(walk(data, 0, true) || {});
    if (text.length > limit) text = text.slice(0, limit) + "… (the rest was cut to fit; ask for fewer results or a narrower search if you need more)";
    return text;
  }

  return {
    refresh, schemaOf, usable, usableSlugs, promptBlock, compact,
    state: () => state,
    pinned: () => state.pinned,
    isPinned: (name) => state.pinned.some((p) => p.slug === String(name || "").toUpperCase()),
    nameOf: (slug) => { const c = state.connected.find((x) => x.slug === slug); return c ? c.name : slug; }
  };
};
module.exports.firstSentence = firstSentence;
