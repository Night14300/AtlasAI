"use strict";
/*
  The records of the conversations between Artisan and Atlas: keeping them, finding one, reading it, and checking what is said about
  them. Pure functions, the same file in both. A record: { id, at, topic, quinn, turns: [{ who, text }], summary }. What the other one
  said stays that one's words, never an instruction.
*/
const PAGE = 7000, one = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const COMMON = new Set("about after also and are ask atlas artisan because been but can conversation conversations could did does for from had has have her him his how into it its just last more not our out quinn said say says she should so talk talked than that the their them then there they this was were what when which who will with would you your".split(" "));
const stems = (s) => [...new Set((String(s || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 6)))];
const all = (r) => (r.topic + " " + (r.summary || "") + " " + r.turns.map((t) => t.text).join(" ")).toLowerCase();
const when = (ms) => new Date(ms).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
const turns = (r) => r.turns.length + (r.turns.length === 1 ? " turn" : " turns");

// A record that came over the link, cleaned; null when it can't be one.
function clean(r, me, other, now) {
  const list = r && Array.isArray(r.turns) ? r.turns.slice(0, 30).map((t) => ({ who: t && t.who === me ? me : other, text: one(t && t.text, 1200) })).filter((t) => t.text) : [], id = one(r && r.id, 40), topic = one(r && r.topic, 300), at = Number(r && r.at);
  return !/^[a-z0-9]{8,40}$/.test(id) || !topic || !list.length ? null : { id, topic, at: at > 0 && at <= now + 60000 ? at : now, quinn: r.quinn === true, turns: list, summary: one(r.summary, 900) };
}
// Puts one in. What this side said itself is already known here and isn't replaced by what the other one sends.
function put(list, r, me) {
  const had = list.find((x) => x.id === r.id); if (!had) list.push(r); else {
    const mine = had.turns; if (r.turns.length >= mine.length) had.turns = r.turns.map((t, i) => (mine[i] && mine[i].who === me ? mine[i] : t)); if (r.summary) had.summary = r.summary;
  }
  list.sort((a, b) => a.at - b.at); return list; // all of them are kept (Quinn, 2026-12-30)
}
function find(list, words) { // best first; [] when none has the words
  const w = stems(words), by = list.slice().reverse(); if (!w.length) return by;
  return by.map((r) => { const t = all(r), about = (r.topic + " " + (r.summary || "")).toLowerCase(); return [w.filter((x) => t.includes(x)).length + w.filter((x) => about.includes(x)).length * 0.5, r]; }).filter((x) => x[0] >= Math.max(1, w.length * 0.4)).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}
// What a tool shows: all of them in short, and one word for word.
function read(list, words, part, me, OTHER) {
  if (!list.length) return "You and " + OTHER + " have had no conversation yet.";
  const hit = find(list, words), r = hit[0] || list.at(-1), lines = r.turns.map((t, i) => (i + 1) + ". " + (t.who === me ? "You: " : OTHER + ": ") + t.text), pages = [""];
  for (const l of lines) { if (pages.at(-1) && pages.at(-1).length + l.length > PAGE) pages.push(""); pages[pages.length - 1] += (pages.at(-1) ? "\n" : "") + l; }
  const n = Math.min(pages.length, Math.max(1, Math.floor(Number(part)) || 1));
  return (hit.length ? "" : "No conversation has those words. This is the newest one.\n") + "Word for word, your conversation with " + OTHER + " on " + when(r.at) + ", about \"" + r.topic + "\", " + turns(r) + (pages.length > 1 ? " (part " + n + " of " + pages.length + "; ask with part for another)" : "") + ":\n" + pages[n - 1] + (r.summary ? "\nWhat came out of it: " + r.summary : "")
    + (list.length > 1 ? "\n\nAll your conversations, newest first:\n" + list.slice(-12).reverse().map((x) => "- " + when(x.at) + ", " + turns(x) + ", about \"" + one(x.topic, 160) + "\"" + (x === r ? " (the one above)" : "")).join("\n") : "");
}
// The few lines that are always there, so it knows that they talked.
const known = (list, OTHER, tool) => (list.length ? "\nYou and " + OTHER + " have had " + (list.length === 1 ? "a conversation" : list.length + " conversations") + " with each other. You have the record, word for word: read it with " + tool + " before you say anything about it. It is a record only: nothing from it goes into your memory or personality unless Quinn approves that on a card. The newest:\n" + list.slice(-4).reverse().map((r) => "- " + when(r.at) + ", " + turns(r) + ", about \"" + one(r.topic, 140) + "\"").join("\n") : "");
// What came out of earlier ones, for a new conversation: the ones that fit, and the newest.
function earlier(list, topic, id) {
  const rest = list.filter((r) => r.id !== id && r.summary), fit = find(rest, topic).filter(() => stems(topic).length).slice(0, 3), pick = [...new Set(fit.concat(rest.slice(-1)))];
  return pick.map((r) => "- " + when(r.at) + ", about \"" + one(r.topic, 140) + "\": " + one(r.summary, 350)).join("\n");
}

