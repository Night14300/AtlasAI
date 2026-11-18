"use strict";
// Atlas's voice. Starts and watches the local Kokoro voice server (voice/voice_server.py)
// and turns text into speech audio for the control center and the phone app.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

module.exports = function createVoice(o) {
  const cfg = o.cfg, root = o.root, dataDir = o.dataDir;
  const port = Number(cfg.voicePort) || 5005;
  let proc = null, restarts = 0, stopping = false, lastErr = null, busy = 0, lastEleven = null;

  function python() {
    if (cfg.voicePython) return cfg.voicePython;
    const win = process.platform === "win32";
    const p = path.join(root, "voice", "venv", win ? "Scripts" : "bin", win ? "python.exe" : "python");
    return fs.existsSync(p) ? p : null;
  }

  function call(method, p, body, ms) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: "127.0.0.1", port, path: p, method, timeout: ms || 5000,
        headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {}
      }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on("timeout", () => req.destroy(new Error("The voice took too long.")));
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  }

  async function health() {
    try { const r = await call("GET", "/health", null, 1500); return r.status === 200 ? JSON.parse(r.body.toString("utf8")) : null; }
    catch (e) { return null; }
  }

  function launch(exe) {
    try { fs.mkdirSync(dataDir, { recursive: true }); } catch (e) { /* ignore */ }
    let fd = "ignore";
    try { fd = fs.openSync(path.join(dataDir, "voice.log"), "a"); } catch (e) { /* log is optional */ }
    try {
      proc = spawn(exe, [path.join(root, "voice", "voice_server.py")], {
        cwd: root, windowsHide: true, stdio: ["ignore", fd, fd],
        env: Object.assign({}, process.env, { ATLAS_VOICE_PORT: String(port), ATLAS_VOICE: cfg.voice || "am_michael" })
      });
    } catch (e) { lastErr = e.message; proc = null; return; }
    if (typeof fd === "number") { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
    proc.on("error", (e) => { lastErr = e.message; proc = null; });
    proc.on("exit", () => {
      proc = null;
      if (!stopping && restarts < 3) { restarts++; setTimeout(start, 5000); }
    });
  }

  async function start() {
    if (cfg.voiceEnabled === false || stopping) return;
    if (await health()) return; // already running (for example started by hand)
    const exe = python();
    if (!exe) return; // voice not installed yet: run setup-voice.bat
    if (!proc) launch(exe);
  }

  function stop() { stopping = true; if (proc) { try { proc.kill(); } catch (e) { /* ignore */ } } }

  async function status() {
    const h = await health();
    const hearing = h && h.hearing ? { ready: !!h.hearing.ready, device: h.hearing.device || null, error: h.hearing.error || null } : { ready: false, device: null, error: null };
    if (cfg.voiceEnabled !== false && eleven()) {
      const u = usage();
      return {
        enabled: true, installed: true, running: true, ready: true, device: "elevenlabs", provider: "elevenlabs",
        model: cfg.elevenLabsModel || "eleven_flash_v2_5", hearing: h ? hearing : { ready: false, device: null, error: null, notInstalled: !python() },
        usage: { month: u.month, characters: u.chars, fallbacks: u.fallbacks }, error: lastEleven
      };
    }
    return {
      enabled: cfg.voiceEnabled !== false,
      installed: !!python() || !!h,
      running: !!h, ready: !!(h && h.ready), device: h ? h.device : null, provider: "kokoro",
      hearing,
      error: (h && h.error) || (h ? null : lastErr)
    };
  }

  // Make a reply fit for speaking: no state tag, no markdown or emoji, links shortened.
  // Voice tags. Keep in sync with public/shared/voice.js.
  // Styles ([whispers], [excited]...) last until the next tag or the next line.
  // Cues ([laughs], [sighs]...) are one-off sounds, played once right where they are.
  // ElevenLabs v3 performs all of them. Kokoro can only do whisper/soft/shout and silently drops the rest.
  const STYLE_OF = {
    whisper: "whisper", whispers: "whisper", whispering: "whisper",
    soft: "soft", softly: "soft", quiet: "soft", quietly: "soft", gently: "soft",
    shout: "shout", shouts: "shout", shouting: "shout", yell: "shout", yells: "shout", loud: "shout",
    excited: "excited", curious: "curious", sarcastic: "sarcastic", sad: "sad", nervous: "nervous", tired: "tired",
    normal: null
  };
  const CUE_OF = {
    laugh: "laughs", laughs: "laughs", chuckle: "chuckles", chuckles: "chuckles", giggles: "giggles",
    sigh: "sighs", sighs: "sighs", exhales: "exhales", gasp: "gasps", gasps: "gasps",
    "clears throat": "clears throat", "clears his throat": "clears throat"
  };
  const STYLES = ["whisper", "soft", "shout", "excited", "curious", "sarcastic", "sad", "nervous", "tired"];
  const CUES = ["laughs", "chuckles", "giggles", "sighs", "exhales", "gasps", "clears throat"];
  const V3_TAG = { whisper: "whispers", soft: "softly", shout: "shouts" }; // other styles use their own name
  const KOKORO_STYLE = { whisper: "whisper", soft: "soft", shout: "shout", sad: "soft", tired: "soft" };
  const tagWords = Object.keys(STYLE_OF).concat(Object.keys(CUE_OF)).sort((a, b) => b.length - a.length).map((w) => w.replace(/ /g, "\\s+"));
  const TAG = new RegExp("\\[\\s*(?:voice\\s*[:=]\\s*)?(" + tagWords.join("|") + ")\\s*\\]", "gi");
  const tagKey = (s) => s.toLowerCase().replace(/\s+/g, " ");
  function stripTags(text) { return String(text || "").replace(TAG, " ").replace(/[ \t]{2,}/g, " ").replace(/ +\n/g, "\n").replace(/\n +/g, "\n").trim(); }
  // Returns [{ style, cue, text }]. A cue belongs only to the piece right after it.
  function styled(text) {
    const out = [];
    String(text || "").split(/\n+/).forEach((line) => {
      let style = null, cue = null, last = 0, m;
      const push = (piece) => { if (piece.trim()) { out.push({ style, cue, text: piece }); cue = null; } };
      TAG.lastIndex = 0;
      while ((m = TAG.exec(line))) {
        push(line.slice(last, m.index));
        const k = tagKey(m[1]);
        if (k in CUE_OF) cue = CUE_OF[k]; else style = STYLE_OF[k];
        last = m.index + m[0].length;
      }
      push(line.slice(last));
    });
    return out;
  }
  function clean(text) {
    return stripTags(text)
      .replace(/^\s*[\[(]?\s*state\s*[:=]\s*[A-Za-z]+\s*[\])]?/i, "")
      .replace(/https?:\/\/\S+/g, "a link")
      .replace(/[*_`#>~|]/g, " ")
      .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ")
      .replace(/\s+/g, " ").trim().slice(0, 600);
  }

  // ---------- ElevenLabs (optional cloud voice) ----------
  // Used when config.json has elevenLabsKey and elevenLabsVoiceId (and voiceProvider is not "kokoro").
  // Returns the same 16 kHz mono WAV the local voice makes, so the PC, the phone app and phone calls all work unchanged.
  const eleven = () => !!(cfg.elevenLabsKey && cfg.elevenLabsVoiceId && cfg.voiceProvider !== "kokoro");
  const usageFile = path.join(dataDir, "voice-usage.json");
  function monthKey() { return new Date().toISOString().slice(0, 7); }
  function usage() {
    try { const u = JSON.parse(fs.readFileSync(usageFile, "utf8")); if (u.month === monthKey()) return u; } catch (e) { /* none yet */ }
    return { month: monthKey(), chars: 0, fallbacks: 0 };
  }
  function addUsage(chars, fell) {
    const u = usage(); u.chars += chars; if (fell) u.fallbacks++;
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(usageFile, JSON.stringify(u)); } catch (e) { /* counter is optional */ }
  }
  function pcmToWav(pcm, rate) {
    const h = Buffer.alloc(44);
    h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
    h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
    h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([h, pcm]);
  }
  const isV3 = (m) => /^eleven_v3/.test(m || "");
  const baseModel = () => cfg.elevenLabsModel || "eleven_flash_v2_5";
  // Tagged sentences go to v3 (the only model that performs audio tags); plain ones stay on the fast base model.
  // "elevenLabsTagModel": "" in config.json turns this off.
  const tagModel = () => (cfg.elevenLabsTagModel === undefined ? "eleven_v3" : cfg.elevenLabsTagModel);
  const tagsHeard = () => eleven() && (isV3(baseModel()) || isV3(tagModel()));
  function elevenSettings(speed, style, model) {
    const vs = { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true };
    if (cfg.elevenLabsStability !== undefined) vs.stability = Number(cfg.elevenLabsStability);
    if (cfg.elevenLabsSimilarity !== undefined) vs.similarity_boost = Number(cfg.elevenLabsSimilarity);
    if (isV3(model)) {
      // v3 only knows three stability steps (0 Creative, 0.5 Natural, 1 Robust; Robust ignores tags) and has no speed setting.
      return { stability: vs.stability < 0.25 ? 0 : vs.stability < 0.75 ? 0.5 : 1, similarity_boost: vs.similarity_boost };
    }
    const sp = Number(speed) || 1; vs.speed = Math.min(1.2, Math.max(0.7, sp));
    if (style === "soft") { vs.stability = 0.8; vs.style = 0; vs.speed = Math.min(vs.speed, 0.95); }
    if (style === "shout") { vs.stability = 0.3; vs.style = 0.6; }
    return vs;
  }
  function elevenSay(text, speed, style, cue) {
    return new Promise((resolve, reject) => {
      let model = baseModel();
      if ((style || cue) && !isV3(model) && isV3(tagModel())) model = tagModel();
      let t = text;
      if (isV3(model)) t = (style ? "[" + (V3_TAG[style] || style) + "] " : "") + (cue ? "[" + cue + "] " : "") + t;
      const body = JSON.stringify({ text: t, model_id: model, voice_settings: elevenSettings(speed, style, model) });
      let u;
      try { u = new URL((cfg.elevenLabsBase || "https://api.elevenlabs.io") + "/v1/text-to-speech/" + encodeURIComponent(cfg.elevenLabsVoiceId) + "?output_format=pcm_16000"); }
      catch (e) { return reject(new Error("elevenLabsBase in config.json isn't a valid address.")); }
      const mod = u.protocol === "http:" ? http : require("https");
      const t0 = Date.now();
      const req = mod.request({
        hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: "POST", timeout: 30000,
        headers: { "xi-api-key": cfg.elevenLabsKey, "Content-Type": "application/json", "Accept": "audio/pcm", "Content-Length": Buffer.byteLength(body) }
      }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          if (res.statusCode !== 200) {
            let m = ""; try { const j = JSON.parse(buf.toString("utf8")); m = (j.detail && (j.detail.message || j.detail)) || j.error || ""; } catch (e) { /* not json */ }
            if (typeof m !== "string") m = JSON.stringify(m);
            const hint = res.statusCode === 401 ? "ElevenLabs rejected the key. Check elevenLabsKey in config.json."
              : res.statusCode === 402 || /quota|credit/i.test(m) ? "The ElevenLabs credits are used up for now."
              : res.statusCode === 404 || res.statusCode === 422 ? "ElevenLabs can't find that voice. Check elevenLabsVoiceId in config.json."
              : res.statusCode === 429 ? "ElevenLabs is rate limiting. Try again in a moment." : "ElevenLabs error " + res.statusCode + ".";
            return reject(new Error(hint + (m && res.statusCode !== 401 ? " (" + m.slice(0, 120) + ")" : "")));
          }
          if (buf.length < 200) return reject(new Error("ElevenLabs sent back no audio."));
          resolve({ wav: pcmToWav(buf.length % 2 ? buf.slice(0, buf.length - 1) : buf, 16000), ms: Date.now() - t0 });
        });
      });
      req.on("timeout", () => req.destroy(new Error("ElevenLabs took too long.")));
      req.on("error", reject);
      req.write(body); req.end();
    });
  }

  async function say(text, voice, speed, style, cue) {
    if (busy >= 3) { const e = new Error("The voice is busy. Try again in a moment."); e.code = 429; throw e; }
    if (STYLES.indexOf(style) < 0) style = null;
    if (CUES.indexOf(cue) < 0) cue = null;
    busy++;
    try {
      if (eleven()) {
        try { const r = await elevenSay(text, speed, style, cue); addUsage(text.length, false); return r; }
        catch (e) {
          lastEleven = e.message;
          if (cfg.elevenLabsFallback === false || !(await health())) throw e; // no local voice to fall back on
          addUsage(0, true); // fall back to the local voice for this sentence
        }
      }
      const r = await call("POST", "/tts", JSON.stringify({ text, voice, speed, style: KOKORO_STYLE[style] || undefined }), 90000);
      if (r.status !== 200) {
        let m = "The voice failed."; try { m = JSON.parse(r.body.toString("utf8")).error || m; } catch (e) { /* keep */ }
        throw new Error(m);
      }
      return { wav: r.body, ms: Number(r.headers["x-gen-ms"]) || 0 };
    } finally { busy--; }
  }

  // wav: Buffer holding 16 kHz mono 16-bit WAV. Returns the words heard ("" if none).
  async function listen(wav) {
    if (busy >= 3) { const e = new Error("Still working on the last thing you said."); e.code = 429; throw e; }
    busy++;
    try {
      const r = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: "127.0.0.1", port, path: "/stt", method: "POST", timeout: 60000,
          headers: { "Content-Type": "audio/wav", "Content-Length": wav.length }
        }, (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
        });
        req.on("timeout", () => req.destroy(new Error("Hearing took too long.")));
        req.on("error", reject);
        req.write(wav); req.end();
      });
      let j = {}; try { j = JSON.parse(r.body.toString("utf8")); } catch (e) { /* keep */ }
      if (r.status !== 200) throw new Error(j.error || "Hearing failed.");
      return fixName(String(j.text || "").trim());
    } finally { busy--; }
  }
  // Speech recognition often hears "Atlas" as a common name. Fix it only where Atlas is being addressed: at the very
  // start of what was said, or right after "hey/hi/ok". Extra mishearings can go in config.json as "voiceNameFixes".
  const MISHEARD = ["alice", "alis", "alise", "alyss", "alas", "atlis", "atlus", "atless", "adlas", "atlass", "at las", "at lass", "a atlas"];
  function fixName(t) {
    if (!t || cfg.voiceNameFix === false) return t;
    const words = MISHEARD.concat(Array.isArray(cfg.voiceNameFixes) ? cfg.voiceNameFixes.map((x) => String(x).toLowerCase().trim()).filter(Boolean) : [])
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
    const re = new RegExp("^(\\W*(?:(?:hey|hi|hello|ok|okay|yo)\\W+)?)(?:" + words.join("|") + ")(?=[\\s,.!?:;]|$)", "i");
    return t.replace(re, (m, pre) => pre + "Atlas");
  }

  // The prompt lines that teach Atlas its voice tags, matched to what the current voice can actually perform.
  function tagHelp() {
    const end = " Use them sparingly, only when they truly fit (one or two in a reply at most), and never explain them. They are only heard when speech is on; they are never shown in the text.";
    if (tagsHeard()) return "You can change how you sound when your reply is spoken aloud. " +
      "Delivery tags go in front of a sentence and last until the next tag or the next line: [whispers] for a secret or a hush, [softly] for gentle comfort, [shouts] for urgency, [excited], [curious], [sarcastic], [sad], [nervous], [tired], and [normal] to go back. " +
      "Sound tags play once, exactly where you put them: [laughs], [chuckles], [sighs], [exhales], [gasps], [clears throat]. Put the sound tag in place of the sound; never also write it out as words like \"haha\" or \"*sighs*\"." + end;
    return "You can change how you sound when your reply is spoken aloud. Put a tag in front of a sentence: [whisper] for a secret or a hush, [soft] for gentle comfort, [shout] for excitement or urgency, [normal] to go back. A style lasts until the next tag or the next line." + end;
  }

  return { start, stop, status, say, clean, listen, stripTags, styled, tagHelp, STYLES, CUES, hasTags: (t) => { TAG.lastIndex = 0; return TAG.test(String(t || "")); } };
};
