"use strict";
/*
  The ask gate: Atlas may not hand a problem back to the person until it has tried to solve it itself.

  - A reply (or an ask_user call) that asks the person something or hands the problem back, on a task, goes through a gate
    form first: three ways Atlas could resolve it with its own tools, the cheapest one, and whether it truly must escalate.
    Escalating is allowed only when the issue is irreversible, costs money, involves another person, or is a personal
    preference only the person knows. Otherwise Atlas is sent back to try the cheapest way.
  - Tool errors: the exact error goes back to Atlas (the gateway's normalized text). The same failing call twice is refused
    with "try something different"; after `attempts` (default 4) different failed approaches Atlas must stop and escalate.
  - An escalation is always: what I tried, what failed, my recommendation, and one yes/no question, which is also sent to
    the phone as a one-tap card.
  Every decision is logged (activity log, kind "gate") and counted (data/gate-stats.json) for the control center.
*/
const fs = require("fs");

const one = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 300);
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

// The reply asks the person to do or decide something, or gives the problem back.
const HANDBACK = /\b(?:would you like(?: me)? to|do you want(?: me)? to|want me to|should i|shall i|let me know|can you (?:tell|confirm|provide|check|send|give|share|clarify|specify|let)|could you (?:tell|confirm|provide|check|send|give|share|clarify|specify|let)|please (?:confirm|provide|tell|let me know|check|clarify|specify|share)|which (?:one|of these|would you|do you)|what would you like|how would you like|you(?:'ll|’ll| will) (?:need|have) to|you (?:may|might) (?:need|want) to|you (?:can|could) (?:try|check|do it|go to|open|log in)|i(?:'m|’m| am) not (?:sure|able) (?:which|what|how|whether|if)|i (?:can(?:'|’)t|cannot|couldn(?:'|’)t|was unable to|am unable to)\b[^.?!]{0,80}\b(?:you|yourself|manually))\b/i;
// The person's message asked Atlas to do something (as opposed to chatting).
const TASK = /^\s*(?:hey\s+atlas[,\s]+|atlas[,\s]+)?(?:please\s+)?(?:add|find|check|look|search|schedule|book|send|set|remind|move|delete|remove|create|update|make|get|show|list|plan|sort|archive|cancel|draft|write|research|compare|fix|clean|organi[sz]e|summari[sz]e|read|open|reschedule|clear|mark|complete|put|go through|figure out|work out|give me|help me|tell me|walk me through|suggest|recommend|explain|outline|prepare|come up with|brainstorm|draft|plan)\b|\b(?:can|could|would|will) you\b|\bi need you to\b|\bplease\b/i;
const CASUAL = /^\s*(?:hi|hey|hello|yo|good (?:morning|afternoon|evening|night)|thanks?|thank you|ok(?:ay)?|cool|nice|lol|haha|how are you|what'?s up|sup)\b[^?]{0,40}[?!.]?\s*$/i;
const YESNO = /^\s*(?:should|shall|do|does|did|can|could|is|are|was|were|would|will|may|have|has)\b[^?]*\?\s*$/i;
const LOOKUP = /\b(?:search|look(?:ing)? (?:up|at|through|for|in)|check|find|read|list|fetch|query|browse|scan|review)\b/i;
// The form's own recommendation is just "ask the person": that's a question for missing details, not a yes/no escalation.
const ASKS_PERSON = /\b(?:ask|check with|confirm with)\s+(?:you|them|the (?:person|user)|\w+\s+(?:exactly|directly|what|which))\b|\b(?:need|needs) to know what\b|\bwhat (?:you|they|the (?:person|user)) (?:want|would like|mean)\b/i;
const REASONS = { irreversible: "it can't be undone", costs_money: "it costs money", other_person: "it involves another person", preference: "only you know your preference", attempts_used: "I used all my attempts" };

const GATE_SCHEMA = {
  type: "object",
  properties: {
    already_done: { type: "boolean" }, ways: { type: "array", items: { type: "string" } }, cheapest: { type: "string" },
    needs_info: { type: "boolean" }, escalate: { type: "boolean" }, reason: { type: "string", enum: ["irreversible", "costs_money", "other_person", "preference", "none"] },
    tried: { type: "string" }, failed: { type: "string" }, recommendation: { type: "string" }, question: { type: "string" }
  },
  required: ["already_done", "ways", "cheapest", "needs_info", "escalate", "reason", "tried", "failed", "recommendation", "question"]
};
const GATE_PROMPT = "Before asking the user: list three ways you could resolve this with your own tools. Try the cheapest one. Escalate only if the issue is irreversible, costs money, involves another person, or is a personal preference only the user knows.";

module.exports = function createAskGate(o) {
  // o.settings() -> askGate section; o.statsFile; o.log(kind, text)
  const S = () => o.settings();
  let st = { day: "", checked: 0, sentBack: 0, resolved: 0, escalated: 0, reasons: {}, repeatsBlocked: 0, attemptsUsed: 0, total: { checked: 0, sentBack: 0, resolved: 0, escalated: 0 } };
  try { st = Object.assign(st, JSON.parse(fs.readFileSync(o.statsFile, "utf8"))); } catch (e) { /* first run */ }
  function save() { try { fs.writeFileSync(o.statsFile + ".tmp", JSON.stringify(st)); fs.renameSync(o.statsFile + ".tmp", o.statsFile); } catch (e) { /* best effort */ } }
  function roll() { if (st.day !== today()) st = Object.assign(st, { day: today(), asked: 0, checked: 0, sentBack: 0, resolved: 0, escalated: 0, allowed: 0, letThrough: 0, reasons: {}, repeatsBlocked: 0, attemptsUsed: 0 }); }
  function bump(k, reason) {
    roll();
    st[k] = (st[k] || 0) + 1; if (st.total[k] !== undefined) st.total[k]++;
    if (reason) st.reasons[reason] = (st.reasons[reason] || 0) + 1;
    save();
  }
  const log = (t) => { try { o.log("gate", t); } catch (e) { /* ignore */ } };

  // Does this reply hand the problem back, in a conversation where that matters?
  function handsBack(text) {
    const t = String(text || "").trim(), last = t.split(/(?<=[.!?])\s+/).pop() || "";
    if (/\b(?:anything|something) else\b|\belse i can\b/i.test(last)) return false; // "Anything else?" is a pleasantry
    return HANDBACK.test(t) || /\?\s*$/.test(t);
  }
  function applies(text, userText, usedTools) {
    if (!S().on) return false;
    // The person asked to be asked something (a question card, a quiz, a check-in): that's the task itself.
    if (/\b(?:ask me|quiz me|check (?:in )?with me|question for me|poll me|let me (?:choose|pick|decide))\b/i.test(String(userText || ""))) return false;
    if (!handsBack(text)) return false;
    if (CASUAL.test(String(userText || ""))) return false;
    return !!usedTools || TASK.test(String(userText || ""));
  }

  function formMessages(context, reply, extraNote) {
    return context.concat([
      { role: "assistant", content: String(reply).slice(0, 3000) },
      { role: "user", content: "ASK GATE (hidden from the person). Your reply above asks the person something or hands the problem back. " + GATE_PROMPT + (extraNote ? " " + extraNote : "") +
        "\nIf the action needs the person's approval anyway (deleting, cancelling, sending, or a change that involves someone else), do not ask first: the cheapest way is to call the tool now, because it sends them an approval card with Approve and Decline. cheapest = call the tool, escalate = false." +
        "\nIf your question offers to do something the person already asked for, or that is plainly part of it (\"Would you like me to write the plan?\"), the cheapest way is simply to do it now: cheapest = do it, escalate = false." +
        "\nLooking something up with your own read-only tools (notes, email, calendar, to-dos, the web) never needs permission: if a lookup could answer it, escalate is false and you do the lookup. other_person means the action itself would contact or affect someone else (sending, inviting, sharing, calling), not that the topic mentions someone. preference means a matter of taste or choice only the person can make, not a fact you could look up." +
        "\nFill in the JSON form: already_done (true only if everything the person asked for is already done and your question is just an optional offer of something extra), ways (three concrete ways with your tools), cheapest (the one to try first), needs_info (true only if you can't go on because the person hasn't told you something only they can supply and no tool could find, such as what to save, what to write or which one they mean; then your plain question goes to them as it is), escalate (true only for one of the four reasons), reason (irreversible, costs_money, other_person, preference, or none), tried (what you already tried, or empty), failed (what failed and the exact error, or empty), recommendation (what you think should happen), question (one yes/no question for the person, used only if you escalate)." }
    ]);
  }
  function parse(raw) {
    const t = String(raw || ""), a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0 || b <= a) return null;
    try { const j = JSON.parse(t.slice(a, b + 1)); return j && typeof j === "object" ? j : null; } catch (e) { return null; }
  }
  // ask(messages, schema) -> text. Returns { escalate, reason, form } or { escalate:false } when Atlas should try itself.
  // info: { tried: tools were already used in this reply, n: which check this is for the reply }
  async function check(ask, context, reply, forced, info) {
    info = info || {};
    bump("checked");
    let f = null;
    try { f = parse(await ask(formMessages(context, reply, forced ? "You have used all your attempts, so you must escalate now: fill in tried, failed, recommendation and question." : ""), GATE_SCHEMA)); } catch (e) { f = null; }
    // No usable form: with no evidence either way, the reply goes through unchanged (never sent back on a broken form).
    if (!f && !forced) { log("The gate form wasn't usable, so the reply went through unchanged."); return { escalate: false, reason: "none", form: {}, done: true, unusable: true }; }
    if (!f) f = { ways: [], cheapest: "", escalate: true, reason: "attempts_used", tried: "", failed: "", recommendation: "", question: "" };
    const reason = forced ? "attempts_used" : (REASONS[f.reason] ? f.reason : "none");
    let escalate = forced || (f.escalate === true && reason !== "none");
    // Harness rule: nothing tried yet and Atlas's own cheapest way is a lookup -> do the lookup first, whatever the form says.
    // (Small models escalate "to be safe" when one search would settle it.)
    const lookupFirst = !forced && escalate && !info.tried && (info.n || 1) <= 1 && LOOKUP.test(one(f.cheapest, 300)) && !one(f.tried);
    if (lookupFirst) escalate = false;
    // Missing details only the person has (what to save, what to write): the plain question goes through. A yes/no card
    // can't carry the answer, and "Yes" to "should I ask you?" only starts the same question again.
    const lookable = !info.tried && LOOKUP.test(one(f.cheapest, 300));
    const askInfo = !forced && !lookupFirst && f.already_done !== true && (f.needs_info === true || (escalate && ASKS_PERSON.test(one(f.recommendation, 300) + " " + one(f.question, 200)))) && !(f.needs_info === true && lookable && !escalate);
    if (askInfo) return { escalate: false, reason: "none", form: f, done: true, ask: true };
    return { escalate, reason, form: f, done: !forced && !escalate && f.already_done === true, lookupFirst };
  }
  // The hidden note that sends Atlas back to try the cheapest way.
  function sendBackNote(g) {
    const ways = (Array.isArray(g.form.ways) ? g.form.ways : []).map((w) => one(w, 200)).filter(Boolean).slice(0, 3);
    return "ASK GATE: don't ask the person yet. " + GATE_PROMPT + (ways.length ? " You listed: " + ways.map((w, i) => (i + 1) + ". " + w).join(" ") : "") +
      " Try the cheapest now" + (one(g.form.cheapest) ? ": " + one(g.form.cheapest, 200) : "") + ". If you were offering to do something the person asked for, just do it in this reply." +
      " Use tools only when they help; if one fails, read the exact error and try another way. Answer only when it is solved, or when one of the four reasons really applies. Do not mention this note; the person cannot see it.";
  }
  // The escalation message and its yes/no card.
  function escalation(g, fallbackText) {
    const f = g.form, rec = one(f.recommendation, 300);
    let q = one(f.question, 200);
    if (!YESNO.test(q)) q = rec ? "Should I go ahead with that?" : (YESNO.test(one(fallbackText).split(/(?<=[.!])\s+/).pop()) ? one(fallbackText).split(/(?<=[.!])\s+/).pop() : "Should I go ahead?");
    if (!/\?$/.test(q)) q += "?";
    const tried = one(f.tried, 400) || (g.reason === "preference" ? "Nothing to try: this is your call." : "Nothing yet.");
    const failed = one(f.failed, 400) || "Nothing failed.";
    const text = "I need your call on one thing (" + REASONS[g.reason] + ").\n\nWhat I tried: " + tried + "\nWhat failed: " + failed + "\nMy recommendation: " + (rec || "I don't have a strong one.") + "\n\n" + q;
    return { text, question: q, card: (rec ? "Atlas recommends: " + one(rec, 160) + " — " : "") + q };
  }
  return {
    applies, handsBack, check, sendBackNote, escalation, GATE_SCHEMA, GATE_PROMPT, REASONS,
    noteSentBack: (why) => { bump("sentBack"); log("Sent back to try alone: " + one(why, 200)); },
    noteResolved: (why) => { bump("resolved"); log("Resolved without asking: " + one(why, 200)); },
    noteEscalated: (reason, q) => { bump("escalated", reason); log("Escalated (" + (REASONS[reason] || reason) + "): " + one(q, 200)); },
    noteRepeat: (what) => { bump("repeatsBlocked"); log("Refused a repeat of a failed attempt: " + one(what, 160)); },
    noteAttemptsUsed: (n) => { bump("attemptsUsed"); log("Used all " + n + " attempts; must escalate."); },
    noteLetThrough: (why) => { bump("letThrough"); log("Still asked after being sent back, with no valid reason to escalate; the reply was let through: " + one(why, 160)); },
    noteAsked: (why) => { bump("asked"); log("Let a question for missing details through: " + one(why, 160)); },
    noteAllowed: (why) => { bump("allowed"); log("Allowed: the task was already done; only an optional offer: " + one(why, 160)); },
    stats: () => { roll(); return JSON.parse(JSON.stringify(st)); }
  };
};
