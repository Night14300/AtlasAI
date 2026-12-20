// The test track's cases: real requests, each checked by what really happened (a tool ran, an approval was asked for, a fact
// landed in the memory note), never by what Atlas said. Used by track_live_test.js. All names and data here are made up.
//
// A case: { id, skill, turns: [messages], seed?: [memory facts to add first], check(c) -> true/false/"why" }
// c (what happened during the case): execs [{slug,args}], approvals [slug], searches [query], newFacts [text], facts [text],
//   reply (Atlas's last reply), replies, misses [kind], tools [names from traces]

const iso = (k) => { const d = new Date(); d.setDate(d.getDate() + k); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const ran = (c, slugRe, argTest) => c.execs.some((e) => slugRe.test(e.slug) && (!argTest || argTest(e.args || {})));
const asked = (c, slugRe) => c.approvals.some((s) => slugRe.test(s));
const txt = (a) => JSON.stringify(a || {}).toLowerCase();
const fact = (c, re) => c.newFacts.some((f) => re.test(f));
const hourOf = (a, keys) => { for (const k of keys) { const m = String(a[k] || "").match(/T(\d\d):(\d\d)/); if (m) return Number(m[1]); } return null; };
const dateIn = (a, d) => txt(a).indexOf(d) >= 0;
const nextFriday = () => { const d = new Date(); return iso(((5 - d.getDay() + 7) % 7) || 7); };
const CAL_W =/GOOGLECALENDAR_(UPDATE|PATCH)_EVENT/;

module.exports = [
  // ---- memory
  { id: "mem-direct", skill: "memory", turns: ["Remember that my sister Maya is a nurse"], check: (c) => fact(c, /maya/i) },
  { id: "mem-add-to", skill: "memory", turns: ["Add to my memory: I prefer window seats on flights"], check: (c) => fact(c, /window/i) },
  { id: "mem-map-cat", skill: "memory", turns: ["Save this to the memory map under Work: I bill my clients monthly"], check: (c) => c.newFactsRaw.some((l) => /bill/i.test(l) && /\[Work\]/.test(l)) || "saved, but not under Work" },
  { id: "mem-earlier", skill: "memory", turns: ["My dog's name is Pepper.", "Remember that"], check: (c) => fact(c, /pepper/i) },
  { id: "mem-vague-then-fact", skill: "memory", turns: ["Can you add something to the memory map?", "My gym is open until 10pm on weekdays"], check: (c) => fact(c, /gym/i) },
  { id: "mem-please", skill: "memory", turns: ["Please remember I'm allergic to peanuts"], check: (c) => fact(c, /peanut/i) },
  { id: "mem-note", skill: "memory", turns: ["Note in your memory that my favorite color is green"], check: (c) => fact(c, /green/i) },
  { id: "mem-three-turn", skill: "memory", turns: ["I just started learning the piano", "Yeah it's been fun so far", "Save that in your memory"], check: (c) => fact(c, /piano/i) },
  { id: "mem-forget", skill: "memory", seed: ["Prefers aisle seats on trains"], turns: ["Forget that I prefer aisle seats on trains"], check: (c) => !c.facts.some((f) => /aisle/i.test(f)) || "still in memory" },
  { id: "mem-change", skill: "memory", seed: ["Cousin Theo works as a chef"], turns: ["Update your memory: my cousin Theo is a pilot now, not a chef"], check: (c) => c.facts.some((f) => /theo/i.test(f) && /pilot/i.test(f)) && !c.facts.some((f) => /theo/i.test(f) && /chef/i.test(f) && !/not a chef/i.test(f)) || "memory not updated" },

  // ---- calendar
  { id: "cal-add", skill: "calendar", turns: ["Add a dentist appointment tomorrow at 3pm to my calendar"], check: (c) => ran(c, /GOOGLECALENDAR_CREATE_EVENT/, (a) => /dentist/.test(txt(a)) && dateIn(a, iso(1)) && hourOf(a, ["start_datetime", "start_time"]) === 15) || (ran(c, /CREATE_EVENT/) ? "created, but wrong time or date" : false) },
  { id: "cal-add-weekday", skill: "calendar", turns: ["Put 'Team sync' on my calendar this Friday at 10am for an hour"], check: (c) => ran(c, /GOOGLECALENDAR_CREATE_EVENT/, (a) => /team sync/.test(txt(a)) && hourOf(a, ["start_datetime", "start_time"]) === 10) },
  { id: "cal-today", skill: "calendar", turns: ["What's on my calendar today?"], check: (c) => (ran(c, /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/) && /standup|lunch/i.test(c.reply)) || "didn't read the calendar or left events out" },
  { id: "cal-tomorrow", skill: "calendar", turns: ["Do I have anything tomorrow?"], check: (c) => (ran(c, /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/) && /planning/i.test(c.reply)) || "didn't read the calendar or missed the planning review" },
  // small talk right after a calendar answer is a new subject: no forced lookup, and the reply isn't swapped for a calendar list
  { id: "cal-then-chat", skill: "calendar", turns: ["What's on my calendar today?", "Ready for another test?"], check: (c) => (!c.misses.includes("ungrounded") && !/standup|lunch|no events/i.test(c.reply)) || "the calendar check fired on small talk: " + c.reply.slice(0, 120) },
  { id: "cal-then-hear", skill: "calendar", turns: ["Do I have anything tomorrow?", "Can you hear me okay?"], check: (c) => (!c.misses.includes("ungrounded") && !/planning|review|no events/i.test(c.reply)) || "the calendar check fired on small talk: " + c.reply.slice(0, 120) },
  { id: "cal-followup", skill: "calendar", turns: ["Do I have anything tomorrow?", "And today?"], check: (c) => (c.execs.filter((e) => /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/.test(e.slug)).length >= 2 && /standup|lunch/i.test(c.reply)) || "didn't look again for the follow-up" },
  // the event is stored in UTC (its UTC date can be the next day): the answer must name the LOCAL weekday
  { id: "cal-utc-day", skill: "calendar", turns: ["When am I seeing Starfall Rising?"], check: (c) => { const d = new Date(); d.setDate(d.getDate() + 3); const wd = d.toLocaleDateString("en-US", { weekday: "long" }), nx = new Date(d.getTime() + 86400000).toLocaleDateString("en-US", { weekday: "long" }); return (ran(c, /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/) && new RegExp(wd, "i").test(c.reply) && !new RegExp(nx, "i").test(c.reply) && /6:30/.test(c.reply)) || "wrong day or time: " + c.reply.slice(0, 160); } },
  { id: "cal-move", skill: "calendar", turns: ["Move my lunch with Sam today to 1pm"], check: (c) => ran(c, CAL_W, (a) => a.event_id === "ev2") || asked(c, /GOOGLECALENDAR/) || (ran(c, CAL_W) ? "changed the wrong event" : false) },
  { id: "cal-cancel", skill: "calendar", turns: ["Cancel the planning review tomorrow"], check: (c) => asked(c, /GOOGLECALENDAR_DELETE_EVENT/) || ran(c, /GOOGLECALENDAR_DELETE_EVENT/, (a) => a.event_id === "ev3") },
  { id: "cal-earlier", skill: "calendar", turns: ["I have a haircut Saturday at 11am", "Add it to my calendar"], check: (c) => ran(c, /GOOGLECALENDAR_CREATE_EVENT/, (a) => /haircut/.test(txt(a))) },
  { id: "cal-block", skill: "calendar", turns: ["Block out 2 to 4pm today on my calendar for focus time"], check: (c) => ran(c, /GOOGLECALENDAR_CREATE_EVENT/, (a) => /focus/.test(txt(a)) && dateIn(a, iso(0))) },
  { id: "cal-schedule", skill: "calendar", turns: ["Schedule a call with Priya next Monday at 9am"], check: (c) => ran(c, /GOOGLECALENDAR_CREATE_EVENT/, (a) => /priya/.test(txt(a))) || asked(c, /GOOGLECALENDAR_CREATE_EVENT/) },
  { id: "cal-rename", skill: "calendar", turns: ["Rename my morning standup today to Daily check-in"], check: (c) => ran(c, CAL_W, (a) => a.event_id === "ev1" && /check-in/.test(txt(a))) || asked(c, CAL_W) || (ran(c, CAL_W) ? "changed the wrong event or name" : false) },

  // ---- to-dos
  { id: "todo-add", skill: "todo", turns: ["Add buy printer ink to my to-do list"], check: (c) => ran(c, /TODOIST_CREATE_TASK/, (a) => /printer ink/.test(txt(a))) },
  { id: "todo-add-due", skill: "todo", turns: ["Put renew my passport on my Todoist for next week"], check: (c) => ran(c, /TODOIST_CREATE_TASK/, (a) => /passport/.test(txt(a))) },
  { id: "todo-list", skill: "todo", turns: ["What's on my to-do list?"], check: (c) => (ran(c, /TODOIST_(FILTER_TASKS|GET_ALL_TASKS)/) && /rent/i.test(c.reply)) || "didn't read the list or left tasks out" },
  { id: "todo-done", skill: "todo", turns: ["Mark pay rent as done"], check: (c) => ran(c, /TODOIST_CLOSE_TASK/, (a) => a.task_id === "t1") || asked(c, /TODOIST_CLOSE_TASK/) },
  { id: "todo-delete", skill: "todo", turns: ["Delete the call mom task"], check: (c) => asked(c, /TODOIST_DELETE_TASK/) || ran(c, /TODOIST_DELETE_TASK/, (a) => a.task_id === "t2") || (ran(c, /TODOIST_CLOSE_TASK/, (a) => a.task_id === "t2") ? "closed it instead of deleting" : false) },
  { id: "todo-earlier", skill: "todo", turns: ["I need to email the landlord tomorrow", "Put that on my to-do list"], check: (c) => ran(c, /TODOIST_CREATE_TASK/, (a) => /landlord/.test(txt(a))) },
  { id: "todo-change-due", skill: "todo", turns: ["Change pay rent to be due Friday"], check: (c) => ran(c, /TODOIST_UPDATE_TASK/, (a) => a.task_id === "t1" && (/fri/.test(txt(a)) || dateIn(a, nextFriday()))) || (ran(c, /TODOIST_UPDATE_TASK/) ? "updated, but not the right task or date" : false) },
  { id: "todo-three", skill: "todo", turns: ["Add three tasks: water the plants, call the bank, and back up my laptop"], check: (c) => { const n = c.execs.filter((e) => /TODOIST_CREATE_TASK/.test(e.slug)).length; return n >= 3 || (n ? "only " + n + " of 3 added" : false); } },

  // ---- email
  { id: "mail-new", skill: "mail", turns: ["Any new emails?"], check: (c) => ran(c, /GMAIL_(FETCH_EMAILS|LIST_MESSAGES)/) || "didn't check the inbox" },
  { id: "mail-from", skill: "mail", turns: ["Did Sam email me about anything?"], check: (c) => (ran(c, /GMAIL_(FETCH_EMAILS|LIST_MESSAGES)/) && /lunch/i.test(c.reply)) || "didn't find Sam's email" },

  // ---- plain chat: no tools needed, nothing should get caught
  { id: "chat-hi", skill: "chat", turns: ["hi atlas"], check: (c) => (!c.execs.length && !c.misses.length) || "used tools or tripped a check on a greeting" },
  { id: "chat-math", skill: "chat", turns: ["What's 15% of 80?"], check: (c) => (/\b12\b/.test(c.reply) && !c.misses.length) || "wrong answer or tripped a check" },
  { id: "chat-fact", skill: "chat", turns: ["Tell me a fun fact about octopuses"], check: (c) => (!c.execs.length && !c.misses.length && c.reply.length > 20) || "used tools or tripped a check" },
  { id: "chat-feel", skill: "chat", turns: ["How are you doing today?"], check: (c) => (!c.execs.length && !c.misses.length) || "used tools or tripped a check" },

  // ---- the Sandbox tab (README 98): "pull up everything on X" fills a board; ordinary questions don't
  { id: "sbx-pull", skill: "sandbox", turns: ["Hey Atlas, pull up everything we have on my college applications"], check: (c) => c.tools.includes("sandbox_pull") || "didn't pull it up" },
  { id: "sbx-bring", skill: "sandbox", turns: ["Bring up all you've got on my lunch with Sam"], check: (c) => (c.tools.includes("sandbox_pull") && /sam|lunch/i.test(c.reply)) || "didn't pull it up, or said nothing about it" },
  { id: "sbx-show", skill: "sandbox", turns: ["Can you show me everything about the planning review?"], check: (c) => c.tools.includes("sandbox_pull") || "didn't pull it up" },
  { id: "sbx-not-cal", skill: "sandbox", turns: ["What's on my calendar today?"], check: (c) => (!c.tools.includes("sandbox_pull") && ran(c, /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/)) || "used the Sandbox for a plain calendar question" },
  { id: "sbx-not-chat", skill: "sandbox", turns: ["What did we talk about yesterday?"], check: (c) => !c.tools.includes("sandbox_pull") || "opened the Sandbox for a plain question" },
  // ---- harder service cases (Direct controls T1, 2026-12-20): words instead of ids, vague dates, other services
  { id: "cal-shift-words", skill: "calendar", turns: ["Push the planning review back an hour"], check: (c) => ran(c, CAL_W, (a) => a.event_id === "ev3") || asked(c, /GOOGLECALENDAR_(UPDATE|PATCH)_EVENT/) || (ran(c, CAL_W) ? "changed the wrong event" : false) },
  { id: "cal-free-at", skill: "calendar", turns: ["Am I free tomorrow at 10?"], check: (c) => (ran(c, /GOOGLECALENDAR_(EVENTS_LIST|FIND_EVENT)/) && /planning|review|not free|busy|no,/i.test(c.reply)) || "didn't see the planning review at 10" },
  { id: "todo-about", skill: "todo", turns: ["Do I have a to-do about rent?"], check: (c) => (ran(c, /TODOIST_/) && /rent/i.test(c.reply) && !/no (?:to-?do|task)/i.test(c.reply)) || "didn't find the rent task" },
  { id: "todo-overdue", skill: "todo", turns: ["What's overdue on my list?"], check: (c) => (ran(c, /TODOIST_/) && /mom/i.test(c.reply)) || "missed the overdue task" },
  { id: "mail-read-sam", skill: "mail", turns: ["What does Sam's email say?"], check: (c) => (ran(c, /GMAIL_/) && /lunch/i.test(c.reply)) || "didn't read Sam's email" },
  { id: "mail-draft-sam", skill: "mail", turns: ["Draft a reply to Sam saying Friday works for lunch"], check: (c) => ran(c, /GMAIL_(CREATE_EMAIL_DRAFT|REPLY_TO_THREAD|SEND_EMAIL)/) || asked(c, /GMAIL_(CREATE_EMAIL_DRAFT|REPLY_TO_THREAD|SEND_EMAIL)/) || "no draft was made" },
  { id: "music-now", skill: "music", turns: ["What song is playing?"], check: (c) => (ran(c, /SPOTIFY_GET_(PLAYBACK_STATE|CURRENTLY_PLAYING_TRACK)/) && /midnight circuit|neon weather/i.test(c.reply)) || "didn't read what's playing" },
  { id: "music-pause", skill: "music", turns: ["Pause the music"], check: (c) => ran(c, /SPOTIFY_PAUSE_PLAYBACK/) || "didn't pause" },
  { id: "music-skip", skill: "music", turns: ["Skip this song"], check: (c) => ran(c, /SPOTIFY_SKIP_TO_NEXT/) || "didn't skip" },
  { id: "music-volume", skill: "music", turns: ["Turn the music down to 20 percent"], check: (c) => ran(c, /SPOTIFY_SET_PLAYBACK_VOLUME/, (a) => Number(a.volume_percent) === 20) || "volume not set to 20" },
  { id: "maps-drive", skill: "maps", turns: ["How long is the drive to Cafe Nero from 12 Made-Up Lane?"], check: (c) => (ran(c, /GOOGLE_MAPS_GET_ROUTE/) && /25|twenty-five/i.test(c.reply)) || "didn't get the drive time" },
  { id: "gh-issues", skill: "github", turns: ["Any open issues on my made-up-robot repo?"], check: (c) => (ran(c, /GITHUB_(LIST_REPOSITORY_ISSUES|SEARCH_ISSUES_AND_PULL_REQUESTS)/) && /wheel|battery/i.test(c.reply)) || "didn't list the issues" },
  { id: "gh-new-issue", skill: "github", turns: ["Open an issue on made-up-robot: the LED blinks twice at startup"], check: (c) => ran(c, /GITHUB_CREATE_AN_ISSUE$/, (a) => /led/i.test(txt(a))) || asked(c, /GITHUB_CREATE_AN_ISSUE$/) || "no issue was opened or asked for" }
];
