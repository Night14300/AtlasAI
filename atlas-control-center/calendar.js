"use strict";
// Google Calendar (the person's main calendar only). Atlas can look at it, find free time, add events, and change
// or delete the person's own events. It never invites anyone, so Google never emails a guest on Atlas's behalf.
const MAX_DAYS = 31;

module.exports = function createCalendar(o) {
  const cfg = o.cfg, google = o.google;
  const base = () => String(cfg.calendarApiBase || "https://www.googleapis.com/calendar/v3").replace(/\/+$/, "");
  const tz = () => cfg.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
  const pad = (n) => String(n).padStart(2, "0");

  // "2026-11-06", "2026-11-06 15:00" or "2026-11-06T15:00" -> { y, m, d, h, mi, allDay }
  function parse(str) {
    str = String(str || "").trim();
    const w = /^(today|tonight|tomorrow|yesterday)\b\s*(.*)$/i.exec(str);
    if (w) { const o = { today: 0, tonight: 0, tomorrow: 1, yesterday: -1 }[w[1].toLowerCase()], n = new Date(); n.setDate(n.getDate() + o); str = n.getFullYear() + "-" + pad(n.getMonth() + 1) + "-" + pad(n.getDate()) + (w[2] ? " " + w[2].replace(/^at\s+/i, "") : ""); }
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?\s*$/.exec(String(str || "").trim());
    if (!m) throw new Error("I need dates like 2026-11-06 15:00 (year-month-day and a 24-hour time). Work it out from today's date.");
    const t = { y: +m[1], m: +m[2], d: +m[3], h: m[4] == null ? 0 : +m[4], mi: m[5] == null ? 0 : +m[5], allDay: m[4] == null };
    const dt = new Date(t.y, t.m - 1, t.d, t.h, t.mi);
    if (dt.getFullYear() !== t.y || dt.getMonth() !== t.m - 1 || dt.getDate() !== t.d || t.h > 23 || t.mi > 59) throw new Error("That date or time isn't real.");
    const now = Date.now();
    if (dt.getTime() < now - 400 * 86400000 || dt.getTime() > now + 800 * 86400000) throw new Error("That date is too far from today to be right. Check the year.");
    t.date = dt; return t;
  }
  const naive = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":00";
  const dayOnly = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  function view(e) {
    const allDay = !!(e.start && e.start.date && !e.start.dateTime);
    const s = allDay ? new Date(e.start.date + "T00:00:00") : new Date(e.start.dateTime), en = allDay ? new Date(e.end.date + "T00:00:00") : new Date(e.end.dateTime);
    const mine = !!(e.organizer && e.organizer.self) || !!(e.creator && e.creator.self && !e.organizer);
    return { id: String(e.id), title: clean(e.summary, 120) || "(no title)", s, en, allDay, location: clean(e.location, 80), note: clean(e.description, 160), mine, guests: (e.attendees || []).length, organizer: e.organizer && !e.organizer.self ? clean(e.organizer.email || e.organizer.displayName, 60) : "" };
  }
  const t12 = (d) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const dlabel = (d) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  function describe(v) {
    const when = v.allDay ? dlabel(v.s) + ", all day" : dlabel(v.s) + ", " + t12(v.s) + "–" + (v.s.toDateString() === v.en.toDateString() ? t12(v.en) : dlabel(v.en) + " " + t12(v.en));
    return "- [" + v.id + "] " + when + " | " + v.title + (v.location ? " | at " + v.location : "") + (v.guests > 1 ? " | " + v.guests + " guests" : "") + (v.organizer ? " | invited by " + v.organizer : "") + (v.note ? " | note: " + v.note : "");
  }

  // full = keep following Google's pages (up to 2500 events) instead of stopping at the first 60.
  async function fetchRange(from, to, q, full) {
    let url = base() + "/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=" + (full ? 250 : 60) + "&timeMin=" + encodeURIComponent(from.toISOString()) + "&timeMax=" + encodeURIComponent(to.toISOString());
    if (q) url += "&q=" + encodeURIComponent(clean(q, 80));
    let items = [], tok = "";
    for (let i = 0; i < (full ? 10 : 1); i++) {
      const j = await google.api("GET", url + (tok ? "&pageToken=" + encodeURIComponent(tok) : ""));
      items = items.concat((j && j.items) || []);
      tok = j && j.nextPageToken; if (!tok) break;
    }
    return items.filter((e) => e.status !== "cancelled" && e.start && e.end).map(view);
  }

  // from/to are optional "YYYY-MM-DD[ HH:MM]"; days is how far to look when to is missing.
  async function list(a, full) {
    const from = a.from ? parse(a.from).date : startOfDay(new Date());
    const to = a.to ? (parse(a.to).allDay ? new Date(parse(a.to).date.getTime() + 86400000) : parse(a.to).date) : new Date(from.getTime() + Math.min(full ? 1100 : MAX_DAYS, Math.max(1, Number(a.days) || 7)) * 86400000);
    // Looking for a particular event (a query) from today on: keep searching until it is found or three months ahead is reached,
    // whatever range the model asked for. Without a query the range is only what was asked.
    const searching = !!clean(a.query, 80);
    let end = to;
    if (searching && from.getTime() >= startOfDay(new Date()).getTime()) { const m3 = new Date(); m3.setMonth(m3.getMonth() + 3); if (end < m3) end = m3; }
    if (end <= from) throw new Error("The end of that range is before the start.");
    const ev = await fetchRange(from, end, a.query, full || searching);
    const per = full ? 80 : 40, skip = full ? Math.max(0, Number(a.skip) || 0) : 0, part = ev.slice(skip, skip + per);
    return { from, to: end, searching, query: clean(a.query, 80), events: part, foreign: ev.some((v) => !v.mine), lines: part.map(describe), more: Math.max(0, ev.length - skip - per), total: ev.length, skip, next: skip + per };
  }
  async function conflicts(s, en) {
    const ev = await fetchRange(new Date(s.getTime() - 1), new Date(en.getTime() + 1));
    return ev.filter((v) => !v.allDay && v.s < en && v.en > s);
  }
  function span(a, startStr) {
    const st = parse(startStr);
    if (st.allDay) {
      const days = Math.max(1, Math.min(14, Number(a.days) || 1));
      return { st, allDay: true, s: st.date, en: new Date(st.y, st.m - 1, st.d + days) };
    }
    let en;
    if (a.end) { const e = parse(a.end); en = e.allDay ? new Date(e.date.getTime()) : e.date; }
    else en = new Date(st.date.getTime() + Math.max(5, Math.min(720, Number(a.duration_minutes) || 60)) * 60000);
    if (en <= st.date) throw new Error("The event can't end before it starts.");
    if (en - st.date > 14 * 86400000) throw new Error("That event is too long. Check the dates.");
    return { st, allDay: false, s: st.date, en };
  }
  function body(a, sp) {
    const b = {};
    if (a.title != null) b.summary = clean(a.title, 200) || "Event";
    if (a.location != null) b.location = clean(a.location, 200);
    if (a.description != null) b.description = String(a.description).slice(0, 2000);
    if (sp) {
      if (sp.allDay) { b.start = { date: dayOnly(sp.s) }; b.end = { date: dayOnly(sp.en) }; }
      else { b.start = { dateTime: naive(sp.s), timeZone: tz() }; b.end = { dateTime: naive(sp.en), timeZone: tz() }; }
    }
    return b;
  }
  async function add(a) {
    if (!a.title || !clean(a.title, 200)) throw new Error("What is the event called?");
    if (!a.start) throw new Error("When does it start?");
    const sp = span(a, a.start);
    const clash = sp.allDay ? [] : await conflicts(sp.s, sp.en).catch(() => []);
    const ev = await google.api("POST", base() + "/calendars/primary/events?sendUpdates=none", body(a, sp)); // never any attendees
    const v = ev && ev.start && ev.end ? view(ev) : null;
    return { id: ev && ev.id, title: clean(a.title, 120), when: v ? describe(v).replace(/^- \[[^\]]*\] /, "").split(" | ")[0] : (dlabel(sp.s) + (sp.allDay ? ", all day" : ", " + t12(sp.s))), clash: clash.map(describe) };
  }
  async function getOwn(id) {
    id = String(id || "").trim();
    if (!/^[A-Za-z0-9_\-]{1,100}$/.test(id)) throw new Error("I need the event's id from the calendar list. Look it up first.");
    const e = await google.api("GET", base() + "/calendars/primary/events/" + encodeURIComponent(id));
    const v = view(e);
    if (!v.mine) throw new Error("That event was made by someone else (it's an invitation), so I won't change it.");
    return { id, e, v };
  }
  async function update(a) {
    const { id, v } = await getOwn(a.id);
    const patch = {};
    let sp = null;
    if (a.start || a.end || a.duration_minutes) {
      const startStr = a.start || (v.allDay ? dayOnly(v.s) : naive(v.s).replace("T", " ").slice(0, 16));
      const keep = a.end || a.duration_minutes ? a : Object.assign({}, a, { duration_minutes: Math.round((v.en - v.s) / 60000) });
      sp = span(v.allDay && !a.start ? Object.assign({}, keep, { days: Math.round((v.en - v.s) / 86400000) }) : keep, startStr);
    }
    Object.assign(patch, body({ title: a.title, location: a.location, description: a.description }, sp));
    if (!Object.keys(patch).length) throw new Error("What should change: the title, the time or the place?");
    const clash = sp && !sp.allDay ? (await conflicts(sp.s, sp.en).catch(() => [])).filter((x) => x.id !== id) : [];
    await google.api("PATCH", base() + "/calendars/primary/events/" + encodeURIComponent(id) + "?sendUpdates=none", patch);
    return { id, title: clean(a.title || v.title, 120), clash: clash.map(describe) };
  }
  async function remove(id) {
    const { v } = await getOwn(id);
    await google.api("DELETE", base() + "/calendars/primary/events/" + encodeURIComponent(String(id).trim()) + "?sendUpdates=none");
    return { title: v.title };
  }
  // Open slots between the working hours (default 9 to 6) over one or more days.
  async function free(a, full) {
    const first = a.date ? parse(a.date).date : startOfDay(new Date());
    const days = Math.max(1, Math.min(full ? 60 : 7, Number(a.days) || 1));
    const need = Math.max(15, Math.min(480, Number(a.minutes) || 60));
    const hh = (x, dflt) => { const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(String(x || "")); return m ? +m[1] * 60 + (+m[2] || 0) : dflt; };
    const ws = hh(a.day_start, 9 * 60), we = hh(a.day_end, 18 * 60);
    if (we - ws < need) throw new Error("That is longer than the working day.");
    const ev = (await fetchRange(startOfDay(first), new Date(startOfDay(first).getTime() + days * 86400000), "", full)).filter((v) => !v.allDay);
    const out = [];
    for (let i = 0; i < days; i++) {
      const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      const from = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, ws), to = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, we);
      const lo = i === 0 && day.toDateString() === new Date().toDateString() ? Math.max(from.getTime(), Math.ceil(Date.now() / 900000) * 900000) : from.getTime();
      const busy = ev.filter((v) => v.s < to && v.en > from).map((v) => [Math.max(v.s.getTime(), lo), Math.min(v.en.getTime(), to.getTime())]).sort((x, y) => x[0] - y[0]);
      let cur = lo;
      const gaps = [];
      busy.forEach((b) => { if (b[0] - cur >= need * 60000) gaps.push([cur, b[0]]); cur = Math.max(cur, b[1]); });
      if (to.getTime() - cur >= need * 60000) gaps.push([cur, to.getTime()]);
      gaps.forEach((g) => out.push(dlabel(day) + ": " + t12(new Date(g[0])) + " to " + t12(new Date(g[1]))));
    }
    return { need, slots: out.slice(0, 12), workday: pad(Math.floor(ws / 60)) + ":" + pad(ws % 60) + "-" + pad(Math.floor(we / 60)) + ":" + pad(we % 60) };
  }
  return { list, add, update, remove, free, tz };
};
