"use strict";
// Atlas speaking through a Cast speaker at home (README 85). announce(text, kind) makes the clip with Atlas's own voice,
// serves it once on the home network and has the speaker play it.
//  - The clip server listens only on the home network address (never Tailscale), serves only /clip/<random>.wav, and each
//    clip disappears after it is fetched a few times or after two minutes. The main Atlas server stays on this PC only.
//  - Kinds: leaveBy, morning, reminders (each can be switched off in settings.speaker.announce) and "ask" (the person
//    asked in chat). Quiet hours hold everything but "ask"; if the speaker is busy with music it is left alone unless
//    interruptMusic is on. One clip at a time; a second waits for the first.
const http = require("http"), crypto = require("crypto");
const cast = require("./cast");

module.exports = function createSpeaker(o) {
  // o.settings() -> settings.speaker; o.say(text) -> Promise<{wav}>; o.log(text); o.now(); o.find/o.play/o.lan (tests)
  const S = () => o.settings() || {};
  const now = o.now || Date.now;
  const find = o.find || cast.find, play = o.play || cast.play, lan = o.lan || cast.lanAddress;
  const clips = new Map(); // id -> {wav, until, hits}
  let srv = null, srvHost = "", devices = [], foundAt = 0, last = null, queue = Promise.resolve(), busy = false;

  function hm(s) { const m = /^(\d{1,2}):(\d\d)$/.exec(String(s || "")); return m ? +m[1] * 60 + +m[2] : null; }
  function quiet(t) {
    const a = hm(S().quietStart), b = hm(S().quietEnd); if (a == null || b == null || a === b) return false;
    const d = new Date(t), m = d.getHours() * 60 + d.getMinutes();
    return a < b ? m >= a && m < b : m >= a || m < b;
  }
  function clipServer() {
    const host = S().lanHost || lan(), port = Number(S().clipPort) || 3009;
    if (!host) return Promise.reject(new Error("This PC isn't on a home network, so the speaker can't reach it."));
    if (srv && srvHost === host) return Promise.resolve(host + ":" + srv.address().port);
    if (srv) { try { srv.close(); } catch (e) { /* closed */ } srv = null; }
    return new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => {
        const m = /^\/clip\/([a-f0-9]{32})\.wav$/.exec(req.url || ""), c = m && clips.get(m[1]);
        if (req.method !== "GET" || !c || c.until < now()) { res.writeHead(404); return res.end(); }
        if (++c.hits >= 4) setTimeout(() => clips.delete(m[1]), 30000); // the speaker may ask again while buffering
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": c.wav.length, "Cache-Control": "no-store" });
        res.end(c.wav);
      });
      s.on("error", (e) => reject(new Error("The speaker clip server couldn't start on port " + port + " (" + e.code + ").")));
      s.listen(port, host, () => { srv = s; srvHost = host; resolve(host + ":" + s.address().port); });
    });
  }
  async function discover() {
    devices = await find({ ms: 3000 }).catch(() => []);
    foundAt = now();
    return devices;
  }
  async function target() {
    const st = S();
    if (st.host) return { name: st.device || st.host, host: st.host, port: Number(st.port) || 8009 };
    if (!st.device) return null;
    let d = devices.find((x) => x.name === st.device);
    if (!d || now() - foundAt > 10 * 60000) { await discover(); d = devices.find((x) => x.name === st.device); }
    return d || null;
  }
  function wanted(kind) {
    const st = S(); if (!st.on || !st.device && !st.host) return "no speaker chosen";
    if (kind !== "ask" && kind !== "test" && st.announce && st.announce[kind] === false) return "switched off for " + kind;
    if (kind !== "ask" && kind !== "test" && quiet(now())) return "quiet hours";
    return null;
  }
  // Resolves {ok, skipped?, error?}. Never throws: a speaker problem must not stop a reminder or an alert elsewhere.
  function announce(text, kind) {
    kind = kind || "ask";
    const why = wanted(kind);
    if (why) return Promise.resolve({ ok: false, skipped: why });
    const job = queue.then(() => speakNow(String(text || "").replace(/\s+/g, " ").trim().slice(0, 600), kind));
    queue = job.catch(() => {});
    return job;
  }
  async function speakNow(text, kind) {
    if (!text) return { ok: false, error: "Nothing to say." };
    busy = true;
    try {
      const dev = await target();
      if (!dev) return note({ ok: false, error: "Couldn't find the speaker \"" + S().device + "\" on the network. Is it on and on the same Wi-Fi?" }, kind, text);
      const base = await clipServer();
      const v = await o.say(text);
      const id = crypto.randomBytes(16).toString("hex");
      clips.set(id, { wav: v.wav, until: now() + 120000, hits: 0 });
      const secs = Math.max(2, (v.wav.length - 44) / 32000); // 16 kHz, 16-bit mono
      const vol = Number(S().volume); // 0 = leave the speaker's volume as it is
      const r = await play(dev, "http://" + base + "/clip/" + id + ".wav", { seconds: secs, volume: vol > 0 ? vol / 100 : null, interrupt: !!S().interruptMusic || kind === "ask" || kind === "test", title: "Atlas" });
      clips.delete(id);
      return note(r, kind, text, dev.name);
    } catch (e) { return note({ ok: false, error: e.message }, kind, text); }
    finally { busy = false; }
  }
  function note(r, kind, text, name) {
    last = { at: now(), kind, ok: !!r.ok, text: text.slice(0, 160), device: name || S().device || "", error: r.error || "" };
    if (o.log) o.log(r.ok ? "Said on " + (name || "the speaker") + " (" + kind + "): " + text.slice(0, 120) : "Couldn't speak on the speaker (" + kind + "): " + (r.error || "unknown"));
    return r;
  }
  function view() {
    const st = S();
    return { settings: st, devices: devices.map((d) => ({ name: d.name, model: d.model })), foundAt, last, busy, quietNow: quiet(now()), lan: !!(st.lanHost || lan()) };
  }
  function stop() { if (srv) { try { srv.close(); } catch (e) { /* closed */ } srv = null; } }
  return { announce, discover, view, quiet, stop, clipCount: () => clips.size };
};
