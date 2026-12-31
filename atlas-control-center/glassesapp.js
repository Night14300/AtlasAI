"use strict";
// The glasses web app (README 92, plan in ../GLASSES_PLAN.md): Atlas's HUD as a Meta web app on the glasses.
// The glasses aren't on the tailnet, so this is the one part of Atlas meant for the public Funnel address
// (/glasses-app/, added to the Funnel only with the person's OK). Everything here is either a page with no
// personal data in it, or needs the web app's key:
//   GET  /glasses-app/...              the page and its files (public/glasses-app/), no data, no key
//   POST /glasses-app/api/pair/start   the page asks for a 6-digit code to show on the glasses
//   POST /glasses-app/api/pair/check   the page asks whether that code was typed on the phone; gets its key once
//   GET  /glasses-app/api/feed         the HUD data (hud.js feed) as JSON, with what each question offers
//   GET  /glasses-app/api/events       a stream that says when the HUD changed (the same one /hud/events uses)
//   POST /glasses-app/api/answer       {ping, choice, confirm}: answer a question or approval from the glasses
//   POST /glasses-app/api/home         {entity, confirm}: switch one of the Home page's devices (README 93)
//   POST /glasses-app/api/music        {cmd}: Spotify play/pause/next/prev/vup/vdn from the Now playing page
//   POST /glasses-app/api/ask          {text}: a question dictated on the glasses (README 95); waits for Atlas's answer
//   POST /glasses-app/api/voice        {text}: one piece of that answer as a WAV in Atlas's voice (README 96)
// The key is long and random, stored only as a hash, and the page keeps it in the glasses' browser storage (never
// in the address, never in a cookie). Pairing again from the phone replaces it at once. A valid key always works;
// wrong keys and wrong codes are slowed down. Approvals that reach outside people or code (Composio's red actions,
// calls, new tools) need confirm:true, the glasses' second tap; saying no never does.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const PAIR_MS = 5 * 60 * 1000, WINDOW = 5 * 60 * 1000, MAX_BAD = 10, MAX_PENDING = 5, MAX_STARTS = 30;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".ttf": "font/ttf", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
const SAFE = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "SAMEORIGIN" };

