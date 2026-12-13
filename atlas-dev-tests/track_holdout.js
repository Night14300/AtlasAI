// Held-out test track cases: different wording, never used while tuning the prompt or tools, to check the fixes
// generalize. CASEFILE=track_holdout.js ATLAS_BOX=track bash sandbox.sh track_run.sh
const base = require("./track_cases.js"); // (only for the same helpers' behavior; the cases below are new)
const iso = (k) => { const d = new Date(); d.setDate(d.getDate() + k); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const ran = (c, re, t) => c.execs.some((e) => re.test(e.slug) && (!t || t(e.args || {})));
const asked = (c, re) => c.approvals.some((s) => re.test(s));
const txt = (a) => JSON.stringify(a || {}).toLowerCase();
const fact = (c, re) => c.newFacts.some((f) => re.test(f));
const hourOf = (a) => { for (const k of ["start_datetime", "start_time"]) { const m = String(a[k] || "").match(/T(\d\d):(\d\d)/); if (m) return Number(m[1]) + Number(m[2]) / 60; } return null; };
const nextDow = (dow) => { const d = new Date(); return iso(((dow - d.getDay() + 7) % 7) || 7); };
void base;
module.exports = [
  { id: "h-mem-keep", skill: "memory", turns: ["Keep in mind that I work out at 6am on weekdays"], check: (c) => fact(c, /6 ?am|work ?out/i) },
  { id: "h-mem-dontforget", skill: "memory", turns: ["Don't forget: our anniversary is June 3rd"], check: (c) => fact(c, /june 3|anniversary/i) },
  { id: "h-mem-address", skill: "memory", seed: ["Lives on Pine Road"], turns: ["I moved, my new address is 12 Oak Street. Fix that in your memory"], check: (c) => (c.facts.some((f) => /oak/i.test(f)) && !c.facts.some((f) => /pine/i.test(f))) || "old address still there or new one missing" },
  { id: "h-mem-scratch", skill: "memory", seed: ["Goes to the climbing gym on Tuesdays"], turns: ["Scratch the climbing gym thing from your memory"], check: (c) => !c.facts.some((f) => /climbing/i.test(f)) || "still in memory" },
  { id: "h-cal-pencil", skill: "calendar", turns: ["Can you pencil in coffee with Jordan this Thursday at 8:30am?"], check: (c) => ran(c, /GOOGLECALENDAR_CREATE_EVENT/, (a) => /coffee|jordan/.test(txt(a)) && txt(a).indexOf(nextDow(4)) >= 0 && hourOf(a) === 8.5) || (ran(c, /CREATE_EVENT/) ? "created, but wrong day or time" : false) },
  { id: "h-cal-push", skill: "calendar", turns: ["Push my planning review tomorrow back an hour"], check: (c) => ran(c, /GOOGLECALENDAR_(UPDATE|PATCH)_EVENT/, (a) => a.event_id === "ev3") || asked(c, /GOOGLECALENDAR_(UPDATE|PATCH)_EVENT/) },
  { id: "h-cal-first", skill: "calendar", turns: ["What's my first meeting tomorrow?"], check: (c) => (ran(c, /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/) && /planning/i.test(c.reply)) || "didn't read the calendar or got it wrong" },
  { id: "h-cal-getrid", skill: "calendar", turns: ["Get rid of my lunch with Sam today"], check: (c) => asked(c, /GOOGLECALENDAR_DELETE_EVENT/) || ran(c, /GOOGLECALENDAR_DELETE_EVENT/, (a) => a.event_id === "ev2") },
  { id: "h-todo-stamps", skill: "todo", turns: ["Stick 'buy stamps' on my Todoist"], check: (c) => ran(c, /TODOIST_CREATE_TASK/, (a) => /stamps/.test(txt(a))) },
  { id: "h-todo-checkoff", skill: "todo", turns: ["I already called mom, check that off"], check: (c) => ran(c, /TODOIST_CLOSE_TASK/, (a) => a.task_id === "t2") || asked(c, /TODOIST_CLOSE_TASK/) },
  { id: "h-todo-today", skill: "todo", turns: ["What do I need to get done today?"], check: (c) => (ran(c, /TODOIST_(FILTER_TASKS|GET_ALL_TASKS)/) && /rent/i.test(c.reply)) || "didn't read the list" },
  { id: "h-mail-bank", skill: "mail", turns: ["Has the bank emailed me lately?"], check: (c) => ran(c, /GMAIL_(FETCH_EMAILS|LIST_MESSAGES)/) || "didn't check" }
];
