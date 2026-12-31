"use strict";
// Atlas's side of the Trust Protocol (README 102). The rules are in trustprotocol.js, the same file Artisan has. This file says which
// kind of action a tool belongs to, whether it may run now, and what the person's answers mean. His own record is data/trust.json,
// and what he did lately (so it can be marked as wrong) is data/trust-acts.json. The model reaches none of it.
const path = require("path");
const protocol = require("./trustprotocol");
// Starting levels (the person's decision, 2026-12-30): changes they ask for as before, changes that are his own idea ask first.
const KINDS = { read: 3, event_add: 2, event_change: 2, todo_add: 2, todo_finish: 2, todo_change: 2, mail_tidy: 2, music: 2, home: 2, idea_event: 1, idea_todo: 1, idea_mail: 1, send: 1, delete: 1, call: 1, book: 1, people: 1, other: 1 };
const IDEAS = { event_add: "idea_event", event_change: "idea_event", todo_add: "idea_todo", todo_finish: "idea_todo", todo_change: "idea_todo", mail_tidy: "idea_mail" };
const SERVICE = { todoist: "todo", googlecalendar: "event", gmail: "mail", spotify: "music" };

// a: { slug, toolkit, tier: without counting what was read, reason, self }
function kindOf(a) {
  const words = String(a.slug || "").toUpperCase().split("_"), has = (...w) => w.some((x) => words.includes(x)), s = SERVICE[a.toolkit];
  if (a.tier !== "yellow") return /other people/.test(a.reason || "") ? "people" : has("SEND", "REPLY", "FORWARD") ? "send" : has("DELETE", "REMOVE", "TRASH", "EMPTY", "PURGE") || /trash|spam|destructive/.test(a.reason || "") ? "delete" : "other";
  const kind = s === "todo" ? (has("CLOSE", "COMPLETE") ? "todo_finish" : has("CREATE", "ADD") && has("TASK") ? "todo_add" : "todo_change") : s === "event" ? (has("CREATE", "ADD") ? "event_add" : "event_change") : s === "mail" ? "mail_tidy" : s === "music" ? "music" : "other";
  return a.self ? IDEAS[kind] || "other" : kind;
}
// Did the person write every event in this result? Only when Google clearly says so: made by the owner of this calendar, in a calendar
// that is theirs. Anything unclear counts as other people's text. The helper field of the connector is taken out again.
function ownEvents(data) {
  if (!data || typeof data !== "object") return false;
  const list = Array.isArray(data.items) ? data.items : data.creator ? [data] : null; if (!list) return false; let own = true;
  for (const e of list) {
    const mine = e && (e.ownCalendar === undefined ? data.accessRole === "owner" : e.ownCalendar === true); if (e) delete e.ownCalendar;
    if (!mine || !(e.creator && e.creator.self === true && e.organizer && e.organizer.self === true) || e.eventType === "fromGmail") own = false;
  }
  return own;
}
// To-dos that somebody else put in a shared project.
function othersTasks(data) {
  let found = false; (function walk(v, depth) { if (!v || typeof v !== "object" || depth > 4 || found) return; if (v.added_by_uid && v.user_id && String(v.added_by_uid) !== String(v.user_id)) { found = true; return; } Object.values(v).forEach((x) => walk(x, depth + 1)); })(data, 0); return found;
}
const hasGuests = (e) => !!e && ((e.attendees || []).some((x) => x && !x.self) || !!(e.organizer && e.organizer.self !== true && e.organizer.email));

