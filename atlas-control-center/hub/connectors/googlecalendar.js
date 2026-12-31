"use strict";
// Google Calendar through the Calendar API v3, signed in with Google (scopes calendar.events + calendar.calendarlist.readonly).
// Same tool names and result shapes Atlas used through Composio. Quinn's rule: inviting people or CHANGING an existing
// event needs approval, so update, patch and delete are declared red; creating your own event is yellow (red with guests,
// by the gateway's argument rule).
const { api, pool, props, int, str, list, addresses, HubError } = require("../kit");

const BASE = "https://www.googleapis.com/calendar/v3";
const enc = encodeURIComponent;
// Google's own calendars (holidays, contacts' birthdays) have "#" in their ids; every id is URL-encoded, so "#" is fine.
const calId = (v) => { const s = str(v || "primary").trim(); if (!/^[^\s/?]{1,200}$/.test(s)) throw new HubError("That isn't a calendar id.", "bad_args", false); return s; };
const evId = (v) => { const s = str(v).trim(); if (!/^[A-Za-z0-9_-]{3,1024}$/.test(s)) throw new HubError("That isn't an event id.", "bad_args", false); return s; };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return "UTC"; } };
function when(dt, date, zone, field) {
  if (dt) { const d = new Date(str(dt)); if (isNaN(d)) throw new HubError(field + " isn't a date-time (use ISO, like 2026-12-20T15:00:00-08:00).", "bad_args", false); return { dateTime: str(dt), timeZone: zone || tz() }; } // with an offset too: without a zone name Google labels the event with the calendar's own zone (it was Africa/Abidjan, 2026-12-20)
  if (date) { if (!DATE.test(str(date))) throw new HubError(field + " must be YYYY-MM-DD.", "bad_args", false); return { date: str(date) }; }
  return null;
}
const nextDay = (d) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
function listQuery(a) {
  const q = new URLSearchParams();
  if (a.timeMin) q.set("timeMin", str(a.timeMin)); if (a.timeMax) q.set("timeMax", str(a.timeMax));
  const words = a.q || a.query; if (words) q.set("q", str(words).slice(0, 300));
  const single = a.singleEvents !== false; q.set("singleEvents", String(single));
  if (single) q.set("orderBy", a.orderBy === "updated" ? "updated" : "startTime");
  q.set("maxResults", String(int(a.maxResults || a.max_results, 50, 1, 250)));
  if (a.pageToken) q.set("pageToken", str(a.pageToken));
  // Google answers in the calendar's own zone unless asked; that zone can be wrong (it was Africa/Abidjan, so an evening
  // event came back dated the next day), so answers are asked for in this PC's zone.
  q.set("timeZone", str(a.timeZone || tz()));
  return q.toString();
}
const listEvents = (ctx, cal, a) => api(ctx, "GET", BASE + "/calendars/" + enc(calId(cal)) + "/events?" + listQuery(a));
// What to change on an event, from either naming style (start_time / start_datetime).
function changes(a) {
  const b = {};
  if (a.summary != null) b.summary = str(a.summary).slice(0, 300);
  if (a.location != null) b.location = str(a.location).slice(0, 300);
  if (a.description != null) b.description = str(a.description).slice(0, 8000);
  const s = when(a.start_time || a.start_datetime, a.start_date, a.timezone, "start"), e = when(a.end_time || a.end_datetime, a.end_date, a.timezone, "end");
  if (s) b.start = s; if (e) b.end = e;
  if (a.attendees != null) b.attendees = addresses(a.attendees, "attendees").map((x) => ({ email: x.replace(/^.*<|>$/g, "") }));
  return b;
}
const EDIT_INPUTS = { event_id: ["string", "The event's id."], calendar_id: ["string", "Which calendar (default primary)."], summary: ["string", "New title."], location: ["string", "New place."], description: ["string", "New notes."], timezone: ["string", "Time zone for times without an offset."], attendees: ["array", "Guests' email addresses (they get an invitation)."] };
async function edit(a, ctx) {
  const b = changes(a);
  if (!Object.keys(b).length) throw new HubError("Nothing to change: give a new title, time, place, notes or guests.", "bad_args", false);
  const cal = calId(a.calendar_id), id = evId(a.event_id);
  // Guests already on the event hear about the change; with none, nobody is emailed.
  const cur = await api(ctx, "GET", BASE + "/calendars/" + enc(cal) + "/events/" + enc(id));
  const guests = (cur.attendees || []).some((x) => !x.self) || !!b.attendees;
  return api(ctx, "PATCH", BASE + "/calendars/" + enc(cal) + "/events/" + enc(id) + "?sendUpdates=" + (guests ? "all" : "none"), { json: b });
}

