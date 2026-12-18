"use strict";
// Google Cast, just enough for Atlas to speak through a Chromecast-enabled speaker (README 85). No libraries:
//  - find(): asks the local network (mDNS, _googlecast._tcp) which Cast devices are there: name, model, address, port.
//  - play(device, url, opts): opens the Cast channel (TLS, port 8009), launches the Default Media Receiver, loads one
//    audio URL and waits until it has played. It can raise the volume for the clip and put it back afterwards.
// The wire format is CastMessage (a tiny protobuf) behind a 4-byte length; the JSON payloads are Google's documented ones.
const dgram = require("dgram"), tls = require("tls"), net = require("net"), crypto = require("crypto");

const NS = { conn: "urn:x-cast:com.google.cast.tp.connection", beat: "urn:x-cast:com.google.cast.tp.heartbeat",
  recv: "urn:x-cast:com.google.cast.receiver", media: "urn:x-cast:com.google.cast.media" };
const MEDIA_APP = "CC1AD845"; // the Default Media Receiver
const BACKDROP = /^(E8C28D3C|233637DE|00000000-0000-0000-0000-000000000000)$/; // idle screens, not something playing

/* ---------- CastMessage (protobuf) ---------- */
function varint(n) { const b = []; do { let x = n & 0x7f; n = Math.floor(n / 128); if (n) x |= 0x80; b.push(x); } while (n); return Buffer.from(b); }
function encode(src, dst, ns, data) {
  const str = (f, s) => { const v = Buffer.from(s, "utf8"); return Buffer.concat([varint((f << 3) | 2), varint(v.length), v]); };
  const body = Buffer.concat([varint(1 << 3), varint(0), str(2, src), str(3, dst), str(4, ns), varint(5 << 3), varint(0), str(6, JSON.stringify(data))]);
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length, 0);
  return Buffer.concat([len, body]);
}
function decode(buf) {
  const out = {}; let i = 0;
  const rv = () => { let n = 0, m = 1, b; do { b = buf[i++]; n += (b & 0x7f) * m; m *= 128; } while (b & 0x80 && i < buf.length); return n; };
  while (i < buf.length) {
    const key = rv(), f = key >> 3, w = key & 7;
    if (w === 0) out[f] = rv();
    else if (w === 2) { const l = rv(); out[f] = buf.slice(i, i + l); i += l; }
    else break;
  }
  let data = null; try { data = out[6] ? JSON.parse(out[6].toString("utf8")) : null; } catch (e) { /* binary payload: ignored */ }
  return { src: out[2] ? out[2].toString() : "", dst: out[3] ? out[3].toString() : "", ns: out[4] ? out[4].toString() : "", data };
}

