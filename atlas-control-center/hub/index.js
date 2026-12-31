"use strict";
/*
  Atlas Hub: Atlas's own connectors, replacing Composio one service at a time. Tailscale is kept for the phone.

  One connector interface (hub/connectors/<toolkit>.js):
    { toolkit, name, description, auth: "token" | "google" | "spotify" | "key", secret?, authHeaders?(secret),
      actions: { SLUG: { name, description, tier: green|yellow|red, inputs (JSON schema properties), required, run(args, ctx) } } }
  Sign in, list actions, run, approval needed (the declared tier) and errors (HubError codes) all go through here.

  Approvals are NOT decided here. The gateway (composio/gateway.js) calls this module only for running and describing tools.
  Every call still goes execute -> tiers.classify -> (red) approval record -> runApproved, exactly as for Composio, and a
  connector's declared tier can only RAISE the tier the rules give, never lower it.

  Each service has a switch (data/hub.json "modes"): "composio" (default) or "hub". The tool names and result shapes are
  the same, so the board, feeds, Email clean-up, leave-by and the HUD don't notice which one is used.
*/
const fs = require("fs");
const path = require("path");
const createSecrets = require("./secrets");
const createNet = require("./net");
const createGoogle = require("./google");
const createSpotify = require("./spotify");
const { HubError } = require("./kit");

// Every file in hub/connectors is a connector (see hub/CONNECTORS.md); no list to keep in step.
const listDir = (d) => { try { return fs.readdirSync(d); } catch (e) { return []; } };
const CONNECTORS = listDir(path.join(__dirname, "connectors")).filter((f) => /^[a-z0-9_]+\.js$/.test(f)).map((f) => require("./connectors/" + f))
  .sort((a, b) => ((a.order || 99) - (b.order || 99)) || a.toolkit.localeCompare(b.toolkit)); // order: where Connections lists it
const BY_TOOLKIT = new Map(CONNECTORS.map((c) => [c.toolkit, c]));
const BY_SLUG = new Map();
CONNECTORS.forEach((c) => Object.keys(c.actions).forEach((s) => BY_SLUG.set(s, c)));
const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 200);
const ok = (data) => ({ ok: true, data, error: null, retryable: false, code: "ok" });
const fail = (error, retryable, code) => ({ ok: false, data: null, error, retryable: !!retryable, code: code || "error" });

