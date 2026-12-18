"use strict";
/*
  Spotify sign-in for the Hub (README 94): OAuth 2.0 authorization code with PKCE (S256), no client secret.
    - The client ID comes from a Spotify developer app (developer.spotify.com > Dashboard > Create app) whose Redirect URI
      is exactly http://127.0.0.1:<Atlas port>/api/hub/oauth/spotify. Spotify allows plain http only for loopback
      addresses, so the redirect only ever reaches this PC (the phone pastes the failed address, as with Google).
    - Scopes: read what's playing and control playback. Nothing else (no library, playlists or account details).
    - Spotify may hand back a NEW refresh token on every refresh; it is saved each time (the old one stops working).
    - Access tokens (1 hour) live in memory only. A refused refresh (invalid_grant) marks Spotify expired.
    - Spotify has no endpoint to cancel a sign-in: signing out forgets the tokens here, and the person can remove the
      app at spotify.com/account/apps.
*/
const crypto = require("crypto");

const SCOPES = ["user-read-playback-state", "user-modify-playback-state", "user-read-currently-playing"];
const AUTH = "https://accounts.spotify.com/authorize", TOKEN = "https://accounts.spotify.com/api/token";
const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const REFRESH = "spotify_refresh";

module.exports = function createSpotify(o) {
  // o.secrets, o.net, o.redirectUri(), o.onChange()
  const pending = new Map(); // state -> { verifier, at }
  let access = null, expired = false;

  const clientId = () => o.secrets.get("spotify_client_id");

  async function start() {
    const id = await clientId();
    if (!id) throw new Error("Add the Spotify client ID first (see README section 94).");
    for (const [k, v] of pending) if (Date.now() - v.at > 600000) pending.delete(k);
    const state = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(48));
    pending.set(state, { verifier, at: Date.now() });
    const q = new URLSearchParams({ client_id: id, response_type: "code", redirect_uri: o.redirectUri(), scope: SCOPES.join(" "), state,
      code_challenge_method: "S256", code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) });
    return AUTH + "?" + q.toString();
  }

  // Spotify sent the browser back with ?code&state (or ?error).
  async function finish(query) {
    const st = pending.get(String(query.state || ""));
    if (!st || Date.now() - st.at > 600000) throw new Error("This sign-in link is old or wasn't made by Atlas. Start again from Connections.");
    pending.delete(String(query.state));
    if (query.error) throw new Error(query.error === "access_denied" ? "You cancelled the Spotify sign-in." : "Spotify said: " + String(query.error).slice(0, 80));
    const id = await clientId(); if (!id) throw new Error("The Spotify client ID is missing.");
    const r = await o.net.request("POST", TOKEN, { form: { grant_type: "authorization_code", code: String(query.code || ""), redirect_uri: o.redirectUri(), client_id: id, code_verifier: st.verifier } });
    const j = r.json || {};
    if (r.status !== 200 || !j.access_token) throw new Error("Spotify didn't accept the sign-in (" + (j.error_description || j.error || r.status) + ")." + (/redirect/i.test(String(j.error_description || "")) ? " Check that the app's Redirect URI is exactly " + o.redirectUri() : ""));
    const granted = String(j.scope || "").split(/\s+/), missing = SCOPES.filter((s) => granted.indexOf(s) < 0);
    if (missing.length) throw new Error("Spotify didn't grant everything Atlas needs. Missing: " + missing.join(", ") + ".");
    if (!j.refresh_token) throw new Error("Spotify didn't give a long-term sign-in. Try again.");
    await o.secrets.set(REFRESH, j.refresh_token);
    access = { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000 };
    expired = false; if (o.onChange) o.onChange("spotify");
    return "spotify";
  }

  async function token() {
    if (access && Date.now() < access.until) return access.token;
    const rt = await o.secrets.get(REFRESH);
    if (!rt) throw Object.assign(new Error("not signed in"), { code: "no_connection" });
    const id = await clientId();
    if (!id) throw Object.assign(new Error("no client"), { code: "no_connection" });
    const r = await o.net.request("POST", TOKEN, { form: { grant_type: "refresh_token", refresh_token: rt, client_id: id } });
    const j = r.json || {};
    if (r.status === 400 && /invalid_grant|invalid_client/.test(j.error || "")) { expired = true; access = null; if (o.onChange) o.onChange("spotify"); throw Object.assign(new Error("expired"), { code: "auth_expired" }); }
    if (r.status !== 200 || !j.access_token) throw Object.assign(new Error("Spotify's sign-in service answered " + r.status), { code: r.status >= 500 || r.status === 429 ? "network" : "auth_expired" });
    if (j.refresh_token && j.refresh_token !== rt) await o.secrets.set(REFRESH, j.refresh_token); // Spotify rotates them
    access = { token: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 60000 };
    expired = false;
    return j.access_token;
  }

  const state = () => (!o.secrets.has(REFRESH) ? "not connected" : expired ? "expired" : "active");
  async function disconnect() { o.secrets.remove(REFRESH); access = null; expired = false; if (o.onChange) o.onChange("spotify"); }
  return { start, finish, token, state, disconnect, forget: () => { access = null; }, hasClient: () => o.secrets.has("spotify_client_id"), SCOPES };
};
