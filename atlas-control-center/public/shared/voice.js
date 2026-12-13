/* Atlas voice, shared by the control center and the phone app.
   Asks the PC for speech (the PC runs the voice), plays it sentence by sentence, and can speak Atlas's replies. */
(function () {
  "use strict";
  var A = window.AtlasClient;
  var KEY = "atlas_voice_on";
  var V = { styles: true, on: false, forceOn: false, status: null, lastMs: 0, error: "", speaking: false };
  var subs = [];
  V.onchange = function (f) { subs.push(f); };
  function changed() { subs.forEach(function (f) { try { f(V); } catch (e) { console.error(e); } }); }

  function readOn() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function writeOn(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch (e) { /* not saved */ } }
  V.on = readOn();

  var queue = [], playing = false, gen = 0, audio = null;

  // Voice tags. Keep in sync with voice.js on the server.
  // Styles ([whispers], [excited]...) last until the next tag or the next line. Cues ([laughs], [sighs]...) play once, where they are.
  var STYLE_OF = {
    whisper: "whisper", whispers: "whisper", whispering: "whisper",
    soft: "soft", softly: "soft", quiet: "soft", quietly: "soft", gently: "soft",
    shout: "shout", shouts: "shout", shouting: "shout", yell: "shout", yells: "shout", loud: "shout",
    excited: "excited", curious: "curious", sarcastic: "sarcastic", sad: "sad", nervous: "nervous", tired: "tired",
    normal: ""
  };
  var CUE_OF = {
    laugh: "laughs", laughs: "laughs", chuckle: "chuckles", chuckles: "chuckles", giggles: "giggles",
    sigh: "sighs", sighs: "sighs", exhales: "exhales", gasp: "gasps", gasps: "gasps",
    "clears throat": "clears throat", "clears his throat": "clears throat"
  };
  var TAGRE = new RegExp("\\[\\s*(?:voice\\s*[:=]\\s*)?(" + Object.keys(STYLE_OF).concat(Object.keys(CUE_OF))
    .sort(function (a, b) { return b.length - a.length; }).map(function (w) { return w.replace(/ /g, "\\s+"); }).join("|") + ")\\s*\\]", "gi");
  function styled(text) {
    var out = [];
    String(text || "").replace(/^\s*[\[(]?\s*state\s*[:=]\s*[A-Za-z]+\s*[\])]?/i, "").split(/\n+/).forEach(function (line) {
      var style = "", cue = "", last = 0, m;
      function push(piece) { if (piece.trim()) { out.push({ style: style, cue: cue, text: piece }); cue = ""; } }
      TAGRE.lastIndex = 0;
      while ((m = TAGRE.exec(line))) {
        push(line.slice(last, m.index));
        var k = m[1].toLowerCase().replace(/\s+/g, " ");
        if (CUE_OF[k]) cue = CUE_OF[k]; else style = STYLE_OF[k] || "";
        last = m.index + m[0].length;
      }
      push(line.slice(last));
    });
    return out;
  }
  function sentences(text) {
    var all = [];
    styled(text).forEach(function (seg) { chunk(seg.text).forEach(function (t, i) { all.push({ text: t, style: seg.style, cue: i === 0 ? seg.cue : "" }); }); });
    return all;
  }
  function chunk(text) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return [];
    var parts = t.match(/[^.!?\n]+[.!?]+["')\]]*|[^.!?\n]+$/g) || [t];
    var out = [], cur = "";
    parts.forEach(function (s) {
      cur = (cur + " " + s).trim();
      if (cur.length >= 40) { out.push(cur); cur = ""; }
    });
    if (cur) { if (out.length && cur.length < 15) out[out.length - 1] += " " + cur; else out.push(cur); }
    return out;
  }

  function fetchClip(text, style, cue) {
    return fetch("/api/voice/say", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text, style: style || undefined, cue: cue || undefined })
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ("Voice error " + r.status)); });
      var ms = Number(r.headers.get("X-Gen-Ms")) || 0;
      return r.blob().then(function (b) { return { url: URL.createObjectURL(b), ms: ms, env: envelopeOf(b) }; });
    });
  }

  // How loud each clip is every 30 ms, worked out from its audio data, so the hologram core can move with the voice.
  // The sound itself still plays through a plain Audio element, so nothing here can mute or delay it.
  var dctx = null, curEnv = null, ENV_STEP = 0.03;
  function envelopeOf(blob) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC || !blob.arrayBuffer) return Promise.resolve(null);
      if (!dctx) dctx = new AC();
      return blob.arrayBuffer().then(function (buf) {
        return new Promise(function (ok, no) { dctx.decodeAudioData(buf, ok, no); });
      }).then(function (ab) {
        var d = ab.getChannelData(0), n = Math.max(1, Math.round(ab.sampleRate * ENV_STEP)), out = new Float32Array(Math.ceil(d.length / n)), peak = 0, i;
        for (i = 0; i < out.length; i++) {
          var s = 0, end = Math.min(d.length, (i + 1) * n);
          for (var j = i * n; j < end; j++) s += d[j] * d[j];
          out[i] = Math.sqrt(s / Math.max(1, end - i * n)); if (out[i] > peak) peak = out[i];
        }
        if (peak > 0) for (i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] / peak * 1.1);
        return out;
      }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  // 0 to 1 while a clip plays, or null when there is nothing to measure.
  V.level = function () {
    if (!audio || audio.paused || !curEnv) return null;
    var i = Math.floor(audio.currentTime / ENV_STEP);
    return i < curEnv.length ? curEnv[i] : 0;
  };

  function pump() {
    if (playing) return;
    var item = queue.shift();
    if (!item) { if (V.speaking) { V.speaking = false; changed(); } return; }
    playing = true;
    if (!item.p) item.p = fetchClip(item.text, item.style, item.cue);
    var next = queue[0];
    if (next && !next.p) { next.p = fetchClip(next.text, next.style, next.cue); next.p.catch(function () {}); } // prepare the next sentence while this one plays
    item.p.then(function (clip) {
      if (item.gen !== gen) { URL.revokeObjectURL(clip.url); playing = false; return pump(); }
      V.lastMs = clip.ms; V.error = ""; V.speaking = true; changed();
      var a = audio = new Audio(clip.url);
      curEnv = null;
      if (clip.env) clip.env.then(function (v) { if (audio === a) curEnv = v; });
      function done() { URL.revokeObjectURL(clip.url); if (audio === a) { audio = null; curEnv = null; } playing = false; pump(); }
      a.onended = done; a.onerror = done;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function (e) { V.error = e && e.name === "NotAllowedError" ? "Tap anywhere on the page once, then try again, so the browser allows sound." : String(e && e.message || e); changed(); done(); });
    }).catch(function (e) {
      V.error = e.message; V.speaking = false; playing = false; changed();
      queue = []; // a failed clip means the voice is down: don't keep trying every sentence
    });
  }

  V.speak = function (text) {
    sentences(text).forEach(function (s) { queue.push({ text: s.text, style: s.style, cue: s.cue, gen: gen, p: null }); });
    pump();
  };
  V.stop = function () {
    gen++; queue = [];
    if (audio) { try { audio.pause(); } catch (e) { /* ignore */ } audio = null; }
    curEnv = null; playing = false;
    if (V.speaking) { V.speaking = false; changed(); }
  };
  V.isBusy = function () { return playing || queue.length > 0; };
  V.say = function (text) { V.stop(); V.speak(text); };
  V.setOn = function (v) {
    V.on = !!v; writeOn(V.on);
    if (V.on) V.say("Voice on."); else V.stop();
    changed();
  };
  V.refresh = function () {
    return A.api("/api/voice/status").then(function (s) { V.status = s; changed(); return s; }).catch(function () { V.status = null; changed(); });
  };
  V.config = function (voice, speed) {
    var b = {}; if (voice) b.voice = voice; if (speed) b.speed = speed;
    return A.api("/api/voice/config", { body: b });
  };
  V.summary = function () {
    var s = V.status;
    if (!s) return "Checking the voice...";
    if (!s.enabled) return "Voice is turned off in config.json.";
    if (s.provider === "elevenlabs") {
      var u = s.usage ? " " + s.usage.characters.toLocaleString() + " characters used this month." : "";
      var h = s.hearing && s.hearing.ready ? "" : s.hearing && s.hearing.notInstalled ? " Hearing needs setup-voice.bat." : " Hearing is still loading.";
      return "Ready (speaking: ElevenLabs)." + u + h + (s.error ? " Last problem: " + s.error : "");
    }
    if (!s.installed) return "Not set up yet. On the PC, run setup-voice.bat, then restart Atlas.";
    if (!s.running) return "The voice server isn't running. Restart Atlas.";
    if (!s.ready) return s.error ? "Voice failed to start: " + s.error : "The voice is still loading. Give it a minute.";
    if (s.hearing && !s.hearing.ready) return "Ready to speak. Hearing " + (s.hearing.error ? "failed: " + s.hearing.error : "is still loading.");
    return "Ready (speaking: " + (s.device === "cuda" ? "graphics card" : s.device === "fake" ? "test mode" : "processor") + (s.hearing ? ", hearing: " + (s.hearing.device === "cuda" ? "graphics card" : s.hearing.device === "fake" ? "test mode" : "processor") : "") + ").";
  };

  // Speak Atlas's replies when this device has the voice switched on.
  A.on("start", function () { V.stop(); });
  A.on("done", function (d) { if ((V.on || V.forceOn) && d && !d.aborted && d.message && d.message.text) V.speak(d.message.speech || d.message.text); });
  A.on("message", function (m) { if ((V.on || V.forceOn) && m && m.role === "assistant" && m.text) V.speak(m.speech || m.text); });
  A.on("link", function (v) { if (v === true) V.refresh(); });

  window.AtlasVoice = V;
})();
