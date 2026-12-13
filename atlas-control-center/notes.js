"use strict";
// Atlas's notes: plain .md files in one folder (works with Obsidian). Atlas can list, search, read, write and
// delete (to a recoverable _trash folder) notes. One special note, "Atlas Memory", holds facts about the person
// and is shown to Atlas at the start of every conversation.
const fs = require("fs");
const path = require("path");

const MEMORY = "Atlas Memory";
const MAX_NOTE = 100 * 1024;       // bytes per note
const MAX_NOTES = 3000;
const MAX_MEMORY_SHOWN = 3500;     // characters of the memory note shown to the model

module.exports = function createNotes(o) {
  const dir = path.resolve(o.dir);
  fs.mkdirSync(dir, { recursive: true });

  // "Folder/My note" -> safe relative path pieces. Throws a plain message when the name is unusable.
  function clean(title) {
    let t = String(title || "").replace(/\\/g, "/").replace(/\.md$/i, "").trim();
    const parts = t.split("/").map((x) => x.replace(/[<>:"|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!parts.length) throw new Error("That note needs a name.");
    if (parts.length > 3) throw new Error("Notes can be in a folder, but not nested more than two folders deep.");
    parts.forEach((x) => {
      if (x === "." || x === ".." || /^\./.test(x) || /^_trash$/i.test(x)) throw new Error("That isn't a usable note name.");
      if (x.length > 80) throw new Error("That note name is too long.");
      if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(x)) throw new Error("That isn't a usable note name.");
    });
    return parts;
  }
  function fileOf(title) {
    const parts = clean(title);
    const p = path.resolve(dir, ...parts) + ".md";
    if (p.indexOf(dir + path.sep) !== 0) throw new Error("That isn't a usable note name.");
    return { p, name: parts.join("/") };
  }

  function walk(sub, out, depth) {
    let ents = [];
    try { ents = fs.readdirSync(path.join(dir, sub), { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (out.length >= MAX_NOTES) return;
      if (e.name.startsWith(".") || e.name === "_trash") continue;
      const rel = sub ? sub + "/" + e.name : e.name;
      if (e.isDirectory() && depth < 2) walk(rel, out, depth + 1);
      else if (e.isFile() && /\.md$/i.test(e.name)) {
        let st; try { st = fs.statSync(path.join(dir, rel)); } catch (x) { continue; }
        out.push({ name: rel.replace(/\.md$/i, ""), size: st.size, modified: st.mtimeMs });
      }
    }
  }
  function list(folder) {
    const out = []; walk("", out, 0);
    out.sort((a, b) => b.modified - a.modified);
    if (folder) { const f = String(folder).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase(); return out.filter((n) => n.name.toLowerCase().startsWith(f + "/")); }
    return out;
  }
  function find(title) { // exact name first, then a case-insensitive match
    const f = fileOf(title);
    if (fs.existsSync(f.p)) return f;
    const want = f.name.toLowerCase(), hit = list().find((n) => n.name.toLowerCase() === want);
    return hit ? fileOf(hit.name) : null;
  }
  function read(title) {
    const f = find(title);
    if (!f) throw new Error("There's no note called \"" + String(title).slice(0, 60) + "\".");
    return { name: f.name, text: fs.readFileSync(f.p, "utf8") };
  }
  function search(query, limit) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 8);
    if (!words.length) throw new Error("What should I search for?");
    const res = [];
    for (const n of list()) {
      let text = ""; try { text = fs.readFileSync(path.join(dir, n.name + ".md"), "utf8"); } catch (e) { continue; }
      const low = text.toLowerCase(), nameLow = n.name.toLowerCase();
      let score = 0, first = -1;
      words.forEach((w) => { if (nameLow.indexOf(w) >= 0) score += 3; const i = low.indexOf(w); if (i >= 0) { score += 1; if (first < 0 || i < first) first = i; } });
      if (!score) continue;
      const from = Math.max(0, (first < 0 ? 0 : first) - 60);
      res.push({ name: n.name, score, modified: n.modified, snippet: text.slice(from, from + 220).replace(/\s+/g, " ").trim() });
    }
    res.sort((a, b) => b.score - a.score || b.modified - a.modified);
    return res.slice(0, limit || 8);
  }
  function writeAtomic(p, text) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = p + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, text, "utf8");
    fs.renameSync(tmp, p);
  }
  // mode: "append" adds to the end (creating the note if needed), "replace" overwrites the whole note.
  function save(title, content, mode) {
    const text = String(content == null ? "" : content).replace(/\r\n/g, "\n");
    const existing = find(title);
    const f = existing || fileOf(title);
    let out;
    if (mode === "replace") out = text;
    else {
      const old = existing ? fs.readFileSync(f.p, "utf8") : "";
      out = old ? old.replace(/\n*$/, "\n") + text : text;
    }
    out = out.replace(/\n*$/, "\n");
    if (Buffer.byteLength(out) > MAX_NOTE) throw new Error("That note would be bigger than " + (MAX_NOTE / 1024) + " KB. Split it into more than one note.");
    if (!existing && list().length >= MAX_NOTES) throw new Error("There are too many notes already.");
    writeAtomic(f.p, out);
    return { name: f.name, created: !existing, size: Buffer.byteLength(out) };
  }
  // Nothing is deleted for good: the note moves to _trash with the time added to its name.
  function trash(title) {
    const f = find(title);
    if (!f) throw new Error("There's no note called \"" + String(title).slice(0, 60) + "\".");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const dest = path.join(dir, "_trash", f.name.replace(/\//g, " - ") + " (" + stamp + ").md");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(f.p, dest);
    return { name: f.name };
  }

  /* ---------- the memory note ---------- */
  function memory() {
    try { return fs.readFileSync(path.join(dir, MEMORY + ".md"), "utf8"); } catch (e) { return ""; }
  }
  function memoryForPrompt() {
    const t = memory().trim();
    if (!t) return "";
    return t.length > MAX_MEMORY_SHOWN ? "(older lines left out)\n" + t.slice(-MAX_MEMORY_SHOWN) : t;
  }
  function remember(fact, category) { // category: an optional memory-map group, like "Work"
    const f = String(fact || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (f.length < 3) throw new Error("What should I remember?");
    const cur = memory();
    if (cur.toLowerCase().indexOf(f.toLowerCase()) >= 0) return { duplicate: true, fact: f };
    const c = String(category || "").replace(/[^A-Za-z ]/g, "").trim().slice(0, 20);
    save(MEMORY, "- " + (c ? "[" + c.charAt(0).toUpperCase() + c.slice(1).toLowerCase() + "] " : "") + f, "append");
    return { duplicate: false, fact: f };
  }

  return { dir, list, read, search, save, trash, remember, memoryForPrompt, MEMORY, count: () => list().length };
};
