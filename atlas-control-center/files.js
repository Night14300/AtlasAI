"use strict";
// Attachments: images (shown to a vision model), and PDF / Word / text files (read as text).
// Files live in data/uploads. Nothing here ever executes a file; it only stores bytes and reads text out of them.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const url = require("url");

const IMAGE = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const TEXT = new Set(["txt", "md", "markdown", "csv", "tsv", "json", "xml", "html", "htm", "log", "js", "mjs", "ts", "tsx", "jsx", "py", "java", "c", "h", "cpp", "hpp", "cs", "go", "rs", "rb", "php", "sh", "bat", "ps1", "sql", "yaml", "yml", "toml", "ini", "cfg", "css", "scss", "svg", "tex", "srt", "vtt", "ics", "vcf"]);
const LIMITS = { image: 8 * 1024 * 1024, pdf: 15 * 1024 * 1024, docx: 10 * 1024 * 1024, text: 2 * 1024 * 1024 };
const MAX_TEXT_CHARS = 200000;
const SUPPORTED = "photos and images (PNG, JPG, GIF, WebP), PDF, Word (.docx), and plain text files (txt, md, csv, json, code and similar)";

function extOf(name) { const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; }
function cleanName(name) {
  const n = String(name || "file").replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  return n || "file";
}
function isImageBytes(b, ext) {
  if (ext === "png") return b.length > 8 && b.readUInt32BE(0) === 0x89504e47;
  if (ext === "jpg" || ext === "jpeg") return b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === "gif") return b.length > 6 && b.toString("ascii", 0, 3) === "GIF";
  if (ext === "webp") return b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
  return false;
}
function withTimeout(p, ms, msg) {
  let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

module.exports = function createFiles(o) {
  const dir = path.join(o.dataDir, "uploads");
  const indexFile = path.join(o.dataDir, "uploads.json");
  fs.mkdirSync(dir, { recursive: true });
  let index = {};
  try { index = JSON.parse(fs.readFileSync(indexFile, "utf8")); } catch (e) { index = {}; }
  function saveIndex() { try { fs.writeFileSync(indexFile + ".tmp", JSON.stringify(index)); fs.renameSync(indexFile + ".tmp", indexFile); } catch (e) { /* best effort */ } }
  let pdfjs = null;

  async function pdfText(buf) {
    if (!pdfjs) {
      const w = console.warn, l = console.log; console.warn = console.log = () => {}; // the reader complains about a drawing add-on we don't need
      try { pdfjs = await import(url.pathToFileURL(path.join(__dirname, "node_modules", "pdfjs-dist", "legacy", "build", "pdf.mjs")).href); }
      finally { console.warn = w; console.log = l; }
    }
    const w = console.warn, l = console.log; console.warn = console.log = () => {};
    try {
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
      let out = "";
      const pages = Math.min(doc.numPages, 80);
      for (let i = 1; i <= pages && out.length < MAX_TEXT_CHARS; i++) {
        const pg = await doc.getPage(i), tc = await pg.getTextContent();
        out += "--- Page " + i + " ---\n" + tc.items.map((x) => x.str + (x.hasEOL ? "\n" : "")).join(" ").replace(/[ \t]+\n/g, "\n") + "\n";
      }
      if (doc.numPages > pages) out += "\n(The PDF has " + doc.numPages + " pages; only the first " + pages + " were read.)";
      try { await doc.destroy(); } catch (e) { /* ignore */ }
      return out;
    } finally { console.warn = w; console.log = l; }
  }

  // Validates a file and stores it. Resolves with the details to show; rejects with a plain message.
  async function save(buf, rawName, mime) {
    const name = cleanName(rawName), ext = extOf(name);
    let kind = IMAGE[ext] ? "image" : ext === "pdf" ? "pdf" : ext === "docx" ? "docx" : TEXT.has(ext) ? "text" : null;
    if (!kind && /^image\/(png|jpeg|gif|webp)$/.test(mime || "")) kind = "image";
    if (!kind) throw Object.assign(new Error("Atlas can't read ." + (ext || "that") + " files. It can read " + SUPPORTED + "."), { code: 415 });
    if (!buf || !buf.length) throw Object.assign(new Error("That file is empty."), { code: 400 });
    if (buf.length > LIMITS[kind]) throw Object.assign(new Error("That file is too big (" + Math.round(buf.length / 1048576) + " MB). The limit for this type is " + Math.round(LIMITS[kind] / 1048576) + " MB."), { code: 413 });
    let text = null, storeExt = ext, truncated = false;
    if (kind === "image") {
      let e2 = ext; if (!IMAGE[e2]) e2 = /jpeg/.test(mime) ? "jpg" : /png/.test(mime) ? "png" : /gif/.test(mime) ? "gif" : "webp";
      if (!isImageBytes(buf, e2)) throw Object.assign(new Error("That doesn't look like a real image file."), { code: 400 });
      storeExt = e2;
    } else if (kind === "pdf") {
      if (buf.toString("latin1", 0, 5) !== "%PDF-") throw Object.assign(new Error("That doesn't look like a real PDF."), { code: 400 });
      try { text = await withTimeout(pdfText(buf), 25000, "Reading the PDF took too long."); }
      catch (e) { throw Object.assign(new Error("I couldn't read that PDF: " + e.message), { code: 422 }); }
      if (text.replace(/--- Page \d+ ---|\s/g, "").length < 20) throw Object.assign(new Error("That PDF has no selectable text (it may be a scan). Attach its pages as images instead."), { code: 422 });
    } else if (kind === "docx") {
      if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw Object.assign(new Error("That doesn't look like a real Word (.docx) file."), { code: 400 });
      try { text = (await withTimeout(require("mammoth").extractRawText({ buffer: buf }), 20000, "Reading the document took too long.")).value; }
      catch (e) { throw Object.assign(new Error("I couldn't read that Word file: " + e.message), { code: 422 }); }
      if (text.replace(/\s/g, "").length < 1) throw Object.assign(new Error("That Word file has no text in it."), { code: 422 });
    } else {
      const s = buf.toString("utf8");
      const bad = (s.match(/\u0000|�/g) || []).length;
      if (bad > Math.max(4, s.length * 0.01)) throw Object.assign(new Error("That doesn't look like a text file."), { code: 415 });
      text = s.replace(/^﻿/, "");
      storeExt = "txt";
    }
    if (text !== null && text.length > MAX_TEXT_CHARS) { text = text.slice(0, MAX_TEXT_CHARS); truncated = true; }
    const id = crypto.randomBytes(8).toString("hex");
    fs.writeFileSync(path.join(dir, id + "." + storeExt), buf);
    if (text !== null) fs.writeFileSync(path.join(dir, id + ".txt.extracted"), text);
    const meta = { id, name, kind, ext: storeExt, size: buf.length, ts: Date.now(), chars: text ? text.length : 0, truncated };
    index[id] = meta; saveIndex(); trim();
    return pub(meta);
  }
  function pub(m) { return { id: m.id, name: m.name, kind: m.kind, size: m.size, chars: m.chars || 0, truncated: !!m.truncated }; }
  function meta(id) { return /^[a-f0-9]{16}$/.test(String(id)) ? index[id] || null : null; }
  function filePath(id) { const m = meta(id); return m ? path.join(dir, m.id + "." + m.ext) : null; }
  function text(id) { const m = meta(id); if (!m || !m.chars) return null; try { return fs.readFileSync(path.join(dir, m.id + ".txt.extracted"), "utf8"); } catch (e) { return null; } }
  function base64(id) { const p = filePath(id); try { return p ? fs.readFileSync(p).toString("base64") : null; } catch (e) { return null; } }
  function mimeOf(m) { return m.kind === "image" ? IMAGE[m.ext] : m.kind === "pdf" ? "application/pdf" : m.kind === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "text/plain; charset=utf-8"; }

  // Keep the folder from growing forever: drop anything older than 30 days, and keep at most 300 files.
  function trim() {
    const all = Object.values(index).sort((a, b) => a.ts - b.ts), cutoff = Date.now() - 30 * 86400000;
    all.forEach((m, i) => { if (m.ts < cutoff || all.length - i > 300) drop(m); });
  }
  function drop(m) {
    ["." + m.ext, ".txt.extracted"].forEach((s) => { try { fs.unlinkSync(path.join(dir, m.id + s)); } catch (e) { /* already gone */ } });
    delete index[m.id]; saveIndex();
  }
  trim();
  const list = () => Object.values(index);
  return { list, save, meta, pub, filePath, text, base64, mimeOf, SUPPORTED };
};
