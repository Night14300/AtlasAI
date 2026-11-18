const http = require("http"), crypto = require("crypto");
const WebSocket = require("/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/atlas-control-center/node_modules/ws");
const createPhone = require("/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/atlas-control-center/phone.js");
const enc = createPhone({ cfg: {} })._mulawEncodeSample;
const TOKEN = "test_auth_token_123", PORT = 3118;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function req(method, path, body, headers) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: Object.assign({ "Content-Type": "application/x-www-form-urlencoded" }, headers || {}) }, res => {
      let d = ""; res.on("data", c => d += c); res.on("end", () => resolve({ status: res.statusCode, body: d }));
    }); r.on("error", reject); if (body) r.write(body); r.end();
  });
}
function sig(url, params) { let s = url; Object.keys(params).sort().forEach(k => s += k + params[k]); return crypto.createHmac("sha1", TOKEN).update(s).digest("base64"); }
function signedPost(urlStr, params) {
  const u = new URL(urlStr);
  return req("POST", u.pathname + u.search, new URLSearchParams(params).toString(), { "X-Twilio-Signature": sig(urlStr, params) });
}
function frames(kind, ms) { // 20 ms mu-law frames: "tone" (speech-like) or "quiet"
  const out = []; let t = 0;
  for (let f = 0; f < ms / 20; f++) {
    const b = Buffer.alloc(160);
    for (let i = 0; i < 160; i++, t++) {
      const v = kind === "tone" ? Math.round(9000 * (Math.sin(2 * Math.PI * 180 * t / 8000) + 0.5 * Math.sin(2 * Math.PI * 360 * t / 8000))) : Math.round((Math.random() - 0.5) * 60);
      b[i] = enc(v);
    }
    out.push(b.toString("base64"));
  }
  return out;
}
const U = "https://atlas-test.ts.net:8443/twilio/incoming";
(async () => {
  const ok = (name, cond, extra) => console.log((cond ? "PASS " : "FAIL ") + name + (extra ? " | " + extra : ""));
  const st0 = JSON.parse((await req("GET", "/api/call/status")).body);
  ok("status shows answering on with the Twilio address", st0.incoming === true && st0.incomingUrl === U, JSON.stringify([st0.incoming, st0.incomingUrl]));
  let r = await req("POST", "/twilio/incoming", "From=%2B15550001111&CallSid=CAin1"); ok("unsigned incoming call rejected", r.status === 403, String(r.status));
  r = await signedPost(U, { From: "+15559998888", To: "+15550002222", CallSid: "CAstranger" }); ok("stranger turned away", r.status === 200 && /<Reject/.test(r.body) && !/Stream/.test(r.body), r.body.slice(0, 120));
  r = await signedPost(U, { From: "+15550001111", To: "+15550002222", CallSid: "CAin1" });
  const m = /<Parameter name="token" value="([0-9a-f]+)"\/><Parameter name="id" value="([0-9a-f]+)"\/>/.exec(r.body);
  ok("Quinn's own number gets a stream", r.status === 200 && /<Connect><Stream url="wss:\/\/atlas-test\.ts\.net:8443\/twilio\/stream">/.test(r.body) && !!m, r.body.slice(0, 160));
  const token = m[1], id = m[2];
  let cs = JSON.parse((await req("GET", "/api/call/status")).body).active;
  ok("call is active and marked incoming", cs && cs.kind === "incoming", JSON.stringify(cs && cs.kind));
  r = await signedPost(U, { From: "+15550001111", To: "+15550002222", CallSid: "CAin2" }); ok("second call while busy is rejected", /<Reject reason="busy"/.test(r.body), r.body.slice(0, 120));
  const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/twilio/stream");
  const got = { media: 0, clear: 0, bytes: 0 };
  ws.on("message", raw => { const j = JSON.parse(raw); if (j.event === "media") { got.media++; got.bytes += Buffer.from(j.media.payload, "base64").length; } });
  await new Promise(res => ws.on("open", res));
  ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ9", callSid: "CAin1", customParameters: { token, id } } }));
  await sleep(1500);
  ok("greeting audio sent", got.bytes > 0, got.bytes + " bytes");
  cs = JSON.parse((await req("GET", "/api/call/status")).body).active;
  ok("greeting is the inbound one", cs && cs.lines.some(l => l.who === "atlas" && /What can I do for you/.test(l.text)) && !/test call/i.test(JSON.stringify(cs.lines)), JSON.stringify(cs && cs.lines.map(l => l.text)));
  await sleep(Math.max(0, got.bytes / 8 + 800));
  const say = async (kind, ms) => { for (const f of frames(kind, ms)) { ws.send(JSON.stringify({ event: "media", streamSid: "MZ9", media: { payload: f } })); await sleep(20); } };
  const before = got.bytes;
  await say("quiet", 400); await say("tone", 800); await say("quiet", 1200); for (let i = 0; i < 100 && got.bytes <= before; i++) await sleep(50); await sleep(200);
  ok("heard and answered", got.bytes > before);
  await sleep(Math.max(0, (got.bytes - before) / 8 + 1500));
  await say("tone", 1500); await say("quiet", 1300); await sleep(3500);
  const fin = JSON.parse((await req("GET", "/api/call/status")).body);
  ok("goodbye ends the call", !fin.active && fin.last && fin.last.reason === "goodbye" && fin.last.kind === "incoming", JSON.stringify({ a: !!fin.active, r: fin.last && fin.last.reason }));
  const hist = JSON.parse((await req("GET", "/api/history")).body).messages;
  ok("chat got a note", hist.some(m => m.role === "event" && /^Call from you ended after \d+:\d\d/.test(m.text)), hist.filter(m => m.role === "event").map(m => m.text).join(" | "));
  // a call whose audio link never arrives is dropped
  r = await signedPost(U, { From: "+15550001111", To: "+15550002222", CallSid: "CAin3" }); ok("third call answered", /<Stream/.test(r.body));
  await sleep(22500);
  const f2 = JSON.parse((await req("GET", "/api/call/status")).body);
  ok("call with no audio link is dropped", !f2.active && f2.last && f2.last.reason === "no audio link", JSON.stringify(f2.last && f2.last.reason));
  process.exit(0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
