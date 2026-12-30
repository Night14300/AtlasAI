"use strict";
/*
  The checks around tool calls (added 2026-12-29). Pure functions, so they can be tested without a model.
    check(name, args, defs)   what is wrong with a call, in words the model can act on ("" when it is fine)
    okCalls(extra)            the calls in a reply whose results were real successes
    unbacked(text, asked, ok) a reply that says something was done or looked up with no successful call behind it
    fit(messages, o)          keeps a request inside the model's context: whole old exchanges go first, never the system prompt,
                              the person's latest message or a call without its result
*/
const BAD = /^(?:That failed|That didn't work|The lookup failed|I couldn't|Not run|Not done|There is no tool|run_tool failed|run_tool needs|[A-Z][A-Z0-9_]+ failed:|Nothing was changed)/;

function check(name, args, defs) {
  const def = defs && defs[name];
  if (!def) return "There is no tool called " + String(name).slice(0, 60) + " in this reply, so nothing happened. You can use: " + Object.keys(defs || {}).join(", ") + ". If none of them can do it, tell the person plainly that you can't.";
  if (args === null) return "That failed: the inputs of " + name + " were not valid JSON, so nothing happened. Call it again with proper inputs.";
  const p = def.properties || {};
  for (const k of Object.keys(args)) { // small slips are put right instead of refused
    const t = (p[k] || {}).type, v = args[k];
    if ((t === "integer" || t === "number") && typeof v === "string" && v.trim() !== "" && isFinite(Number(v))) args[k] = Number(v);
    else if (t === "array" && typeof v === "string" && v) { let a = null; try { a = JSON.parse(v); } catch (e) { /* plain text */ } args[k] = Array.isArray(a) ? a : [v]; }
    else if (t === "object" && typeof v === "string") { try { args[k] = JSON.parse(v); } catch (e) { return "That failed: \"" + k + "\" of " + name + " must be an object, so nothing happened. Call it again."; } }
  }
  const missing = (def.required || []).filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
  return missing.length ? "That failed: " + name + " needs " + missing.map((k) => "\"" + k + "\"").join(" and ") + ", so nothing happened. Call it again with that, or ask the person if you don't know it." : "";
}

function okCalls(extra) {
  const open = [], ok = [];
  for (const m of extra || []) {
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) m.tool_calls.forEach((c) => open.push({ name: c.function.name, args: c.function.arguments || {} }));
    else if (m.role === "tool") { const i = open.findIndex((c) => c.name === m.tool_name); if (i >= 0) { const c = open.splice(i, 1)[0]; if (!BAD.test(String(m.content || ""))) ok.push(c); } }
  }
  return ok;
}