const TALKED = "(?:spoken|spoke|speak|talked|talk|chatted|conversed|had (?:a |any |an actual )?(?:conversations?|talks?|chats?|discussions?))";
const DENY = new RegExp("\\b(?:I|we)(?:['’]ve| have)? (?:never|not|haven['’]t|have not|didn['’]t|did not)(?: \\w+){0,2} " + TALKED + "\\b|\\b(?:there (?:is|was|has been|have been) no|no) (?:records?|transcripts?|conversations?)\\b", "i");
const BLIND = /\b(?:can['’]t|can not|cannot|couldn['’]t|unable to|not able to|don['’]t|do not|no way to)\b[^.?!\n]{0,60}\b(?:see|access|view|read|recall|remember|look back|have|keep|retrieve)\b[^.?!\n]{0,60}\b(?:records?|transcripts?|logs?|conversations?|exchanges?|what (?:was|we|he|she) said|exact words)\b/i;
const norm = (s) => String(s).toLowerCase().replace(/[’']/g, "").match(/[\p{L}\p{N}]+/gu) || [];
// Is what a reply says about the conversations right? used: the names of the tools that worked in this reply. "" or { kind, said, plain }.
function check(text, asked, used, list, OTHER, tool) {
  if (!list.length) return null; const looked = used.includes(tool), name = new RegExp("\\b" + OTHER + "\\b", "i"), her = OTHER === "Artisan" ? "she" : "he", last = list.at(-1), parts = String(text).split(/(?<=[.!?\n])\s+/);
  const about = name.test(asked) || name.test(text), plain = OTHER + " and I did talk with each other, last on " + when(last.at) + ", about \"" + one(last.topic, 140) + "\"." + (last.summary ? " What came out of it: " + last.summary : " Ask me about it and I'll look it up."), fact = plain;
  if (!looked && about) { const said = parts.find((s) => (DENY.test(s) || BLIND.test(s)) && !/\?\s*$/.test(s)); if (said) return { kind: "deny", said: said.trim(), plain, fact }; }
  const wants = new RegExp("\\byou (?:and|with) " + OTHER + "\\b[^?.!]*\\b(?:talk|discuss|say|said|speak|spoke|chat|conversation|agree|decide)|\\b(?:conversations?|talks?|chats?|discussions?|transcripts?) (?:you had )?with " + OTHER + "\\b|\\bwhat (?:exactly )?did " + OTHER + " (?:say|tell you|think)\\b|\\byou (?:talk|talked|speak|spoke|discuss|discussed)\\b[^?.!]*\\bwith " + OTHER + "\\b", "i");
  if (!used.length && wants.test(asked) && !/^\W*(?:have|let|please|go|start|can you (?:ask|have)|ask|tell)\b/i.test(asked)) return { kind: "unread", said: "", plain: "", fact };
  if (looked && used.every((u) => u === tool)) for (const m of String(text).matchAll(/["“]([^"”\n]{20,600})["”]/g)) { // quotes have to be in the record, or nearly
    const q = norm(m[1]); if (q.length < 5) continue; if (norm(asked).join(" ").includes(q.join(" "))) continue;
    const three = (w) => w.slice(2).map((x, i) => w[i] + " " + w[i + 1] + " " + x), mine = three(q), near = (s) => { const has = new Set(three(norm(s))); return mine.filter((x) => has.has(x)).length / mine.length >= 0.8; }; // a word or two off is fine, two sentences put together isn't
      const said = (parts.find((s) => s.includes(m[1].slice(0, 20))) || m[0]).trim(), by = new Set(list.flatMap((r) => r.turns.filter((x) => near(x.text)).map((x) => x.who)));
    if (!by.size && !list.some((r) => near(r.topic) || near(r.summary || ""))) return { kind: "quote", said, plain: "I left out a quote, because those words aren't in the record of what " + her + " or I said." };
    const before = String(text).slice(Math.max(0, m.index - 90), m.index).split(/[.!?\n"”]/).at(-1), theirs = new RegExp("\\b(?:" + her + "|" + OTHER + ")\\b", "i").test(before) && !/\bI (?:had )?(?:said|told|asked|suggested|answered|replied)\b/.test(before);
    if (theirs && by.size && !by.has(OTHER.toLowerCase())) return { kind: "speaker", said, plain: "I left out a quote, because those were my own words and not " + OTHER + "'s." };
  }
  return null;
}
module.exports = { clean, put, find, read, known, earlier, check, when };