/* ---------- discovery (mDNS) ---------- */
function dnsName(buf, off) {
  const parts = []; let jumped = false, end = off, guard = 0;
  while (guard++ < 64) {
    const l = buf[off];
    if (l === undefined) break;
    if ((l & 0xc0) === 0xc0) { if (!jumped) end = off + 2; off = ((l & 0x3f) << 8) | buf[off + 1]; jumped = true; continue; }
    if (l === 0) { if (!jumped) end = off + 1; break; }
    parts.push(buf.slice(off + 1, off + 1 + l).toString("utf8")); off += l + 1;
  }
  return { name: parts.join("."), end };
}
function parseDns(buf) {
  const rr = []; if (buf.length < 12) return rr;
  const qd = buf.readUInt16BE(4), n = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
  let off = 12;
  for (let q = 0; q < qd; q++) { off = dnsName(buf, off).end + 4; }
  for (let k = 0; k < n && off < buf.length; k++) {
    const nm = dnsName(buf, off); off = nm.end;
    const type = buf.readUInt16BE(off), len = buf.readUInt16BE(off + 8), d = off + 10; off = d + len;
    const r = { name: nm.name, type };
    if (type === 12) r.ptr = dnsName(buf, d).name;
    else if (type === 33) { r.port = buf.readUInt16BE(d + 4); r.target = dnsName(buf, d + 6).name; }
    else if (type === 1 && len === 4) r.ip = [buf[d], buf[d + 1], buf[d + 2], buf[d + 3]].join(".");
    else if (type === 16) { r.txt = {}; let p = d; while (p < d + len) { const l = buf[p]; const s = buf.slice(p + 1, p + 1 + l).toString("utf8"); const e = s.indexOf("="); if (e > 0) r.txt[s.slice(0, e)] = s.slice(e + 1); p += l + 1; } }
    rr.push(r);
  }
  return rr;
}
// The home network adapter: a private IPv4 address that isn't Tailscale (100.64.0.0/10), WSL or another virtual switch.
function lanAddress() {
  const o = require("os").networkInterfaces(), hits = [];
  Object.keys(o).forEach((k) => (o[k] || []).forEach((a) => { if (a.family === "IPv4" && !a.internal && /^(192\.168|10)\./.test(a.address) && !/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Tailscale|docker/i.test(k)) hits.push(a.address); }));
  Object.keys(o).forEach((k) => (o[k] || []).forEach((a) => { if (a.family === "IPv4" && !a.internal && /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) && !/vEthernet|WSL|Hyper-V|docker/i.test(k)) hits.push(a.address); }));
  return hits[0] || "";
}
function find(opts) {
  opts = Object.assign({ iface: lanAddress() || undefined }, opts || {});
  return new Promise((resolve) => {
    const recs = [], sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
    const q = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
      Buffer.concat("_googlecast._tcp.local".split(".").map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)]))), Buffer.from([0, 0, 12, 0, 1])]);
    let done = false;
    const finish = () => {
      if (done) return; done = true; try { sock.close(); } catch (e) { /* closed */ }
      const byInst = {}, ips = {};
      recs.forEach((r) => { if (r.type === 1) ips[r.name] = r.ip; });
      recs.forEach((r) => {
        const inst = r.type === 12 ? r.ptr : r.name; if (!/_googlecast\._tcp/.test(inst)) return;
        const d = byInst[inst] = byInst[inst] || { id: inst };
        if (r.type === 33) { d.port = r.port; d.target = r.target; }
        if (r.type === 16) { d.name = r.txt.fn || d.name; d.model = r.txt.md || d.model; d.uuid = r.txt.id || d.uuid; }
      });
      resolve(Object.values(byInst).map((d) => ({ name: d.name || d.id.split("._googlecast")[0], model: d.model || "", host: ips[d.target] || "", port: d.port || 8009, uuid: d.uuid || "" }))
        .filter((d) => d.host).sort((a, b) => a.name.localeCompare(b.name)));
    };
    sock.on("message", (m) => { try { parseDns(m).forEach((r) => recs.push(r)); } catch (e) { /* not for us */ } });
    sock.on("error", finish);
    sock.bind(opts.port || 5353, () => {
      try { sock.addMembership("224.0.0.251", opts.iface); } catch (e) { /* send anyway */ }
      if (opts.iface) { try { sock.setMulticastInterface(opts.iface); } catch (e) { /* default interface */ } }
      sock.send(q, 5353, opts.group || "224.0.0.251");
      setTimeout(() => sock.send(q, 5353, opts.group || "224.0.0.251"), 700);
    });
    setTimeout(finish, opts.ms || 2500);
  });
}

