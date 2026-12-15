"use strict";
// Training data (data/training/), kept apart from the chat history so clearing the chat (by hand or nightly) never touches it.
//   exchanges-YYYY-MM.jsonl  one line per event, append-only:
//     {type:"exchange", id, ts, source, context:[{role,content,trace?}], user, trace, reply, tag, flags}
//     {type:"rating", id, ts, rating:"good"|"bad"|"", better}   (the newest rating for an id wins; "" = rating removed)
//   recovered/               copies of what existed before this store (ratings, tool traces, honesty pairs, the chat)
//   state.json               {migratedAt, deletedAt}
// Passwords and API keys are scrubbed before anything is written. Only wipe() deletes, and the route that calls it
// needs a typed confirmation.
const fs = require("fs");
const path = require("path");

const NL = "\n";
const CONFIRM = "DELETE TRAINING DATA";

// Patterns for secrets that may turn up in a chat or a tool result.
const SECRET_PATTERNS = [
  /\b(?:sk|pk|rk)[-_](?:live|test|proj|ant)?[-_]?[A-Za-z0-9_-]{16,}/g, // OpenAI / Stripe / Anthropic style
  /\bAIza[0-9A-Za-z_-]{30,}/g,                                        // Google API key
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g, /\bgithub_pat_[A-Za-z0-9_]{30,}/g,  // GitHub
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,                                 // Slack
  /\bAKIA[0-9A-Z]{16}\b/g,                                           // AWS
  /\b(?:ak|uak|oak)_[A-Za-z0-9_-]{6,}/g,                             // Composio
  /\bSK[0-9a-f]{32}\b/g, /\bAC[0-9a-f]{32}\b/g,                      // Twilio
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi
];
// "my password is hunter2", "api key: abc123...", "PIN = 4821"
const SAID_SECRET = /\b(pass(?:word|code|phrase)?|pwd|pin(?:\s*code)?|api[ _-]?key|secret(?:\s*key)?|access[ _-]?token|auth[ _-]?token|token|security\s+code|2fa\s+code|one[- ]time\s+code)(\s*(?:is|was|=|:|->)\s*)(["'`]?)([^\s"'`]{3,})\3/gi;

module.exports = function createTraining(o) {
  const dir = o.dir;
  const recDir = path.join(dir, "recovered");
  const stateFile = path.join(dir, "state.json");
  fs.mkdirSync(dir, { recursive: true });
  const log = (t) => { try { o.log && o.log("training", t); } catch (e) { /* ignore */ } };

  function readState() { try { return JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch (e) { return {}; } }
  function writeState(s) { fs.writeFileSync(stateFile + ".tmp", JSON.stringify(s)); fs.renameSync(stateFile + ".tmp", stateFile); }

  function secretValues() {
    let v = []; try { v = (o.secrets && o.secrets()) || []; } catch (e) { v = []; }
    return v.map((s) => String(s || "")).filter((s) => s.length >= 6).sort((a, b) => b.length - a.length);
  }
  function scrub(text) {
    let t = String(text == null ? "" : text);
    secretValues().forEach((s) => { if (t.indexOf(s) >= 0) t = t.split(s).join("[removed]"); });
    SECRET_PATTERNS.forEach((re) => { re.lastIndex = 0; t = t.replace(re, "[removed]"); });
    SAID_SECRET.lastIndex = 0;
    t = t.replace(SAID_SECRET, (m, word, sep, q, val) => /^\[removed\]$/.test(val) ? m : word + sep + "[removed]");
    return t;
  }
  function scrubDeep(x) {
    if (typeof x === "string") return scrub(x);
    if (Array.isArray(x)) return x.map(scrubDeep);
    if (x && typeof x === "object") { const out = {}; Object.keys(x).forEach((k) => { out[k] = /^(password|passwd|pwd|pin|api_?key|secret|token|access_?token|auth)$/i.test(k) && typeof x[k] === "string" ? "[removed]" : scrubDeep(x[k]); }); return out; }
    return x;
  }

  const monthFile = (ts) => { const d = new Date(ts || Date.now()); return path.join(dir, "exchanges-" + d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + ".jsonl"); };
  function append(row) {
    const clean = scrubDeep(row);
    fs.appendFileSync(monthFile(row.ts), JSON.stringify(clean) + NL);
    cache = null;
    return clean;
  }

  // Save one exchange the moment the reply is finished. Never throws into the chat.
  function record(ex) {
    try {
      if (!ex || !ex.id || !ex.reply) return null;
      return append(Object.assign({ type: "exchange", ts: Date.now() }, ex));
    } catch (e) { log("Could not save a training exchange: " + e.message); return null; }
  }
  function rate(id, rating, better) {
    try { append({ type: "rating", id: String(id), ts: Date.now(), rating: rating === "good" || rating === "bad" ? rating : "", better: better || undefined }); return true; }
    catch (e) { log("Could not save a rating: " + e.message); return false; }
  }

  let cache = null;
  function files() { try { return fs.readdirSync(dir).filter((f) => /^exchanges-\d{4}-\d{2}\.jsonl$/.test(f)).sort().map((f) => path.join(dir, f)); } catch (e) { return []; } }
  // All exchanges, oldest first, each with its newest rating folded in.
  function all() {
    if (cache) return cache;
    const byId = new Map(), order = [];
    files().forEach((f) => {
      let lines = []; try { lines = fs.readFileSync(f, "utf8").split(NL); } catch (e) { return; }
      lines.forEach((l) => {
        if (!l.trim()) return; let x; try { x = JSON.parse(l); } catch (e) { return; }
        if (x.type === "exchange") { if (!byId.has(x.id)) order.push(x.id); const prev = byId.get(x.id) || {}; byId.set(x.id, Object.assign({}, x, { rating: prev.rating, better: prev.better, ratedAt: prev.ratedAt })); }
        else if (x.type === "rating") { const e = byId.get(x.id) || { id: x.id, orphan: true }; if (!byId.has(x.id)) order.push(x.id); e.rating = x.rating || undefined; e.better = x.rating === "bad" ? x.better : undefined; e.ratedAt = x.ts; byId.set(x.id, e); }
      });
    });
    cache = order.map((id) => byId.get(id)).filter((e) => !e.orphan);
    return cache;
  }
  function get(id) { return all().find((e) => e.id === id) || null; }
  function counts() {
    const a = all(), s = readState();
    let bytes = 0; files().forEach((f) => { try { bytes += fs.statSync(f).size; } catch (e) { /* ignore */ } });
    return {
      exchanges: a.length, good: a.filter((e) => e.rating === "good").length, bad: a.filter((e) => e.rating === "bad").length,
      corrected: a.filter((e) => e.rating === "bad" && e.better).length, withTools: a.filter((e) => e.trace && e.trace.length).length,
      recovered: a.filter((e) => e.source === "recovered").length, bytes, since: a.length ? a[0].ts : null,
      migratedAt: s.migratedAt || null, deletedAt: s.deletedAt || null
    };
  }

  // One-time recovery of what existed before this store. Copies the old files (scrubbed) into recovered/ and turns
  // ratings, clean tool traces and the chat into exchanges. The old files are left where they are.
  function migrate(src) {
    const s = readState();
    if (s.migratedAt) return { ok: true, skipped: true };
    const have = new Set(all().map((e) => e.id)), out = { ratings: 0, traces: 0, chat: 0, files: [] };
    fs.mkdirSync(recDir, { recursive: true });
    (src.files || []).forEach((f) => {
      try { if (fs.existsSync(f)) { fs.writeFileSync(path.join(recDir, path.basename(f)), scrub(fs.readFileSync(f, "utf8"))); out.files.push(path.basename(f)); } }
      catch (e) { log("Could not copy " + path.basename(f) + ": " + e.message); }
    });
    const ratings = src.ratings || {};
    Object.values(ratings).sort((a, b) => a.ts - b.ts).forEach((x) => {
      if (!x || !x.id) return;
      const ctx = x.context || [], lastUser = [...ctx].reverse().find((m) => m.role === "user");
      if (!have.has(x.id)) { append({ type: "exchange", id: x.id, ts: x.ts, source: "recovered", from: "ratings.json", context: ctx, user: lastUser ? lastUser.content : "", reply: x.reply, honesty: x.honesty }); have.add(x.id); }
      append({ type: "rating", id: x.id, ts: x.ts, rating: x.rating, better: x.better }); out.ratings++;
    });
    (src.traces || []).forEach((x) => {
      if (!x || !x.id || have.has(x.id)) return;
      append({ type: "exchange", id: x.id, ts: x.ts, source: "recovered", from: "tool-traces.jsonl", context: [{ role: "user", content: x.user }], user: x.user, trace: x.trace, reply: x.reply }); have.add(x.id); out.traces++;
    });
    const h = src.history || [];
    h.forEach((m, i) => {
      if (m.role !== "assistant" || !m.id || !m.text || have.has(m.id)) return;
      const ctx = h.slice(Math.max(0, i - 8), i).filter((x) => (x.role === "user" || x.role === "assistant") && x.text).map((x) => ({ role: x.role, content: String(x.text).slice(0, 2000) }));
      while (ctx.length && ctx[0].role !== "user") ctx.shift();
      const lastUser = [...ctx].reverse().find((x) => x.role === "user");
      append({ type: "exchange", id: m.id, ts: m.ts || Date.now(), source: "recovered", from: "history.json", context: ctx, user: lastUser ? lastUser.content : "", trace: m.trace, reply: m.text, tag: m.tag }); have.add(m.id); out.chat++;
    });
    s.migratedAt = Date.now(); s.recovered = out; writeState(s);
    log("Recovered earlier training material: " + out.ratings + " rating(s), " + out.traces + " tool trace(s), " + out.chat + " chat repl(ies); copied " + out.files.join(", "));
    return Object.assign({ ok: true }, out);
  }

  // The only way anything here is deleted. The caller checks the typed confirmation too.
  function wipe(confirm) {
    if (confirm !== CONFIRM) return { ok: false, error: "Type " + CONFIRM + " to confirm." };
    const n = all().length;
    files().forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* ignore */ } });
    try { fs.rmSync(recDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    const s = readState(); s.deletedAt = Date.now(); writeState(s); cache = null;
    log("Training data deleted by the person (" + n + " exchange(s)).");
    return { ok: true, deleted: n };
  }

  return { record, rate, all, get, counts, migrate, wipe, scrub, CONFIRM, dir };
};
