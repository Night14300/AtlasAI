// Spotify on Atlas Hub (README 94), offline against fake_hub.js (a pretend Spotify sign-in and player, made-up songs).
// Part 1: the real Hub, gateway, tiers and DPAPI store. Part 2: the real server: the phone pastes the client ID, signs in
// by pasting the failed 127.0.0.1 address, switches Spotify to the Hub, and the glasses' Now playing reads and controls it.
// Run with: bash sandbox.sh hub_spotify_run.sh
const fs = require("fs"), path = require("path"), os = require("os"), http = require("http"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hubsp-"));
process.env.ATLAS_HUB_SECRETS_DIR = path.join(dir, "secrets");
process.env.ATLAS_COMPOSIO_FAKE = path.join(__dirname, "fake_composio.js");
process.env.ATLAS_FAKE_LOG = path.join(dir, "composio.log");
process.env.ATLAS_FAKE_STATE = path.join(dir, "composio-state.json");
fs.writeFileSync(process.env.ATLAS_FAKE_STATE, JSON.stringify({ connected: ["gmail"] }));
const FAKE = require("./fake_hub.js");
const { DEFAULTS } = require(APP + "/settings.js");
const S = JSON.parse(JSON.stringify(DEFAULTS));
const tiers = require(APP + "/composio/tiers.js")({ settings: () => S.tiers, overridesFile: path.join(dir, "ov.json") });
let gw = null;
const usage = require(APP + "/composio/usage.js")({ countsFile: path.join(dir, "counts.json"), logFile: path.join(dir, "calls.jsonl"), settings: () => S.limits, scrub: (t) => gw.scrub(t) });
const told = [];
const hub = require(APP + "/hub")({ dataDir: dir, settings: () => S.hub, port: () => 3199, onChange: () => { if (gw) gw.clearCache(); }, onSignedOut: (tk, name, auth) => told.push(tk + ":" + auth) });
gw = require(APP + "/composio/gateway.js")({ apiKey: () => "ak_test_key_123456", settings: () => S.composio, tiers, tierSettings: () => S.tiers, usage, dataDir: dir, hub });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, phase = "";
const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + phase + "] " + n + (c || x === undefined ? "" : " | " + String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400))); };
const CID = FAKE.SPOTIFY_CLIENT;
const allFiles = (d) => { let out = []; try { fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const p = path.join(d, e.name); out = out.concat(e.isDirectory() ? allFiles(p) : [p]); }); } catch (e) { /* none */ } return out; };
const leaks = (d, secret) => allFiles(d).filter((f) => fs.readFileSync(f, "latin1").indexOf(secret) >= 0).map((f) => path.relative(d, f));
const spLog = () => FAKE.state().log.filter((l) => /spotify/.test(l.host));

