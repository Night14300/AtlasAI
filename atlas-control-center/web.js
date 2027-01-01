"use strict";
// Web access for Atlas: search the web and read a page.
// Safety: only http/https, never private or local addresses (checked on every redirect),
// size and time limits, and page text is returned as plain text only.
const http = require("http");
const https = require("https");
const dns = require("dns");
const net = require("net");
const robot = require("./desk/robot");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const MAX_BYTES = 1500000;

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || p[0] >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    if (s === "::1" || s === "::") return true;
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (m) return isPrivateIp(m[1]);
    const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
    if (h) { const a = parseInt(h[1], 16), b = parseInt(h[2], 16); return isPrivateIp([a >> 8, a & 255, b >> 8, b & 255].join(".")); }
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
  }
  return true;
}

function create(cfg) {
  const allowPrivate = process.env.ATLAS_TEST_ALLOW_PRIVATE === "1"; // for automated tests only

  function safeLookup(hostname, opts, cb) {
    dns.lookup(hostname, { all: true }, (err, addrs) => {
      if (err) return cb(err);
      if (!allowPrivate && addrs.some((a) => isPrivateIp(a.address))) return cb(new Error("That address is on a private network, so I won't open it."));
      const a = addrs[0];
      if (opts && opts.all) return cb(null, addrs);
      cb(null, a.address, a.family);
    });
  }

  // Resolves { status, headers, body (string), url }. Follows up to 4 redirects.
  function request(urlStr, o, hops) {
    o = o || {}; hops = hops || 0;
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(urlStr); } catch (e) { return reject(new Error("That isn't a valid web address.")); }
      if (u.protocol !== "http:" && u.protocol !== "https:") return reject(new Error("Only http and https addresses work."));
      if (u.username || u.password) return reject(new Error("Addresses with a login in them aren't allowed."));
      if (net.isIP(u.hostname.replace(/^\[|\]$/g, "")) && !allowPrivate && isPrivateIp(u.hostname.replace(/^\[|\]$/g, ""))) return reject(new Error("That address is on a private network, so I won't open it."));
      const lib = u.protocol === "https:" ? https : http;
      const body = o.form ? new URLSearchParams(o.form).toString() : null;
      const headers = Object.assign({
        "User-Agent": UA, "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.8", "Accept-Encoding": "identity"
      }, o.headers || {});
      if (body) { headers["Content-Type"] = "application/x-www-form-urlencoded"; headers["Content-Length"] = Buffer.byteLength(body); }
      const req = lib.request(u, { method: body ? "POST" : "GET", headers, lookup: safeLookup, timeout: 12000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (hops >= 4) return reject(new Error("Too many redirects."));
          let next; try { next = new URL(res.headers.location, u).toString(); } catch (e) { return reject(new Error("Bad redirect.")); }
          return request(next, { headers: o.headers }, hops + 1).then(resolve, reject);
        }
        const chunks = []; let n = 0;
        res.on("data", (c) => { n += c.length; if (n > MAX_BYTES) { req.destroy(); resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), url: u.toString() }); return; } chunks.push(c); });
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), url: u.toString() }));
        res.on("error", reject);
      });
      req.on("timeout", () => req.destroy(new Error("The site took too long to answer.")));
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  }

  const ENT = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "...", rsquo: "'", lsquo: "'", ldquo: "\"", rdquo: "\"" };
  function decode(s) {
    return String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") { const c = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : " "; }
      return Object.prototype.hasOwnProperty.call(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
    });
  }
  function textOf(html) {
    return decode(String(html).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  }

  /* ----- providers ----- */
  function ddgTarget(href) {
    href = decode(href);
    if (href.indexOf("//") === 0) href = "https:" + href;
    try {
      const u = new URL(href, "https://duckduckgo.com");
      const real = u.searchParams.get("uddg");
      return real || u.toString();
    } catch (e) { return href; }
  }
  function parseDdg(html) {
    const out = [];
    const blocks = html.split(/<div[^>]+class="[^"]*\bresult\b[^"]*"/i).slice(1);
    blocks.forEach((b) => {
      const a = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b) ||
                /<a[^>]+href="([^"]+)"[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(b);
      if (!a) return;
      const s = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/i.exec(b);
      const url = ddgTarget(a[1]);
      if (!/^https?:\/\//i.test(url) || /duckduckgo\.com\/y\.js/.test(url)) return; // skip ads
      out.push({ title: textOf(a[2]), url, snippet: s ? textOf(s[1]) : "" });
    });
    return out;
  }
  async function searchDdg(q) {
    const base = process.env.ATLAS_DDG_URL || "https://html.duckduckgo.com/html/";
    const r = await request(base, { form: { q, kl: "us-en" }, headers: { Referer: "https://html.duckduckgo.com/", Origin: "https://html.duckduckgo.com" } });
    if (r.status === 202 || /anomaly|unusual traffic|captcha/i.test(r.body.slice(0, 4000))) throw new Error("The search site is asking for a human check right now. Wait a few minutes, or add a Brave or Tavily key in config.json.");
    if (r.status !== 200) throw new Error("The search site returned " + r.status + ".");
    return parseDdg(r.body);
  }
  async function searchBrave(q) {
    const r = await request("https://api.search.brave.com/res/v1/web/search?count=8&q=" + encodeURIComponent(q), { headers: { "X-Subscription-Token": cfg.braveKey, "Accept": "application/json" } });
    if (r.status !== 200) throw new Error("Brave search returned " + r.status + (r.status === 401 || r.status === 403 ? " (check braveKey in config.json)." : "."));
    const j = JSON.parse(r.body);
    return ((j.web && j.web.results) || []).map((x) => ({ title: textOf(x.title || ""), url: x.url, snippet: textOf(x.description || "") }));
  }
  async function searchTavily(q) {
    const body = JSON.stringify({ query: q, max_results: 8, search_depth: "basic" });
    const r = await new Promise((resolve, reject) => {
      const req = https.request("https://api.tavily.com/search", { method: "POST", timeout: 15000, headers: { "Content-Type": "application/json", "Authorization": "Bearer " + cfg.tavilyKey, "Content-Length": Buffer.byteLength(body) } }, (res) => {
        let d = ""; res.setEncoding("utf8"); res.on("data", (c) => (d += c)); res.on("end", () => resolve({ status: res.statusCode, body: d }));
      });
      req.on("timeout", () => req.destroy(new Error("Tavily took too long."))); req.on("error", reject); req.write(body); req.end();
    });
    if (r.status !== 200) throw new Error("Tavily returned " + r.status + (r.status === 401 ? " (check tavilyKey in config.json)." : "."));
    const j = JSON.parse(r.body);
    return (j.results || []).map((x) => ({ title: textOf(x.title || ""), url: x.url, snippet: textOf(x.content || "").slice(0, 300) }));
  }

  async function search(query) {
    const q = String(query || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!q) throw new Error("What should I search for?");
    let results;
    if (cfg.braveKey) results = await searchBrave(q);
    else if (cfg.tavilyKey) results = await searchTavily(q);
    else results = await searchDdg(q);
    results = results.filter((x) => x.url).slice(0, 6);
    return { query: q, results };
  }

  // Plain readable text of a page, trimmed to a size the small model can handle.
  async function readPage(url, maxChars) {
    maxChars = maxChars || 5000;
    const r = await request(String(url || "").trim());
    if (robot.inHtml(r.status, r.headers, r.body)) throw Object.assign(new Error("That page is behind a robot check, and only a person may do that."), { robotUrl: r.url });
    if (r.status >= 400) throw new Error("That page returned " + r.status + ".");
    const type = String(r.headers["content-type"] || "");
    if (!/text\/|json|xml/i.test(type || "text/html")) throw new Error("That isn't a readable web page (" + type.split(";")[0] + ").");
    let h = r.body;
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(h);
    h = h.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, " ")
         .replace(/<!--[\s\S]*?-->/g, " ")
         .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n");
    let t = decode(h.replace(/<[^>]*>/g, " ")).replace(/[ \t\f\v]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!t) throw new Error("I couldn't find readable text on that page.");
    const cut = t.length > maxChars;
    return { url: r.url, title: title ? textOf(title[1]).slice(0, 160) : "", text: t.slice(0, maxChars) + (cut ? " [page continues]" : "") };
  }

  /* ----- restaurant lookup: phone, address, hours, with how many sites agree ----- */
  const PHONE_RE = /(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})(?!\d)/g;
  const ADDR_RE = /\b(\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][A-Za-z0-9 .'-]{2,40}?\s(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pkwy|Parkway|Hwy|Highway|Ct|Court|Pl|Place|Cir|Circle|Plaza)\b\.?(?:,?\s*(?:Suite|Ste|Unit|#)\.?\s*[\w-]+)?,\s*[A-Z][A-Za-z .'-]{1,30},\s*[A-Z]{2}\s*\d{5})/g;
  const DAY = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\\.?";
  const TIME = "\\d{1,2}(?::\\d{2})?\\s?(?:am|pm|AM|PM|a\\.m\\.|p\\.m\\.)";
  const HOURS_RE = new RegExp(DAY + "(?:\\s*(?:-|\u2013|to|through)\\s*" + DAY + ")?[:,\\s]+" + TIME + "\\s*(?:-|\u2013|to)\\s*" + TIME, "g");
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return u; } }
  function tally(map, key, host) { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(host); }
  function ranked(map, n) {
    return Array.from(map.entries()).map((e) => ({ value: e[0], sites: Array.from(e[1]) }))
      .sort((a, b) => b.sites.length - a.sites.length).slice(0, n);
  }

  async function findRestaurant(name, city) {
    name = String(name || "").replace(/\s+/g, " ").trim().slice(0, 100);
    city = String(city || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) throw new Error("Which restaurant?");
    const q = [name, city, "restaurant phone number address hours"].filter(Boolean).join(" ");
    const s = await search(q);
    if (!s.results.length) return { query: q, empty: true };
    const docs = s.results.map((r) => ({ url: r.url, host: hostOf(r.url), title: r.title, text: r.title + " . " + r.snippet }));
    const pages = await Promise.all(docs.slice(0, 3).map((d) => readPage(d.url, 6000).then((p) => ({ d, p }), () => null)));
    pages.forEach((x) => { if (x) x.d.text += " . " + x.p.text; });
    const phones = new Map(), addrs = new Map(), hours = new Map();
    docs.forEach((d) => {
      let m;
      PHONE_RE.lastIndex = 0;
      while ((m = PHONE_RE.exec(d.text))) tally(phones, "(" + m[1] + ") " + m[2] + "-" + m[3], d.host);
      ADDR_RE.lastIndex = 0;
      while ((m = ADDR_RE.exec(d.text))) tally(addrs, m[1].replace(/\s+/g, " ").replace(/\bStreet\b/g, "St").replace(/\bRoad\b/g, "Rd").replace(/\bAvenue\b/g, "Ave").replace(/\bBoulevard\b/g, "Blvd").replace(/\bDrive\b/g, "Dr").replace(/\bLane\b/g, "Ln"), d.host);
      HOURS_RE.lastIndex = 0;
      while ((m = HOURS_RE.exec(d.text))) tally(hours, m[0].replace(/\s+/g, " "), d.host);
    });
    // Toll-free numbers are usually a company's call center, not the restaurant itself.
    const ph = ranked(phones, 6).filter((x) => !/^\((800|833|844|855|866|877|888)\)/.test(x.value)).slice(0, 3);
    return {
      query: q, phones: ph, addresses: ranked(addrs, 2), hours: ranked(hours, 3),
      pages: docs.slice(0, 4).map((d) => ({ title: d.title.slice(0, 90), url: d.url })), sitesChecked: docs.length
    };
  }

  return { search, readPage, findRestaurant, parseDdg, isPrivateIp };
}

module.exports = { create, isPrivateIp };
