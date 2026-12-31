"use strict";
/*
  Google sign-in for the Hub (Gmail and Calendar), using OAuth 2.0 for installed apps:
    - Authorization code with PKCE (S256) and a random state.
    - Loopback redirect: http://127.0.0.1:<Atlas port>/api/hub/oauth/google. The redirect only ever reaches this PC, and
      the route only answers requests made on the PC itself.
  - The client ID and secret come from the Google Cloud project that Quinn (or the project owner) creates. A "Desktop app"
    client's secret isn't really secret by Google's own docs, but it is kept in the DPAPI store anyway.
  - Each service signs in on its own, with only its own scopes, and keeps its own refresh token
    (google_<toolkit>_refresh). Disconnecting one service doesn't touch the other.
  - Access tokens (1 hour) live in memory only. A refresh that Google refuses (invalid_grant: revoked, password change,
    or 7 days in "Testing" mode) marks the service expired, so Connections shows Reconnect.
*/
const crypto = require("crypto");

const SCOPES = {
  // gmail.modify: read, label/archive, drafts and send. It can't delete mail forever (that needs the full mail scope,
  // which we never ask for). Gmail has no smaller scope that covers reading AND archiving.
  gmail: ["https://www.googleapis.com/auth/gmail.modify"],
  // calendar.events: read and change events on calendars you can see. calendarlist.readonly: the list of your calendars
  // (for "all calendars"). Neither one can share calendars or change their settings.
  googlecalendar: ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.calendarlist.readonly"],
  // documents: read and change Google Docs (README 103). Google has nothing smaller that can edit a document you made yourself. It can't
  // list, share or delete files: Atlas only reaches a document whose address he was given.
  googledocs: ["https://www.googleapis.com/auth/documents"]
};
const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

module.exports = function createGoogle(o) {
  // o.secrets, o.net, o.redirectUri(), o.onChange(toolkit)
  const pending = new Map(); // state -> { toolkit, verifier, at }
  const access = new Map();  // toolkit -> { token, until }
  const expired = new Set();
  const refreshKey = (tk) => "google_" + tk + "_refresh";

  async function client() {
    const id = await o.secrets.get("google_client_id"), secret = await o.secrets.get("google_client_secret");
    return id ? { id, secret: secret || "" } : null;
  }

  // The sign-in link for one service. Valid for 10 minutes.
  async function start(toolkit) {
    if (!SCOPES[toolkit]) throw new Error("Google sign-in isn't used for " + toolkit + ".");
    const c = await client();
    if (!c) throw new Error("Add the Google client ID and secret in Connections first (see README section 87).");
    for (const [k, v] of pending) if (Date.now() - v.at > 600000) pending.delete(k);
    const state = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(48));
    pending.set(state, { toolkit, verifier, at: Date.now() });
    const q = new URLSearchParams({
      client_id: c.id, redirect_uri: o.redirectUri(), response_type: "code", scope: SCOPES[toolkit].join(" "),
      access_type: "offline", prompt: "consent", include_granted_scopes: "false", state,
      code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256"
    });
    return "https://accounts.google.com/o/oauth2/v2/auth?" + q.toString();
  }

  // Google sent the browser back with ?code&state (or ?error). Returns the toolkit that is now signed in.
  async function finish(query) {
    const st = pending.get(String(query.state || ""));
    if (!st || Date.now() - st.at > 600000) throw new Error("This sign-in link is old or wasn't made by Atlas. Start again from Connections.");
    pending.delete(String(query.state));
    if (query.error) throw new Error(query.error === "access_denied" ? "You cancelled the Google sign-in." : "Google said: " + String(query.error).slice(0, 80));
    const c = await client();
    if (!c) throw new Error("The Google client ID is missing.");
    const r = await o.net.request("POST", "https://oauth2.googleapis.com/token", { form: { code: String(query.code || ""), client_id: c.id, client_secret: c.secret, redirect_uri: o.redirectUri(), grant_type: "authorization_code", code_verifier: st.verifier } });
    const j = r.json || {};
    if (r.status !== 200 || !j.access_token) throw new Error("Google didn't accept the sign-in (" + (j.error || r.status) + ").");
    const granted = String(j.scope || "").split(/\s+/);
    const missing = SCOPES[st.toolkit].filter((s) => granted.indexOf(s) < 0);
    if (missing.length) throw new Error("Google didn't grant everything Atlas needs (untick nothing on Google's page). Missing: " + missing.map((s) => s.split("/").pop()).join(", ") + ".");
    if (j.refresh_token) await o.secrets.set(refreshKey(st.toolkit), j.refresh_token);
    else if (!o.secrets.has(refreshKey(st.toolkit))) throw new Error("Google didn't give a long-term sign-in. Remove Atlas at myaccount.google.com/permissions and try again.");
    access.set(st.toolkit, { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000 });
    expired.delete(st.toolkit);
    if (o.onChange) o.onChange(st.toolkit);
    return st.toolkit;
  }

  // A valid access token for a service, refreshed when needed. Throws an error with code "auth_expired" or "no_connection".
  async function token(toolkit) {
    const a = access.get(toolkit);
    if (a && Date.now() < a.until) return a.token;
    const rt = await o.secrets.get(refreshKey(toolkit));
    if (!rt) throw Object.assign(new Error("not signed in"), { code: "no_connection" });
    const c = await client();
    if (!c) throw Object.assign(new Error("no client"), { code: "no_connection" });
    const r = await o.net.request("POST", "https://oauth2.googleapis.com/token", { form: { refresh_token: rt, client_id: c.id, client_secret: c.secret, grant_type: "refresh_token" } });
    const j = r.json || {};
    if (r.status === 400 && /invalid_grant/.test(j.error || "")) { expired.add(toolkit); access.delete(toolkit); if (o.onChange) o.onChange(toolkit); throw Object.assign(new Error("expired"), { code: "auth_expired" }); }
    if (r.status !== 200 || !j.access_token) throw Object.assign(new Error("Google's sign-in service answered " + r.status), { code: r.status >= 500 ? "network" : "auth_expired" });
    access.set(toolkit, { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000 });
    expired.delete(toolkit);
    return j.access_token;
  }

  function state(toolkit) {
    if (!o.secrets.has(refreshKey(toolkit))) return "not connected";
    return expired.has(toolkit) ? "expired" : "active";
  }
  // Sign out: revoke at Google (best effort) and forget the tokens here.
  async function disconnect(toolkit) {
    const rt = await o.secrets.get(refreshKey(toolkit)).catch(() => null);
    if (rt) { try { await o.net.request("POST", "https://oauth2.googleapis.com/revoke", { form: { token: rt } }); } catch (e) { /* offline: still forget it here */ } }
    o.secrets.remove(refreshKey(toolkit)); access.delete(toolkit); expired.delete(toolkit);
    if (o.onChange) o.onChange(toolkit);
  }
  return { start, finish, token, state, disconnect, forget: (tk) => access.delete(tk), SCOPES, hasClient: () => o.secrets.has("google_client_id") };
};