/* ---------- playing one clip ---------- */
// device {host, port}; opts {seconds (clip length), volume (0-1 or null), interrupt (false: refuse if something else is
// playing), plain (tests: no TLS)}. Resolves {ok, error?, busyWith?}.
function play(device, url, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    const src = "sender-" + crypto.randomBytes(3).toString("hex");
    let sock, req = 1, transport = null, session = null, seen = false, oldVol = null, restore = false, buf = Buffer.alloc(0), ended = false, started = false, timer, beat;
    const send = (dst, ns, data) => { try { sock.write(encode(src, dst, ns, data)); } catch (e) { /* closing */ } };
    const end = (r) => {
      if (ended) return; ended = true; clearTimeout(timer); clearInterval(beat);
      const close = () => { try { if (transport) send(transport, NS.conn, { type: "CLOSE" }); send("receiver-0", NS.conn, { type: "CLOSE" }); sock.end(); } catch (e) { /* gone */ } setTimeout(() => { try { sock.destroy(); } catch (e) { /* gone */ } }, 300); };
      if (restore && oldVol != null) { send("receiver-0", NS.recv, { type: "SET_VOLUME", volume: { level: oldVol }, requestId: req++ }); setTimeout(close, 250); } else close();
      resolve(r);
    };
    const limit = (Number(opts.seconds) || 20) * 1000 + 15000;
    timer = setTimeout(() => end(started ? { ok: true, note: "stopped waiting" } : { ok: false, error: "The speaker didn't answer in time." }), limit);
    const conn = { host: device.host, port: device.port || 8009 };
    sock = opts.plain ? net.connect(conn) : tls.connect(Object.assign(conn, { rejectUnauthorized: false })); // Cast devices use self-signed certificates
    sock.setTimeout(limit);
    sock.on(opts.plain ? "connect" : "secureConnect", () => {
      send("receiver-0", NS.conn, { type: "CONNECT" });
      send("receiver-0", NS.recv, { type: "GET_STATUS", requestId: req++ });
      beat = setInterval(() => send("receiver-0", NS.beat, { type: "PING" }), 5000);
    });
    sock.on("data", (c) => {
      buf = Buffer.concat([buf, c]);
      while (buf.length >= 4) {
        const l = buf.readUInt32BE(0); if (buf.length < 4 + l) break;
        const m = decode(buf.slice(4, 4 + l)); buf = buf.slice(4 + l);
        const d = m.data || {};
        if (m.ns === NS.beat && d.type === "PING") send(m.src, NS.beat, { type: "PONG" });
        else if (m.ns === NS.recv && d.type === "RECEIVER_STATUS" && d.status) {
          const apps = d.status.applications || [], app = apps.find((a) => a.appId === MEDIA_APP);
          if (!seen) {
            seen = true; oldVol = d.status.volume && typeof d.status.volume.level === "number" ? d.status.volume.level : null;
            const busy = apps.find((a) => a.appId !== MEDIA_APP && !a.isIdleScreen && !BACKDROP.test(a.appId));
            if (busy && opts.interrupt === false) return end({ ok: false, busyWith: busy.displayName || "something", error: "The speaker is playing " + (busy.displayName || "something") + " right now." });
            if (typeof opts.volume === "number" && opts.volume > 0) { restore = true; send("receiver-0", NS.recv, { type: "SET_VOLUME", volume: { level: Math.max(0, Math.min(1, opts.volume)) }, requestId: req++ }); }
            if (!app) send("receiver-0", NS.recv, { type: "LAUNCH", appId: MEDIA_APP, requestId: req++ });
          }
          if (app && !transport) {
            transport = app.transportId;
            send(transport, NS.conn, { type: "CONNECT" });
            send(transport, NS.media, { type: "LOAD", requestId: req++, autoplay: true, currentTime: 0,
              media: { contentId: url, contentType: opts.contentType || "audio/wav", streamType: "BUFFERED", metadata: { metadataType: 0, title: opts.title || "Atlas" } } });
          }
        } else if (m.ns === NS.media) {
          if (d.type === "LOAD_FAILED" || d.type === "LOAD_CANCELLED" || d.type === "INVALID_REQUEST") return end({ ok: false, error: "The speaker couldn't play the clip (" + (d.reason || d.type) + "). It may not be able to reach this PC: allow Node.js through Windows Firewall on private networks." });
          const st = (d.status || [])[0];
          if (st) {
            session = st.mediaSessionId || session;
            if (st.playerState === "PLAYING" || st.playerState === "BUFFERING") started = true;
            if (st.playerState === "IDLE" && started) return end({ ok: true });
            if (st.playerState === "IDLE" && st.idleReason === "ERROR") return end({ ok: false, error: "The speaker couldn't play the clip. It may not be able to reach this PC: allow Node.js through Windows Firewall on private networks." });
          }
        }
      }
    });
    sock.on("timeout", () => end(started ? { ok: true } : { ok: false, error: "The speaker stopped answering." }));
    sock.on("error", (e) => end(started ? { ok: true } : { ok: false, error: "Couldn't reach the speaker at " + device.host + " (" + e.code + ")." }));
    sock.on("close", () => end(started ? { ok: true } : { ok: false, error: "The speaker closed the connection." }));
  });
}

module.exports = { find, play, lanAddress, encode, decode, parseDns, MEDIA_APP, NS };
