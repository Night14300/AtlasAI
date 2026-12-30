"use strict";
/*
  "Ask Artisan when Theo's birthday is, then remind me at 9 that morning" (added 2026-12-30). A reply that read outside text may not
  set the reminder itself. So code writes the offer, with the exact day and time, and keeps it with the message; a plain yes then sets
  exactly that. (Before, the model worded the offer and had to work it all out again after the yes; that failed about 1 time in 5.)
    make({ asked, text, found, parse, dayLong, clock })     { message, day, at, line } or null when it isn't clear enough
    rewrite(text, offer)                                    the reply without its own sentences about the reminder, and with the offer
    waits(asked)                                            the day has to be found first ("that morning", no day named, something to look up)
    yes(text)                                               a yes and nothing more ("yes, but at 10" is not one)
  The words and the time come from the person's own message. Only the day may come from what was found (found: what the
  tools returned, never only what the model says about it: it also wrote "tomorrow" there), and the person sees it first.
*/
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE = "(?:" + MONTH + "\\.? \\d{1,2}(?:st|nd|rd|th)?\\b(?:,? \\d{4}\\b)?|\\d{4}-\\d{2}-\\d{2}\\b)", dates = (s) => String(s || "").match(new RegExp("\\b" + DATE, "gi")) || [];
const NAMED = new RegExp("\\b(?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|" + DATE + ")", "gi");
const TIME = /\b(?:at|by|around)\s+(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\b\.?)?|noon|midday)/gi;
const REF = /\b(?:that|the same) (?:day|morning|afternoon|evening|night|date)\b|\bon (?:(?:his|her|their|its|the|that|my)\b|[\w-]+(?: [\w-]+)?['’]s\b)|\bon it\b|\bthe day (?:it|he|she|they)\b/i;
const SHIFT = /\b(?:before|after|earlier|later|ahead|in advance|eve|prior|every|each|weekly|daily|yearly|or)\b/i, OTHER = /\b(?:calendar|events?|to-?dos?|todoist|e-?mail|text|message|notify|notification|note|book|call|play|turn)\b/i;
const YES = /^\W*(?:(?:yes|yeah|yep|yup|sure|ok(?:ay)?|please|absolutely|definitely|perfect|go ahead|sounds good|do (?:it|that|so)|set it|thanks?|thank you|that(?:['’]s| is| would be| works)?(?: (?:fine|good|great|right|perfect))?|atlas)\W*)+$/i;
const yes = (s) => String(s || "").length < 60 && !/\?/.test(s) && !/^\W*(?:thanks?|thank you|atlas|that)\b/i.test(s) && YES.test(String(s || ""));
const tidy = (s) => String(s).replace(/\s+/g, " ").replace(/^[\s,:;-]+|[\s,;:.!?-]+$/g, "").trim();

// The person's own words for what it is about: "to call Theo", without the time and the day around it.
function about(asked) {
  const m = /\bremind me\b([^.?!\n]*)/i.exec(asked); if (!m) return "";
  const t = /\b(?:to|about|that)\s+(?!(?:day|morning|afternoon|evening|night|date)\b)(.+)$/i.exec(m[1]); if (!t) return "";
  let s = t[1].split(/,|\s+(?:and|then) (?:ask|check|look|find|tell|also|then|let)\b/i)[0].replace(TIME, " ").replace(REF_TAIL, " "); s = tidy(s.replace(/\b(?:in|on|of)?\s*(?:that|the same) (?:day|morning|afternoon|evening|night|date)\b/gi, " "));
  return s.length > 2 && s.length <= 200 ? s[0].toUpperCase() + s.slice(1) : "";
}
const REF_TAIL = /\s+on (?:(?:his|her|their|its|the|that|my)|[\w-]+(?: [\w-]+)?['’]s)(?: \w+){0,2}\s*$/i;

function make(o) {
  const asked = String(o.asked || ""), rem = asked.match(/\bremind(?:er)?s?\b/gi) || []; if (rem.length !== 1 || !/\bremind me\b/i.test(asked) || /\b(?:don['’]t|do not|never|stop|no need to) remind\b/i.test(asked)) return null;
  const message = about(asked); if (!message || SHIFT.test(asked)) return null; // "the day before" and the like stay with the model
  const at0 = asked.toLowerCase().indexOf(message.toLowerCase()), rest = at0 < 0 ? asked : asked.slice(0, at0) + asked.slice(at0 + message.length);
  if (OTHER.test(rest.replace(/\bremind me\b/i, ""))) return null; // something else was asked for as well
  const times = [...asked.matchAll(TIME)].map((m) => m[1]); if (times.length !== 1) return null;
  let at = /noon|midday/i.test(times[0]) ? "12:00 PM" : times[0].replace(/\./g, "").trim();
  if (!/[ap]m$/i.test(at)) { const h = Number(at.split(":")[0]), part = /\bmorning\b/i.test(asked) ? "AM" : /\b(?:afternoon|evening|night|tonight)\b/i.test(asked) ? "PM" : ""; if (h > 23) return null; if (h > 0 && h < 13) { if (part) at += " " + part; else if (h >= 7 && h < 12) at += " AM"; else at += " PM"; } }
  const own = Array.from(new Set((asked.match(NAMED) || []).map((x) => x.toLowerCase()))); let day;
  if (own.length > 1) return null;
  if (own.length) day = own[0];
  else {
    if (!REF.test(asked)) return null;
    const days = (s) => { const m = new Map(); for (const d of dates(s)) { try { m.set(o.dayLong(o.parse(d, at)), d); } catch (e) { /* over, or no real day */ } } return m; }, real = days(o.found), named = [...days(o.text)].filter(([k]) => real.has(k));
    day = real.size === 1 ? [...real.values()][0] : named.length === 1 ? named[0][1] : ""; if (!day) return null; // several were found: the one the reply names, and otherwise it isn't clear
  }
  let due; try { due = o.parse(day, at); } catch (e) { return null; }
  const d = new Date(due), iso = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  return { message, day: iso, at: o.clock(due), line: "Shall I set a reminder for " + o.dayLong(due) + " at " + o.clock(due) + ": " + message + "?" };
}

const LOOK = /\b(?:ask|find|check|look|see|search|when(?:['’]s| is| does| do| has| are)?|what (?:day|date))\b/i;
const waits = (asked) => /\bremind me\b/i.test(asked) && REF.test(asked) && !String(asked).match(NAMED) && LOOK.test(String(asked).toLowerCase().replace(about(asked).toLowerCase(), " "));

const ABOUT = /\bremind|\b(?:schedule|set) (?:it|that|this|one)\b|\btechnical (?:error|limitation|constraint|issue|problem)/i, STUCK = /\b(?:could(?:n['’]t| not)|can(?:['’]t|not)|wasn['’]t able|unable|haven['’]t|didn['’]t)\b[^.?!\n]*\b(?:set|do (?:it|that)|message|breath|reply)\b/i;
const ASKS = /^(?:shall|should) (?:i|we)\b|^(?:would you like|do you want|want) (?:me|to)\b|^(?:just say|let me know|say the word|please (?:tell|ask)|tell me|if you (?:ask|tell|say))\b|^i(?:['’]ll| will| can) (?:do|try|set)\b/i, DONE = /^(?:done|all set|i(?:['’]ve| have) (?:set|done))\b/i;
const mine = (t) => ABOUT.test(t) || STUCK.test(t) || ASKS.test(t) || DONE.test(t);
function rewrite(text, offer) {
  const lines = String(text || "").replace(/\[state:[a-z_]+\]/gi, "").split("\n").map((l) => {
    if (!mine(l) && !l.split(/(?<=[.!?])\s+/).some(mine)) return l;
    return l.split(/(?<=[.!?])\s+/).map((t) => { if (!mine(t.trim())) return t; const first = t.split(/,?\s+(?:and|but|so|then)\s+(?=I\b)/)[0]; return first !== t && !mine(first.trim()) ? first.replace(/[,;\s]+$/, "") + "." : ""; }).filter(Boolean).join(" "); // what was found stays, also when it is in the same sentence
  });
  const kept = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(); return (kept ? kept + "\n\n" : "") + offer.line;
}
module.exports = { make, rewrite, waits, yes };