module.exports = {
  toolkit: "googlecalendar", name: "Google Calendar", order: 3, auth: "google",
  description: "Your calendar: read events, add your own, and (with your approval) change, delete or invite people.",
  actions: {
    GOOGLECALENDAR_EVENTS_LIST: {
      name: "List events", tier: "green", description: "Events in one calendar between two times, in order.",
      inputs: props({ calendarId: ["string", "Which calendar (default primary)."], timeMin: ["string", "From (ISO date-time)."], timeMax: ["string", "Until (ISO date-time)."], singleEvents: ["boolean", "Expand repeating events (default true)."], orderBy: ["string", "startTime (default) or updated."], maxResults: ["integer", "Most events (default 50, max 250)."], q: ["string", "Only events with these words."], query: ["string", "Same as q."], pageToken: ["string", "nextPageToken from the last call."], timeZone: ["string", "Time zone for the answer."] }), required: [],
      run: (a, ctx) => listEvents(ctx, a.calendarId, a)
    },
    GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS: {
      name: "List events in all calendars", tier: "green", description: "Events from every calendar you have, between two times.",
      inputs: props({ timeMin: ["string", "From (ISO date-time)."], timeMax: ["string", "Until (ISO date-time)."], q: ["string", "Only events with these words."], maxResults: ["integer", "Most events per calendar (default 50)."] }), required: [],
      run: async (a, ctx) => {
        const cals = ((await api(ctx, "GET", BASE + "/users/me/calendarList?maxResults=50")).items || []).filter((c) => !c.hidden && c.selected !== false);
        const per = await pool(cals, 4, async (c) => { try { return ((await listEvents(ctx, c.id, a)).items || []).map((e) => Object.assign({}, e, { ownCalendar: c.accessRole === "owner", calendarId: c.id, calendarSummary: c.summaryOverride || c.summary })); } catch (e) { if (e.code === "forbidden" || e.code === "item_not_found") return []; throw e; } });
        const items = [].concat.apply([], per).filter((e) => e.status !== "cancelled").sort((x, y) => String((x.start && (x.start.dateTime || x.start.date)) || "").localeCompare(String((y.start && (y.start.dateTime || y.start.date)) || "")));
        return { items, calendars: cals.map((c) => ({ id: c.id, summary: c.summaryOverride || c.summary })) };
      }
    },
    GOOGLECALENDAR_FIND_EVENT: {
      name: "Find event", tier: "green", description: "Search events by words, optionally between two times.",
      inputs: props({ query: ["string", "Words in the event."], timeMin: ["string", "From (ISO date-time)."], timeMax: ["string", "Until (ISO date-time)."], calendar_id: ["string", "Which calendar (default primary)."], max_results: ["integer", "Most events (default 25)."] }), required: [],
      run: (a, ctx) => listEvents(ctx, a.calendar_id, { q: a.query, timeMin: a.timeMin, timeMax: a.timeMax, max_results: a.max_results || 25 })
    },
    GOOGLECALENDAR_GET_EVENT: {
      name: "Get event", tier: "green", description: "One event by its id.",
      inputs: props({ event_id: ["string", "The event's id."], calendar_id: ["string", "Which calendar (default primary)."] }), required: ["event_id"],
      run: (a, ctx) => api(ctx, "GET", BASE + "/calendars/" + enc(calId(a.calendar_id)) + "/events/" + enc(evId(a.event_id)))
    },
    GOOGLECALENDAR_CREATE_EVENT: {
      name: "Create event", tier: "yellow", description: "Add an event to your calendar. With attendees it invites people, which needs your approval.",
      validate: (a) => { changes(a); calId(a.calendar_id); },
      inputs: props({ summary: ["string", "The title."], start_datetime: ["string", "Start (ISO date-time, like 2026-12-20T15:00:00-08:00)."], end_datetime: ["string", "End (default: one hour after the start)."], start_date: ["string", "All-day: the day (YYYY-MM-DD)."], end_date: ["string", "All-day: the day after the last day (default: one day)."], event_duration_minutes: ["integer", "Length when there is no end (default 60)."], timezone: ["string", "Time zone for times without an offset."], location: ["string", "Where."], description: ["string", "Notes."], calendar_id: ["string", "Which calendar (default primary)."], attendees: ["array", "Guests' email addresses (they get an invitation; needs approval)."] }), required: ["summary"],
      run: async (a, ctx) => {
        const b = changes(a);
        if (!str(a.summary).trim()) throw new HubError("An event needs a title (summary).", "bad_args", false);
        if (!b.start) throw new HubError("When? Give start_datetime, or start_date for an all-day event.", "bad_args", false);
        if (!b.end) {
          if (b.start.date) b.end = { date: nextDay(b.start.date) };
          else { const end = new Date(new Date(b.start.dateTime).getTime() + int(a.event_duration_minutes, 60, 1, 7 * 1440) * 60000); b.end = { dateTime: end.toISOString() }; if (b.start.timeZone) b.end.timeZone = b.start.timeZone; }
        }
        return api(ctx, "POST", BASE + "/calendars/" + enc(calId(a.calendar_id)) + "/events?sendUpdates=" + (b.attendees && b.attendees.length ? "all" : "none"), { json: b });
      }
    },
    GOOGLECALENDAR_PATCH_EVENT: {
      name: "Patch event", tier: "red", description: "Change an existing event (title, time, place, notes, guests). Needs your approval.",
      inputs: props(Object.assign({ start_time: ["string", "New start (ISO date-time)."], end_time: ["string", "New end (ISO date-time)."] }, EDIT_INPUTS)), required: ["event_id"],
      validate: (a) => { evId(a.event_id); calId(a.calendar_id); changes(a); },
      run: edit
    },
    GOOGLECALENDAR_UPDATE_EVENT: {
      name: "Update event", tier: "red", description: "Change an existing event. Needs your approval.",
      inputs: props(Object.assign({ start_datetime: ["string", "New start (ISO date-time)."], end_datetime: ["string", "New end (ISO date-time)."] }, EDIT_INPUTS)), required: ["event_id"],
      validate: (a) => { evId(a.event_id); calId(a.calendar_id); changes(a); },
      run: edit
    },
    GOOGLECALENDAR_DELETE_EVENT: {
      name: "Delete event", tier: "red", description: "Delete an event (guests are told). Needs your approval.",
      validate: (a) => { evId(a.event_id); calId(a.calendar_id); },
      inputs: props({ event_id: ["string", "The event's id."], calendar_id: ["string", "Which calendar (default primary)."] }), required: ["event_id"],
      run: async (a, ctx) => { await api(ctx, "DELETE", BASE + "/calendars/" + enc(calId(a.calendar_id)) + "/events/" + enc(evId(a.event_id)) + "?sendUpdates=all"); return { deleted: true, event_id: str(a.event_id) }; }
    }
  }
};
