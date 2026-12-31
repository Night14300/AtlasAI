"use strict";
// The Trust Protocol (Quinn, 2026-12-30). Atlas and Artisan use this same file, so the rules are the same for both. Each keeps its
// own record: what one of them earns or loses says nothing about the other.
//
//   Level 1  Ask: a card, and nothing happens without Quinn's yes.
//   Level 2  Do, then tell.
//   Level 3  Do quietly: only reading and making the daily plan.
//
// A level goes up in two ways, both Quinn's: the card that asks for it, or the panel. It goes down one step at once on a mistake.
// The model reaches nothing in here. A ceiling holds whatever the saved file says, and a damaged file means: ask.
const fs = require("fs");

const NEEDED = 10, DAYS = 3, AGAIN = 20; // approvals in a row, over at least this many days; and how many after a level was lost
const CEILING = { read: 3, asked: 2, idea: 2, others: 1 };
const LEVELS = ["", "Asks first", "Does it, then tells you", "Does it quietly"];
const CARD = ["Approve", "Not now", "Wrong"]; // Not now changes nothing; Wrong counts as a mistake

// Every kind of action either of them knows. A kind one of them can't do is left out there. topic: what a false claim about it is about.
const KINDS = {
  read: { group: "read", name: "Looking things up" },
  plan: { group: "read", name: "Making the daily plan" },
  event_add: { group: "asked", topic: "calendar", name: "Adding events you ask for", ask: "add events you ask for to your calendar", did: "events you asked for" },
  event_change: { group: "asked", topic: "calendar", name: "Changing events when you ask", ask: "change events in your calendar when you ask", did: "changed events" },
  todo_add: { group: "asked", topic: "todos", name: "Adding to-dos you ask for", ask: "add to-dos you ask for to Todoist", did: "to-dos you asked for" },
  todo_finish: { group: "asked", topic: "todos", name: "Ticking off to-dos", ask: "tick off to-dos when you say they're done", did: "to-dos ticked off" },
  todo_move: { group: "asked", topic: "todos", name: "Moving to-dos", ask: "move to-dos to another day when you ask", did: "to-dos moved" },
  todo_change: { group: "asked", topic: "todos", name: "Changing to-dos when you ask", ask: "change or move to-dos when you ask", did: "changed to-dos" },
  mail_tidy: { group: "asked", topic: "mail", name: "Tidying email (archiving, labels, drafts)", ask: "archive and label email and write drafts when you ask", did: "bits of email tidying" },
  music: { group: "asked", topic: "music", name: "Playing music you ask for", ask: "play and change music when you ask", did: "music requests" },
  home: { group: "asked", topic: "home", name: "Lights and devices you ask for", ask: "switch lights and devices when you ask", did: "changes at home" },
  plan_blocks: { group: "idea", topic: "calendar", name: "Putting suggested times in your calendar", ask: "put the times from your morning plan in your calendar", did: "sets of suggested times" },
  idea_event: { group: "idea", topic: "calendar", name: "Own idea: calendar", ask: "add or change events that were my own idea", did: "calendar ideas of mine" },
  idea_todo: { group: "idea", topic: "todos", name: "Own idea: to-dos", ask: "add or change to-dos that were my own idea", did: "to-do ideas of mine" },
  idea_mail: { group: "idea", topic: "mail", name: "Own idea: tidying email", ask: "tidy email when it was my own idea", did: "email ideas of mine" },
  send: { group: "others", topic: "mail", name: "Sending email or messages" },
  delete: { group: "others", name: "Deleting" },
  book: { group: "others", name: "Booking" },
  call: { group: "others", name: "Calling" },
  pay: { group: "others", name: "Paying" },
  people: { group: "others", name: "Anything that involves other people" },
  other: { group: "others", name: "Anything it doesn't recognize" }
};
const TOPICS = { calendar: /\b(?:calendar|events?|meetings?|appointments?|scheduled?)\b/i, todos: /\b(?:to-?dos?|to-?do list|todoist|tasks?)\b/i, mail: /\b(?:e-?mails?|mail|inbox|drafts?|gmail)\b/i, music: /\b(?:music|songs?|spotify|playlist|playing)\b/i, home: /\b(?:lights?|lamps?|switch|thermostat|devices?)\b/i };

