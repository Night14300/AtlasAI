"use strict";
// Pages Atlas builds (single-file HTML, diagrams as SVG). They are stored as files and always shown in a locked box
// that cannot reach the network, Atlas, or anything else on this PC.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MAX_BYTES = 400 * 1024, KEEP = 80, KEEP_DAYS = 120;
// Everything inline, nothing from the internet, no forms. The same rule is sent as a header when a page is served.
const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

module.exports = function createPages(o) {
  const dir = path.join(o.dataDir, "pages");
  const cleanTitle = (t) => String(t || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Page";

  // Pulls the page out of what the model wrote: drops code fences and chatter, wraps a bare SVG, adds the safety rules.
  function normalize(title, text) {
    let t = String(text || "").replace(/^﻿/, "");
    const fence = /```(?:html|svg|xml)?\s*\n([\s\S]*?)```/i.exec(t);
    if (fence && /<(html|svg|body|!doctype)/i.test(fence[1])) t = fence[1];
    const start = t.search(/<!doctype html|<html[\s>]|<svg[\s>]|<body[\s>]/i);
    if (start < 0) throw new Error("The model didn't produce a page. Try again, or pick a stronger model for building in the Models panel.");
    t = t.slice(start);
    const end = t.search(/<\/html\s*>/i);
    if (end >= 0) t = t.slice(0, end) + "</html>";
    if (/^<svg[\s>]/i.test(t)) t = "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + cleanTitle(title).replace(/&/g, "&amp;") + "</title><style>html,body{margin:0;height:100%;background:#fff}svg{max-width:100%;height:auto;display:block;margin:0 auto}</style></head><body>" + t + "</body></html>";
    const meta = "<meta http-equiv=\"Content-Security-Policy\" content=\"" + CSP + "\">";
    if (/<head[^>]*>/i.test(t)) t = t.replace(/<head[^>]*>/i, (m) => m + meta + (/<meta[^>]+charset/i.test(t) ? "" : "<meta charset=\"utf-8\">"));
    else if (/<html[^>]*>/i.test(t)) t = t.replace(/<html[^>]*>/i, (m) => m + "<head>" + meta + "<meta charset=\"utf-8\"></head>");
    else t = "<!doctype html><html><head>" + meta + "<meta charset=\"utf-8\"></head>" + t + "</html>";
    if (!/^\s*<!doctype/i.test(t)) t = "<!doctype html>\n" + t;
    if (Buffer.byteLength(t) > MAX_BYTES) throw new Error("That page came out too big (over " + (MAX_BYTES / 1024) + " KB). Ask for something simpler.");
    return t;
  }
  // pics (README 121): [{ uri, alt }]. The page says src="picture-1"; the picture itself goes in here, after the size check on what the model wrote.
  // A model may count on past the last one ("picture-2" when there is one): such a picture goes, and with it a box that held nothing else.
  function noGhosts(html, count) {
    const ghost = (n) => Number(n) < 1 || Number(n) > count, EXT = "(?:\\.(?:png|jpe?g|webp|gif))?";
    let t = html.replace(new RegExp("<img\\b[^>]*?\\ssrc\\s*=\\s*([\"'])picture-(\\d+)" + EXT + "\\1[^>]*>", "gi"), (m, q, n) => ghost(n) ? "\u0000" : m);
    for (let i = 0; i < 3; i++) t = t.replace(/<(div|figure|picture|span|a)\b[^>]*>\s*\u0000\s*(?:<figcaption\b[^>]*>[^<]*<\/figcaption>\s*)?<\/\1\s*>/gi, "\u0000");
    return t.replace(/\u0000/g, "").replace(new RegExp("url\\(\\s*([\"']?)picture-(\\d+)" + EXT + "\\1\\s*\\)", "gi"), (m, q, n) => ghost(n) ? "none" : m);
  }
  function withPictures(html, pics) {
    html = noGhosts(html, pics.length);
    let used = 0; const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";"), done = html.replace(/(["'(])picture-(\d)(?:\.(?:png|jpe?g|webp|gif))?(?=["')])/gi, (m, q, n) => { const p = pics[Number(n) - 1]; if (!p) return m; used++; return q + p.uri; });
    if (used) return done; const row = "<section style=\"display:flex;flex-wrap:wrap;gap:12px;padding:16px\">" + pics.map((p) => "<img style=\"max-width:100%;max-height:420px;border-radius:6px\" alt=\"" + esc(p.alt) + "\" src=\"" + p.uri + "\">").join("") + "</section>"; // asked for and not placed: they go at the end
    return /<\/body\s*>/i.test(done) ? done.replace(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i, () => row + "</body>") : done + row;
  }
  function save(title, text, pics) {
    let html = normalize(title, text); if (pics && pics.length) html = withPictures(html, pics);
    fs.mkdirSync(dir, { recursive: true });
    const id = crypto.randomBytes(8).toString("hex");
    const meta = { id, title: cleanTitle(title), size: Buffer.byteLength(html), ts: Date.now() };
    fs.writeFileSync(path.join(dir, id + ".html"), html, "utf8");
    fs.writeFileSync(path.join(dir, id + ".json"), JSON.stringify(meta), "utf8");
    trim();
    return meta;
  }
  function get(id) {
    if (!/^[0-9a-f]{16}$/.test(String(id))) return null;
    try { return { meta: JSON.parse(fs.readFileSync(path.join(dir, id + ".json"), "utf8")), html: fs.readFileSync(path.join(dir, id + ".html"), "utf8") }; } catch (e) { return null; }
  }
  function trim() {
    let list = [];
    try { list = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { return null; } }).filter(Boolean); } catch (e) { return; }
    list.sort((a, b) => b.ts - a.ts);
    list.forEach((m, i) => {
      if (i >= KEEP || Date.now() - m.ts > KEEP_DAYS * 86400000) { try { fs.unlinkSync(path.join(dir, m.id + ".html")); fs.unlinkSync(path.join(dir, m.id + ".json")); } catch (e) { /* gone already */ } }
    });
  }
  // Every saved page's details, newest first (the Sandbox looks for past pages on a topic, README 98).
  function list() {
    let out = [];
    try { out = fs.readdirSync(dir).filter((f) => /^[0-9a-f]{16}\.json$/.test(f)).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { return null; } }).filter(Boolean); } catch (e) { return []; }
    return out.sort((a, b) => b.ts - a.ts);
  }
  const fileName = (title) => cleanTitle(title).replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60).toLowerCase() || "page";
  return { save, get, list, normalize, fileName, CSP };
};
