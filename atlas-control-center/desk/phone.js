"use strict";
// The Android side of the Copilot (README 103). The phone app asks for work (a long poll, over Tailscale), Atlas never connects to the
// phone. It pairs with a code shown on the phone and typed into the control center on the PC; after that it has a key of its own that can do
// nothing but this. What the phone may not do is checked here and again in the app.
const fs = require("fs"), crypto = require("crypto"); const { MONEY } = require("./windows");
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex"), PAIR_MS = 5 * 60000;
const BLOCKED = /^(com\.android\.settings|com\.google\.android\.packageinstaller|com\.android\.packageinstaller|com\.google\.android\.permissioncontroller|com\.android\.permissioncontroller|com\.android\.vending|com\.termux.*|org\.chromium\.webapk\..*|com\.atlas\.copilot|com\.android\.systemui|com\.samsung\.android\.(settings|app\.settings.*|spay.*)|com\.google\.android\.apps\.(walletnfcrel|authenticator2)|.*(bank|wallet|paypal|venmo|squareup\.cash|coinbase|bitwarden|onepassword|agilebits|lastpass|dashlane|keepass|authenticator|authy).*)$/i;
function offLimits(app, name, items) {
  if (!app) return "the phone's screen can't be read"; if (BLOCKED.test(app)) return (name || app) + " is off limits on the phone"; if (MONEY.test(name || "")) return "that looks like a bank or money app";
  if ((items || []).some((i) => /(^|[\s/.])[\w-]+\.ts\.net\b|\b127\.0\.0\.1|\blocalhost\b/i.test(i.name + " " + (i.value || "")) && /url|address|search|location/i.test((i.id || "") + " " + i.type))) return "that is Atlas's own page, and the buttons there are only for the person"; return "";
}
module.exports = function createPhone(o) {
  // o.file; o.on(); o.log(text); o.changed()
  let st = { hash: null, name: "", at: 0 }; try { st = Object.assign(st, JSON.parse(fs.readFileSync(o.file, "utf8"))); } catch (e) { /* not paired */ }
  const save = () => { try { fs.writeFileSync(o.file + ".tmp", JSON.stringify(st)); fs.renameSync(o.file + ".tmp", o.file); } catch (e) { console.warn("Could not save the Copilot phone: " + e.message); } };
  const pend = new Map(); let starts = [], bad = [], tries = [], seen = 0, poller = null, queue = [], n = 0; const wait = new Map();
  const online = () => !!st.hash && (!!poller || Date.now() - seen < 8000);
  function deliver() { if (!poller || !queue.length) return; const p = poller, c = queue.shift(); poller = null; seen = Date.now(); clearTimeout(p.timer); p.send(200, { cmd: c }); }
  function ask(what, x, ms) {
    if (!online()) return Promise.resolve({ ok: false, error: "The phone isn't connected. Open Atlas Copilot on it and switch it on." });
    return new Promise((done) => { const id = ++n, timer = setTimeout(() => { wait.delete(id); queue = queue.filter((c) => c.id !== id); done({ ok: false, error: "The phone didn't answer." }); }, ms || 20000); wait.set(id, (r) => { clearTimeout(timer); done(r); }); queue.push(Object.assign({ id, do: what }, x)); deliver(); });
  }
  const must = async (...a) => { const r = await ask(...a); if (!r.ok) throw new Error(String(r.error || "That didn't work on the phone.").slice(0, 200)); return r; };
  const authed = (h) => { const m = /^Bearer (atlasdesk-[0-9a-f]{64})$/.exec(String(h || "")); return !!(m && st.hash && crypto.timingSafeEqual(Buffer.from(sha(m[1])), Buffer.from(st.hash))); };
  function route(req, res, p) {
    const send = (c, x) => { if (res.writableEnded) return; res.writeHead(c, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }); res.end(JSON.stringify(x)); };
    if (req.method !== "POST") { req.resume(); return send(405, { error: "Use POST." }); } if (!o.on()) { req.resume(); return send(403, { error: "The Copilot is switched off on the PC." }); }
    const pairing = p.startsWith("/desk-phone/pair/"), good = !pairing && authed(req.headers.authorization), now = Date.now(); bad = bad.filter((t) => now - t < PAIR_MS);
    if (!pairing && !good) { req.resume(); if (bad.length >= 10) return send(429, { error: "Too many wrong keys. Wait a few minutes." }); bad.push(now); return send(401, { error: "Not paired" }); }
    const max = good ? 8e6 : 2000, chunks = []; let size = 0, dead = false;
    req.on("data", (c) => { size += c.length; if (size > max && !dead) { dead = true; send(413, { error: "Too large" }); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      if (dead) return; let b = {}; try { b = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") || {}; } catch (e) { return send(400, { error: "Not JSON" }); }
      if (p === "/desk-phone/pair/start") {
        starts = starts.filter((t) => now - t < PAIR_MS); for (const [k, v] of pend) if (now - v.at > PAIR_MS) pend.delete(k); if (starts.length >= 20 || pend.size >= 5) return send(429, { error: "Too many tries. Wait a few minutes." }); starts.push(now);
        const id = crypto.randomBytes(32).toString("hex"), code = String(crypto.randomInt(0, 1000000)).padStart(6, "0"); pend.set(id, { code, at: now, name: String(b.name || "Phone").replace(/[^\w .'-]/g, "").slice(0, 40) || "Phone", key: null }); return send(200, { id, code });
      }
      if (p === "/desk-phone/pair/check") { const x = pend.get(String(b.id || "")); if (!x || now - x.at > PAIR_MS) return send(410, { error: "That code is too old. Start again." }); if (!x.key) return send(200, { waiting: true }); pend.delete(String(b.id)); return send(200, { key: x.key }); }
      if (p === "/desk-phone/poll") {
        const was = online(); seen = now; if (poller) { clearTimeout(poller.timer); poller.send(200, {}); } const me = { send, timer: setTimeout(() => { if (poller === me) { poller = null; seen = Date.now(); } send(200, {}); }, 25000) }; poller = me;
        res.on("close", () => { if (poller === me) { clearTimeout(me.timer); poller = null; setTimeout(o.changed, 8500).unref(); } }); if (!was) o.changed(); return deliver();
      }
      if (p === "/desk-phone/result") { seen = now; const w = wait.get(Number(b.id)); if (w) { wait.delete(Number(b.id)); w(b); } return send(200, {}); }
      if (p === "/desk-phone/stop") { seen = now; if (o.onStop) o.onStop(); return send(200, {}); }
      send(404, { error: "Not found" });
    });
  }
  function pair(code) { // typed on the PC
    const now = Date.now(); tries = tries.filter((t) => now - t < PAIR_MS); if (tries.length >= 5) throw new Error("Too many wrong codes. Wait a few minutes."); const c = String(code || "").replace(/\D/g, ""), x = [...pend.values()].find((v) => !v.key && now - v.at < PAIR_MS && v.code === c);
    if (!x) { tries.push(now); throw new Error("That code is wrong or too old."); } x.key = "atlasdesk-" + crypto.randomBytes(32).toString("hex"); st = { hash: sha(x.key), name: x.name, at: now }; save(); o.log("Paired the phone " + x.name + " with the Copilot."); o.changed();
  }
  function unpair() { st = { hash: null, name: "", at: 0 }; save(); if (poller) { clearTimeout(poller.timer); poller.send(401, { error: "Not paired" }); poller = null; } o.changed(); }
  async function screen(shot) { const r = await must("screen", { shot: !!shot }, 25000), items = (Array.isArray(r.items) ? r.items : []).slice(0, 200).map((i) => ({ i: Number(i.i), type: String(i.type || "").slice(0, 20), name: String(i.name || "").replace(/\s+/g, " ").slice(0, 160), id: String(i.id || "").slice(0, 80), value: i.value == null ? undefined : String(i.value).slice(0, 300), can: !!i.can, secret: !!i.pw })); return { app: String(r.app || ""), name: String(r.name || "").slice(0, 80), items, jpg: typeof r.jpg === "string" ? r.jpg : "" }; }
  return { route, ask, must, screen, online, pair, unpair, view: () => ({ paired: !!st.hash, name: st.name, online: online() }) };
};
Object.assign(module.exports, { offLimits });