const LOOK = /_(?:find|read|list|search|now|time|status|pull|connections)$|^(?:web_search|read_page|find_restaurant|find_tools|weather_check|transcript_search|leave_by)$/;
const slug = (c) => (c.name === "run_tool" ? String((c.args || {}).slug || "") : c.name);
const isLook = (c) => (c.name === "run_tool" ? /_(?:GET|LIST|FIND|SEARCH|FETCH|FILTER|READ|QUERY)(?:_|$)/.test(slug(c)) : LOOK.test(c.name));
const SOURCES = [
  ["your notes", /\bnotes?\b/i, /^note_|^sandbox_pull/],
  ["the web", /\b(?:online|the web|the internet|google|websites?)\b/i, /^(?:web_search|read_page|find_restaurant|cad_|code_)/],
  ["the weather", /\b(?:weather|forecast)\b/i, /^(?:weather_check|web_search|read_page)/]
];
const LOOKED = /\bI(?:['’]ve| have)?(?: just| now| also| already)? (?:checked|searched|looked|went through|gone through|scanned|reviewed|googled|read through)\b/i;
const NOTFOUND = /\bI (?:couldn['’]t|could not|didn['’]t|did not) find\b|\bI found (?:no|nothing)\b/i;
const ORDER = /\b(?:turn|switch|dim|play|pause|skip|call|phone|text|order|buy|pay|book|reserve|cancel|lock|unlock|start|stop|notify|ping|send|save|write|add|put|note)\b/i;
const FAR = /\bI(?:['’]ve| have)?(?: just| now)? (?:called|phoned|texted|ordered|bought|paid|booked|reserved|turned|switched|dimmed|paused|skipped|locked|unlocked|cancell?ed)\b|\b(?:lights?|lamps?|music|song|heating|heater|thermostat|tv|fan|door|membership|subscription|table|taxi|order)\b[^.?!\n]{0,30}\b(?:is|are|has been|have been|['’]s) (?:now )?(?:on|off|playing|paused|locked|unlocked|booked|reserved|placed|paid|cancell?ed)\b/i;
const SET = /\breminders? (?:is|are|has been|have been)(?: now| all)? (?:set|created|scheduled|in place|ready)\b|\b(?:set|created) (?:a |the |your |that |both |two )?reminders?\b|\bI(?:['’]ll| will) remind you\b/i;
const NOTE = /\b(?:saved|added|wrote|written|put|updated|created)\b[^.?!\n]{0,60}\b(?:(?:to|in|into) (?:your |the |my )?notes?|(?:a|the|your|that) note)\b/i;
const PING = /\b(?:sent|pushed)\b[^.?!\n]{0,30}\b(?:notification|ping)\b|\bpinged (?:you|your phone)\b/i;
const NOT = /\b(?:can['’]t|cannot|couldn['’]t|didn['’]t|haven['’]t|wasn['’]t|isn['’]t|not|once|if|unable)\b/i;
const own = (t) => String(t || "").replace(/\[state:[a-z]+\]/gi, "").replace(/```[\s\S]*?```/g, "").replace(/["“][^"”]{20,}["”]/g, "").trim();

// Returns { kind, said (the sentence), what, tool, plain } or null. ok: okCalls(); waiting: something really waits for approval.
function unbacked(text, asked, ok, waiting) {
  if (waiting) return null;
  const has = (re) => ok.some((c) => re.test(c.name)), acted = ok.some((c) => !isLook(c)), order = !/\?\s*$/.test(String(asked || "").trim()) || /\b(?:can|could|would|will) you\b/i.test(asked);
  for (const s of own(text).split(/(?<=[.!?\n])\s+/)) {
    if (/\?\s*$/.test(s)) continue; const said = s.trim();
    if ((LOOKED.test(s) || NOTFOUND.test(s)) && !/\b(?:earlier|before|yesterday|this morning|last time)\b/i.test(s)) for (const [what, words, tool] of SOURCES) if (words.test(s) && !has(tool)) return { kind: "lookup", what, plain: "I didn't actually look at " + what + " just now, so I can't say what's there. Please ask me again." };
    if (NOT.test(s) || !order) continue;
    if ((/\bremind/i.test(asked) || /^\W*(?:yes|yeah|sure|please|do (?:it|that)|go ahead)\b.{0,30}$/i.test(asked) && /\bI(?:['’]ve| have)? (?:just |now )?(?:set|created)\b/i.test(s)) && SET.test(s) && !has(/^remind_me$/) && !acted) return { kind: "reminder", said, what: "set that reminder", tool: "remind_me", plain: "I didn't actually set that reminder, so nothing is scheduled. Please ask me again." };
    if (/\bnotes?\b/i.test(asked) && NOTE.test(s) && !has(/^note_(?:save|delete)$/) && !acted) return { kind: "note", said, what: "save that note", tool: "note_save", plain: "I didn't actually save that note. Please ask me again." };
    if (/\b(?:notif|ping|phone)/i.test(asked) && PING.test(s) && !has(/^notify_user$/)) return { kind: "notify", said, what: "send that notification", tool: "notify_user", plain: "I didn't actually send a notification. Please ask me again." };
    if (ORDER.test(asked) && FAR.test(s) && !acted) return { kind: "action", said, what: "do that", plain: "I didn't actually do that, so nothing has changed." };
  }
  return null;
}

// "You have one unread email from Sam. Would you like me to read it?": the question is answered from a real look, and the offer
// at the end hands nothing back. (The ask gate used to throw such answers away, seen 2026-12-29.) Not when a change was asked for.
const OFFER = /^(?:(?:would|do) you (?:like|want) (?:me )?to|(?:do you )?want me to|should i|shall i|let me know if)\b/i, STUCK = /\b(?:can['’]t|cannot|couldn['’]t|unable|failed|failing|error|not sure|which one)\b/i;
function answered(text, ok, asked) {
  const q = String(asked || "").trim();
  if (!/\?$/.test(q) || (/\b(?:can|could|would|will) you\b/i.test(q) && !/\byou (?:please )?(?:check|tell|show|see|look|find|read|list)\b/i.test(q))) return false;
  const s = own(text).replace(/["“][^"”\n]*["”]/g, "that").split(/(?<=[.!?\n])\s+/).filter(Boolean), last = s.pop() || "", rest = s.join(" ");
  return OFFER.test(last) && rest.length >= 25 && !/\?/.test(rest) && !STUCK.test(rest) && ok.some(isLook);
}

// o: { ctx, reserve, toolChars, perToken (characters a token, measured), log(text) }
const size = (m) => String(m.content || "").length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0) + (m.images || []).length * 1500 + 16;
function fit(messages, o) {
  const room = Math.max(4000, (o.ctx - (o.reserve || 2500)) * (o.perToken || 3)) - (o.toolChars || 0), out = messages.slice(); let total = out.reduce((n, m) => n + size(m), 0), dropped = 0, cut = 0;
  if (total <= room) return { messages: out, dropped, cut };
  const keep = o.history === undefined ? out.length : o.history; // messages before this index are old chat
  let last = -1; for (let i = Math.min(keep, out.length) - 1; i > 0; i--) if (out[i].role === "user") { last = i; break; }
  while (total > room && last > 1) { // from one of the person's messages to the next: a call always goes together with its result
    let n = 1; while (1 + n < last && out[1 + n].role !== "user") n++;
    out.splice(1, n).forEach((m) => { total -= size(m); dropped++; }); last -= n;
  }
  for (let i = 1; i < out.length - 1 && total > room; i++) if (out[i].role === "tool" && size(out[i]) > 700) { const s = String(out[i].content), short = s.slice(0, 400) + "\n(The rest was left out to make room. Look again if you need it.)"; total -= s.length - short.length; out[i] = Object.assign({}, out[i], { content: short }); cut++; }
  return { messages: out, dropped, cut };
}
module.exports = { check, okCalls, unbacked, answered, fit, isLook, BAD };