// Quinn says in words that something was wrong. Only used to ask whether it counts, so it may be a little generous.
const WRONG = [
  /\b(?:that|this|it|which)(?:['’]s| is| was) (?:not right|wrong|incorrect|a mistake|not (?:what|the (?:day|time|date|one)))\b/i,
  /\b(?:that|this|it) (?:isn|wasn)['’]?t (?:right|correct|what|the (?:right|day|time|date|one))\b/i,
  /\b(?:you got|you['’]ve got|you put|you did|you added|you set|you made) (?:that|it|this|the \w+)(?: \w+){0,3} (?:wrong|on the wrong)\b/i,
  /\bwrong (?:day|time|date|week|month|title|name|event|to-?do|task|list|calendar|one|place|person)\b/i,
  /\b(?:i|we) (?:said|meant|asked for|wanted|told you)\b[^?]*\bnot\b/i, /^no\b[,.! ]+(?:i (?:said|meant|asked|wanted)|it(?:['’]s| is| was| should)|not |that)/i,
  /\bnot what i (?:asked|meant|said|wanted)\b/i, /\bi didn['’]?t (?:ask|want|tell you)\b/i, /\bshould(?:['’]ve| have) been\b/i
];
const corrects = (text) => { const t = String(text || "").trim(); return t.length < 600 && WRONG.some((re) => re.test(t)); };
const question = (label) => "Should I count that as a mistake: " + String(label).replace(/\s+/g, " ").trim().slice(0, 300);

module.exports = function createTrust(o) {
  // o.file: where this one's own record is kept; o.kinds: { kind: starting level } or a list (all start at 1); o.paused(): Quinn has
  // stopped everything it does by itself; o.now(); o.needed, o.days, o.again (tests); o.changed()
  const now = o.now || Date.now, needed = Math.max(1, Math.floor(Number(o.needed)) || NEEDED), days = o.days || DAYS, again = Math.max(needed, o.again || AGAIN * needed / NEEDED);
  const mine = {}, start = Array.isArray(o.kinds) ? Object.fromEntries(o.kinds.map((k) => [k, 1])) : o.kinds; let log = [], refs = [], locked = false;
  const top = (k) => CEILING[KINDS[k].group], fixed = (k) => KINDS[k].group === "read", whole = (x) => (Number.isInteger(x) && x > 0 ? x : 0), plain = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const today = () => { const d = new Date(now()); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); };
  const fresh = (level) => ({ level, run: 0, days: [], approved: 0, mistakes: 0, lost: false, offered: false });

  (function load() {
    let saved = null, damaged = false, text = null;
    try { text = fs.readFileSync(o.file, "utf8"); } catch (e) { if (e.code !== "ENOENT") { damaged = locked = true; console.error("Trust: its file can't be read (" + e.message + "), so everything asks first."); } }
    if (text !== null) {
      try { saved = JSON.parse(text); } catch (e) { /* below */ }
      if (!plain(saved) || !plain(saved.kinds)) { // not the same as no file: the starting levels would give freedom back
        damaged = true; saved = null; const aside = o.file + ".damaged-" + now();
        try { fs.renameSync(o.file, aside); console.error("Trust: its file was damaged. It was kept as " + aside + ", and everything asks first now."); } catch (e) { locked = true; }
      }
    }
    for (const k of Object.keys(start)) {
      if (!Object.hasOwn(KINDS, k)) throw new Error("Unknown kind of action: " + k);
      const s = saved && Object.hasOwn(saved.kinds, k) ? (plain(saved.kinds[k]) ? saved.kinds[k] : {}) : null, level = s && (s.level === undefined ? s.rung : s.level); // rung, streak: Artisan's older file
      mine[k] = fresh(fixed(k) ? top(k) : damaged ? 1 : s ? (Number.isInteger(level) && level >= 1 && level <= top(k) ? level : 1) : Math.min(top(k), whole(start[k]) || 1));
      if (s) Object.assign(mine[k], { run: whole(s.run === undefined ? s.streak : s.run), days: Array.isArray(s.days) ? s.days.filter((x) => typeof x === "string").slice(0, 60) : [], approved: whole(s.approved), mistakes: whole(s.mistakes), lost: !!s.lost, offered: !!s.offered });
    }
    log = saved && Array.isArray(saved.log) ? saved.log.filter(plain) : []; refs = saved && Array.isArray(saved.refs) ? saved.refs.filter((x) => typeof x === "string") : [];
    if (damaged) { log.push({ at: now(), kind: "", from: 0, to: 0, why: "The trust file was damaged, so everything asks first" }); try { save(); } catch (e) { console.error("Trust: " + e.message); } }
  })();
  function save() {
    if (!locked) { log = log.slice(-300); refs = refs.slice(-300); fs.writeFileSync(o.file + ".tmp", JSON.stringify({ version: 1, kinds: mine, log, refs })); fs.renameSync(o.file + ".tmp", o.file); }
    if (o.changed) o.changed();
  }
  const keep = () => { try { save(); } catch (e) { console.error("Trust: couldn't save (" + e.message + ")."); } }; // going down counts even when the disk is full
  const own = (k) => (typeof k === "string" && Object.hasOwn(mine, k) && !fixed(k) ? mine[k] : null), note = (kind, from, why) => log.push({ at: now(), kind, from, to: mine[kind].level, why }), over = (s) => { s.run = 0; s.days = []; s.offered = false; };
  const stopped = () => !!o.paused && !!o.paused(), target = (s) => (s.lost ? again : needed);

  // The one question everything asks before it acts. context.outside: this reply or task has read text other people may have written.
  // context.from: "quinn", "self", or the other construct, whose word never counts as Quinn's.
  function may(kind, context) {
    const s = own(kind), c = context || {}; if (!s || stopped() || c.outside) return false;
    if (c.from && c.from !== "quinn" && !(c.from === "self" && KINDS[kind].group === "idea")) return false;
    return s.level >= 2 && top(kind) >= 2;
  }
  // A card Quinn approved, and it worked. Not now, no answer and technical failures are simply not reported here.
  function approved(kind) { const s = own(kind), d = today(); if (!s) return; s.approved++; s.run++; if (!s.days.includes(d) && s.days.length < 60) s.days.push(d); keep(); }
  // ref: the action it is about, so pressing Wrong and Bad for the same thing counts once.
  function mistake(kind, why, ref) {
    const s = own(kind); if (!s || (ref && refs.includes(String(ref)))) return false; if (ref) refs.push(String(ref));
    const from = s.level; s.mistakes++; s.level = Math.max(1, from - 1); if (s.level < from) s.lost = true; over(s); note(kind, from, why || "A mistake"); keep(); return true;
  }
  // It said it did something it didn't, even if a check caught that before Quinn saw it: the runs it is about start over.
  function claimed(text, why) {
    const hit = Object.keys(mine).filter((k) => own(k) && mine[k].run && KINDS[k].topic && TOPICS[KINDS[k].topic].test(String(text || "")));
    hit.forEach((k) => { over(mine[k]); note(k, mine[k].level, why || "It said it had done something it hadn't, so the count starts over"); }); if (hit.length) keep(); return hit;
  }
  // The next step to ask Quinn for, once.
  function proposal() {
    const kind = Object.keys(mine).find((k) => { const s = own(k); return s && KINDS[k].ask && s.level < top(k) && s.run >= target(s) && s.days.length >= days && !s.offered; }); if (!kind || stopped()) return null;
    const s = mine[kind]; s.offered = true; keep();
    return { kind, to: s.level + 1, count: s.run, title: "Let me " + KINDS[kind].ask + " without asking first, and tell you afterwards", text: "That's " + s.run + " " + KINDS[kind].did + " in a row that were right for you, over " + s.days.length + " days. If you like, I can do these without asking first from now on, and tell you afterwards. One mistake and I go back to asking, and you can change it yourself under Trust, in the Autonomy panel." };
  }
  // Only ever called with Quinn's yes to that card.
  function raise(kind, to) {
    const s = own(kind); if (!s || !s.offered || to !== s.level + 1 || to > top(kind)) throw Object.assign(new Error("Something changed since I asked, so I'll keep asking first."), { code: "trust" });
    const before = JSON.stringify(s), from = s.level; s.level = to; s.lost = false; over(s); note(kind, from, "You approved it");
    try { save(); } catch (e) { mine[kind] = JSON.parse(before); log.pop(); throw Object.assign(new Error("That couldn't be saved, so I'll keep asking first."), { code: "trust" }); }
  }
  const refuse = (kind) => { const s = own(kind); if (s && s.offered) { over(s); keep(); } }; // not this time: asked again only after a new run
  function set(kind, level) { // Quinn, in the panel
    const s = own(kind); if (!s || !Number.isInteger(level) || level < 1 || level > top(kind)) return false;
    const from = s.level; if (from !== level) { s.level = level; s.lost = false; over(s); note(kind, from, "You set it"); keep(); } return true;
  }
  function reset() { for (const k of Object.keys(mine)) if (own(k)) { const from = mine[k].level; mine[k] = fresh(1); if (from !== 1) note(k, from, "You reset everything"); } keep(); } // to asking, never back to a freer start

  return {
    may, approved, mistake, claimed, proposal, raise, refuse, set, reset, has: (k) => Object.hasOwn(mine, k), level: (k) => (Object.hasOwn(mine, k) ? mine[k].level : 1),
    free: () => (stopped() ? [] : Object.keys(mine).filter((k) => own(k) && mine[k].level >= 2)),
    view: () => ({ needed, days, again, paused: stopped(), levels: LEVELS.slice(1), kinds: Object.keys(mine).map((k) => ({ kind: k, name: KINDS[k].name, group: KINDS[k].group, ceiling: top(k), fixed: fixed(k) || top(k) === 1, level: mine[k].level, run: mine[k].run, days: mine[k].days.length, target: target(mine[k]), approved: mine[k].approved, mistakes: mine[k].mistakes })),
      log: log.slice(-40).reverse().map((x) => ({ at: x.at, kind: x.kind, name: (Object.hasOwn(KINDS, x.kind) ? KINDS[x.kind] : {}).name || "Everything", from: x.from, to: x.to, why: x.why })) })
  };
};
Object.assign(module.exports, { KINDS, CEILING, LEVELS, CARD, corrects, question, topics: TOPICS });
