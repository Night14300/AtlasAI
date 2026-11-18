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
(async () => {
  const ok = (name, cond, extra) => console.log((cond ? "PASS " : "FAIL ") + name + (extra ? " | " + extra : ""));
  let r = await req("GET", "/twilio/ping"); ok("ping reachable without login", r.status === 200 && /reachable/.test(r.body));
  r = await req("GET", "/twilio/twilio/ping"); ok("doubled path prefix tolerated", r.status === 200);
  r = await req("POST", "/twilio/voice?c=abc", "CallSid=CA1"); ok("unsigned webhook rejected", r.status === 403, String(r.status));
  r = await req("GET", "/api/call/status"); const st = JSON.parse(r.body); ok("status configured", st.configured === true && st.publicUrl === "https://atlas-test.ts.net:8443", JSON.stringify({ c: st.configured, m: st.missing, u: st.publicUrl }));
  r = await req("POST", "/api/call/test", "", { "Content-Type": "application/json" }); const started = JSON.parse(r.body); ok("call placed", r.status === 200 && started.ok, r.body.slice(0, 120));
  const rec = JSON.parse((await new Promise(res => http.get("http://127.0.0.1:4667/rec", x => { let d = ""; x.on("data", c => d += c); x.on("end", () => res(d)); }))));
  const c0 = rec.calls[0] || {};
  ok("Twilio asked to call myPhone from twilioNumber", c0.to === "+15550001111" && c0.from === "+15550002222", JSON.stringify([c0.to, c0.from]));
  ok("webhook URLs use the public address", /^https:\/\/atlas-test\.ts\.net:8443\/twilio\/voice\?c=[0-9a-f]{16}$/.test(c0.url || ""), c0.url);
  r = await req("POST", "/api/call/test", "", { "Content-Type": "application/json" }); ok("second call refused while one is active", r.status === 400 && /already/.test(r.body), r.body.slice(0, 80));
  const params = { CallSid: "CA" + "1".repeat(32), From: "+15550002222", To: "+15550001111", CallStatus: "in-progress" };
  r = await req("POST", new URL(c0.url).pathname + new URL(c0.url).search, new URLSearchParams(params).toString(), { "X-Twilio-Signature": "AAAA" + sig(c0.url, params).slice(4) }); ok("wrong signature rejected", r.status === 403, String(r.status));
  { const noPort = c0.cb.replace(":8443", ""); const pr = { CallStatus: "ringing", CallSid: params.CallSid }; const u = new URL(c0.cb);
    const rr = await req("POST", u.pathname + u.search, new URLSearchParams(pr).toString(), { "X-Twilio-Signature": sig(noPort, pr) }); ok("signature made without the port accepted", rr.status === 200, String(rr.status)); }
  r = await signedPost(c0.cb, { CallStatus: "ringing", CallSid: params.CallSid }); ok("status callback accepted", r.status === 200);
  r = await signedPost(c0.url, params);
  const m = /<Parameter name="token" value="([0-9a-f]+)"\/><Parameter name="id" value="([0-9a-f]+)"\/>/.exec(r.body);
  ok("TwiML opens a stream with a token", r.status === 200 && /<Connect><Stream url="wss:\/\/atlas-test\.ts\.net:8443\/twilio\/stream">/.test(r.body) && !!m, r.body.slice(0, 160));
  const token = m[1], id = m[2];

  // a stream with the wrong token must be dropped
  const bad = new WebSocket("ws://127.0.0.1:" + PORT + "/twilio/stream");
  const badClosed = new Promise(res => bad.on("close", () => res(true)));
  bad.on("open", () => bad.send(JSON.stringify({ event: "start", start: { streamSid: "MZx", callSid: "CAx", customParameters: { token: "nope", id } } })));
  ok("stream with wrong token dropped", await Promise.race([badClosed, sleep(3000).then(() => false)]));

  const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/twilio/stream");
  const got = { media: 0, clear: 0, bytes: 0 }; let lastMedia = 0;
  ws.on("message", raw => { const j = JSON.parse(raw); if (j.event === "media") { got.media++; got.bytes += Buffer.from(j.media.payload, "base64").length; lastMedia = Date.now(); } if (j.event === "clear") got.clear++; });
  await new Promise(res => ws.on("open", res));
  ws.send(JSON.stringify({ event: "connected", protocol: "Call", version: "1.0.0" }));
  ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ1", callSid: params.CallSid, customParameters: { token, id } } }));
  await sleep(1500);
  ok("greeting audio sent", got.media > 0, got.media + " media messages, " + got.bytes + " bytes (~" + (got.bytes / 8000).toFixed(1) + "s)");
  await sleep(Math.max(0, got.bytes / 8 + 800)); // let the greeting "play" in real time
  const say = async (kind, ms) => { for (const f of frames(kind, ms)) { ws.send(JSON.stringify({ event: "media", streamSid: "MZ1", media: { payload: f } })); await sleep(20); } };
  await say("quiet", 400); await say("tone", 800); const before = got.bytes; await say("quiet", 1200); for (let i=0;i<100 && got.bytes<=before;i++) await sleep(50); await sleep(200);
  r = await req("GET", "/api/call/status"); let cs = JSON.parse(r.body).active;
  ok("first utterance heard and answered", cs && cs.lines.some(l => l.who === "you" && /hello atlas/.test(l.text)) && cs.lines.filter(l => l.who === "atlas").length >= 2, JSON.stringify(cs && cs.lines.map(l => l.who + ": " + l.text.slice(0, 30))));
  ok("reply audio sent", got.bytes > before, (got.bytes - before) + " bytes");
  // barge in while the reply is still playing
  const clearsBefore = got.clear; await say("tone", 500); await sleep(300);
  ok("talking over Atlas sends a clear", got.clear > clearsBefore, "clears: " + got.clear);
  await say("tone", 700); await say("quiet", 1300); await sleep(3500); // utterance long enough for fake hearing to say goodbye
  r = await req("GET", "/api/call/status"); const fin = JSON.parse(r.body);
  ok("goodbye ends the call", !fin.active && fin.last && fin.last.reason === "goodbye", JSON.stringify({ a: !!fin.active, reason: fin.last && fin.last.reason }));
  const rec2 = JSON.parse((await new Promise(res => http.get("http://127.0.0.1:4667/rec", x => { let d = ""; x.on("data", c => d += c); x.on("end", () => res(d)); }))));
  ok("Twilio told to hang up", rec2.hangups.indexOf("completed") >= 0, JSON.stringify(rec2.hangups));
  r = await req("GET", "/api/history"); const hist = JSON.parse(r.body).messages;
  ok("chat got a short note about the call", hist.some(m => m.role === "event" && /^Test call ended after \d+:\d\d \(\d+ turns?\)/.test(m.text)), hist.filter(m => m.role === "event").map(m => m.text).join(" | "));
  ok("no audio or transcript saved to chat", !hist.some(m => /hello atlas/.test(m.text)));
  const ws2 = new WebSocket("ws://127.0.0.1:" + PORT + "/twilio/stream"); const dead = await new Promise(res => { ws2.on("error", () => res(true)); ws2.on("open", () => res(false)); setTimeout(() => res(true), 2000); });
  ok("stream refused when no call is active", dead);
  // Twilio refuses (unverified number)
  await new Promise(res => http.get("http://127.0.0.1:4667/fail", x => { x.resume(); x.on("end", res); }));
  r = await req("POST", "/api/call/test", "", { "Content-Type": "application/json" }); ok("Twilio refusal shown plainly", r.status === 400 && /unverified/.test(r.body), r.body.slice(0, 140));
  r = await req("GET", "/api/history"); ok("failed call noted in chat", JSON.parse(r.body).messages.some(m => m.role === "event" && /didn't connect/.test(m.text)));
  ws.close(); process.exit(0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