module.exports = function createHub(o) {
  // o.dataDir, o.settings() -> the "hub" settings section, o.port() -> Atlas's port (for Google's redirect), o.onChange()
  const file = path.join(o.dataDir, "hub.json");
  let st = { modes: {} };
  try { st = Object.assign(st, JSON.parse(fs.readFileSync(file, "utf8"))); } catch (e) { /* first run: everything on Composio */ }
  const save = () => { try { fs.writeFileSync(file + ".tmp", JSON.stringify(st, null, 2)); fs.renameSync(file + ".tmp", file); } catch (e) { console.warn("Could not save hub.json: " + e.message); } };
  const S = () => (o.settings && o.settings()) || {};
  const secrets = o.secrets || createSecrets();
  const net = createNet({ secrets, settings: S });
  const changed = () => { if (o.onChange) o.onChange(); };
  const google = createGoogle({ secrets, net, redirectUri: () => "http://127.0.0.1:" + o.port() + "/api/hub/oauth/google", onChange: changed });
  const spotify = createSpotify({ secrets, net, redirectUri: () => "http://127.0.0.1:" + o.port() + "/api/hub/oauth/spotify", onChange: changed });
  // Services that sign in through a browser (OAuth with PKCE) rather than a pasted token: their own helper keeps the tokens.
  const OAUTH = { google: { state: (tk) => google.state(tk), token: (tk) => google.token(tk), forget: (tk) => google.forget(tk), start: (tk) => google.start(tk), disconnect: (tk) => google.disconnect(tk) },
    spotify: { state: () => spotify.state(), token: () => spotify.token(), forget: () => spotify.forget(), start: () => spotify.start(), disconnect: () => spotify.disconnect() } };
  const oauth = (c) => OAUTH[c.auth] || null;
  const expired = new Set(); // token and key services whose secret was refused

  // The backup switch (README 91) sends every service through Composio without forgetting each one's own choice:
  // turning it off puts each service back where it was.
  const only = (tk) => !!(BY_TOOLKIT.get(tk) || {}).hubOnly; // Google Docs: there is no Composio version of it here
  const own = (tk) => (only(tk) || (BY_TOOLKIT.has(tk) && st.modes[tk] === "hub") ? "hub" : "composio");
  const mode = (tk) => (st.backup && !only(tk) ? "composio" : own(tk));
  const owns = (tk) => mode(tk) === "hub";
  const connectorOf = (slug) => BY_SLUG.get(String(slug || "").toUpperCase()) || null;
  const handles = (slug) => { const c = connectorOf(slug); return !!(c && owns(c.toolkit)); };

  function authState(c) {
    if (oauth(c)) return oauth(c).state(c.toolkit);
    if (!secrets.has(c.secret)) return "not connected";
    return expired.has(c.toolkit) ? "expired" : "active";
  }
  function ctxFor(c) {
    return {
      name: c.name, net, scrub: net.scrub,
      markExpired: () => { if (!oauth(c)) { expired.add(c.toolkit); changed(); } },
      reauth: oauth(c) ? () => oauth(c).forget(c.toolkit) : null,
      authHeaders: async () => {
        if (oauth(c)) return { Authorization: "Bearer " + await oauth(c).token(c.toolkit) };
        const v = await secrets.get(c.secret);
        if (!v) throw new HubError("not connected", "no_connection");
        return c.authHeaders(v);
      }
    };
  }

  // The tool as the gateway describes tools: a JSON input schema, and tags from the declared tier.
  function rawTool(slug) {
    slug = String(slug || "").toUpperCase();
    const c = connectorOf(slug); if (!c) return null;
    const a = c.actions[slug];
    return { slug, name: a.name, description: a.description, toolkit: c.toolkit, tier: a.tier,
      tags: a.tier === "green" ? ["readOnlyHint"] : a.tier === "red" ? ["destructiveHint"] : [],
      inputParameters: { type: "object", properties: a.inputs, required: a.required || [] } };
  }

  // An action's own checks, run BEFORE the gateway makes an approval: an approval card is only ever shown for a call
  // that can run exactly as shown. Returns the problem in plain words, or null.
  function validate(slug, args) {
    const c = connectorOf(slug), a = c && c.actions[String(slug).toUpperCase()];
    if (!a || !a.validate) return null;
    try { a.validate(args || {}); return null; } catch (e) { return e instanceof HubError ? e.message : "Those inputs aren't valid."; }
  }

  // Tell the person once when a service's sign-in stops working (Google "Testing" apps every 7 days, an expired or
  // revoked token). st.told survives restarts, so it isn't repeated; it clears after the service works again or a new
  // key is pasted.
  function signedOut(c) {
    st.told = st.told || {};
    if (st.told[c.toolkit]) return;
    st.told[c.toolkit] = Date.now(); save();
    if (o.onSignedOut) { try { o.onSignedOut(c.toolkit, c.name, c.auth); } catch (e) { /* never let a notice break a tool call */ } }
  }
  async function run(slug, args) {
    slug = String(slug || "").toUpperCase();
    const c = connectorOf(slug);
    if (!c || !owns(c.toolkit)) return fail("There is no Hub tool called " + slug + ".", false, "not_found");
    const st0 = authState(c);
    if (st0 === "not connected") return fail(c.name + " isn't connected for Atlas yet. Connect it in the Connections panel.", false, "no_connection");
    try {
      const data = await c.actions[slug].run(args || {}, ctxFor(c));
      if (!oauth(c) && expired.delete(c.toolkit)) changed();
      if (st.told && st.told[c.toolkit]) { delete st.told[c.toolkit]; save(); } // signed in again and working
      return ok(data == null ? {} : data);
    } catch (e) {
      // Sign-in problems come from the Google helper as plain errors with a code; they mean the same as a HubError's.
      if (!(e instanceof HubError) && e && e.code === "network") return fail("Couldn't reach " + (c.auth === "spotify" ? "Spotify" : "Google") + "'s sign-in service. Try again in a minute.", true, "network");
      if (e instanceof HubError || (e && (e.code === "auth_expired" || e.code === "no_connection"))) {
        if (e.code === "auth_expired") { signedOut(c); return fail("The sign-in for " + c.name + " has expired or was refused. Reconnect it in the Connections panel.", false, "auth_expired"); }
        if (e.code === "no_connection") return fail(c.name + " isn't connected for Atlas yet. Connect it in the Connections panel.", false, "no_connection");
        return fail(net.scrub(e.message), e.retryable, e.code);
      }
      return fail(c.name + " failed: " + short(net.scrub(e && e.message), 200), false, "unknown");
    }
  }

  // A plain word search over the Hub's own tools (no outside call), shaped like the gateway's search result.
  const SYN = [[/\b(delete|remove|trash|erase)/, /DELETE/], [/\b(move|reschedul|change|rename|update|edit|shift|postpone)/, /UPDATE|PATCH/], [/\b(add|create|schedul|new|book|put|block|remind)/, /CREATE/], [/\b(done|complete|finish|close|check off)/, /CLOSE/], [/\b(send|email someone|write to)/, /SEND/], [/\b(reply|answer)/, /REPLY/], [/\b(archive|label|mark)/, /MODIFY/], [/\b(draft)/, /DRAFT/], [/\b(list|show|what|which|read|check|find|search|get|due|today|unread|inbox|agenda)/, /LIST|FETCH|FILTER|FIND|GET/], [/\b(drive|traffic|route|how long|leave|commute)/, /ROUTE/]];
  function search(query, toolkits, limit) {
    const want = String(query || "").toLowerCase(), words = want.split(/\W+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ""));
    const pool = [];
    CONNECTORS.filter((c) => owns(c.toolkit) && (!toolkits || toolkits.indexOf(c.toolkit) >= 0)).forEach((c) => Object.keys(c.actions).forEach((s) => pool.push([s, c])));
    const score = (s, c) => { const a = c.actions[s], text = (s + " " + a.name + " " + a.description + " " + c.name).toLowerCase(); return SYN.reduce((n, v) => n + (v[0].test(want) && v[1].test(s) ? 3 : 0), 0) + words.filter((w) => text.indexOf(w) >= 0).length; };
    return pool.map(([s, c]) => [s, score(s, c)]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, limit || 6).map((x) => x[0]);
  }

  // Services on the Hub that have a sign-in, as connected accounts (the gateway merges them with Composio's).
  function connections() {
    return CONNECTORS.filter((c) => owns(c.toolkit)).map((c) => ({ c, s: authState(c) })).filter((x) => x.s !== "not connected")
      .map((x) => ({ id: "hub_" + x.c.toolkit, toolkit: x.c.toolkit, status: x.s === "active" ? "ACTIVE" : "EXPIRED", state: x.s, updated: null, hub: true }));
  }
  function info(tk) { const c = BY_TOOLKIT.get(tk); return c ? { slug: c.toolkit, name: c.name, description: c.description, toolsCount: Object.keys(c.actions).length, categories: [] } : null; }
  function listTools(tk) { const c = BY_TOOLKIT.get(tk); return c ? Object.keys(c.actions).map((s) => rawTool(s)) : []; }
  const anyActive = () => CONNECTORS.some((c) => owns(c.toolkit) && authState(c) === "active");

  /* ---- the Connections page (control center on the PC only; the routes check that) ---- */
  function view() {
    return {
      backup: !!st.backup, requirePQ: !!S().requirePQ, pq: net.pq(), pqGroup: net.PQ_GROUP, googleClient: google.hasClient(), spotifyClient: spotify.hasClient(), spotifyRedirect: "http://127.0.0.1:" + o.port() + "/api/hub/oauth/spotify", secretsDir: "%LOCALAPPDATA%\\AtlasHub\\secrets",
      services: CONNECTORS.map((c) => ({ toolkit: c.toolkit, name: c.name, about: c.description, auth: c.auth, secret: c.secret || null, mode: mode(c.toolkit), own: own(c.toolkit), hubOnly: !!c.hubOnly, state: authState(c),
        actions: Object.keys(c.actions).map((s) => ({ slug: s, name: c.actions[s].name, tier: c.actions[s].tier })) }))
    };
  }
  function setMode(tk, m) {
    if (!BY_TOOLKIT.has(tk)) throw new Error("The Hub has no connector for " + tk + ".");
    if (m !== "hub" && m !== "composio") throw new Error("The switch is hub or composio.");
    if (only(tk)) throw new Error(BY_TOOLKIT.get(tk).name + " only works through Atlas Hub."); st.modes[tk] = m; save(); changed();
  }
  function setBackup(on) { st.backup = !!on; save(); changed(); }
  // Paste-in secrets. Only these names, never read back out.
  const SETTABLE = { todoist_token: /^[A-Za-z0-9]{20,100}$/, github_token: /^(?:github_pat_[A-Za-z0-9_]{20,255}|gh[pousr]_[A-Za-z0-9]{30,255})$/, google_client_id: /^[A-Za-z0-9._-]{10,200}\.apps\.googleusercontent\.com$/, google_client_secret: /^[A-Za-z0-9._-]{8,200}$/, google_maps_key: /^[A-Za-z0-9_-]{20,100}$/, spotify_client_id: /^[a-f0-9]{32}$/ };
  async function setSecret(name, value) {
    const re = SETTABLE[name]; if (!re) throw new Error("Unknown setting.");
    const v = String(value || "").trim();
    if (v && !re.test(v)) throw new Error("That doesn't look like a " + name.replace(/_/g, " ") + ". Copy it again, without spaces.");
    if (v) await secrets.set(name, v); else secrets.remove(name);
    const c = CONNECTORS.find((x) => x.secret === name); if (c) { expired.delete(c.toolkit); if (st.told && st.told[c.toolkit]) { delete st.told[c.toolkit]; save(); } }
    changed();
  }
  async function disconnect(tk) {
    const c = BY_TOOLKIT.get(tk); if (!c) throw new Error("Unknown service.");
    if (oauth(c)) await oauth(c).disconnect(tk); else { secrets.remove(c.secret); expired.delete(tk); changed(); }
  }
  // Start a sign-in. Google: a link to open. Token or key services: say what to paste.
  async function connect(tk) {
    const c = BY_TOOLKIT.get(tk); if (!c) throw new Error("Unknown service.");
    if (oauth(c)) return { url: await oauth(c).start(tk) };
    return { paste: c.secret };
  }

  return { owns, mode, handles, connectorOf, rawTool, validate, run, search, connections, info, listTools, anyActive, view, setMode, setBackup, backup: () => !!st.backup, setSecret, disconnect, connect,
    finishGoogle: (q) => google.finish(q), finishSpotify: (q) => spotify.finish(q), toolkits: () => CONNECTORS.map((c) => c.toolkit), pq: net.pq, scrub: net.scrub, secrets };
};
