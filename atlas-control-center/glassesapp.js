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
// The key is long and random, stored only as a hash, and the page keeps it in the glasses' browser storage (never
// in the address, never in a cookie). Pairing again from the phone replaces it at once. A valid key always works;
// wrong keys and wrong codes are slowed down. Approvals that reach outside people or code (Composio's red actions,
// calls, new tools) need confirm:true, the glasses' second tap; saying no never does.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const PAIR_MS = 5 * 60 * 1000, WINDOW = 5 * 60 * 1000, MAX_BAD = 10, MAX_PENDING = 5, MAX_STARTS = 30;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".ttf": "font/ttf", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
const SAFE = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "SAMEORIGIN" };

module.exports = function createGlassesApp(o) {
  // o.file (state), o.dir (the page's files), o.log(kind, text), o.feed(), o.pings(), o.answer(id, choice) -> {code, error, ping},
  // o.addClient(res) / o.dropClient(res) (the HUD event stream), o.settings() -> the "hud" settings section, o.now()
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
  const needsConfirm = (p) => !!(p && (p.composioApproval || p.reservationId || p.draftId));
  const isNo = (choice) => /^(decline|no|cancel|deny|reject)$/i.test(String(choice || "").trim());
  function feed() {
    const f = o.feed(), pings = o.pings() || [];
    f.notes = (f.notes || []).map((n) => {
      if (!n.ping) return n;
      const p = pings.find((x) => x.id === n.ping && x.status === "open");
      return p ? Object.assign({}, n, { ask: { options: (p.options || []).slice(0, 4), confirm: needsConfirm(p) } }) : Object.assign({}, n, { ping: null });
    });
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
    const root = path.resolve(o.dir), f = path.resolve(root, rel);
    if (!f.startsWith(root + path.sep) || !TYPES[path.extname(f).toLowerCase()] || rel.split(/[\\/]/).some((s) => s.startsWith("."))) return json(res, 404, { error: "Not found" });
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
    if (req.method === "GET" && p === "/glasses-app/api/feed") return json(res, 200, feed());
    if (req.method === "GET" && p === "/glasses-app/api/events") {
      res.writeHead(200, Object.assign({ "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", "Connection": "keep-alive", "X-Accel-Buffering": "no" }, SAFE));
      res.write("retry: 3000\nevent: hud\ndata: " + JSON.stringify({ v: o.feed().v }) + "\n\n");
      o.addClient(res); req.on("close", () => o.dropClient(res));
      return;
    }
    if (req.method === "POST" && p === "/glasses-app/api/answer") return body(req, res, (b) => { const r = answer(b); const code = r.code; delete r.code; json(res, code, r); });
    req.resume(); return json(res, 404, { error: "Not found" });
  }

  return { route, pair, unpair, view, _needsConfirm: needsConfirm };
};
