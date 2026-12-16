"use strict";
// Shared pieces for Hub connectors: errors in the gateway's codes, one authorized JSON call, a small concurrency pool,
// input schema helpers, and safe email headers.

class HubError extends Error {
  constructor(message, code, retryable) { super(message); this.code = code || "error"; this.retryable = !!retryable; }
}

// One API call with the connector's sign-in. Maps HTTP answers to the gateway's error codes.
async function api(ctx, method, url, opts) {
  opts = opts || {};
  const headers = Object.assign({}, opts.headers || {}, await ctx.authHeaders());
  let r;
  try { r = await ctx.net.request(method, url, Object.assign({}, opts, { headers })); }
  catch (e) { throw new HubError(e.timedOut ? ctx.name + " didn't answer in time." : "Couldn't reach " + ctx.name + " (a network problem): " + ctx.scrub(e.message).slice(0, 160), e.timedOut ? "timeout" : "network", true); }
  if (r.status >= 200 && r.status < 300) return r.json != null ? r.json : {};
  const j = r.json || {}, e = j.error;
  const msg = ctx.scrub(String((e && (e.message || e.status)) || (typeof e === "string" ? e : "") || j.error_description || j.message || r.text || "").replace(/\s+/g, " ")).slice(0, 220);
  // A Google access token can be cancelled before its hour is up: get a fresh one once and try again.
  if (r.status === 401 && ctx.reauth && !opts._retried) { ctx.reauth(); return api(ctx, method, url, Object.assign({}, opts, { _retried: true })); }
  if (r.status === 401) { ctx.markExpired(); throw new HubError("The sign-in for " + ctx.name + " was refused. Reconnect it in the Connections panel.", "auth_expired", false); }
  if (r.status === 429) throw new HubError(ctx.name + " says to slow down (rate limit). Try again in a minute.", "rate_limited", true);
  if (r.status === 403 && /rate|quota|limit/i.test(msg)) throw new HubError(ctx.name + " says to slow down: " + msg, "rate_limited", true);
  if (r.status === 403) throw new HubError(ctx.name + " says Atlas isn't allowed to do that: " + msg, "forbidden", false);
  if (r.status === 404) throw new HubError(ctx.name + " found nothing with that id (" + (msg || "not found") + "). Look the item up again and use its exact id.", "item_not_found", false);
  if (r.status === 400 || r.status === 422) throw new HubError(ctx.name + " did not accept those arguments: " + msg, "bad_args", false);
  if (r.status >= 500) throw new HubError(ctx.name + " had a problem on its side (" + r.status + "). Try again later.", "network", true);
  throw new HubError(ctx.name + " answered " + r.status + ": " + msg, "error", false);
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  async function worker() { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

// Inputs: { name: [type, description, extra?] } -> JSON schema properties.
function props(spec) {
  const out = {};
  Object.keys(spec).forEach((k) => {
    const [type, description, extra] = spec[k];
    out[k] = Object.assign({ type, description }, type === "array" ? { items: { type: "string" } } : {}, extra || {});
  });
  return out;
}

const int = (v, d, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v) => (v == null ? "" : String(v));
const list = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : String(v).split(",")).map((x) => String(x).trim()).filter(Boolean);

/* ---- email headers: never let a value break out of its header (no CR/LF), and only plain addresses ---- */
const ADDR = /^(?:[^<>\r\n",;]{0,100}\s)?<?([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+)>?$/;
function addresses(v, field) {
  const parts = list(v);
  parts.forEach((p) => {
    if (/[\r\n]/.test(p) || !ADDR.test(p)) throw new HubError("\"" + p.slice(0, 80) + "\" in " + field + " isn't an email address.", "bad_args", false);
  });
  if (parts.length > 20) throw new HubError("At most 20 addresses in " + field + ".", "bad_args", false);
  return parts;
}
function headerText(v, field) {
  const s = str(v);
  if (/[\r\n]/.test(s)) throw new HubError(field + " can't contain line breaks.", "bad_args", false);
  if (s.length > 300) throw new HubError(field + " is too long (300 characters at most).", "bad_args", false);
  return /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + Buffer.from(s, "utf8").toString("base64") + "?=";
}
// A plain-text email as RFC 5322 text, base64url for Gmail's "raw".
function mime(h) {
  const lines = [];
  if (h.to.length) lines.push("To: " + h.to.join(", "));
  if (h.cc && h.cc.length) lines.push("Cc: " + h.cc.join(", "));
  if (h.bcc && h.bcc.length) lines.push("Bcc: " + h.bcc.join(", "));
  lines.push("Subject: " + headerText(h.subject, "The subject"));
  if (h.inReplyTo) { lines.push("In-Reply-To: " + headerText(h.inReplyTo, "In-Reply-To")); lines.push("References: " + headerText(h.references || h.inReplyTo, "References")); }
  lines.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "");
  const body = Buffer.from(str(h.body).replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return Buffer.from(lines.join("\r\n") + "\r\n" + body, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* ---- email text: other people's content, so hidden parts are dropped before Atlas reads it ---- */
const ENT = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
function htmlToText(html) {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|head|title|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ");
  // Elements hidden from the reader (a common way to hide instructions meant for an AI): display:none, visibility:hidden,
  // zero size or opacity, the hidden attribute, aria-hidden. Removed with what's inside (up to the matching close tag).
  const HIDDEN = /<([a-z][a-z0-9]*)\b[^>]*(?:\bhidden\b(?!\s*=\s*["']?false)|aria-hidden\s*=\s*["']?true|style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d]*[1-9])|opacity\s*:\s*0(?![.\d]*[1-9])|max-height\s*:\s*0(?![.\d]*[1-9])|(?:^|;)\s*height\s*:\s*0(?![.\d]*[1-9])))[^>]*>/i;
  for (let guard = 0; guard < 200; guard++) {
    const m = HIDDEN.exec(s);
    if (!m) break;
    const tag = m[1].toLowerCase(), start = m.index, afterOpen = start + m[0].length;
    if (/\/>$/.test(m[0]) || /^(?:img|br|hr|input|meta|link)$/.test(tag)) { s = s.slice(0, start) + " " + s.slice(afterOpen); continue; }
    const re = new RegExp("<(/?)" + tag + "\\b[^>]*>", "gi"); re.lastIndex = afterOpen;
    let depth = 1, end = s.length, t;
    while ((t = re.exec(s))) { depth += t[1] ? -1 : /\/>$/.test(t[0]) ? 0 : 1; if (!depth) { end = re.lastIndex; break; } }
    s = s.slice(0, start) + " " + s.slice(end);
  }
  s = s.replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ");
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(parseInt(e[1] === "x" || e[1] === "X" ? e.slice(2) : e.slice(1), e[1] === "x" || e[1] === "X" ? 16 : 10) || 32) : (ENT[e.toLowerCase()] || m));
  return clean(s);
}
// Invisible characters (zero-width, bidi controls) can also hide text; they are removed from all email text.
function clean(s) {
  return String(s || "").replace(/[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g, "").replace(/[ \t\f\v]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

module.exports = { HubError, api, pool, props, int, str, list, addresses, headerText, mime, htmlToText, clean };