module.exports = function createGlassesApp(o) {
  // o.file (state), o.dir (the page's files), o.shared {name: path} (files served from elsewhere, e.g. holo.js), o.log(kind, text),
  // o.feed(), o.pings(), o.answer(id, choice) -> {code, error, ping}, o.addClient(res) / o.dropClient(res) (the HUD event stream),
  // o.settings() -> the "hud" settings section, o.now(), and for the extra pages (G3): o.lastReply() -> {tag, text, ts},
  // o.seenFeeds() -> the heartbeat's feed snapshots, o.hub() -> hub.view(),
  // o.home {configured(), states(), act(entity, service), tier(domain, service)} and o.homeOn() (Home Assistant),
  // o.run(slug, args, opts) -> gateway.execute and o.musicOn() -> Spotify is connected
  // o.ask(text, waitSeconds) -> {text, speech}: a dictated question, asked in chat like a Visor question (README 95)
  // o.voice(text) -> {wav}: Atlas's voice for a piece of that answer (README 96)
  const now = () => (o.now ? o.now() : Date.now());
  let st = { key: null };
  try { st = Object.assign(st, JSON.parse(fs.readFileSync(o.file, "utf8"))); } catch (e) { /* not paired yet */ }
  const save = () => { try { fs.writeFileSync(o.file + ".tmp", JSON.stringify(st)); fs.renameSync(o.file + ".tmp", o.file); } catch (e) { console.warn("Could not save the glasses web app state: " + e.message); } };
  const pending = new Map(); // sha(pair id) -> { code, at, key }
  const bad = [], badCodes = [], starts = [];
  const prune = (list) => { const t = now(); while (list.length && t - list[0] > WINDOW) list.shift(); return list; };
  const tidy = () => { const t = now(); for (const [k, v] of pending) if (t - v.at > PAIR_MS) pending.delete(k); };

  /* ---- the key ---- */
  function keyOf(req) { const h = String(req.headers.authorization || ""); return /^Bearer\s+\S+$/i.test(h) ? h.replace(/^Bearer\s+/i, "").trim() : ""; }
  // 200 for the right key (always, so strangers can't lock the glasses out), else 401, or 429 after many wrong ones.
  function check(req) {
    const k = keyOf(req);
    if (k && st.key && st.key.hash) { const a = Buffer.from(sha(k)), b = Buffer.from(st.key.hash); if (a.length === b.length && crypto.timingSafeEqual(a, b)) return 200; }
    bad.push(now()); return prune(bad).length > MAX_BAD ? 429 : 401;
  }
  function used() { if (st.key && now() - (st.key.lastUsed || 0) > 60000) { st.key.lastUsed = now(); save(); } }

  /* ---- pairing (the phone side is pair(code, who), called by a paired device's route) ---- */
  function startPair() {
    tidy();
    if (prune(starts).length >= MAX_STARTS) return null;
    starts.push(now());
    while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
    const used = new Set([...pending.values()].map((v) => v.code));
    let code; do { code = String(crypto.randomInt(0, 1000000)).padStart(6, "0"); } while (used.has(code));
    const pair = crypto.randomBytes(32).toString("hex");
    pending.set(sha(pair), { code, at: now(), key: null });
    return { pair, code, expires: now() + PAIR_MS };
  }
  function checkPair(pair) {
    tidy();
    const id = sha(String(pair || "")), p = pending.get(id);
    if (!p) return { gone: true };
    if (!p.key) return { waiting: true };
    pending.delete(id); return { key: p.key };
  }
  function pair(code, who) {
    tidy();
    if (prune(badCodes).length >= MAX_BAD) throw Object.assign(new Error("Too many wrong codes. Wait a few minutes."), { status: 429 });
    const c = String(code || "").replace(/\D/g, "");
    const hit = c.length === 6 ? [...pending.values()].find((v) => v.code === c && !v.key) : null;
    if (!hit) { badCodes.push(now()); throw Object.assign(new Error("That code isn't showing on the glasses (codes last 5 minutes). Open the web app on the glasses to get a new one."), { status: 400 }); }
    const key = "atlasweb-" + crypto.randomBytes(32).toString("hex");
    hit.key = key;
    st.key = { hash: sha(key), created: now(), lastUsed: 0, by: String(who || "the phone").slice(0, 60) };
    save();
    o.log("glasses", "The glasses web app was paired from " + st.key.by + ". Any earlier pairing stopped working.");
    return view();
  }
  function unpair(who) { st.key = null; save(); pending.clear(); o.log("glasses", "The glasses web app was unpaired from " + String(who || "the phone").slice(0, 60) + "."); return view(); }
  function view() { return { paired: !!(st.key && st.key.hash), created: st.key ? st.key.created : 0, lastUsed: st.key ? st.key.lastUsed || 0 : 0, by: st.key ? st.key.by : null }; }

  /* ---- what the glasses get ---- */
  // Approvals that reach outside people or code: Composio's red actions, calls (reservations), new tools.
  const needsConfirm = (p) => !!(p && (p.composioApproval || p.reservationId || p.draftId || p.deskJob || p.deskStep));
  const isNo = (choice) => /^(decline|no|not now|wrong|cancel|deny|reject)$/i.test(String(choice || "").trim());
  // Extra pages (G3): Atlas's state for the Core page, the next two days for Today, connections for Health.
  const EMO = ["calm", "neutral", "happy", "excited", "curious", "sad", "angry", "anxious"];
  const firstLine = (t) => String(t || "").replace(/^\s*\[state:[a-z_]+\]\s*/i, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0].slice(0, 90);
  function core(f) {
    const hl = f.health || {}, r = o.lastReply ? o.lastReply() : null, t = now();
    if (!hl.on) return { state: "offline", doing: "Atlas is switched off." };
    if (hl.status === "RESTING") return { state: "rest", doing: "Resting." };
    if (hl.status === "NO MODEL") return { state: "offline", doing: "No model is running." };
    if (hl.step === "CHAT") return { state: "thinking", doing: "Answering you" };
    if (hl.step === "WORK SESSION" || (hl.beat && hl.beat.running)) return { state: "thinking", doing: hl.task || "Working" };
    if (r && EMO.indexOf(r.tag) >= 0 && t - (r.ts || 0) < 10 * 60000) return { state: r.tag, doing: firstLine(r.text) || "Here when you need me." };
    return { state: "calm", doing: hl.task && hl.task !== "Idle" ? hl.task : "Here when you need me." };
  }
  function today(f) {
    const seen = o.seenFeeds ? o.seenFeeds() : {}, evs = [], keys = new Set(), leave = {};
    (f.notes || []).forEach((n) => { const m = /^Leave for (.+)$/.exec(n.t || ""); if (m) leave[m[1]] = n.m; });
    Object.keys(seen).forEach((k) => {
      const x = seen[k]; if (!x || x.toolkit !== "googlecalendar" || !Array.isArray(x.rows)) return;
      x.rows.forEach((r) => {
        if (!r.summary) return; const id = r.summary + "|" + (r._at || 0); if (keys.has(id)) return; keys.add(id);
        const e = { t: String(r.summary).slice(0, 90), at: r._at || 0, allDay: !!r._allDay, place: r.location ? String(r.location).replace(/\s+/g, " ").slice(0, 80) : "" };
        if (leave[e.t]) e.leave = leave[e.t];
        evs.push(e);
      });
    });
    const d0 = new Date(now()); d0.setHours(0, 0, 0, 0); const from = d0.getTime(), to = from + 2 * 864e5;
    return evs.filter((e) => e.at >= from && e.at < to).sort((a, b) => (b.allDay - a.allDay) || a.at - b.at).slice(0, 24);
  }
  function conn() {
    try { const v = o.hub ? o.hub() : null; if (!v) return null; const live = v.services.filter((x) => x.mode === "hub" && x.state === "active").length;
      return { hub: live, total: v.services.length, backup: !!v.backup, signedOut: v.services.filter((x) => x.state === "expired").map((x) => x.name) }; } catch (e) { return null; }
  }
  /* ---- Home (Home Assistant) ---- */
  // The tiles: the entities named in hud.homeDevices, or else the first few lights, switches, thermostats, locks...
  // Read at most every 20 s while the page is watched; the glasses can only switch the entities on their tiles.
  const HOME_ORDER = ["light", "switch", "fan", "climate", "lock", "cover", "media_player", "input_boolean", "scene", "script"];
  let homeCache = { at: 0, devices: [], error: "" }, homeBusy = false;
  function pickDevices(all) {
    const want = (o.settings() || {}).homeDevices;
    if (Array.isArray(want) && want.length) return want.map((id) => all.find((e) => e.id === id)).filter(Boolean).slice(0, 8);
    return all.filter((e) => HOME_ORDER.indexOf(e.id.split(".")[0]) >= 0 && e.state !== "unavailable")
      .sort((a, b) => HOME_ORDER.indexOf(a.id.split(".")[0]) - HOME_ORDER.indexOf(b.id.split(".")[0])).slice(0, 6);
  }
  function refreshHome(force) {
    if (homeBusy || (!force && Date.now() - homeCache.at < 20000)) return Promise.resolve();
    homeBusy = true;
    return Promise.resolve().then(() => o.home.states()).then((all) => { homeCache = { at: Date.now(), devices: pickDevices(all || []), error: "" }; },
      (e) => { homeCache = Object.assign({}, homeCache, { at: Date.now(), error: String(e && e.message || e).slice(0, 140) }); }).then(() => { homeBusy = false; });
  }
  // What a tap on a tile does. Nothing for sensors and thermostats (ask Atlas instead).
  function tapService(d) {
    const dom = d.id.split(".")[0], on = /^(on|open|opening|playing|unlocked|heat|cool|auto)$/.test(d.state);
    if (dom === "lock") return d.state === "locked" ? "unlock" : "lock";
    if (dom === "cover") return on ? "close_cover" : "open_cover";
    if (dom === "media_player") return "media_play_pause";
    if (dom === "scene" || dom === "script") return "turn_on";
    if (["light", "switch", "fan", "input_boolean"].indexOf(dom) >= 0) return "toggle";
    return "";
  }
  function homeView() {
    if (!o.home || !o.homeOn || !o.homeOn()) return { on: false };
    if (!o.home.configured()) return { on: true, configured: false };
    refreshHome();
    return { on: true, configured: true, error: homeCache.error, at: homeCache.at,
      devices: homeCache.devices.map((d) => { const dom = d.id.split(".")[0], svc = tapService(d); return Object.assign({}, d, { domain: dom, tap: svc, confirm: !!svc && o.home.tier(dom, svc) === "approve" }); }) };
  }
  async function homeTap(b) {
    const H = o.settings() || {};
    if (H.allowControls === false) return { code: 403, error: "Controls from the glasses are turned off (hud.allowControls)." };
    if (!o.home || !o.homeOn || !o.homeOn() || !o.home.configured()) return { code: 409, error: "Home Assistant isn't set up." };
    const id = String((b && b.entity) || ""), d = homeCache.devices.find((x) => x.id === id);
    if (!d) return { code: 404, error: "That device isn't on the Home page." };
    const dom = id.split(".")[0], svc = tapService(d);
    if (!svc) return { code: 400, error: "Ask Atlas to change this one." };
    const ok2 = o.home.tier(dom, svc) === "approve";
    if (ok2 && (b && b.confirm) !== true) return { code: 428, error: "Tap again to confirm.", needConfirm: true, label: svc.replace(/_/g, " ") + " " + d.name };
    try { await o.home.act(id, svc); } catch (e) { return { code: 502, error: String(e && e.message || e).slice(0, 160) }; }
    o.log("home", "Did " + svc.replace(/_/g, " ") + " " + d.name + " from the glasses web app" + (ok2 ? " (confirmed with a second tap)" : "") + ".");
    await refreshHome(true);
    return { code: 200, ok: true, home: homeView() };
  }

  /* ---- Now playing (Spotify through the gateway) ---- */
  // Read only while the Now playing page asks (?music=1), at most every 10 s, so it doesn't eat the call limits.
  let music = { at: 0 }, musicBusy = false;
  const pick = (d) => (d && d.data && (d.data.item !== undefined || d.data.is_playing !== undefined) ? d.data : d) || {};
  function refreshMusic(force) {
    if (musicBusy || (!force && Date.now() - music.at < 10000)) return Promise.resolve();
    musicBusy = true;
    return Promise.resolve().then(() => o.run("SPOTIFY_GET_PLAYBACK_STATE", {}, { maxTier: "green", source: "hud" })).then((r) => {
      if (!r || !r.ok) { music = Object.assign({}, music, { at: Date.now(), error: String((r && r.error) || "Couldn't read Spotify.").slice(0, 140) }); return; }
      const d = pick(r.data), it = d.item || null, dev = d.device || {};
      music = { at: Date.now(), error: "", playing: !!d.is_playing, title: it ? String(it.name || "").slice(0, 90) : "",
        artist: it ? String(((it.artists || [])[0] || {}).name || (it.show && it.show.name) || "").slice(0, 80) : "",
        device: String(dev.name || "").slice(0, 60), vol: Number.isFinite(dev.volume_percent) ? dev.volume_percent : null,
        pos: Number(d.progress_ms) || 0, dur: it ? Number(it.duration_ms) || 0 : 0 };
    }, (e) => { music = Object.assign({}, music, { at: Date.now(), error: String(e && e.message || e).slice(0, 140) }); }).then(() => { musicBusy = false; });
  }
  function musicView(watch) {
    if (!o.run || !o.musicOn || !o.musicOn()) return { on: false };
    if (watch) refreshMusic();
    return Object.assign({ on: true }, music);
  }
  const MUSIC = { play: "SPOTIFY_START_RESUME_PLAYBACK", pause: "SPOTIFY_PAUSE_PLAYBACK", next: "SPOTIFY_SKIP_TO_NEXT", prev: "SPOTIFY_SKIP_TO_PREVIOUS", vup: "SPOTIFY_SET_PLAYBACK_VOLUME", vdn: "SPOTIFY_SET_PLAYBACK_VOLUME" };
  async function musicCmd(b) {
    const H = o.settings() || {}, cmd = String((b && b.cmd) || "");
    if (H.allowControls === false) return { code: 403, error: "Controls from the glasses are turned off (hud.allowControls)." };
    if (!Object.prototype.hasOwnProperty.call(MUSIC, cmd)) return { code: 400, error: "Unknown control." };
    if (!o.run || !o.musicOn || !o.musicOn()) return { code: 409, error: "Spotify isn't connected." };
    let args = {};
    if (cmd === "vup" || cmd === "vdn") { const v = Number.isFinite(music.vol) ? music.vol : 50; args = { volume_percent: Math.max(0, Math.min(100, v + (cmd === "vup" ? 10 : -10))) }; }
    const r = await o.run(MUSIC[cmd], args, { maxTier: "yellow", source: "user" });
    if (!r || !r.ok) return { code: 502, error: String((r && r.error) || "Spotify didn't answer.").slice(0, 160) };
    o.log("music", "Spotify " + { play: "play", pause: "pause", next: "next track", prev: "previous track", vup: "volume up", vdn: "volume down" }[cmd] + " from the glasses web app.");
    if (args.volume_percent != null) music.vol = args.volume_percent;
    await new Promise((ok) => setTimeout(ok, o.musicSettleMs == null ? 600 : o.musicSettleMs)); // Spotify takes a moment to change
    await refreshMusic(true);
    return { code: 200, ok: true, music: musicView(false) };
  }

  // Ask (README 95): words from Meta's dictation become a chat message; one question at a time from the glasses.
  let asking = false, lastSpeech = "", lastSpeechAt = 0;
  async function ask(b) {
    const H = o.settings() || {};
    if (H.allowAsk === false || !o.ask) return { code: 403, error: "Asking from the glasses is turned off (hud.allowAsk in atlas-settings.json)." };
    const text = String((b && b.text) || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    if (!text) return { code: 400, error: "I didn't catch anything." };
    if (text.length > 1000) return { code: 413, error: "That's too long for one question." };
    if (asking) return { code: 409, error: "I'm still answering your last question." };
    asking = true;
    try {
      const r = await o.ask(text, Math.min(300, Math.max(5, Number(H.askWaitSeconds) || 60)));
      const speech = H.speakAnswers === false ? "" : String(r.speech || "").slice(0, 1200);
      lastSpeech = speech; lastSpeechAt = now();
      return { code: 200, ok: true, text: String(r.text || ""), speech };
    } finally { asking = false; }
  }

  // Atlas's voice only reads the last answer, so the key can't be used to make it say anything else.
  async function voiceClip(b) {
    const H = o.settings() || {};
    if (H.atlasVoice === false || H.speakAnswers === false || !o.voice) return { code: 403, error: "Atlas's voice is off for the glasses." };
    const text = String((b && b.text) || "").replace(/\s+/g, " ").trim();
    const norm = (x) => x.replace(/\s+/g, " ").trim();
    if (!text || text.length > 600 || !lastSpeech || now() - lastSpeechAt > 10 * 60 * 1000 || norm(lastSpeech).indexOf(text) < 0) return { code: 400, error: "That isn't part of the last answer." };
    try { const r = await o.voice(text); return { code: 200, wav: r.wav }; }
    catch (e) { return { code: e && e.code === 429 ? 429 : 503, error: "Atlas's voice isn't available." }; }
  }
  const H0 = () => o.settings() || {};
  function feed(opts) {
    const f = o.feed(), pings = o.pings() || [];
    f.notes = (f.notes || []).map((n) => {
      if (!n.ping) return n;
      const p = pings.find((x) => x.id === n.ping && x.status === "open");
      return p ? Object.assign({}, n, { ask: { options: (p.options || []).slice(0, 4), confirm: needsConfirm(p), detail: String(p.detail || p.text || "").slice(0, 400) } }) : Object.assign({}, n, { ping: null });
    });
    f.glasses = { ask: H0().allowAsk !== false && !!o.ask, speak: H0().speakAnswers !== false, voice: H0().atlasVoice !== false && !!o.voice, core: core(f), today: today(f), conn: conn(), home: homeView(), music: musicView(!!(opts && opts.music)) };
    return f;
  }
  function answer(b, who) {
    const H = o.settings() || {};
    if (H.allowAnswers === false) return { code: 403, error: "Answering from the glasses is turned off (hud.allowAnswers in atlas-settings.json)." };
    const id = String((b && b.ping) || ""), choice = String((b && b.choice) || "");
    const p = (o.pings() || []).find((x) => x.id === id);
    if (!p) return { code: 404, error: "That question is gone." };
    if (needsConfirm(p) && !isNo(choice) && (b && b.confirm) !== true) return { code: 428, error: "Tap again to confirm.", needConfirm: true, label: p.actionLabel || p.text };
    const r = o.answer(id, choice);
    if (r.code === 200) o.log("hud", "Answered \"" + choice + "\" on the glasses web app" + (needsConfirm(p) && !isNo(choice) ? " (confirmed with a second tap)" : "") + ": " + String(p.actionLabel || p.text || "").slice(0, 120));
    return r.code === 200 ? { code: 200, ok: true } : { code: r.code, error: r.error };
  }

  /* ---- http ---- */
  function json(res, code, obj, extra) { res.writeHead(code, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, SAFE, extra || {})); res.end(JSON.stringify(obj)); }
  function body(req, res, fn) {
    const chunks = []; let size = 0, dead = false;
    req.on("data", (c) => { size += c.length; if (size > 4096) { dead = true; json(res, 413, { error: "Too large." }); req.destroy(); return; } chunks.push(c); });
    req.on("end", () => { if (dead) return; let b; try { b = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch (e) { return json(res, 400, { error: "Bad JSON." }); } fn(b && typeof b === "object" ? b : {}); });
  }
  function file(req, res, p) {
    if (req.method !== "GET" && req.method !== "HEAD") { req.resume(); return json(res, 405, { error: "Use GET." }); }
    if (p === "/glasses-app") { res.writeHead(301, Object.assign({ Location: "/glasses-app/" }, SAFE)); return res.end(); }
    let rel; try { rel = decodeURIComponent(p.slice("/glasses-app/".length)) || "index.html"; } catch (e) { return json(res, 400, { error: "Bad address." }); }
    const root = path.resolve(o.dir), shared = o.shared && Object.prototype.hasOwnProperty.call(o.shared, rel) ? path.resolve(o.shared[rel]) : null, f = shared || path.resolve(root, rel);
    if (!shared && !f.startsWith(root + path.sep) || !TYPES[path.extname(f).toLowerCase()] || rel.split(/[\\/]/).some((s) => s.startsWith("."))) return json(res, 404, { error: "Not found" });
    fs.readFile(f, (err, buf) => {
      if (err) return json(res, 404, { error: "Not found" });
      res.writeHead(200, Object.assign({ "Content-Type": TYPES[path.extname(f).toLowerCase()], "Cache-Control": "no-cache", "Content-Security-Policy": CSP }, SAFE));
      res.end(req.method === "HEAD" ? undefined : buf);
    });
  }
  function route(req, res, p) {
    const H = o.settings() || {};
    if (H.on === false || H.webApp === false) { req.resume(); return json(res, 403, { error: "The glasses web app is turned off (hud.on / hud.webApp in atlas-settings.json)." }); }
    if (!p.startsWith("/glasses-app/api/")) return file(req, res, p);
    if (req.method === "POST" && p === "/glasses-app/api/pair/start") { req.resume(); const s = startPair(); return s ? json(res, 200, s) : json(res, 429, { error: "Too many pairing codes. Wait a few minutes." }); }
    if (req.method === "POST" && p === "/glasses-app/api/pair/check") return body(req, res, (b) => { const r = checkPair(b.pair); json(res, r.gone ? 404 : 200, r.gone ? { error: "This code ran out. Showing a new one." } : r); });
    const c = check(req);
    if (c !== 200) { req.resume(); return json(res, c, { error: c === 429 ? "Too many wrong keys. Wait a few minutes." : "Not paired.", pair: true }); }
    used();
    if (req.method === "GET" && p === "/glasses-app/api/feed") return json(res, 200, feed({ music: /[?&]music=1(&|$)/.test(req.url || "") }));
    if (req.method === "GET" && p === "/glasses-app/api/events") {
      res.writeHead(200, Object.assign({ "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" }, SAFE));
      res.write("retry: 3000\nevent: hud\ndata: " + JSON.stringify({ v: o.feed().v }) + "\n\n");
      o.addClient(res); req.on("close", () => o.dropClient(res));
      return;
    }
    if (req.method === "POST" && p === "/glasses-app/api/answer") return body(req, res, (b) => { const r = answer(b); const code = r.code; delete r.code; json(res, code, r); });
    const later = (fn) => body(req, res, (b) => fn(b).then((r) => { const code = r.code; delete r.code; json(res, code, r); }, (e) => json(res, 500, { error: String(e && e.message || e).slice(0, 160) })));
    if (req.method === "POST" && p === "/glasses-app/api/home") return later(homeTap);
    if (req.method === "POST" && p === "/glasses-app/api/music") return later(musicCmd);
    if (req.method === "POST" && p === "/glasses-app/api/ask") return later(ask);
    if (req.method === "POST" && p === "/glasses-app/api/voice") return body(req, res, (b) => voiceClip(b).then((r) => {
      if (r.code !== 200) return json(res, r.code, { error: r.error });
      res.writeHead(200, Object.assign({ "Content-Type": "audio/wav", "Content-Length": r.wav.length, "Cache-Control": "no-store" }, SAFE)); res.end(r.wav);
    }));
    req.resume(); return json(res, 404, { error: "Not found" });
  }

  return { route, pair, unpair, view, _needsConfirm: needsConfirm };
};
