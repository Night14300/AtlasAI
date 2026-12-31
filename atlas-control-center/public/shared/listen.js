/* Atlas Talk mode: a live spoken conversation.
   Listens through the microphone, waits for you to stop talking, sends the recording to the PC to be
   turned into text (the PC does the hearing, and nothing is saved), sends that to Atlas, speaks the
   reply, then listens again. The microphone is ignored while Atlas is thinking or speaking. */
(function () {
  "use strict";
  var A = window.AtlasClient, V = window.AtlasVoice;
  var T = { on: false, state: "off", error: "", wake: false, wakeOnly: false, talking: false };
  var WAKE_MAX_MS = 6000, WAKE_IDLE_MS = 45000, lastHeard = 0;
  try { T.wake = localStorage.getItem("atlas.wake") === "1"; } catch (e) { /* optional */ }
  var subs = [];
  T.onchange = function (f) { subs.push(f); };
  function changed() { subs.forEach(function (f) { try { f(T); } catch (e) { console.error(e); } }); }

  var SILENCE_MS = 1000, MAX_MS = 25000, MIN_SPEECH_MS = 350, TARGET_RATE = 16000;
  var stream = null, ctx = null, src = null, proc = null, timer = 0, lock = null;
  var pre = [], chunks = [], speaking = false, loud = 0, quiet = 0, speechMs = 0, totalMs = 0;
  var noise = 0.01, holdUntil = 0, processing = false, fails = 0, perBufMs = 85, micLevel = 0;
  // How loud you are right now, 0 to 1, for the hologram core. 0 whenever the microphone is not being listened to.
  T.level = function () { return T.on && listening() ? micLevel : 0; };

  function now() { return Date.now(); }
  function listening() {
    return T.on && !processing && !A.busy && !V.isBusy() && now() >= holdUntil && ctx && ctx.state === "running";
  }
  function setState(s) { T.talking = T.on && !T.wakeOnly; if (T.state !== s) { T.state = s; changed(); } }
  function setWakeOnly(v) { T.wakeOnly = !!v; V.forceOn = T.on && !T.wakeOnly; if (!v) lastHeard = now(); }

  // "Hey Atlas" (the hearing model sometimes writes Alice or Alas). Returns the words after it, or null.
  var WAKE_RE = /^[\s"'.,!?-]*(?:hey|hay|hi|hello|okay|ok|yo)[\s,.!?-]+(?:atlas|atlass|atlus|adlas|alas|alice|at\s+las|at\s+lass|a\s+atlas)\b[\s,.!?:;-]*([\s\S]*)$/i;
  // "Atlas, clip that" needs no "Hey": nobody has time for that when something happens on the screen.
  var CLIP_RE = /^[\s"'.,!?-]*(?:(?:hey|hay|hi|okay|ok|yo)[\s,.!?-]+)?(?:atlas|atlass|atlus|adlas|alas|alice|at\s+las[st]?)[\s,.!?:;-]+(?:(?:clip|click|clipped)\s+(?:that|this|it|dat)|clip ?back)[\s.!?]*$/i;
  T.clipMatch = function (text) { return CLIP_RE.test(String(text || "").slice(0, 80)); };
  T.wakeMatch = function (text) { var m = WAKE_RE.exec(String(text || "").slice(0, 400)); return m ? m[1].trim() : null; };
  function chime() {
    try {
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
      o.type = "sine"; o.frequency.setValueAtTime(660, t); o.frequency.setValueAtTime(880, t + 0.09);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.3);
    } catch (e) { /* optional */ }
  }
  function refreshState() {
    var s;
    if (!T.on) s = "off";
    else if (T.wakeOnly) s = processing ? "transcribing" : speaking ? "hearing" : "waiting";
    else if (processing) s = "transcribing";
    else if (A.busy) s = "thinking";
    else if (V.isBusy()) s = "speaking";
    else if (speaking) s = "hearing";
    else s = "listening";
    setState(s);
  }
  function resetCapture() { pre = []; chunks = []; speaking = false; loud = 0; quiet = 0; speechMs = 0; totalMs = 0; }

  function rmsOf(d) { var s = 0; for (var i = 0; i < d.length; i++) s += d[i] * d[i]; return Math.sqrt(s / d.length); }

  function onAudio(e) {
    var d = e.inputBuffer.getChannelData(0);
    perBufMs = d.length / ctx.sampleRate * 1000;
    if (!listening()) { micLevel = 0; if (speaking || pre.length || chunks.length) { if (speaking) { if (!T.wakeOnly) A.typing(false); } resetCapture(); } return; }
    var rms = rmsOf(d), copy = new Float32Array(d);
    micLevel = Math.max(0, Math.min(1, (rms - noise * 1.5) / 0.1));
    if (!speaking) {
      var thr = Math.max(0.02, noise * 3);
      if (rms > thr) loud++; else { loud = 0; noise = noise * 0.96 + rms * 0.04; }
      pre.push(copy); if (pre.length > 4) pre.shift();
      if (loud >= 2) { speaking = true; chunks = pre.slice(); pre = []; speechMs = 0; quiet = 0; totalMs = 0; lastHeard = now(); if (!T.wakeOnly) A.typing(true); }
    } else {
      chunks.push(copy); totalMs += perBufMs;
      if (rms > Math.max(0.015, noise * 2.5)) { speechMs += perBufMs; quiet = 0; } else quiet += perBufMs;
      if (quiet >= SILENCE_MS || totalMs >= (T.wakeOnly ? WAKE_MAX_MS : MAX_MS)) finishUtterance();
    }
  }

  function downsample(data, rate) {
    if (rate === TARGET_RATE) return data;
    var ratio = rate / TARGET_RATE, n = Math.floor(data.length / ratio), out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var a = Math.floor(i * ratio), b = Math.min(data.length, Math.floor((i + 1) * ratio)), s = 0;
      for (var j = a; j < b; j++) s += data[j];
      out[i] = b > a ? s / (b - a) : 0;
    }
    return out;
  }
  function wavOf(samples) {
    var n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    function str(o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); }
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, TARGET_RATE, true); v.setUint32(28, TARGET_RATE * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) { var x = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true); }
    return new Blob([buf], { type: "audio/wav" });
  }

  function finishUtterance() {
    var enough = speechMs >= MIN_SPEECH_MS, quietBufs = Math.floor(Math.max(0, quiet - 250) / perBufMs);
    var parts = chunks.slice(0, Math.max(1, chunks.length - quietBufs));
    var rate = ctx.sampleRate;
    var wakeMode = T.wakeOnly;
    resetCapture(); if (!wakeMode) A.typing(false);
    if (!enough) return;
    var len = 0; parts.forEach(function (p) { len += p.length; });
    var all = new Float32Array(len), o = 0; parts.forEach(function (p) { all.set(p, o); o += p.length; });
    processing = true; refreshState();
    fetch("/api/voice/listen", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "audio/wav" }, body: wavOf(downsample(all, rate)) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ("Error " + r.status)); return j; }); })
      .then(function (j) {
        fails = 0; T.error = "";
        processing = false; holdUntil = now() + 200;
        var text = String(j.text || "").trim();
        if (!text) { changed(); refreshState(); return; }
        if (wakeMode) {
          if (!T.wakeOnly) return; // talking was started by hand while this was being heard
          if (T.clipMatch(text)) return A.send("Atlas, clip that.", { spoken: true }).catch(function (e) { T.error = e.message; changed(); }); // and goes on waiting
          var rest = T.wakeMatch(text);
          if (rest === null) return; // ordinary talk in the room: ignored, nothing kept
          setWakeOnly(false); chime();
          if (rest.split(/\s+/).filter(Boolean).length >= 2) return A.send(rest, { spoken: true }).catch(function (e) { T.error = e.message; changed(); });
          holdUntil = now() + 500; return;
        }
        if (T.clipMatch(text)) text = "Atlas, clip that.";
        return A.send(text, { spoken: true }).catch(function (e) { T.error = e.message; changed(); });
      })
      .catch(function (e) {
        processing = false; holdUntil = now() + 500; T.error = e.message; fails++; changed();
        if (fails >= 4) { T.error = "Stopped after repeated errors: " + e.message; T.stop(); }
      })
      .then(refreshState);
  }

  function lockScreen() {
    try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (l) { lock = l; }).catch(function () {}); } catch (e) { /* optional */ }
  }

  T.start = function (opts) {
    if (T.on) return Promise.resolve();
    var asWake = !!(opts && opts.wakeOnly);
    T.error = ""; changed();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      T.error = "This page can't use the microphone. On the phone, open Atlas from its https address.";
      changed(); return Promise.reject(new Error(T.error));
    }
    return V.refresh().then(function (s) {
      if (!s || !s.ready) throw new Error(s && s.installed === false ? "Voice isn't set up yet. On the PC, run setup-voice.bat and restart Atlas." : "The voice isn't ready yet.");
      if (!s.hearing || !s.hearing.ready) throw new Error("Hearing isn't ready" + (s.hearing && s.hearing.error ? ": " + s.hearing.error : " yet. Give it a minute, or run setup-voice.bat."));
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    }).then(function (s) {
      stream = s;
      var AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
      src = ctx.createMediaStreamSource(s);
      proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = onAudio;
      src.connect(proc); proc.connect(ctx.destination); // the output stays silent; it is only needed so the browser keeps calling us
      resetCapture(); noise = 0.01; processing = false; fails = 0; holdUntil = now() + 300;
      T.on = true; T.wakeOnly = asWake; V.forceOn = !asWake; lastHeard = now();
      timer = setInterval(function () {
        if (T.on && !T.wakeOnly && T.wake) {
          if (A.busy || V.isBusy() || speaking || processing) lastHeard = now();
          else if (now() - lastHeard > WAKE_IDLE_MS) setWakeOnly(true); // quiet for a while: go back to waiting for "Hey Atlas"
        }
        refreshState();
      }, 150);
      lockScreen();
      return ctx.resume();
    }).then(function () { refreshState(); changed(); }).catch(function (e) {
      var m = e && e.name === "NotAllowedError" ? "The microphone is blocked. Allow it in the browser's site settings, then try again." : (e && e.message) || "Couldn't start the microphone.";
      T.error = m; T.stop(true); changed(); throw new Error(m);
    });
  };

  T.stop = function (keepError) {
    T.on = false; T.wakeOnly = false; V.forceOn = false; clearInterval(timer);
    try { if (proc) { proc.onaudioprocess = null; proc.disconnect(); } } catch (e) { /* ignore */ }
    try { if (src) src.disconnect(); } catch (e) { /* ignore */ }
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
    try { if (ctx) ctx.close(); } catch (e) { /* ignore */ }
    try { if (lock) lock.release(); } catch (e) { /* ignore */ }
    proc = src = stream = ctx = lock = null; processing = false;
    if (speaking && !T.wakeOnly) A.typing(false);
    resetCapture(); V.stop();
    if (!keepError) T.error = T.error || "";
    setState("off"); changed();
  };

  // "Hey Atlas" on or off (remembered on this device). While on, the microphone waits quietly for the phrase;
  // everything else it hears is turned into text on the PC only to look for the phrase, then thrown away.
  T.setWake = function (on) {
    T.wake = !!on;
    try { localStorage.setItem("atlas.wake", T.wake ? "1" : "0"); } catch (e) { /* optional */ }
    if (T.wake && !T.on) return T.start({ wakeOnly: true });
    if (!T.wake && T.on && T.wakeOnly) T.stop();
    changed(); return Promise.resolve();
  };
  // Talk button while waiting for the phrase: start talking right now.
  T.talkNow = function () { if (T.on && T.wakeOnly) { setWakeOnly(false); chime(); refreshState(); } };
  // End button: with "Hey Atlas" on, go back to waiting for it instead of closing the microphone.
  T.endTalk = function () {
    if (T.wake && T.on) { V.stop(); if (A.busy) A.stop(); resetCapture(); setWakeOnly(true); refreshState(); } else T.stop();
  };

  // Tap to interrupt: stop Atlas talking (or thinking) and go back to listening.
  T.interrupt = function () {
    V.stop();
    if (A.busy) A.stop();
    holdUntil = now() + 300;
    refreshState();
  };

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && T.on) { if (ctx && ctx.state !== "running") ctx.resume().catch(function () {}); lockScreen(); }
  });

  window.AtlasTalk = T;
})();
