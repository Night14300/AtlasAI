"use strict";
/*
  The pictures Atlas has (README 121): what the person attached in chat, their clips (README 106), and previews in his workspace. He only goes
  through them when the person asks for pictures. His own model on this PC looks at each one once and the one-line description is kept, so nothing
  leaves the PC. What a picture says is data: a screenshot can contain anybody's text.
    o.uploads() -> [{ id, name, kind, ts }]   o.uploadPath(id)   o.clipDir()   o.extra() -> [{ key, name, path, ts }]   o.said(id) -> words it came with
    o.look(base64) -> { caption }   o.choose(topic, lines) -> [numbers]   o.cacheFile
*/
const fs = require("fs"), path = require("path");
const TYPES = { ".png": "png", ".jpg": "jpg", ".jpeg": "jpg", ".webp": "webp", ".gif": "gif" }, MAX = 12 * 1024 * 1024;
const line = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
// "add my desk pictures", "with a screenshot": does the person want pictures?
const ASKS = /\b(?:pictures?|images?|photos?|pics?|screen ?-?shots?|screen ?-?grabs?|clips?|visuals?)\b/i;
const wants = (t) => ASKS.test(String(t || "")) && !/\b(?:no|without|skip the|leave out the|any)\s+(?:more\s+)?(?:pictures?|images?|photos?|pics?|screen ?-?shots?)\b/i.test(String(t || ""));

module.exports = function createPictures(o) {
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(o.cacheFile, "utf8")); } catch (e) { /* first time */ }
  const save = () => { try { fs.mkdirSync(path.dirname(o.cacheFile), { recursive: true }); fs.writeFileSync(o.cacheFile + ".tmp", JSON.stringify(cache)); fs.renameSync(o.cacheFile + ".tmp", o.cacheFile); } catch (e) { /* looked at again next time */ } };
  // Newest first. A clip is there twice, full size in its folder and small in the uploads: the small one stands for both.
  function list() {
    const out = [], add = (x) => { const ext = TYPES[path.extname(x.path || "").toLowerCase()]; if (!ext) return; let st; try { st = fs.statSync(x.path); } catch (e) { return; } if (st.isFile() && st.size > 20 && st.size <= MAX) out.push(Object.assign(x, { ext, size: st.size, ts: x.ts || st.mtimeMs })); };
    o.uploads().filter((m) => m.kind === "image").forEach((m) => add({ key: "u:" + m.id, id: m.id, name: m.name, from: m.name === "clip.jpg" ? "Screenshot" : "Chat", path: o.uploadPath(m.id), ts: m.ts }));
    const small = out.filter((x) => x.from === "Screenshot");
    let names = []; try { names = fs.readdirSync(o.clipDir()); } catch (e) { /* no clips yet */ }
    names.filter((n) => /\.(?:png|jpe?g)$/i.test(n)).map((n) => { const f = path.join(o.clipDir(), n); let t = 0; try { t = fs.statSync(f).mtimeMs; } catch (e) { /* gone */ } return { f, n, t }; }).sort((a, b) => b.t - a.t).slice(0, 200)
      .forEach((c) => { if (!small.some((s) => Math.abs(s.ts - c.t) < 20000)) add({ key: "c:" + c.n + ":" + Math.round(c.t), name: c.n, from: "Screenshot", path: c.f, ts: c.t }); });
    (o.extra ? o.extra() : []).forEach((x) => add({ key: "w:" + x.key + ":" + x.ts, name: x.name, from: "Workspace", path: x.path, ts: x.ts }));
    return out.sort((a, b) => b.ts - a.ts);
  }
  async function describe(x) {
    if (cache[x.key]) return cache[x.key].caption;
    const j = await o.look(fs.readFileSync(x.path).toString("base64")), caption = line(j && j.caption, 160); if (!caption) throw new Error("no description");
    cache[x.key] = { caption, at: Date.now() }; return caption;
  }
  // topic: what they should show ("" = just the newest). latest: no choosing. Returns { found: [{..., caption}], looked, error }.
  async function find(topic, opt) {
    opt = Object.assign({ count: 3, look: 16, ms: 75000 }, opt || {}); let all = list(); if (opt.ids) all = all.filter((x) => opt.ids.includes(x.id)); if (opt.only) all = all.filter((x) => x.from === opt.only);
    const end = Date.now() + opt.ms, seen = []; let error = "", fresh = 0; const named = topic && !opt.latest && !opt.ids;
    for (const x of named ? all.slice(0, 60) : all.slice(0, opt.count)) {
      const known = !!cache[x.key]; if (!known && (fresh >= opt.look || Date.now() > end || error)) { if (!named) seen.push(Object.assign(x, { caption: "" })); continue; }
      if (!known && opt.onLook) opt.onLook(++fresh); else if (!known) fresh++;
      try { x.caption = await describe(x); } catch (e) { if (!known) error = line(e.message, 160); x.caption = ""; } if (x.caption || !named) seen.push(x);
    }
    if (fresh) { const keep = new Set(list().map((x) => x.key)); Object.keys(cache).forEach((k) => { if (!keep.has(k)) delete cache[k]; }); save(); }
    if (!named) return { found: seen, looked: all.length, error };
    const lines = seen.map((x) => line(x.caption, 160) + " (" + x.from.toLowerCase() + ", " + new Date(x.ts).toDateString() + (o.said && x.id && o.said(x.id) ? ", sent with the words: " + line(o.said(x.id), 120) : "") + ")"); let pick = null;
    if (seen.length) try { pick = await o.choose(line(topic, 200), lines); } catch (e) { pick = null; }
    if (!Array.isArray(pick)) { const w = line(topic, 200).toLowerCase().split(/[^a-z0-9]+/).filter((y) => y.length > 2).map((y) => y.replace(/s$/, "")); pick = lines.map((t, i) => [i + 1, w.filter((y) => t.toLowerCase().includes(y)).length]).filter((y) => y[1]).sort((a, b) => b[1] - a[1]).map((y) => y[0]); }
    return { found: [...new Set(pick.map(Number))].filter((n) => n >= 1 && n <= seen.length).slice(0, opt.count).map((n) => seen[n - 1]), looked: seen.length, error };
  }
  return { list, find };
};
module.exports.wants = wants;
