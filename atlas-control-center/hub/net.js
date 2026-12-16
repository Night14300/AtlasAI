"use strict";
/*
  HTTPS for the Hub's connectors, using Node's own TLS (OpenSSL), with no crypto of our own.

  Post-quantum: Node 24 with OpenSSL 3.5 offers the hybrid key exchange X25519MLKEM768 first by default. Google and
  Todoist accept it (checked 2026-12-16). Every connection records the key exchange that was used (pq()), and a
  connection that fell back to a classic one is noted once per host. With hub.requirePQ on, ONLY the hybrid group is
  offered, so a server that can't do it fails the handshake and nothing (no token, no data) is sent.

  Tests: ATLAS_HUB_FAKE=http://127.0.0.1:PORT sends every request to a local fake server instead, as
  /<host><path> over plain HTTP. The key exchange is then reported as "fake".
*/
const https = require("https");
const http = require("http");

const PQ_GROUP = "X25519MLKEM768";
const groups = {}; // host -> the key exchange group of its latest connection

function scrubWith(secrets) {
  return (t) => {
    let s = String(t == null ? "" : t);
    (secrets ? secrets.known() : []).forEach((v) => { s = s.split(v).join("[secret]"); });
    return s.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[secret]").replace(/([?&](?:key|access_token|token)=)[^&\s]+/gi, "$1[secret]");
  };
}

module.exports = function createNet(o) {
  o = o || {};
  const scrub = scrubWith(o.secrets);
  const requirePQ = () => !!(o.settings && o.settings().requirePQ);
  const warned = new Set();

  // method, url, { headers, json, form, body, timeoutMs } -> { status, headers, text, json }
  function request(method, url, opts) {
    opts = opts || {};
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(url); } catch (e) { return reject(new Error("Bad address.")); }
      if (u.protocol !== "https:") return reject(new Error("The Hub only talks HTTPS."));
      let body = null;
      const headers = Object.assign({ "User-Agent": "Atlas-Hub/1", Accept: "application/json" }, opts.headers || {});
      if (opts.json !== undefined) { body = Buffer.from(JSON.stringify(opts.json)); headers["Content-Type"] = "application/json"; }
      else if (opts.form) { body = Buffer.from(new URLSearchParams(opts.form).toString()); headers["Content-Type"] = "application/x-www-form-urlencoded"; }
      else if (opts.body != null) body = Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(String(opts.body));
      if (body) headers["Content-Length"] = body.length;
      const fake = process.env.ATLAS_HUB_FAKE;
      let lib = https, target;
      if (fake) { lib = http; const f = new URL(fake); target = { protocol: "http:", hostname: f.hostname, port: f.port, path: "/" + u.host + u.pathname + u.search }; }
      else target = Object.assign({ protocol: "https:", hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, servername: u.hostname },
        // Required: offer ONLY the hybrid group, so the handshake itself fails if the server can't do it (nothing is sent).
        requirePQ() ? { ecdhCurve: PQ_GROUP } : {});
      const req = lib.request(Object.assign(target, { method, headers, timeout: opts.timeoutMs || 20000 }), (res) => {
        const chunks = []; let size = 0;
        res.on("data", (c) => { size += c.length; if (size > (opts.maxBytes || 25 * 1024 * 1024)) { req.destroy(new Error("The answer was too large.")); return; } chunks.push(c); });
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) { j = null; }
          resolve({ status: res.statusCode, headers: res.headers, text, json: j });
        });
      });
      req.on("socket", (s) => {
        if (fake) { groups[u.hostname] = "fake"; return; }
        const check = () => {
          let g = null; try { const k = s.getEphemeralKeyInfo(); g = k && (k.name || k.type) || null; } catch (e) { g = null; }
          groups[u.hostname] = g || "unknown";
          if (g !== PQ_GROUP) {
            if (!warned.has(u.hostname)) { warned.add(u.hostname); console.warn("Hub: " + u.hostname + " used the " + (g || "unknown") + " key exchange, not post-quantum " + PQ_GROUP + "."); }
          }
        };
        if (!s.connecting && s.encrypted) check(); else s.once("secureConnect", check);
      });
      req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { timedOut: true })));
      req.on("error", (e) => { const m = scrub(e.message); reject(Object.assign(new Error(requirePQ() && /handshake|SSL|TLS|group|curve/i.test(m) ? u.hostname + " didn't agree to post-quantum encryption, and the Hub is set to require it." : m), { timedOut: !!e.timedOut, code: e.code })); });
      if (body) req.write(body);
      req.end();
    });
  }
  return { request, scrub, pq: () => Object.assign({}, groups), PQ_GROUP };
};
module.exports.PQ_GROUP = PQ_GROUP;
