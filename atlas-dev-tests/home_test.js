// The speaker (Cast), leave-by alerts, Spotify tiers and Home Assistant (README 85). Made-up data only.
// Run: bash sandbox.sh home_run.sh
const http = require("http"), net = require("net"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), DATA = path.join(APP, "data"), PORT = 3170;
const cast = require(path.join(APP, "cast.js"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 900))); };

/* ----- a pretend Cast speaker: speaks the protocol, fetches the clip it is given, then reports it played ----- */
function fakeSpeaker(port, o) {
  const got = []; let fetched = [];
  const srv = net.createServer((sock) => {
    let buf = Buffer.alloc(0), vol = o.volume == null ? 0.3 : o.volume, launched = false;
    const send = (dst, ns, data) => sock.write(cast.encode("receiver-0", dst, ns, data));
    const status = (src) => send(src, cast.NS.recv, { type: "RECEIVER_STATUS", status: { volume: { level: vol }, applications: launched ? [{ appId: cast.MEDIA_APP, transportId: "web-7", displayName: "Default Media Receiver" }] : o.busy ? [{ appId: "CC32E753", displayName: "Spotify", isIdleScreen: false }] : [{ appId: "E8C28D3C", displayName: "Backdrop", isIdleScreen: true }] } });
    sock.on("data", (c) => {
      buf = Buffer.concat([buf, c]);
      while (buf.length >= 4) {
        const l = buf.readUInt32BE(0); if (buf.length < 4 + l) break;
        const m = cast.decode(buf.slice(4, 4 + l)); buf = buf.slice(4 + l); got.push(m);
        const d = m.data || {};
        if (d.type === "GET_STATUS") status(m.src);
        if (d.type === "SET_VOLUME") { vol = d.volume.level; status(m.src); }
        if (d.type === "LAUNCH") { launched = true; status(m.src); }
        if (d.type === "LOAD") {
          http.get(d.media.contentId, (res) => {
            const ch = []; res.on("data", (x) => ch.push(x));
            res.on("end", () => {
              fetched.push({ status: res.statusCode, type: res.headers["content-type"], bytes: Buffer.concat(ch).length, url: d.media.contentId });
              if (res.statusCode !== 200) return send(m.src, cast.NS.media, { type: "LOAD_FAILED", requestId: d.requestId });
              send(m.src, cast.NS.media, { type: "MEDIA_STATUS", status: [{ mediaSessionId: 1, playerState: "PLAYING" }] });
              setTimeout(() => send(m.src, cast.NS.media, { type: "MEDIA_STATUS", status: [{ mediaSessionId: 1, playerState: "IDLE", idleReason: "FINISHED" }] }), 200);
            });
          }).on("error", () => send(m.src, cast.NS.media, { type: "LOAD_FAILED", requestId: d.requestId }));
        }
      }
    });
    sock.on("error", () => {});
  });
  srv.listen(port, "127.0.0.1");
  return { got, fetched: () => fetched, vols: () => got.filter((m) => m.data && m.data.type === "SET_VOLUME").map((m) => m.data.volume.level), loads: () => got.filter((m) => m.data && m.data.type === "LOAD"), close: () => srv.close(), reset: () => { got.length = 0; fetched = []; } };
}
// a pretend Home Assistant
function fakeHA(port) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: b ? JSON.parse(b) : null });
      if (req.headers.authorization !== "Bearer test-token") { res.writeHead(401); return res.end(); }
      if (req.url === "/api/states") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify([
        { entity_id: "light.living_room", state: "off", attributes: { friendly_name: "Living room lamp" } },
        { entity_id: "lock.front_door", state: "locked", attributes: { friendly_name: "Front door" } },
        { entity_id: "sensor.porch_temp", state: "61", attributes: { friendly_name: "Porch temperature", unit_of_measurement: "°F" } },
        { entity_id: "update.core", state: "off", attributes: {} }])); }
      if (/^\/api\/services\//.test(req.url)) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end("[]"); }
      res.writeHead(404); res.end();
    });
  });
  srv.listen(port, "127.0.0.1");
  return { calls, close: () => srv.close() };
}

