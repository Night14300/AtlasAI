"use strict";
// Signing in to the person's own Google account (for Gmail now, Calendar next) with their own Google Cloud
// "Desktop app" client. The refresh token is kept in data/google.json on this PC and goes only to Google.
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/gmail.modify"
];

module.exports = function createGoogle(o) {
  const cfg = o.cfg, file = path.join(o.dataDir, "google.json");
  let tok = null, access = { token: null, exp: 0 }, pending = new Map(), lastError = null;
  try { tok = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { tok = null; }

  const authUrlBase = () => cfg.googleAuthUrl || "https://accounts.google.com/o/oauth2/v2/auth";
  const tokenUrl = () => cfg.googleTokenUrl || "https://oauth2.googleapis.com/token";
  const configured = () => !!(cfg.googleClientId && cfg.googleClientSecret);
  const connected = () => !!(tok && tok.refresh_token);
  const redirectUri = () => "http://127.0.0.1:" + cfg.port + "/google/callback";
  const b64u = (b) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  function save() {
    fs.mkdirSync(o.dataDir, { recursive: true });
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(tok), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  function raw(method, urlStr, headers, data) {
    return new Promise((resolve, reject) => {
      let u; try { u = new URL(urlStr); } catch (e) { return reject(new Error("Bad Google address.")); }
      const lib = u.protocol === "http:" ? http : https;
      const req = lib.request({ hostname: u.hostname, port: u.port || undefined, family: 4, path: u.pathname + u.search, method, timeout: 15000, headers: Object.assign({ Accept: "application/json" }, headers || {}, data ? { "Content-Length": Buffer.byteLength(data) } : {}) }, (res) => {
        const ch = []; let size = 0;
        res.on("data", (c) => { size += c.length; if (size > 5e6) { req.destroy(new Error("Google sent too much data.")); return; } ch.push(c); });
        res.on("end", () => { const t = Buffer.concat(ch).toString("utf8"); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* not json */ } resolve({ status: res.statusCode, json: j, text: t }); });
      });
      req.on("timeout", () => req.destroy(new Error("Google didn't answer in time.")));
      req.on("error", (e) => reject(new Error(/^Google/.test(e.message) ? e.message : "Couldn't reach Google: " + (e.message || (e.errors && e.errors[0] && (e.errors[0].code || e.errors[0].message)) || e.code || "network error") + (e.code && e.message && e.message.indexOf(e.code) < 0 ? " (" + e.code + ")" : ""))));
      if (data) req.write(data);
      req.end();
    });
  }
  const form = (obj) => Object.keys(obj).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(obj[k])).join("&");

  // Step 1: the address the person opens to sign in.
  function startAuth() {
    if (!configured()) throw new Error("Add googleClientId and googleClientSecret to config.json first (see the README, section 16).");
    for (const [k, v] of pending) if (Date.now() - v.at > 600000) pending.delete(k);
    const state = crypto.randomBytes(16).toString("hex"), verifier = b64u(crypto.randomBytes(32));
    pending.set(state, { verifier, at: Date.now() });
    const q = form({
      client_id: cfg.googleClientId, redirect_uri: redirectUri(), response_type: "code", scope: SCOPES.join(" "),
      access_type: "offline", prompt: "consent", state, code_challenge: b64u(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256"
    });
    return authUrlBase() + "?" + q;
  }
  // Step 2: Google sends the browser back with a one-time code.
  async function finishAuth(query) {
    if (query.error) throw new Error(query.error === "access_denied" ? "Google sign-in was cancelled." : "Google said: " + String(query.error).slice(0, 80));
    const p = pending.get(String(query.state || ""));
    if (!p || Date.now() - p.at > 600000) throw new Error("That sign-in link expired or wasn't started here. Press Connect Google again.");
    pending.delete(String(query.state));
    const r = await raw("POST", tokenUrl(), { "Content-Type": "application/x-www-form-urlencoded" }, form({
      code: String(query.code || ""), client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, redirect_uri: redirectUri(), grant_type: "authorization_code", code_verifier: p.verifier
    }));
    if (r.status !== 200 || !r.json || !r.json.access_token) throw new Error("Google wouldn't finish the sign-in" + (r.json && r.json.error_description ? ": " + String(r.json.error_description).slice(0, 120) : "."));
    if (!r.json.refresh_token) throw new Error("Google didn't give Atlas a long-lived sign-in. Remove Atlas at myaccount.google.com/permissions and press Connect Google again.");
    const granted = String(r.json.scope || "").split(" ");
    const missing = SCOPES.filter((s) => granted.indexOf(s) < 0);
    tok = { refresh_token: r.json.refresh_token, scope: r.json.scope || "", at: Date.now() };
    access = { token: r.json.access_token, exp: Date.now() + (r.json.expires_in || 3600) * 1000 - 60000 };
    lastError = null; save();
    return { missing };
  }
  async function accessToken() {
    if (!connected()) throw new Error("Google isn't connected yet. Open the Notes panel in the control center and press Connect Google.");
    if (access.token && Date.now() < access.exp) return access.token;
    const r = await raw("POST", tokenUrl(), { "Content-Type": "application/x-www-form-urlencoded" }, form({ client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret, refresh_token: tok.refresh_token, grant_type: "refresh_token" }));
    if (r.status !== 200 || !r.json || !r.json.access_token) {
      if (r.json && r.json.error === "invalid_grant") { lastError = "Google ended the sign-in. Press Connect Google again."; throw new Error(lastError); }
      throw new Error("Couldn't refresh the Google sign-in (" + r.status + ").");
    }
    access = { token: r.json.access_token, exp: Date.now() + (r.json.expires_in || 3600) * 1000 - 60000 };
    return access.token;
  }
  async function api(method, url, body) {
    const t = await accessToken();
    const data = body ? JSON.stringify(body) : null;
    const r = await raw(method, url, Object.assign({ Authorization: "Bearer " + t }, data ? { "Content-Type": "application/json" } : {}), data);
    if (r.status === 401) { access = { token: null, exp: 0 }; throw new Error("Google rejected the sign-in. Press Connect Google again."); }
    // Google also answers 403 when a per-minute quota is used up. That is "wait a minute", not a permission problem.
    const why = r.json && r.json.error ? String(r.json.error.message || "") + " " + JSON.stringify(r.json.error.errors || "") : "";
    if (r.status === 403 && /quota exceeded|rate ?limit|userRateLimitExceeded|rateLimitExceeded|too many/i.test(why)) throw new Error("Google says to slow down. Try again in a minute.");
    if (r.status === 403) throw new Error("Google says Atlas isn't allowed to do that" + (r.json && r.json.error && r.json.error.message ? " (" + String(r.json.error.message).slice(0, 100) + ")" : ".") + " Check that Gmail and Calendar are enabled in your Google Cloud project, and press Connect Google again.");
    if (r.status === 429) throw new Error("Google says to slow down. Try again in a minute.");
    if (r.status >= 400) throw new Error("Google said no (" + r.status + ")" + (r.json && r.json.error && r.json.error.message ? ": " + String(r.json.error.message).slice(0, 120) : "."));
    return r.json;
  }
  function disconnect() { tok = null; access = { token: null, exp: 0 }; try { fs.unlinkSync(file); } catch (e) { /* nothing saved */ } }
  function status() {
    const granted = tok ? String(tok.scope || "").split(" ") : [];
    return { configured: configured(), connected: connected(), error: lastError, gmail: granted.indexOf(SCOPES[0]) >= 0 && granted.indexOf(SCOPES[1]) >= 0, calendar: granted.indexOf(SCOPES[2]) >= 0, gmailModify: granted.indexOf(SCOPES[3]) >= 0, redirectUri: redirectUri() };
  }
  return { configured, connected, startAuth, finishAuth, api, disconnect, status, SCOPES };
};
