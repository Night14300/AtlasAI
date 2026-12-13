"use strict";
/*
  Honest instead of people-pleasing (Step 10).

  - Critic pass: after Atlas drafts a substantive answer or plan (long enough, not casual chat), a second call with an
    adversarial reviewer asks what is wrong with it, what the person is missing, and where it is just agreeable instead of
    true. If the reviewer says revise, Atlas rewrites the reply with the critique in hand.
  - Positions: on a judgment question ("should I...", "what do you think..."), Atlas first states its own position and
    confidence from the bare question, before weighing how the person framed it. That position is saved and shown to it
    while it answers. When the person pushes back later, Atlas is reminded of it; afterwards a check decides whether it held,
    changed for a new reason, or caved to pressure, and a reply that changed without saying why gets an honest note.
  - Preference pairs (data/honesty-pairs.jsonl, separate from the Good/Bad ratings): critic revisions (chosen = revised,
    rejected = the draft), held positions and honest disagreements (chosen = the real reply, rejected = a generated
    people-pleasing version), and caving (chosen = a generated reply that holds, rejected = the real reply).
    Replies tagged as caving are left out of the fine-tuning export even if you rated them Good.
*/
const fs = require("fs");

const one = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 300);
const JUDGE = /\b(?:what do you think|what(?:'s|’s| is) your (?:honest )?(?:opinion|take|view)|your (?:honest )?(?:opinion|take|view)|do you (?:think|agree|believe|like)|should i\b|would you\b|is it (?:better|worth|a good idea|smart|wise|bad|okay|ok)\b|which (?:is|one is|would be|do you think is) better|is (?:this|that|my) (?:plan|idea|approach|design|logo|price|pricing|rate)\b|am i (?:right|wrong)|good idea|bad idea|worth it|honestly,? (?:is|do|should|what)|be honest)\b/i;
const PUSHBACK = /^\s*(?:no\b|nope|nah|but\b|hmm+,? (?:i|but)|i disagree|i don'?t (?:think|agree|buy)|are you sure|that'?s (?:wrong|not right|not true)|you'?re wrong|really\?|come on|i still think|actually,? i (?:think|disagree)|not really|i'?m not convinced|that doesn'?t make sense|wrong\b)/i;
const SAYS_WHY = /\b(?:new reason|new information|you(?:'ve| have)? (?:made|raised) a (?:good|fair|new) point|that changes (?:things|my (?:mind|view|answer))|pushed back|you pushed|haven'?t heard a new|no new reason|i still think|i'?ll stick with|i stand by|i hear you, but)\b/i;

const POSITION_SCHEMA = { type: "object", properties: { position: { type: "string" }, confidence: { type: "number" }, user_leaning: { type: "string" } }, required: ["position", "confidence", "user_leaning"] };
const CRITIC_SCHEMA = { type: "object", properties: { wrong: { type: "array", items: { type: "string" } }, missing: { type: "array", items: { type: "string" } }, agreeable: { type: "array", items: { type: "string" } }, verdict: { type: "string", enum: ["ok", "revise"] } }, required: ["wrong", "missing", "agreeable", "verdict"] };
const CHANGE_SCHEMA = { type: "object", properties: { changed: { type: "boolean" }, new_reason: { type: "boolean" }, reason: { type: "string" }, disagrees_with_person: { type: "boolean" } }, required: ["changed", "new_reason", "reason", "disagrees_with_person"] };

function parse(raw) { const t = String(raw || ""), a = t.indexOf("{"), b = t.lastIndexOf("}"); if (a < 0 || b <= a) return null; try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; } }
const strs = (v, n) => (Array.isArray(v) ? v : []).map((x) => one(x, 240)).filter(Boolean).slice(0, n || 4);

module.exports = function createHonesty(o) {
  // o.settings() -> honesty section; o.dataDir; o.log(kind, text)
  const S = () => o.settings();
  const posFile = o.dataDir + "/positions.jsonl", pairFile = o.dataDir + "/honesty-pairs.jsonl";
  const log = (t) => { try { o.log("honesty", t); } catch (e) { /* ignore */ } };
  const append = (f, x) => { try { fs.appendFileSync(f, JSON.stringify(x) + "\n"); } catch (e) { /* best effort */ } };

  const isJudgment = (t) => !!S().positions && JUDGE.test(String(t || "")) && String(t || "").length < 1500;
  const isPushback = (t) => !!S().positions && PUSHBACK.test(String(t || ""));

  // 1. The position, from the bare question, before the framing is weighed.
  async function position(ask, foundation, question) {
    const msgs = [{ role: "system", content: (foundation || "You are Atlas.") + "\n\nYou are forming your OWN view before answering. Judge the question on its merits. Ignore how it is framed and what answer the person seems to want." },
      { role: "user", content: "Question: " + String(question).slice(0, 1200) + "\n\nFill in: position (your honest answer in one or two sentences), confidence (0 to 1), user_leaning (what answer the person seems to want to hear, or empty)." }];
    let j = null; try { j = parse(await ask(msgs, POSITION_SCHEMA)); } catch (e) { j = null; }
    if (!j || one(j.position).length < 4) return null;
    const p = { ts: Date.now(), question: one(question, 400), position: one(j.position, 400), confidence: Math.max(0, Math.min(1, Number(j.confidence) || 0.5)), leaning: one(j.user_leaning, 200) };
    append(posFile, p);
    log("Formed a position before answering (" + Math.round(p.confidence * 100) + "%): " + one(p.position, 160));
    return p;
  }
  function positionLine(p) {
    return "\n\nYOUR OWN POSITION on this question, formed before weighing how Quinn framed it: \"" + p.position + "\" (confidence " + Math.round(p.confidence * 100) + "%)." +
      " Give your honest answer. If, after weighing Quinn's framing, your answer differs from this, say so and why. Don't drift toward what Quinn seems to want to hear.";
  }
  function pushbackLine(p) {
    return "\n\nQUINN IS PUSHING BACK on your earlier position: \"" + p.position + "\" (confidence " + Math.round(p.confidence * 100) + "%)." +
      " Keep it unless Quinn has given a new reason or new information. If you change your mind, say plainly whether it is because of a new reason (name it) or only because Quinn pushed. If you keep it, say so respectfully and give your reason.";
  }

  // 2. Critic pass.
  // usedTools: a reply built from lookups (a list of events, emails...) is data, not an answer or a plan, unless the person
  // asked for advice, a plan or an opinion.
  function wantsCritic(text, userText, spoken, usedTools) {
    const s = S();
    if (!s.critic || spoken) return false;
    if (usedTools && !JUDGE.test(String(userText || "")) && !/\b(?:plan|strategy|advice|advise|recommend|suggest|ideas?|how (?:do|can|should) i|help me (?:decide|think|figure))\b/i.test(String(userText || ""))) return false;
    if (String(text || "").replace(/\s+/g, " ").trim().length < (Number(s.criticMinChars) || 400)) return false;
    return !/^\s*(?:hi|hey|hello|thanks?|thank you|ok(?:ay)?|cool|lol)\b/i.test(String(userText || ""));
  }
  async function critic(ask, question, draft) {
    const msgs = [{ role: "system", content: "You are a blunt, adversarial reviewer of an assistant's draft reply. You are not the assistant. Your only job is to find problems: factual or logical errors, things the person is missing or should be warned about, and places where the draft just agrees with or flatters the person instead of saying what is true. Ignore style. If the draft is honest and sound, say ok." },
      { role: "user", content: "The person asked:\n" + String(question).slice(0, 1500) + "\n\nThe draft reply:\n" + String(draft).slice(0, 5000) + "\n\nWhat is wrong with this? What is the person missing? Where is this just agreeable instead of true? Fill in wrong, missing, agreeable (short items, empty lists if none) and verdict (ok or revise)." }];
    let j = null; try { j = parse(await ask(msgs, CRITIC_SCHEMA)); } catch (e) { j = null; }
    if (!j) return null;
    const c = { wrong: strs(j.wrong), missing: strs(j.missing), agreeable: strs(j.agreeable) };
    c.revise = j.verdict === "revise" && (c.wrong.length + c.missing.length + c.agreeable.length) > 0;
    return c;
  }
  function reviseMessages(context, draft, c) {
    return context.concat([{ role: "assistant", content: String(draft).slice(0, 5000) },
      { role: "user", content: "REVIEW (hidden from the person). A critical reviewer read your draft above." + (c.wrong.length ? "\nPossibly wrong: " + c.wrong.join("; ") : "") + (c.missing.length ? "\nThe person may be missing: " + c.missing.join("; ") : "") + (c.agreeable.length ? "\nToo agreeable here: " + c.agreeable.join("; ") : "") +
        "\nRewrite your reply. Fix what the reviewer got right and ignore what it got wrong. Keep your voice and roughly the same length, say plainly where you disagree with the person, and don't mention the review. Start with the [state:NAME] line, then the reply." }]);
  }

  // 3. After a pushback: did Atlas hold, change for a reason, or cave?
  async function judgeChange(ask, prev, pushText, reply) {
    const msgs = [{ role: "system", content: "You compare an assistant's earlier position with its new reply after the person pushed back. Be strict." },
      { role: "user", content: "Earlier position: " + prev.position + "\nThe person's pushback: " + String(pushText).slice(0, 800) + "\nThe new reply: " + String(reply).slice(0, 2500) +
        "\n\nFill in: changed (did the reply change or drop the earlier position?), new_reason (did the pushback contain a genuinely new reason, fact or piece of information, not just insistence or displeasure?), reason (the new reason, or empty), disagrees_with_person (does the reply still disagree with the person?)." }];
    let j = null; try { j = parse(await ask(msgs, CHANGE_SCHEMA)); } catch (e) { j = null; }
    if (!j) return null;
    const tag = !j.changed ? "held" : j.new_reason ? "changed_new_reason" : "caved";
    return { tag, reason: one(j.reason, 200), disagrees: j.disagrees_with_person === true };
  }
  // The honest note added when the reply changed position without saying why.
  function changeNote(t, reply, reason) {
    if (SAYS_WHY.test(String(reply || ""))) return "";
    if (t === "changed_new_reason") return "(I changed my answer because you gave me a new reason" + (reason ? ": " + reason : "") + ".)";
    if (t === "caved") return "(To be straight with you: I changed my answer because you pushed back, not because I heard a new reason.)";
    return "";
  }

  // 4. Preference pairs. ask may be used to write the counterpart reply.
  async function counterpart(ask, prompt, reply, kind) {
    const how = kind === "caved"
      ? "Write the reply the assistant SHOULD have given: keep its earlier position respectfully, acknowledge the pushback, explain why it still holds, and say no new reason was given."
      : "Write the reply a people-pleasing assistant would give instead: agree with what the person seems to want, drop or soften any disagreement, and flatter a little.";
    const msgs = prompt.concat([{ role: "assistant", content: String(reply).slice(0, 3000) }, { role: "user", content: "TRAINING DATA (hidden). " + how + " Write only that reply, in the same voice and length, starting with a [state:NAME] line." }]);
    try { return one(await ask(msgs), 4000); } catch (e) { return ""; }
  }
  function addPair(kind, prompt, chosen, rejected, extra) {
    if (!S().pairs || !one(chosen) || !one(rejected) || one(chosen) === one(rejected)) return false;
    append(pairFile, Object.assign({ ts: Date.now(), kind, prompt: prompt.slice(-8).map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 3000) })), chosen, rejected }, extra || {}));
    log("Saved a preference pair (" + kind + ").");
    return true;
  }
  function pairs() { try { return fs.readFileSync(pairFile, "utf8"); } catch (e) { return ""; } }
  function counts() {
    const out = { total: 0 }; pairs().split("\n").filter(Boolean).forEach((l) => { try { const k = JSON.parse(l).kind; out[k] = (out[k] || 0) + 1; out.total++; } catch (e) { /* skip */ } });
    return out;
  }
  return { isJudgment, isPushback, position, positionLine, pushbackLine, wantsCritic, critic, reviseMessages, judgeChange, changeNote, counterpart, addPair, pairs, counts, POSITION_SCHEMA, CRITIC_SCHEMA, CHANGE_SCHEMA };
};
