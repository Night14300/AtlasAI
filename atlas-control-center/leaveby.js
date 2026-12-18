"use strict";
// Leave-by alerts (README 85): for calendar events with a real place in the next few hours, Atlas looks up the drive time
// with traffic (Google Maps through Composio, read-only) and tells you when to leave: a heads-up leadMinutes before,
// and "time to leave" at the moment, on the phone, in the chat, on the glasses and out loud on the speaker.
//  - Origin: settings.leaveBy.home (an address), else the weather place's coordinates.
//  - Travel time is looked up again as the event gets closer (every 30 min when it's far, every 10 when it's near), never
//    more than maxRoutesPerDay times a day. Online meetings (links, Zoom, Meet, Teams, "online") are skipped.
//  - What was sent is saved, so a restart never repeats an alert.
const fs = require("fs");

const VIRTUAL = /https?:\/\/|zoom|meet\.google|google meet|teams|webex|skype|discord|\bonline\b|\bvirtual\b|\bphone\b|\bcall\b|^tbd$|^tba$/i;

module.exports = function createLeaveBy(o) {
  // o.settings() -> settings.leaveBy; o.events() -> Promise<[{summary, location, _at, _allDay}]>; o.origin() -> "addr" or "lat,lon";
  // o.route(origin, dest) -> Promise<{ok, minutes, error?}>; o.alert({kind:"soon"|"go"|"late", text, event, leaveAt, minutes});
  // o.file; o.now(); o.log(text)
  const S = () => o.settings() || {};
  const now = () => (o.now ? o.now() : Date.now());
  let st = { sent: {}, routes: {}, day: "", calls: 0 }, events = [], eventsAt = 0, busy = false;
  try { st = Object.assign(st, JSON.parse(fs.readFileSync(o.file, "utf8"))); } catch (e) { /* first run */ }
  const save = () => { try { fs.writeFileSync(o.file + ".tmp", JSON.stringify(st)); fs.renameSync(o.file + ".tmp", o.file); } catch (e) { /* next time */ } };
  const key = (e) => String(e.summary || "").slice(0, 80) + "|" + e._at;
  const t12 = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const mins = (n) => n + " minute" + (n === 1 ? "" : "s");
  const place = (e) => String(e.location || "").replace(/\s+/g, " ").trim();
  function today() { const d = new Date(now()); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }

  function candidates() {
    const t = now(), ahead = (Number(S().lookaheadHours) || 4) * 3600e3;
    return events.filter((e) => e && e.summary && !e._allDay && e._at > t && e._at - t <= ahead && place(e) && !VIRTUAL.test(place(e)));
  }
  async function tick() {
    if (!S().on || busy) return [];
    busy = true; const out = [];
    try {
      const t = now();
      if (st.day !== today()) { st.day = today(); st.calls = 0; }
      if (t - eventsAt > (Number(S().checkMinutes) || 15) * 60000) { try { events = (await o.events()) || []; eventsAt = t; } catch (e) { events = events || []; } }
      for (const e of candidates()) {
        const k = key(e), r = st.routes[k], away = e._at - t;
        const stale = !r || t - r.at > (away > 90 * 60000 ? 30 : 10) * 60000;
        if (stale && st.calls < (Number(S().maxRoutesPerDay) || 40)) {
          st.calls++;
          const got = await o.route(o.origin(), place(e)).catch((x) => ({ ok: false, error: x.message }));
          if (got && got.ok && got.minutes > 0) st.routes[k] = { at: t, minutes: Math.round(got.minutes) };
          else if (!r || !r.err) { st.routes[k] = Object.assign({}, r || { at: 0, minutes: 0 }, { at: t, err: true }); if (o.log) o.log("Couldn't get the drive time to " + place(e).slice(0, 60) + ": " + ((got && got.error) || "no route")); }
          save();
        }
        const rr = st.routes[k]; if (!rr || !rr.minutes) continue;
        const buffer = Number(S().bufferMinutes) || 0, lead = Number(S().leadMinutes) || 10;
        const leaveAt = e._at - (rr.minutes + buffer) * 60000, sent = st.sent[k] || {};
        const base = { event: { summary: e.summary, at: e._at, location: place(e) }, leaveAt, minutes: rr.minutes };
        if (!sent.soon && !sent.go && t >= leaveAt - lead * 60000 && t < leaveAt) {
          const left = Math.max(1, Math.round((leaveAt - t) / 60000));
          out.push(Object.assign({ kind: "soon", text: "Leave in " + mins(left) + " for " + e.summary + " at " + t12(e._at) + ". The drive is about " + mins(rr.minutes) + " with traffic right now, so leave by " + t12(leaveAt) + "." }, base));
          sent.soon = t;
        } else if (!sent.go && t >= leaveAt && t < e._at) {
          const late = t - leaveAt > 5 * 60000;
          out.push(Object.assign({ kind: late ? "late" : "go", text: (late ? "You should have left " + mins(Math.round((t - leaveAt) / 60000)) + " ago for " : "Time to leave for ") + e.summary + " at " + t12(e._at) + ". The drive is about " + mins(rr.minutes) + " with traffic." }, base));
          sent.go = t; sent.soon = sent.soon || t;
        }
        st.sent[k] = sent;
      }
      // forget events that are over
      Object.keys(st.sent).forEach((k) => { if (+k.split("|").pop() < t - 6 * 3600e3) delete st.sent[k]; });
      Object.keys(st.routes).forEach((k) => { if (+k.split("|").pop() < t - 6 * 3600e3) delete st.routes[k]; });
      if (out.length) save();
      for (const a of out) { try { await o.alert(a); } catch (e) { if (o.log) o.log("A leave-by alert failed: " + e.message); } }
      return out;
    } finally { busy = false; }
  }
  // The next trips with a known drive time (for the HUD and the panel).
  function upcoming() {
    const t = now();
    return candidates().map((e) => { const r = st.routes[key(e)]; if (!r || !r.minutes) return null; return { summary: e.summary, at: e._at, location: place(e), minutes: r.minutes, leaveAt: e._at - (r.minutes + (Number(S().bufferMinutes) || 0)) * 60000 }; })
      .filter(Boolean).filter((x) => x.at > t).sort((a, b) => a.leaveAt - b.leaveAt);
  }
  function view() { return { settings: S(), upcoming: upcoming(), routesToday: st.day === today() ? st.calls : 0, eventsAt }; }
  function refresh() { eventsAt = 0; }
  return { tick, upcoming, view, refresh, VIRTUAL };
};
