// Fake Twilio. Port 4666 is the REST API the app calls. Port 4667 is for tests: GET /rec, GET /fail (refuse the next call).
const http = require("http");
const rec = { calls: [], hangups: [] };
let failNext = false, n = 0;
const AUTH = "Basic " + Buffer.from("ACtest0000000000000000000000000000:test_auth_token_123").toString("base64");

http.createServer((q, r) => {
  let d = ""; q.on("data", (c) => (d += c)); q.on("end", () => {
    const send = (code, x) => { r.statusCode = code; r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify(x)); };
    if (q.headers.authorization !== AUTH) return send(401, { message: "Authenticate" });
    const p = new URLSearchParams(d);
    if (/\/Calls\.json$/.test(q.url)) {
      if (failNext) { failNext = false; return send(400, { message: "The number is unverified. Trial accounts may only call verified numbers." }); }
      const sid = "CA" + String(++n).padStart(32, "0");
      rec.calls.push({ sid, to: p.get("To"), from: p.get("From"), url: p.get("Url"), cb: p.get("StatusCallback") });
      return send(201, { sid, status: "queued" });
    }
    if (/\/Calls\/[^/]+\.json$/.test(q.url)) { rec.hangups.push(p.get("Status")); return send(200, { status: p.get("Status") }); }
    send(404, { message: "Not found" });
  });
}).listen(4666, "127.0.0.1");

http.createServer((q, r) => {
  if (q.url === "/fail") { failNext = true; return r.end("ok"); }
  r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify(rec));
}).listen(4667, "127.0.0.1");
