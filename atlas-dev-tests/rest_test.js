const http = require("http"), crypto = require("crypto"), fs = require("fs");
const ROOT = "/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/";
const WebSocket = require(ROOT + "atlas-control-center/node_modules/ws");
const enc = require(ROOT + "atlas-control-center/phone.js")({ cfg: {} })._mulawEncodeSample;
const TOKEN = "test_auth_token_123", PORT = 3119, STT = ROOT + "stt_script.json";
const sleep = ms => new Promise(r => setTimeout(r, ms));
function req(method, path, body, headers) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, res => {
      let d = ""; res.on("data", c => d += c); res.on("end", () => { let j = null; try { j = JSON.parse(d); } catch (e) {} resolve({ status: res.statusCode, body: d, json: j }); });
    }); r.on("error", reject); if (body) r.write(typeof body === "string" ? body : JSON.stringify(body)); r.end();
  });
}
const rec = () => new Promise(res => http.get("http://127.0.0.1:4667/rec", x => { let d = ""; x.on("data", c => d += c); x.on("end", () => res(JSON.parse(d))); }));
function sig(url, params) { let s = url; Object.keys(params).sort().forEach(k => s += k + params[k]); return crypto.createHmac("sha1", TOKEN).update(s).digest("base64"); }
function frames(kind, ms) {
  const out = []; let t = 0;
  for (let f = 0; f < ms / 20; f++) { const b = Buffer.alloc(160);
    for (let i = 0; i < 160; i++, t++) b[i] = enc(kind === "tone" ? Math.round(9000 * (Math.sin(2 * Math.PI * 180 * t / 8000) + 0.5 * Math.sin(2 * Math.PI * 360 * t / 8000))) : Math.round((Math.random() - 0.5) * 60));
    out.push(b.toString("base64")); }
  return out;
}
const handled = new Set();
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "PASS " : "FAIL ") + name + (extra ? " | " + extra : "")); };
const getRes = async id => (await req("GET", "/api/reservations")).json.reservations.find(r => r.id === id);
const pings = async () => (await req("GET", "/api/pings")).json.pings;
async function waitFor(fn, ms, step) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(step || 150); } return null; }