async function unit() {
  // the wire format and discovery records
  const m = cast.decode(cast.encode("sender-1", "receiver-0", cast.NS.recv, { type: "LAUNCH", appId: "CC1AD845", requestId: 3 }).slice(4));
  ok("a Cast message survives encoding and decoding", m.src === "sender-1" && m.dst === "receiver-0" && m.ns === cast.NS.recv && m.data.appId === "CC1AD845");
  const name = (s) => Buffer.concat(s.split(".").map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])).concat([Buffer.from([0])]));
  const rr = (n, type, data) => Buffer.concat([name(n), Buffer.from([0, type, 0, 1, 0, 0, 0, 120, data.length >> 8, data.length & 255]), data]);
  const inst = "Kitchen-abc._googlecast._tcp.local", txt = Buffer.concat(["id=abc", "md=Test Speaker 1", "fn=Kitchen speaker"].map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)])));
  const pkt = Buffer.concat([Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 4, 0, 0, 0, 0]), rr("_googlecast._tcp.local", 12, name(inst)), rr(inst, 33, Buffer.concat([Buffer.from([0, 0, 0, 0, 0x1f, 0x49]), name("abc.local")])), rr(inst, 16, txt), rr("abc.local", 1, Buffer.from([192, 168, 1, 50]))]);
  const recs = cast.parseDns(pkt);
  ok("an mDNS answer is read: name, model, port and address", recs.find((r) => r.type === 16).txt.fn === "Kitchen speaker" && recs.find((r) => r.type === 33).port === 8009 && recs.find((r) => r.type === 1).ip === "192.168.1.50", JSON.stringify(recs));

  // playing a clip: volume up for the clip and back after, the clip fetched from the URL, done when it has played
  const sp = fakeSpeaker(18009, { volume: 0.3 });
  const clip = http.createServer((q, r) => { r.writeHead(200, { "Content-Type": "audio/wav" }); r.end(Buffer.alloc(3000)); }).listen(18010, "127.0.0.1");
  await sleep(200);
  let r = await cast.play({ host: "127.0.0.1", port: 18009 }, "http://127.0.0.1:18010/clip/x.wav", { plain: true, seconds: 1, volume: 0.6, interrupt: false });
  await sleep(400);
  ok("the speaker plays the clip and Atlas waits until it has finished", r.ok && sp.fetched().length === 1 && sp.fetched()[0].status === 200, JSON.stringify(r) + " " + JSON.stringify(sp.fetched()));
  ok("the Default Media Receiver is launched and the clip loaded as audio", sp.got.some((x) => x.data && x.data.type === "LAUNCH" && x.data.appId === "CC1AD845") && sp.loads()[0].data.media.contentType === "audio/wav");
  ok("the volume goes up for the clip and back to where it was", JSON.stringify(sp.vols()) === "[0.6,0.3]", JSON.stringify(sp.vols()));
  sp.close();
  const busy = fakeSpeaker(18011, { busy: true }); await sleep(150);
  r = await cast.play({ host: "127.0.0.1", port: 18011 }, "http://127.0.0.1:18010/clip/x.wav", { plain: true, seconds: 1, interrupt: false });
  ok("while the speaker plays music, Atlas leaves it alone (unless told to talk over music)", !r.ok && r.busyWith === "Spotify" && !busy.loads().length, JSON.stringify(r));
  busy.close();
  r = await cast.play({ host: "127.0.0.1", port: 18099 }, "http://127.0.0.1:18010/x.wav", { plain: true, seconds: 1 });
  ok("a speaker that isn't there gives a plain error", !r.ok && /Couldn't reach the speaker/.test(r.error), JSON.stringify(r));
  clip.close();

  // the speaker module: quiet hours, switched-off kinds, one-time clips
  let set = { on: true, device: "Kitchen speaker", announce: { leaveBy: true, morning: false, reminders: true }, quietStart: "22:00", quietEnd: "07:00", clipPort: 18012 }, at = new Date(2026, 11, 15, 23, 0).getTime(), plays = [];
  const speaker = require(path.join(APP, "speaker.js"))({ settings: () => set, now: () => at, lan: () => "127.0.0.1", log: () => {},
    find: async () => [{ name: "Kitchen speaker", host: "127.0.0.1", port: 1 }],
    say: async (t) => ({ wav: Buffer.alloc(16044) }),
    play: async (d, url, o) => { const g = await new Promise((res) => http.get(url, (x) => { x.resume(); x.on("end", () => res(x.statusCode)); })); plays.push({ d, url, o, got: g }); return { ok: true }; } });
  r = await speaker.announce("Leave in ten minutes.", "leaveBy");
  ok("quiet hours keep Atlas from speaking on its own", !r.ok && r.skipped === "quiet hours" && !plays.length, JSON.stringify(r));
  r = await speaker.announce("Hello.", "ask");
  ok("asking in chat works in quiet hours too", r.ok && plays.length === 1 && plays[0].got === 200, JSON.stringify(r));
  at = new Date(2026, 11, 15, 9, 0).getTime();
  r = await speaker.announce("Good morning.", "morning");
  ok("a kind switched off in settings isn't said", !r.ok && /switched off for morning/.test(r.skipped), JSON.stringify(r));
  r = await speaker.announce("Reminder: water the plants.", "reminders");
  ok("a reminder is said in the daytime, at the chosen volume, without talking over music", r.ok && plays.length === 2 && plays[1].o.interrupt === false && /^http:\/\/127\.0\.0\.1:18012\/clip\/[a-f0-9]{32}\.wav$/.test(plays[1].url), JSON.stringify(plays[1]));
  const again = await new Promise((res) => http.get(plays[1].url, (x) => { x.resume(); res(x.statusCode); }));
  ok("a clip can't be fetched once it has been played", again === 404 && speaker.clipCount() === 0, again);
  const other = await new Promise((res) => http.get("http://127.0.0.1:18012/", (x) => { x.resume(); res(x.statusCode); }));
  ok("the clip server serves nothing else", other === 404, other);
  set = Object.assign({}, set, { device: "" });
  r = await speaker.announce("Hi.", "ask");
  ok("with no speaker chosen nothing is tried", !r.ok && r.skipped === "no speaker chosen");
  speaker.stop();

  // leave-by: a heads-up before, then time to leave, never twice, online meetings skipped
  const file = path.join(__dirname, "leaveby_unit.json"); try { fs.unlinkSync(file); } catch (e) { /* none */ }
  let t = new Date(2026, 11, 15, 13, 0).getTime(); const alerts = [], routes = [];
  const evs = [{ summary: "Dentist", location: "12 Elm St, Springfield", _at: new Date(2026, 11, 15, 14, 30).getTime() },
    { summary: "Team call", location: "https://meet.example.com/abc", _at: new Date(2026, 11, 15, 14, 0).getTime() },
    { summary: "All-day thing", location: "Somewhere", _at: new Date(2026, 11, 15, 0, 0).getTime(), _allDay: true }];
  const mk = () => require(path.join(APP, "leaveby.js"))({ file, now: () => t, settings: () => ({ on: true, bufferMinutes: 5, leadMinutes: 10, lookaheadHours: 4, checkMinutes: 15, maxRoutesPerDay: 40 }),
    events: async () => evs, origin: () => "1 Test Rd", route: async (a, b) => { routes.push(b); return { ok: true, minutes: 25 }; }, alert: async (a) => alerts.push(a), log: () => {} });
  let lb = mk();
  await lb.tick();
  ok("the drive time is looked up for the event with a place, not the online meeting", routes.length === 1 && routes[0] === "12 Elm St, Springfield", JSON.stringify(routes));
  ok("nothing is said too early", !alerts.length);
  ok("the leave time counts the drive and the extra minutes", lb.upcoming()[0].leaveAt === new Date(2026, 11, 15, 14, 0).getTime(), new Date(lb.upcoming()[0].leaveAt).toString());
  t = new Date(2026, 11, 15, 13, 51).getTime(); await lb.tick();
  ok("a heads-up comes ten minutes before you need to leave", alerts.length === 1 && alerts[0].kind === "soon" && /Leave in 9 minutes for Dentist at 2:30 PM/.test(alerts[0].text) && /leave by 2:00 PM/.test(alerts[0].text), JSON.stringify(alerts));
  t = new Date(2026, 11, 15, 13, 55).getTime(); await lb.tick();
  ok("and not again a few minutes later", alerts.length === 1);
  ok("as the event gets close the drive time is checked again", routes.length === 2, routes.length);
  lb = mk(); t = new Date(2026, 11, 15, 14, 1).getTime(); await lb.tick();
  ok("then 'time to leave' when it's time, even after a restart", alerts.length === 2 && alerts[1].kind === "go" && /^Time to leave for Dentist/.test(alerts[1].text), JSON.stringify(alerts[1]));
  t = new Date(2026, 11, 15, 14, 3).getTime(); await lb.tick();
  ok("never twice", alerts.length === 2);
  try { fs.unlinkSync(file); } catch (e) { /* gone */ }
  const late = []; t = new Date(2026, 11, 15, 14, 12).getTime();
  const lb2 = require(path.join(APP, "leaveby.js"))({ file, now: () => t, settings: () => ({ on: true, bufferMinutes: 5, leadMinutes: 10 }), events: async () => evs, origin: () => "1 Test Rd", route: async () => ({ ok: true, minutes: 25 }), alert: async (a) => late.push(a) });
  await lb2.tick();
  ok("first seen when it's already past the leave time: says you're late", late.length === 1 && late[0].kind === "late" && /should have left 12 minutes ago/.test(late[0].text), JSON.stringify(late));
  try { fs.unlinkSync(file); } catch (e) { /* gone */ }

  // Home Assistant
  const ha = fakeHA(18123); await sleep(150);
  const home = require(path.join(APP, "homeassistant.js"))({ cfg: { homeAssistantUrl: "http://127.0.0.1:18123/", homeAssistantToken: "test-token" }, settings: () => ({}) });
  const st = await home.states("");
  ok("Home Assistant states are read, without system entities", st.length === 3 && st.find((e) => e.id === "sensor.porch_temp").unit === "°F" && !st.some((e) => /^update\./.test(e.id)), JSON.stringify(st));
  ok("a filter narrows them", (await home.states("lamp")).map((e) => e.id).join() === "light.living_room");
  await home.act("light.living_room", "turn_on", { brightness_pct: 40 });
  const call = ha.calls[ha.calls.length - 1];
  ok("an action calls the right service with the entity", call.method === "POST" && call.url === "/api/services/light/turn_on" && call.body.entity_id === "light.living_room" && call.body.brightness_pct === 40, JSON.stringify(call));
  ok("lights just happen; locks need approval", home.tier("light", "turn_on") === "yes" && home.tier("lock", "unlock") === "approve" && home.tier("cover", "open_cover") === "approve" && home.tier("alarm_control_panel", "alarm_disarm") === "approve");
  let err = ""; try { await home.act("light; rm", "turn_on"); } catch (e) { err = e.message; }
  ok("a made-up entity id is refused before anything is sent", /isn't a Home Assistant entity id/.test(err));
  const bad = require(path.join(APP, "homeassistant.js"))({ cfg: { homeAssistantUrl: "http://127.0.0.1:18123", homeAssistantToken: "wrong" }, settings: () => ({}) });
  err = ""; try { await bad.states(); } catch (e) { err = e.message; }
  ok("a wrong token says so plainly", /rejected the token/.test(err), err);
  ha.close();

  // Spotify playback is a harmless change; removing from a playlist still needs approval
  const tiers = require(path.join(APP, "composio/tiers.js"))({ settings: () => require(path.join(APP, "settings.js")).DEFAULTS.tiers, overridesFile: path.join(__dirname, "no-overrides.json") });
  const tier = (s) => tiers.classify({ slug: s, toolkit: s.split("_")[0].toLowerCase(), tags: null }).tier;
  ok("Spotify play, pause, volume and moving playback just happen", ["SPOTIFY_START_RESUME_PLAYBACK", "SPOTIFY_PAUSE_PLAYBACK", "SPOTIFY_SET_PLAYBACK_VOLUME", "SPOTIFY_TRANSFER_PLAYBACK"].every((s) => tier(s) === "yellow"));
  ok("but removing songs from a playlist still needs approval, and other services' transfers stay red", tier("SPOTIFY_REMOVE_ITEMS_FROM_PLAYLIST") === "red" && tier("STRIPE_TRANSFER_FUNDS") === "red");
  try { fs.unlinkSync(path.join(__dirname, "no-overrides.json")); } catch (e) { /* none */ }
}

/* ----- the server ----- */
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let s = ""; x.on("data", (c) => (s += c)); x.on("end", () => { let j = null; try { j = JSON.parse(s); } catch (e) { /* not json */ } res({ status: x.statusCode, json: j, text: s }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
require("./mock_base.js")({ port: 11570, once: () => JSON.stringify({}), stream: (b, c) => {
  if (c.last.role === "tool") return c.say(/approval/.test(c.lastText) ? "It's waiting for your approval." : "Done.");
  if (/lamp on/.test(c.u)) return c.call("home_control", { entity: "light.living_room", action: "turn_on" });
  if (/unlock/.test(c.u)) return c.call("home_control", { entity: "lock.front_door", action: "unlock" });
  c.say("Sure.");
} });
async function chat(text) { const n = (await req("GET", "/api/history")).json.messages.length; await req("POST", "/api/send", { text }); for (let i = 0; i < 40; i++) { await sleep(250); const m = (await req("GET", "/api/history")).json.messages; if (m.length >= n + 2 && m[m.length - 1].role === "assistant") return m[m.length - 1]; } return null; }
const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
async function server() {
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA);
  fs.writeFileSync("fake_composio.log", "");
  fs.writeFileSync("home_state.json", JSON.stringify({ connected: ["googlecalendar", "google_maps", "spotify"], routeSeconds: 1500, world: { events: [
    { summary: "Dentist", inH: 0.5, durH: 1, location: "12 Elm St, Springfield" },
    { summary: "Team call", inH: 0.4, durH: 0.5, location: "https://meet.example.com/abc" }], tasks: [], unread: [] } }));
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11570", port: PORT, voicePort: 5170, webSearch: false, homeAssistantUrl: "http://127.0.0.1:18124", homeAssistantToken: "test-token" })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { on: false }, askGate: { on: false }, honesty: { on: false },
    speaker: { device: "", quietStart: "00:00", quietEnd: "00:00", clipPort: 18013, volume: 60 }, leaveBy: { on: true, home: "1 Test Rd", leadMinutes: 10, bufferMinutes: 5 } }));
  const sp = fakeSpeaker(18014, { volume: 0.25 }), ha = fakeHA(18124);
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_HEARTBEAT_CHECK_MS: "600000", ATLAS_NIGHTLY_CHECK_MS: "600000", ATLAS_LEAVEBY_CHECK_MS: "800",
    COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "fake_composio.log"), ATLAS_FAKE_STATE: path.join(__dirname, "home_state.json"),
    ATLAS_CAST_FAKE: JSON.stringify([{ name: "Living room speaker", model: "Test", host: "127.0.0.1", port: 18014 }]) }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  ok("server starts", up, out.slice(-400));
  for (let i = 0; i < 40; i++) { const s = (await req("GET", "/api/composio/status")).json; if (s && s.refreshedAt) break; await sleep(300); }

  let v = (await req("POST", "/api/home", { action: "find" })).json;
  ok("Find speakers lists the speaker on the network", v && v.speaker.devices.length === 1 && v.speaker.devices[0].name === "Living room speaker", JSON.stringify(v && v.speaker));
  ok("the panel knows Calendar, Maps and Spotify are connected, and Home Assistant is set up", v.leaveBy.calendar && v.leaveBy.maps && v.spotify && v.home.configured, JSON.stringify(v.leaveBy) + JSON.stringify(v.home));
  // no leave-by alert can be spoken before a speaker is chosen; give the check a moment to run first
  for (let i = 0; i < 30; i++) { const h = (await req("GET", "/api/history")).json; if (h && h.messages.some((m) => /Leave in|Time to leave/.test(m.text))) break; await sleep(300); }
  const h = (await req("GET", "/api/history")).json.messages, alert = h.find((m) => /Leave in|Time to leave/.test(m.text));
  ok("a leave-by alert appears in the chat for the event with a place", !!alert && /Dentist/.test(alert.text) && /25 minutes with traffic/.test(alert.text), JSON.stringify(h.map((m) => m.text)));
  const log = fs.readFileSync("fake_composio.log", "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.exec === "GOOGLE_MAPS_GET_ROUTE");
  ok("the drive time came from Google Maps, from home, and not for the online meeting", log.length >= 1 && log.every((x) => x.args.origin_address === "1 Test Rd" && x.args.destination_address === "12 Elm St, Springfield" && x.args.routing_preference === "TRAFFIC_AWARE"), JSON.stringify(log));
  ok("with no speaker chosen the alert wasn't tried on a speaker", !sp.loads().length);
  v = (await req("GET", "/api/home")).json;
  ok("the panel shows the trip and when to leave", v.leaveBy.upcoming.length === 1 && v.leaveBy.upcoming[0].summary === "Dentist" && v.leaveBy.upcoming[0].minutes === 25, JSON.stringify(v.leaveBy.upcoming));

  v = (await req("POST", "/api/home", { action: "speaker", patch: { device: "Living room speaker" } })).json;
  ok("choosing the speaker saves it", v.speaker.settings.device === "Living room speaker" && JSON.parse(fs.readFileSync(setFile, "utf8")).speaker.device === "Living room speaker");
  let r = await req("POST", "/api/home", { action: "test" });
  await sleep(300);
  ok("Test speaks on the speaker: it fetches Atlas's clip from this PC and plays it", r.status === 200 && sp.loads().length === 1 && sp.fetched().length === 1 && sp.fetched()[0].status === 200 && sp.fetched()[0].type === "audio/wav", r.text.slice(0, 300) + " " + JSON.stringify(sp.fetched()));
  ok("at the announcement volume, then back to the speaker's own", JSON.stringify(sp.vols()) === "[0.6,0.25]", JSON.stringify(sp.vols()));
  ok("the panel shows it was said", r.json.speaker.last && r.json.speaker.last.ok && r.json.speaker.last.device === "Living room speaker");
  const act = fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8");
  ok("speaker use and leave-by alerts are in the activity log", /Said on Living room speaker/.test(act), act.slice(-500));
  r = await req("POST", "/api/home", { action: "speaker", patch: { device: "Living room speaker", nope: 1, clipPort: 1 } });
  ok("the panel can't change the network settings of the clip server", JSON.parse(fs.readFileSync(setFile, "utf8")).speaker.clipPort === 18013);
  const usage = fs.readFileSync(path.join(DATA, "composio-calls.jsonl"), "utf8");
  ok("drive-time lookups count as Atlas's own calls", /"source":"leaveby"/.test(usage));
  // Home Assistant from the chat: a lamp just happens, a lock waits for the Approve tap
  let reply = await chat("turn the lamp on please");
  ok("asking for the lamp switches it on in Home Assistant", ha.calls.some((c) => c.url === "/api/services/light/turn_on" && c.body.entity_id === "light.living_room") && reply && /Done/.test(reply.text), JSON.stringify(ha.calls.map((c) => c.url)) + " " + (reply && reply.text));
  reply = await chat("unlock the front door");
  const pings = (await req("GET", "/api/pings")).json.pings.filter((p) => p.status === "open");
  ok("unlocking the door waits for approval and nothing is unlocked yet", pings.length === 1 && /unlock lock\.front_door/.test(pings[0].text) && !ha.calls.some((c) => /\/lock\//.test(c.url)), JSON.stringify(pings) + " " + JSON.stringify(ha.calls.map((c) => c.url)));
  ok("and Atlas says it's waiting, not that it's done", reply && /approval/.test(reply.text), reply && reply.text);
  await req("POST", "/api/pings/" + pings[0].id + "/answer", { choice: "Approve" });
  for (let i = 0; i < 20 && !ha.calls.some((c) => /\/lock\/unlock/.test(c.url)); i++) await sleep(200);
  await sleep(300);
  const h2 = (await req("GET", "/api/history")).json.messages;
  ok("Approve unlocks it, and the chat says so", ha.calls.some((c) => c.url === "/api/services/lock/unlock" && c.body.entity_id === "lock.front_door") && h2.some((m) => /Done, as you approved: Home: unlock lock\.front_door/.test(m.text)), JSON.stringify(h2.slice(-3).map((m) => m.text)));
  ha.close();
  sp.close();
}

(async () => {
  try { await unit(); await server(); }
  catch (e) { ok("no crash", false, e.stack); }
  finally {
    if (srv) srv.kill();
    fs.writeFileSync(cfgFile, cfgBak);
    try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    try { fs.unlinkSync("home_state.json"); } catch (e) { /* none */ }
    console.log(bad ? "\n" + bad + " FAILED" : "\nall passed");
    process.exit(bad ? 1 : 0);
  }
})();