module.exports = function createTrust(o) {
  // o.dataDir; o.off(): the kill switch; o.load, o.save (JSON in data/); o.createPing, o.addMessage, o.log; o.can(kind)
  const T = protocol({ file: path.join(o.dataDir, "trust.json"), kinds: KINDS, paused: o.off, now: o.now });
  let acts = o.load("trust-acts.json", []); if (!Array.isArray(acts)) acts = [];
  const keep = () => { acts = acts.slice(-200); o.save("trust-acts.json", acts); }, find = (id) => acts.find((a) => a.id === id);
  const may = (kind, c) => T.may(kind, { outside: !!(c && c.outside), from: (c && c.from) || (c && c.self ? "self" : "quinn") });
  // Why this needs a card, in words for it, or "" when he may do it now.
  function why(kind, c) {
    if (may(kind, c)) return "";
    return o.off && o.off() ? "everything asks while the off switch is on" : c && c.outside ? "a change after reading content from other people or the web needs approval" : c && c.from ? "Artisan asked for it, and that never counts as your yes" : c && c.self ? "it is Atlas's own idea" : "you haven't let Atlas do this without asking";
  }
  function did(id, kind, label, more) { acts.push(Object.assign({ id: String(id), kind, label: String(label).slice(0, 300), at: Date.now() }, more)); keep(); return String(id); }
  // After enough approvals in a row: one card that asks for the next level.
  function offer() { const p = T.proposal(); if (p) o.createPing(p.title + "?", ["Approve", "Not now"], { trustUp: { kind: p.kind, to: p.to }, detail: p.text }); }
  function wrong(id, reason) {
    const a = find(String(id)); if (!a || a.wrong) return false; a.wrong = true; keep(); T.mistake(a.kind, (reason || "You said one was wrong") + ": " + a.label, a.id);
    o.addMessage("event", "Counted as a mistake: " + a.label + ". It was not undone. " + (T.level(a.kind) > 1 ? "" : "Atlas asks first for this kind of thing now.")); return true;
  }
  return Object.assign({}, T, {
    kindOf, ownEvents, othersTasks, hasGuests, may, why, did, wrong, offer,
    // A card for a change was answered. p: the ping, with p.trust = its kind; ok: it really happened.
    done(p, ok) { if (!p.trust || !ok) return ""; T.approved(p.trust); const id = did(p.id, p.trust, p.actionLabel || p.text, { approved: true }); offer(); return id; },
    refused(p, choice) { if (p.trust && choice === "Wrong") T.mistake(p.trust, "You said one was wrong: " + String(p.actionLabel || p.text).slice(0, 200), p.id); },
    answeredUp(p, choice) { if (choice !== "Approve") { T.refuse(p.trustUp.kind); return "Atlas keeps asking first for that."; } try { T.raise(p.trustUp.kind, p.trustUp.to); return "Atlas may do that without asking now, and tells you afterwards. You can change it in the Autonomy panel."; } catch (e) { return e.message; } },
    // Rated bad: everything that reply did or prepared.
    bad(ids, waiting) { ids.forEach((id) => { const a = find(id); if (a && !a.wrong) { a.wrong = true; T.mistake(a.kind, "You rated a reply with it as bad: " + a.label, a.id); } }); keep(); waiting.forEach((p) => { if (p.trust) T.mistake(p.trust, "You rated a reply with it as bad: " + String(p.actionLabel || p.text).slice(0, 200), p.id); }); },
    // The person corrects something in words: the newest thing done in these messages, asked about once.
    doubt(text, messages, extra) {
      if (!protocol.corrects(text)) return; const ids = messages.slice().reverse().flatMap((m) => (m.acts || []).slice().reverse()), a = ids.map(find).find((x) => x && !x.wrong && !x.asked); if (!a) return; a.asked = true; keep();
      o.createPing(protocol.question(a.label) + "?", ["Yes, count it", "No"], Object.assign({ trustAsk: a.id, quiet: true }, extra));
    },
    view() { const v = T.view(); return Object.assign(v, { kinds: v.kinds.filter((k) => !o.can || o.can(k.kind)), acts: acts.slice(-15).reverse().map((a) => ({ id: a.id, name: (protocol.KINDS[a.kind] || {}).name || a.kind, label: a.label, at: a.at, wrong: !!a.wrong, approved: !!a.approved })) }); }
  });
};
Object.assign(module.exports, { KINDS, CARD: protocol.CARD, kindOf, ownEvents, othersTasks, hasGuests });