(async () => {
  const fake = await FAKE.start(0);
  process.env.ATLAS_HUB_FAKE = "http://127.0.0.1:" + fake.address().port;
  /* ---------------- part 1: the Hub on its own ---------------- */
  phase = "hub";
  let v = hub.view(), s = v.services.find((x) => x.toolkit === "spotify");
  ok("Spotify is a Hub service, not signed in, on Composio until switched", s && s.auth === "spotify" && s.state === "not connected" && s.mode === "composio" && !v.spotifyClient && v.spotifyRedirect === "http://127.0.0.1:3199/api/hub/oauth/spotify", s);
  ok("reading is green and every control is yellow (your own music)", s.actions.filter((a) => a.tier === "green").length === 4 && s.actions.filter((a) => a.tier === "yellow").length === 6 && !s.actions.some((a) => a.tier === "red"), s.actions);
  let threw = null; try { await hub.setSecret("spotify_client_id", "not-a-client-id"); } catch (e) { threw = e.message; }
  ok("a wrong-looking client ID is refused", /doesn't look like/.test(threw || ""));
  await hub.setSecret("spotify_client_id", CID);
  ok("the client ID is saved encrypted (not readable on disk)", hub.view().spotifyClient && leaks(dir, CID).length === 0, leaks(dir, CID));
  hub.setMode("spotify", "hub");
  let r = await gw.connect("spotify");
  const u = r.ok ? new URL(r.data.url) : null;
  ok("Sign in with Spotify gives Spotify's page: PKCE (S256), the 127.0.0.1 return address, only the three player scopes, no secret",
    u && u.hostname === "accounts.spotify.com" && u.searchParams.get("client_id") === CID && u.searchParams.get("code_challenge_method") === "S256" && u.searchParams.get("code_challenge").length >= 43 &&
    u.searchParams.get("redirect_uri") === "http://127.0.0.1:3199/api/hub/oauth/spotify" && u.searchParams.get("scope") === "user-read-playback-state user-modify-playback-state user-read-currently-playing" && !u.searchParams.get("client_secret"), r);
  threw = null; try { await hub.finishSpotify({ code: "code-spotify", state: "made-up" }); } catch (e) { threw = e.message; }
  ok("a return Atlas didn't start signs nothing in", /old or wasn't made by Atlas/.test(threw || "") && hub.view().services.find((x) => x.toolkit === "spotify").state === "not connected");
  threw = null; try { await hub.finishSpotify({ error: "access_denied", state: u.searchParams.get("state") }); } catch (e) { threw = e.message; }
  ok("cancelling on Spotify's page says so", /cancelled/.test(threw || ""));
  r = await gw.connect("spotify"); let u2 = new URL(r.data.url);
  FAKE.state().sp.scope = "user-read-playback-state";
  threw = null; try { await hub.finishSpotify({ code: "code-spotify", state: u2.searchParams.get("state") }); } catch (e) { threw = e.message; }
  ok("a sign-in without the control scopes is refused and names what's missing", /user-modify-playback-state/.test(threw || "") && hub.view().services.find((x) => x.toolkit === "spotify").state === "not connected", threw);
  FAKE.state().sp.scope = null;
  r = await gw.connect("spotify"); u2 = new URL(r.data.url);
  const done = await hub.finishSpotify({ code: "code-spotify", state: u2.searchParams.get("state") });
  ok("signing in works, with the verifier and no client secret", done === "spotify" && hub.view().services.find((x) => x.toolkit === "spotify").state === "active" && FAKE.state().log.some((l) => l.host === "accounts.spotify.com"));
  ok("the tokens are only in the encrypted store", leaks(dir, "rt-sp-1").length === 0 && leaks(dir, "at-sp-1").length === 0);

  r = await gw.execute("SPOTIFY_GET_PLAYBACK_STATE", {}, { maxTier: "green", source: "hud" });
  ok("the glasses' read works through the Hub (green), with song, artist, device and volume", r.ok && r.data.item.name === "Midnight Circuit" && r.data.item.artists[0].name === "The Made-Up Band" && r.data.device.name === "Desk speaker" && r.data.device.volume_percent === 40 && r.data.available_markets === undefined, r);
  r = await gw.execute("SPOTIFY_PAUSE_PLAYBACK", {}, { maxTier: "green", source: "hud" });
  ok("a control can't run where only reading is allowed (the HUD's background read)", !r.ok && r.code === "tier_blocked" && FAKE.state().sp.playing === true, r);
  r = await gw.execute("SPOTIFY_PAUSE_PLAYBACK", {}, { maxTier: "yellow", source: "user" });
  ok("pause runs as a yellow action from the person's tap", r.ok && FAKE.state().sp.playing === false, r);
  r = await gw.execute("SPOTIFY_SKIP_TO_NEXT", {}, { maxTier: "yellow", source: "user" });
  const r2 = await gw.execute("SPOTIFY_SET_PLAYBACK_VOLUME", { volume_percent: 55 }, { maxTier: "yellow", source: "user" });
  ok("next and volume work", r.ok && r2.ok && FAKE.state().sp.i === 1 && FAKE.state().sp.vol === 55);
  const before = spLog().length;
  r = await gw.execute("SPOTIFY_SET_PLAYBACK_VOLUME", { volume_percent: 140 }, { maxTier: "yellow", source: "user" });
  const r3 = await gw.execute("SPOTIFY_START_RESUME_PLAYBACK", { uris: ["https://evil.example/x"] }, { maxTier: "yellow", source: "user" });
  ok("bad inputs are refused before anything reaches Spotify", !r.ok && !r3.ok && spLog().length === before, [r.error, r3.error]);
  r = await gw.execute("SPOTIFY_SEARCH_FOR_ITEM", { q: "neon", type: ["track"], limit: 50 }, { source: "chat" });
  ok("search works and keeps within Spotify's limit of 10 for new apps", r.ok && r.data.tracks.items[1].uri === "spotify:track:1301WleyT98MSxVHPZCA6M" && /limit=10/.test(spLog().slice(-1)[0].path), r);
  r = await gw.execute("SPOTIFY_START_RESUME_PLAYBACK", { uris: ["spotify:track:1301WleyT98MSxVHPZCA6M"] }, { maxTier: "yellow", source: "user" });
  const rq = await gw.execute("SPOTIFY_ADD_ITEM_TO_PLAYBACK_QUEUE", { uri: "spotify:track:4iV5W9uYEdYUVa79Axb7Rh" }, { maxTier: "yellow", source: "user" });
  ok("playing a found song and queueing one work", r.ok && rq.ok && FAKE.state().sp.played[0] === "spotify:track:1301WleyT98MSxVHPZCA6M" && FAKE.state().sp.queued === "spotify:track:4iV5W9uYEdYUVa79Axb7Rh");
  FAKE.state().sp.device = false;
  r = await gw.execute("SPOTIFY_SKIP_TO_NEXT", {}, { maxTier: "yellow", source: "user" });
  const rs = await gw.execute("SPOTIFY_GET_PLAYBACK_STATE", {}, { maxTier: "green", source: "hud" });
  ok("with Spotify open nowhere: a plain message, and the read says nothing is playing", !r.ok && /isn't open on any device/.test(r.error) && rs.ok && rs.data.is_playing === false && rs.data.item === null, [r.error, rs.data]);
  FAKE.state().sp.device = true; FAKE.state().sp.premium = false;
  r = await gw.execute("SPOTIFY_PAUSE_PLAYBACK", {}, { maxTier: "yellow", source: "user" });
  ok("without Premium: says controls need Premium", !r.ok && /Premium/.test(r.error), r.error);
  FAKE.state().sp.premium = true;

  // Spotify rotates refresh tokens: after the hour runs out the new one must be kept, or the next refresh fails.
  delete FAKE.state().sp.access["at-sp-1"];
  r = await gw.execute("SPOTIFY_GET_PLAYBACK_STATE", {}, { maxTier: "green", source: "hud" });
  ok("an expired access token is refreshed once and the call goes through", r.ok && FAKE.state().sp.refresh["rt-sp-2"] && !FAKE.state().sp.refresh["rt-sp-1"], r);
  delete FAKE.state().sp.access["at-sp-2"];
  r = await gw.execute("SPOTIFY_GET_PLAYBACK_STATE", {}, { maxTier: "green", source: "hud" });
  ok("the rotated refresh token was saved and works the next time", r.ok && FAKE.state().sp.refresh["rt-sp-3"], r);
  ok("rotated tokens aren't readable on disk either", leaks(dir, "rt-sp-3").length === 0);
  const execs = fs.existsSync(process.env.ATLAS_FAKE_LOG) ? fs.readFileSync(process.env.ATLAS_FAKE_LOG, "utf8") : "";
  ok("nothing went through Composio", !/SPOTIFY/.test(execs));

  FAKE.state().sp.refresh = {}; delete FAKE.state().sp.access["at-sp-3"];
  r = await gw.execute("SPOTIFY_GET_PLAYBACK_STATE", {}, { maxTier: "green", source: "hud" });
  ok("a refused refresh says reconnect, marks Spotify signed out and tells the person once", !r.ok && r.code === "auth_expired" && hub.view().services.find((x) => x.toolkit === "spotify").state === "expired" && told.join() === "spotify:spotify", [r, told]);
  await hub.disconnect("spotify");
  ok("signing out forgets the sign-in", hub.view().services.find((x) => x.toolkit === "spotify").state === "not connected");

  /* ---------------- part 2: the real server, from the phone and the glasses ---------------- */
  phase = "server";
  FAKE.reset();
  const PORT = 3172, DATA = path.join(APP, "data"), cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
  require("./mock_base.js")({ port: 11572, once: () => JSON.stringify({ nothing_worth_doing: true, actions: [] }), stream: (b, c) => c.say("Hello.") });
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hubsp2-"));
  fs.writeFileSync(path.join(tmp, "state.json"), JSON.stringify({ connected: ["gmail"] }));
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11572", port: PORT, voicePort: 5172, webSearch: false, weather: false })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false, startupDelayMinutes: 600 }, journal: { on: false }, nightly: { time: "00:00", busyMinutes: 0 } }));
  const srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, {
    ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "test", ATLAS_FAKE_LOG: path.join(tmp, "composio.log"), ATLAS_FAKE_STATE: path.join(tmp, "state.json"),
    ATLAS_HUB_FAKE: "http://127.0.0.1:" + fake.address().port, ATLAS_HUB_SECRETS_DIR: path.join(tmp, "secrets") }) });
  let out = ""; srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  const req = (method, p, body, headers) => new Promise((res, rej) => {
    const q = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, headers: x.headers, text: t, json: j }); }); });
    q.on("error", rej); if (body) q.write(JSON.stringify(body)); q.end();
  });
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { up = (await req("GET", "/api/state")).status === 200; } catch (e) { /* not up */ } }
  ok("the server starts", up, out.slice(-600));
  try {
    const TS = { Host: "atlas-pc.example.ts.net:" + PORT };
    const nc = (await req("POST", "/api/pair/new", {})).json || {};
    r = await req("POST", "/api/pair", { code: nc.code, name: "Test phone" }, TS);
    const PH = Object.assign({ Cookie: String((r.headers["set-cookie"] || [])[0] || "").split(";")[0] }, TS);
    r = await req("GET", "/api/hub/phone", null, PH);
    ok("the phone sees Spotify, and the exact Redirect URI to give the Spotify app", r.status === 200 && r.json.services.some((x) => x.toolkit === "spotify" && x.auth === "spotify") && r.json.spotifyRedirect === "http://127.0.0.1:" + PORT + "/api/hub/oauth/spotify" && r.json.spotifyClient === false, r.text);
    r = await req("POST", "/api/hub/phone/connect", { toolkit: "spotify" }, PH);
    ok("signing in before the client ID is saved says what to do", r.status === 400 && /client ID/.test(r.json.error), r.text);
    r = await req("POST", "/api/hub/phone/secret", { toolkit: "spotify", value: CID }, PH);
    ok("the phone saves the client ID, and it never comes back", r.status === 200 && r.json.spotifyClient === true && r.text.indexOf(CID) < 0, r.text);
    r = await req("POST", "/api/hub/phone/connect", { toolkit: "spotify" }, PH);
    const su = new URL(r.json.url);
    ok("the phone gets Spotify's sign-in link", su.hostname === "accounts.spotify.com" && su.searchParams.get("redirect_uri") === "http://127.0.0.1:" + PORT + "/api/hub/oauth/spotify");
    r = await req("POST", "/api/hub/phone/finish", { url: "127.0.0.1:" + PORT + "/api/hub/oauth/spotify?code=code-spotify&state=" + encodeURIComponent(su.searchParams.get("state")) }, PH);
    ok("pasting the page that didn't load finishes the Spotify sign-in", r.status === 200 && r.json.services.find((x) => x.toolkit === "spotify").state === "active", r.text);
    r = await req("POST", "/api/hub/phone/mode", { toolkit: "spotify", mode: "hub" }, PH);
    ok("Spotify switches to Atlas Hub from the phone", r.status === 200 && r.json.services.find((x) => x.toolkit === "spotify").mode === "hub");
    let st = null; for (let i = 0; i < 25; i++) { await sleep(300); st = (await req("GET", "/api/composio/status?refresh=1")).json; if (st && st.connected.some((c) => c.slug === "spotify")) break; }
    ok("Atlas counts Spotify as connected (from the Hub)", st && st.connected.some((c) => c.slug === "spotify"), st && st.connected);
    // The glasses: pair, then Now playing reads and controls Spotify through the Hub.
    const ps = (await req("POST", "/glasses-app/api/pair/start", {})).json;
    await req("POST", "/api/glasses", { action: "webpair", code: ps.code }, PH);
    const key = (await req("POST", "/glasses-app/api/pair/check", { pair: ps.pair })).json.key, BK = { Authorization: "Bearer " + key };
    let m = null; for (let i = 0; i < 20; i++) { m = ((await req("GET", "/glasses-app/api/feed?music=1", null, BK)).json.glasses || {}).music; if (m && m.title) break; await sleep(300); }
    ok("the glasses' Now playing shows the song from Spotify through the Hub", m && m.on && m.title === "Midnight Circuit" && m.device === "Desk speaker", m);
    r = await req("POST", "/glasses-app/api/music", { cmd: "next" }, BK);
    ok("next on the glasses skips the song", r.status === 200 && r.json.music.title === "Neon Weather", r.text);
    const calls = fs.existsSync(path.join(DATA, "composio-calls.jsonl")) ? fs.readFileSync(path.join(DATA, "composio-calls.jsonl"), "utf8") : "";
    ok("the call log shows Spotify ran on the Hub", /SPOTIFY_SKIP_TO_NEXT[^\n]*"via":"hub"|"via":"hub"[^\n]*SPOTIFY_SKIP_TO_NEXT/.test(calls), calls.slice(-400));
    const act = fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8");
    ok("the activity log has the client ID saved, the sign-in and the switch, with no secrets", /Spotify client ID was saved from Test phone/.test(act) && /Spotify was signed in from Test phone/.test(act) && act.indexOf(CID) < 0 && !/rt-sp|at-sp/.test(act), act.slice(-600));
    const files = allFiles(DATA);
    ok("no Spotify token or client ID in Atlas's data or output", files.every((f) => !/rt-sp-|at-sp-/.test(fs.readFileSync(f, "latin1")) && fs.readFileSync(f, "latin1").indexOf(CID) < 0) && !/rt-sp-|at-sp-/.test(out) && out.indexOf(CID) < 0);
  } finally { srv.kill(); fs.writeFileSync(cfgFile, cfgBak); }
  fake.close();
  console.log(bad ? bad + " FAILED" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