// Acts as the restaurant: host lines are played back through the fake hearing, one per utterance we send.
async function runCall(hostLines, opts) {
  opts = opts || {};
  fs.writeFileSync(STT, JSON.stringify(hostLines));
  const r2 = await waitFor(async () => { const x = await rec(); return x.calls.some(c => !handled.has(c.url)) ? x : null; }, 6000);
  if (!r2) return { error: "no call placed" };
  const c0 = r2.calls.find(c => !handled.has(c.url)); handled.add(c0.url);
  const params = { CallSid: "CA" + "1".repeat(32), From: c0.from, To: c0.to, CallStatus: "in-progress" };
  const u = new URL(c0.url);
  const vr = await req("POST", u.pathname + u.search, new URLSearchParams(params).toString(), { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": sig(c0.url, params) });
  const m = /name="token" value="([0-9a-f]+)"\/><Parameter name="id" value="([0-9a-f]+)"/.exec(vr.body);
  if (!m) return { error: "no twiml: " + vr.body.slice(0, 100), c0 };
  const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/twilio/stream");
  const st = { media: 0, bytes: 0, last: 0, clears: 0, closed: false };
  ws.on("message", raw => { const j = JSON.parse(raw); if (j.event === "media") { st.media++; st.bytes += Buffer.from(j.media.payload, "base64").length; st.last = Date.now(); } if (j.event === "clear") st.clears++; });
  ws.on("close", () => st.closed = true);
  await new Promise(res => ws.on("open", res));
  ws.send(JSON.stringify({ event: "start", start: { streamSid: "MZ1", callSid: params.CallSid, customParameters: { token: m[1], id: m[2] } } }));
  const say = async (kind, ms) => { for (const f of frames(kind, ms)) { if (ws.readyState !== 1) return; ws.send(JSON.stringify({ event: "media", streamSid: "MZ1", media: { payload: f } })); await sleep(20); } };
  const startBytes0 = st.bytes;
  await sleep(300); st.silentAtStart = st.bytes === startBytes0; // Atlas must not speak before the restaurant does
  for (let i = 0; i < hostLines.length; i++) {
    // wait until Atlas is done talking before the host speaks again (like a polite person)
    await waitFor(async () => Date.now() > st.last + (st.bytes ? 0 : 0) && Date.now() - st.last > 500 + 0, 8000, 100);
    if (st.closed || ws.readyState !== 1) break;
    const b0 = st.bytes;
    await say("quiet", 300); await say("tone", 700); await say("quiet", 1100);
    await waitFor(async () => st.bytes > b0 || st.closed, 4000, 100);
    await waitFor(async () => st.closed || Date.now() - st.last > 900, 8000, 100);
    if (opts.afterLine && opts.afterLine[i]) await opts.afterLine[i](st, ws);
  }
  await waitFor(async () => st.closed, 6000, 150);
  try { ws.close(); } catch (e) {}
  return { st, c0 };
}

(async () => {
  // ---------- guards ----------
  let r = await req("POST", "/api/reservations", { restaurant: "Bad Number", when: "Friday 7 PM", partySize: 2, phone: "555" }); ok("bad number refused", r.status === 400 && /phone number/.test(r.body), r.body.slice(0, 90));
  r = await req("POST", "/api/reservations", { restaurant: "Premium", when: "Friday 7 PM", partySize: 2, phone: "+1 976 555 0100" }); ok("premium-rate number refused", r.status === 400 && /won't call/.test(r.body), r.body.slice(0, 90));
  r = await req("POST", "/api/reservations", { restaurant: "Self", when: "Friday 7 PM", partySize: 2, phone: "+15550002222" }); ok("Atlas's own number refused", r.status === 400, r.body.slice(0, 90));
  r = await req("POST", "/api/reservations", { restaurant: "", when: "Friday 7 PM", phone: "+19515550101" }); ok("missing restaurant name refused", r.status === 400);

  // ---------- approval gate: asking never dials ----------
  r = await req("POST", "/api/reservations", { restaurant: "Cancel Cafe", when: "Friday 7 PM", partySize: 2, phone: "(951) 555-0100" });
  let res = r.json && r.json.reservation;
  ok("request waits for approval", r.status === 200 && res.status === "awaiting_approval" && res.simulated === false && res.phone === "+19515550100", r.body.slice(0, 160));
  await sleep(400);
  let ps = await pings(); let ping = ps.find(p => /Cancel Cafe/.test(p.text) && p.status === "open");
  ok("an approval ping with the number was created", !!ping && /\(951\) 555-0100/.test(ping.text) && /real call/i.test(ping.text) && ping.options.join() === "Call now,Cancel", ping && ping.text);
  ok("nothing dialed before approval", (await rec()).calls.length === 0);
  r = await req("POST", "/api/reservations", { restaurant: "Second", when: "Friday 7 PM", phone: "+19515550101" }); ok("only one pending real request at a time", r.status === 400 && /already/.test(r.body), r.body.slice(0, 90));
  await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Cancel" }); await sleep(300);
  res = await getRes(res.id); ok("Cancel cancels", res.status === "cancelled"); ok("still nothing dialed after Cancel", (await rec()).calls.length === 0);

  // ---------- S1: straight booking ----------
  r = await req("POST", "/api/reservations", { restaurant: "Test Bistro", when: "Friday 7 PM", partySize: 2, phone: "+19515550101" }); let id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Test Bistro/.test(p.text) && p.status === "open");
  await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  let out = await runCall(["Thanks for calling Test Bistro, how can I help you?", "Yes, we have a table at 7 PM for two.", "Great, you're all set, confirmed under Quinn. See you then."]);
  ok("Twilio was asked to call the restaurant, not the owner", out.c0 && out.c0.to === "+19515550101" && out.c0.from === "+15550002222", out.c0 && out.c0.to);
  ok("Atlas stays quiet until the restaurant speaks", out.st && out.st.silentAtStart);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "booked" ? x : null; }, 6000);
  ok("booking recorded", !!res, res ? res.summary : JSON.stringify(await getRes(id)));
  const t1 = res ? res.transcript : [];
  ok("Atlas introduced itself as a digital construct calling for Quinn", t1.some(l => l.who === "atlas" && /digital construct calling on behalf of Quinn/.test(l.text)), t1.map(l => l.who + ":" + l.text.slice(0, 40)).join(" | "));
  ok("first Atlas line came after the host's greeting", t1[0] && t1[0].who === "host");
  ok("summary says the host confirmed, no overclaim", res && /host at Test Bistro confirmed a table for 2/.test(res.summary), res && res.summary);
  ok("Twilio told to hang up", (await rec()).hangups.length >= 1);

  // ---------- S1b: notes are passed on once the table is confirmed ----------
  r = await req("POST", "/api/reservations", { restaurant: "Notes Noodle", when: "Friday 7 PM", partySize: 2, phone: "+19515550109", notes: "a window seat, it is a birthday" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Notes Noodle/.test(p.text) && p.status === "open");
  ok("approval shows the notes", /Notes to mention: "a window seat, it is a birthday"/.test(ping.text), ping.text);
  await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  await runCall(["Notes Noodle, how can I help?", "Yes, we have a table at 7 PM for two.", "Great, you're all set, confirmed under Quinn.", "Sure, window seat noted."]);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "booked" ? x : null; }, 8000);
  ok("booked after the notes were passed on", !!res, res ? res.summary : JSON.stringify((await getRes(id)).status));
  ok("Atlas read the notes out after confirmation, not before", res && (() => { const i = res.transcript.findIndex(l => /couple of notes for the reservation: a window seat/.test(l.text)); const j = res.transcript.findIndex(l => /confirmed under Quinn/.test(l.text)); return i > j && j >= 0; })(), res && res.transcript.map(l => l.who[0] + ":" + l.text.slice(0, 30)).join(" | "));
  ok("notes saved on the reservation card", res && res.notes === "a window seat, it is a birthday");

  // ---------- S2: different time, no hold, you decide, Atlas calls back ----------
  r = await req("POST", "/api/reservations", { restaurant: "Alt Grill", when: "Friday 7 PM", partySize: 2, phone: "+19515550102" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Alt Grill/.test(p.text) && p.status === "open");
  await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  out = await runCall(["Alt Grill, how can I help?", "We're full at 7 but we have 7:30 open.", "Sorry, we can't hold tables over the phone."]);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "awaiting_you" ? x : null; }, 6000);
  ok("offer waits for your decision", !!res && res.offered && res.offered.time === "7:30 PM" && res.offered.held === false, JSON.stringify(res && res.offered));
  ok("Atlas asked them to hold and then said it would check", res && res.transcript.some(l => /hold that for about fifteen minutes/.test(l.text)) && res.transcript.some(l => /check with Quinn and call back/.test(l.text)));
  ok("no second call yet", (await rec()).calls.length === 3);
  ping = await waitFor(async () => (await pings()).find(p => /Alt Grill/.test(p.text) && /7:30 PM/.test(p.text) && p.status === "open"), 3000);
  ok("a ping offers the new time", !!ping && ping.options.join() === "Confirm,Decline", ping && ping.text);
  await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Confirm" });
  out = await runCall(["Alt Grill, how can I help?", "Yes, 7:30 is still available, you're all set, confirmed."]);
  ok("callback goes to the same restaurant", out.c0 && out.c0.to === "+19515550102", out.c0 && out.c0.to);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "booked" ? x : null; }, 6000);
  ok("callback books the offered time", !!res && /7:30 PM/.test(res.summary), res && res.summary);
  ok("callback intro mentions the earlier offer", res && res.transcript.some(l => l.who === "atlas" && /again.*7:30 PM/.test(l.text)));

  // ---------- S3: time within the flexible window is accepted on the spot ----------
  r = await req("POST", "/api/reservations", { restaurant: "Flex Diner", when: "Friday 7:00 PM", partySize: 4, phone: "+19515550103", flex: 30 }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Flex Diner/.test(p.text) && p.status === "open"); ok("flexibility shown in the approval", /30 minutes either way/.test(ping.text));
  await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  out = await runCall(["Flex Diner.", "We don't have 7, but we have 7:30.", "Booked, you're all set."]);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "booked" ? x : null; }, 6000);
  ok("flex time accepted and booked", !!res && /at 7:30 PM/.test(res.summary), res && res.summary);
  ok("Atlas accepted instead of asking for a hold", res && res.transcript.some(l => /7:30 PM works/.test(l.text)) && !res.transcript.some(l => /hold that/.test(l.text)));

  // ---------- S4: fully booked ----------
  r = await req("POST", "/api/reservations", { restaurant: "Full House", when: "Friday 7 PM", partySize: 2, phone: "+19515550104" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Full House/.test(p.text) && p.status === "open"); await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  await runCall(["Full House.", "We're fully booked that night.", "Nothing else, we're fully booked."]);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "failed" ? x : null; }, 6000);
  ok("fully booked reported plainly", !!res && /had no table for 2/.test(res.summary), res && res.summary);
  ok("Atlas asked for other times once", res && res.transcript.filter(l => /any other time/.test(l.text)).length === 1);

  // ---------- S5: voicemail ----------
  r = await req("POST", "/api/reservations", { restaurant: "Voice Mail Cafe", when: "Friday 7 PM", partySize: 2, phone: "+19515550105" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Voice Mail/.test(p.text) && p.status === "open"); await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  out = await runCall(["You've reached Voice Mail Cafe. Please leave a message after the tone."]);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "failed" ? x : null; }, 6000);
  ok("voicemail: hung up without leaving a message", !!res && /recording or phone menu/.test(res.summary) && !res.transcript.some(l => l.who === "atlas"), res && res.summary);

  // ---------- S6: asks for a card ----------
  r = await req("POST", "/api/reservations", { restaurant: "Card Bar", when: "Friday 7 PM", partySize: 2, phone: "+19515550106" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Card Bar/.test(p.text) && p.status === "open"); await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  await runCall(["Card Bar.", "We need a credit card deposit to hold it."]);
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "failed" ? x : null; }, 6000);
  ok("card request handed back to you", !!res && /credit card deposit/.test(res.summary) && /call them yourself/.test(res.summary), res && res.summary);
  ok("no card details or private info spoken", res && !res.transcript.some(l => l.who === "atlas" && /\d{4}/.test(l.text)));

  // ---------- S7: you end the call ----------
  r = await req("POST", "/api/reservations", { restaurant: "Hangup Hut", when: "Friday 7 PM", partySize: 2, phone: "+19515550107" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Hangup Hut/.test(p.text) && p.status === "open"); await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  await runCall(["Hangup Hut.", "One moment please.", "Thanks for waiting."], { afterLine: [null, async () => { const h = await req("POST", "/api/call/hangup"); ok("hang-up button ends a restaurant call", h.json && h.json.hungUp === true); }] });
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "failed" ? x : null; }, 6000);
  ok("ended call booked nothing", !!res && /ended before it finished/.test(res.summary), res && res.summary);

  // ---------- S8: Twilio refuses ----------
  await new Promise(res => http.get("http://127.0.0.1:4667/fail", x => { x.resume(); x.on("end", res); }));
  r = await req("POST", "/api/reservations", { restaurant: "Refused Roost", when: "Friday 7 PM", partySize: 2, phone: "+19515550108" }); id = r.json.reservation.id; await sleep(300);
  ping = (await pings()).find(p => /Refused Roost/.test(p.text) && p.status === "open"); await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Call now" });
  res = await waitFor(async () => { const x = await getRes(id); return x.status === "failed" ? x : null; }, 6000);
  ok("Twilio refusal reported", !!res && /couldn't place the call/.test(res.summary) && /unverified/.test(res.summary), res && res.summary);

  // ---------- chat tool guard ----------
  const before = (await req("GET", "/api/reservations")).json.reservations.length;
  await req("POST", "/api/send", { text: "TOOLGUESS book it" }); await sleep(1500);
  let hist = (await req("GET", "/api/history")).json.messages;
  ok("tool refuses a number Atlas made up", (await req("GET", "/api/reservations")).json.reservations.length === before && hist.some(m => m.role === "assistant" && /only call numbers I looked up or that you typed/.test(m.text)), hist.filter(m => m.role === "assistant").slice(-1).map(m => m.text).join());
  await req("POST", "/api/send", { text: "TOOLTYPED book Typed Cafe, the number is 951-555-0166" }); await sleep(1500);
  const list = (await req("GET", "/api/reservations")).json.reservations;
  const typed = list.find(x => x.restaurant === "Typed Cafe");
  ok("tool accepts a number you typed, still waits for approval", !!typed && typed.status === "awaiting_approval" && typed.simulated === false, typed && typed.status);
  ok("exactly the approved calls were dialed (9), nothing extra", (await rec()).calls.length === 9, String((await rec()).calls.length));
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
