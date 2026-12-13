/* Atlas on smart glasses through Visor (an Android app that sends "Hey Meta" questions to any OpenAI-compatible server).
   This module holds the glasses key (only its hash is stored, in data/glasses.json) and translates between OpenAI's
   Chat Completions format and Atlas. server.js serves GET /v1/models and POST /v1/chat/completions with it; each
   question goes through Atlas's normal chat in spoken mode, so it has Atlas's tools, notes, journal and history.
   The key can do nothing else. */
"use strict";
const fs = require("fs"), crypto = require("crypto");

const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const MODEL_ID = "atlas";

module.exports = function createGlasses(o) {
  // o: { file, log(kind, text) }
  let g = { tokenHash: null, created: 0, lastUsed: 0, asked: 0 };
  try { g = Object.assign(g, JSON.parse(fs.readFileSync(o.file, "utf8"))); } catch (e) { /* first run */ }
  const bad = [];
  function save() { try { fs.writeFileSync(o.file + ".tmp", JSON.stringify(g)); fs.renameSync(o.file + ".tmp", o.file); } catch (e) { /* best effort */ } }

  // 200, 401 or 429. Ten wrong keys in five minutes locks it for the rest of those five minutes.
  function checkAuth(header) {
    const now = Date.now(); while (bad.length && now - bad[0] > 300000) bad.shift();
    if (bad.length >= 10) return 429;
    const t = /^Bearer\s+/i.test(String(header || "")) ? String(header).replace(/^Bearer\s+/i, "").trim() : "";
    if (g.tokenHash && t) { const a = Buffer.from(sha(t)), b = Buffer.from(g.tokenHash); if (a.length === b.length && crypto.timingSafeEqual(a, b)) return 200; }
    bad.push(now); return 401;
  }
  function makeKey() {
    const key = "atlas-" + crypto.randomBytes(24).toString("hex");
    g.tokenHash = sha(key); g.created = Date.now(); g.lastUsed = 0; save();
    o.log("glasses", "A new glasses key was made. Any older key stopped working.");
    return key;
  }
  function removeKey() { g.tokenHash = null; save(); o.log("glasses", "The glasses key was removed."); }
  function used() { g.lastUsed = Date.now(); g.asked = (g.asked || 0) + 1; save(); }
  function view() { return { hasKey: !!g.tokenHash, created: g.created || 0, lastUsed: g.lastUsed || 0, asked: g.asked || 0, model: MODEL_ID }; }

  // The newest user turn: its text, and a photo from the glasses when there is one. Visor's own system prompt, memory
  // and earlier turns are left out: Atlas has its own persona, memory and history.
  function question(body) {
    const msgs = Array.isArray(body && body.messages) ? body.messages : [];
    let last = null; for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i] && msgs[i].role === "user") { last = msgs[i]; break; }
    if (!last) return { text: "", image: null, audio: false };
    if (typeof last.content === "string") return { text: last.content.trim(), image: null, audio: false };
    let text = "", image = null, audio = false;
    for (const part of Array.isArray(last.content) ? last.content : []) {
      if (!part || typeof part !== "object") continue;
      if (part.type === "text" && typeof part.text === "string") text += (text ? " " : "") + part.text.trim();
      else if (part.type === "image_url") {
        const u = String((part.image_url && (part.image_url.url || part.image_url)) || "");
        const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(u);
        if (m && !image) image = { ext: m[1] === "jpeg" ? "jpg" : m[1], buf: Buffer.from(m[2], "base64") };
      } else if (part.type === "input_audio") audio = true;
    }
    return { text: text.trim(), image, audio };
  }

  // Plain sentences for the glasses to read out: no markdown, no voice-style tags, no links.
  function forSpeech(text) {
    return String(text || "")
      .replace(/!?\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
      .replace(/\[(?:whisper|soft|shout|normal|laughs?|sighs?|[a-z ]{2,20})\]\s*/gi, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*[-*•]\s+/gm, "").replace(/^\s*\d+[.)]\s+/gm, "")
      .replace(/\*\*|__|`+|~~/g, "").replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|[.,!?]|$)/g, "$1$2")
      .replace(/\n{2,}/g, "\n").replace(/[ \t]+/g, " ").trim();
  }

  function completion(text, model) {
    const now = Math.floor(Date.now() / 1000), t = forSpeech(text) || "I don't have an answer for that.";
    return {
      id: "chatcmpl-" + crypto.randomBytes(9).toString("hex"), object: "chat.completion", created: now, model: model || MODEL_ID,
      choices: [{ index: 0, message: { role: "assistant", content: t }, finish_reason: "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
    };
  }
  // A streamed copy of the same answer, for a client that asks for stream: true (Visor doesn't).
  function streamFrames(text, model) {
    const c = completion(text, model), base = { id: c.id, object: "chat.completion.chunk", created: c.created, model: c.model };
    return "data: " + JSON.stringify(Object.assign({}, base, { choices: [{ index: 0, delta: { role: "assistant", content: c.choices[0].message.content }, finish_reason: null }] })) + "\n\n" +
      "data: " + JSON.stringify(Object.assign({}, base, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })) + "\n\n" + "data: [DONE]\n\n";
  }
  function models() { return { object: "list", data: [{ id: MODEL_ID, object: "model", created: Math.floor((g.created || Date.now()) / 1000), owned_by: "atlas" }] }; }

  return { checkAuth, makeKey, removeKey, used, view, question, forSpeech, completion, streamFrames, models, MODEL_ID };
};
