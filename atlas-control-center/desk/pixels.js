"use strict";
// Pictures for the live feed (README 110): plain colours in, plain colours out, no dependency. px holds 3 bytes a pixel.
const zlib = require("zlib");
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
// f: { w, h, px, bgr } -> PNG
function encode(f) {
  const raw = Buffer.alloc((f.w * 3 + 1) * f.h); for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) { const i = (y * f.w + x) * 3, o = y * (f.w * 3 + 1) + 1 + x * 3; raw[o] = f.px[i + (f.bgr ? 2 : 0)]; raw[o + 1] = f.px[i + 1]; raw[o + 2] = f.px[i + (f.bgr ? 0 : 2)]; }
  const part = (type, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(type, 4, "latin1"); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, h = Buffer.alloc(13); h.writeUInt32BE(f.w, 0); h.writeUInt32BE(f.h, 4); h[8] = 8; h[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", h), part("IDAT", zlib.deflateSync(raw, { level: 1 })), part("IEND", Buffer.alloc(0))]);
}
// PNG as Chrome writes it (8 bits, with or without transparency, not interlaced) -> { w, h, px }
function decode(b) {
  if (b.length < 40 || b.readUInt32BE(0) !== 0x89504e47) throw new Error("That isn't a picture I can read."); let at = 8, w = 0, h = 0, n = 3; const parts = [];
  while (at < b.length) { const len = b.readUInt32BE(at), type = b.toString("latin1", at + 4, at + 8), d = b.subarray(at + 8, at + 8 + len); at += 12 + len; if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); if (d[8] !== 8 || !(d[9] === 2 || d[9] === 6) || d[12]) throw new Error("That isn't a picture I can read."); n = d[9] === 6 ? 4 : 3; } else if (type === "IDAT") parts.push(d); else if (type === "IEND") break; }
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = w * n, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) { const f = raw[y * (row + 1)], s = y * (row + 1) + 1, o = y * row; for (let x = 0; x < row; x++) { const a = x >= n ? out[o + x - n] : 0, u = y ? out[o + x - row] : 0, c = y && x >= n ? out[o + x - row - n] : 0; let p = 0; if (f === 1) p = a; else if (f === 2) p = u; else if (f === 3) p = (a + u) >> 1; else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } out[o + x] = raw[s + x] + p; } }
  if (n === 3) return { w, h, px: out }; const px = Buffer.alloc(w * h * 3); for (let i = 0, k = 0; i < out.length; i += 4) { px[k++] = out[i]; px[k++] = out[i + 1]; px[k++] = out[i + 2]; } return { w, h, px };
}
// A part of a picture (0 to 1), made smaller to at most this width: every new pixel is the average of the old ones under it.
function cut(f, box, width) {
  const x0 = Math.max(0, Math.round(box.x0 * f.w)), y0 = Math.max(0, Math.round(box.y0 * f.h)), sw = Math.max(1, Math.min(f.w, Math.round(box.x1 * f.w)) - x0), sh = Math.max(1, Math.min(f.h, Math.round(box.y1 * f.h)) - y0), k = Math.max(1, sw / width), w = Math.max(1, Math.round(sw / k)), h = Math.max(1, Math.round(sh / k)), px = Buffer.alloc(w * h * 3);
  for (let y = 0, o = 0; y < h; y++) { const a = y0 + Math.floor(y * sh / h), b = Math.max(a + 1, y0 + Math.floor((y + 1) * sh / h)); for (let x = 0; x < w; x++) { const c = x0 + Math.floor(x * sw / w), d = Math.max(c + 1, x0 + Math.floor((x + 1) * sw / w)); let r = 0, g = 0, q = 0, n = 0; for (let j = a; j < b; j++) for (let i = (j * f.w + c) * 3, e = (j * f.w + d) * 3; i < e; i += 3) { r += f.px[i]; g += f.px[i + 1]; q += f.px[i + 2]; n++; } px[o++] = r / n; px[o++] = g / n; px[o++] = q / n; } }
  return f.bgr ? { w, h, px, bgr: true } : { w, h, px };
}
// How much of the picture differs, 0 to 1.
function changed(a, b) { if (!a || !b || a.w !== b.w || a.h !== b.h) return 1; let n = 0; const p = a.px, q = b.px; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 36) n++; return n / (p.length / 3); }

/* ---- cells of a board ---- */
// The model points at the board roughly. The lines between the cells all have one colour, so slide the grid until it lies on them.
function snap(f, box, rows, cols) {
  const one = (a0, a1, n, len, from, to, get, inner) => { // along one direction
    const span = (a1 - a0) * len, reach = Math.max(3, Math.round(span / n * 0.16)), lines = (p, q) => Array.from({ length: n + 1 }, (_, k) => Math.round(p + (q - p) * k / n)).slice(inner ? 1 : 0, inner ? n : n + 1), s0 = a0 * len, s1 = a1 * len; let best = 0, hits = [];
    const spots = []; for (let i = 0; i < 40; i++) spots.push(Math.round(from + (to - from) * (0.03 + 0.94 * i / 39)));
    for (let p = Math.round(s0) - reach; p <= s0 + reach; p++) for (let q = Math.round(s1) - reach; q <= s1 + reach; q++) {
      if (p < 0 || q >= len) continue; const v = []; for (const l of lines(p, q)) for (const t of spots) v.push(get(Math.min(len - 1, l), t)); const mid = [0, 1, 2].map((c) => v.map((x) => x[c]).sort((x, y) => x - y)[v.length >> 1]), good = v.filter((x) => Math.abs(x[0] - mid[0]) + Math.abs(x[1] - mid[1]) + Math.abs(x[2] - mid[2]) < 30).length / v.length;
      if (good > best + 0.004) { best = good; hits = [[p, q]]; } else if (good >= best - 0.004) hits.push([p, q]);
    }
    if (best < 0.93 || !hits.length) return null; const avg = (k) => hits.reduce((t, x) => t + x[k], 0) / hits.length; return [avg(0) / len, avg(1) / len];
  };
  const at = (x, y) => { const i = (y * f.w + x) * 3; return [f.px[i], f.px[i + 1], f.px[i + 2]]; };
  // A banner over the edge hides an outer line; then the lines inside have to do (README 112).
  const fit = (...a) => one(...a) || (a[2] > 2 ? one(...a, true) : null), xs = fit(box.x0, box.x1, cols, f.w, box.y0 * f.h, box.y1 * f.h, (l, t) => at(l, Math.min(f.h - 1, t))), ys = fit(box.y0, box.y1, rows, f.h, box.x0 * f.w, box.x1 * f.w, (l, t) => at(Math.min(f.w - 1, t), l));
  return xs && ys ? { x0: xs[0], x1: xs[1], y0: ys[0], y1: ys[1] } : null;
}
// Do the lines between the cells still lie where they were? 1: one colour all along; clearly less: the board has moved, or something covers it.
function lined(f, rows, cols) {
  const v = [], at = (x, y) => { const i = (Math.min(f.h - 1, Math.round(y)) * f.w + Math.min(f.w - 1, Math.round(x))) * 3; v.push([f.px[i], f.px[i + 1], f.px[i + 2]]); };
  for (let i = 0; i < 40; i++) { const t = 0.03 + 0.94 * i / 39; for (let k = 1; k < cols; k++) at(f.w * k / cols, f.h * t); for (let k = 1; k < rows; k++) at(f.w * t, f.h * k / rows); }
  const mid = [0, 1, 2].map((c) => v.map((x) => x[c]).sort((x, y) => x - y)[v.length >> 1]); return v.filter((x) => Math.abs(x[0] - mid[0]) + Math.abs(x[1] - mid[1]) + Math.abs(x[2] - mid[2]) < 30).length / v.length;
}
// What one cell looks like, whatever its exact place: its main colour and the shape of what is drawn on it.
const GW = 16, GH = 12;
function cell(f, x0, y0, x1, y1) {
  const mx = (x1 - x0) * 0.11, my = (y1 - y0) * 0.11, a = Math.round(x0 + mx), b = Math.round(x1 - mx), c = Math.round(y0 + my), d = Math.round(y1 - my), bins = new Map();
  for (let y = c; y < d; y++) for (let x = a; x < b; x++) { const i = (y * f.w + x) * 3, k = (f.px[i] >> 4) << 8 | (f.px[i + 1] >> 4) << 4 | f.px[i + 2] >> 4, v = bins.get(k) || [0, 0, 0, 0]; v[0]++; v[1] += f.px[i]; v[2] += f.px[i + 1]; v[3] += f.px[i + 2]; bins.set(k, v); }
  const top = [...bins.values()].sort((p, q) => q[0] - p[0])[0] || [1, 0, 0, 0], bg = [top[1] / top[0], top[2] / top[0], top[3] / top[0]], ink = (x, y) => { const i = (y * f.w + x) * 3; return Math.min(255, (Math.abs(f.px[i] - bg[0]) + Math.abs(f.px[i + 1] - bg[1]) + Math.abs(f.px[i + 2] - bg[2]))); };
  let l = 1e9, r = -1, t = 1e9, u = -1, n = 0; for (let y = c; y < d; y++) for (let x = a; x < b; x++) if (ink(x, y) > 70) { n++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > u) u = y; }
  if (n < (b - a) * (d - c) * 0.012) return { bg, mask: null };
  const w = r - l + 1, h = u - t + 1, mask = new Float32Array(GW * GH); let peak = 1; for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const sx = l + (i + 0.5) * w / GW - 0.5, sy = t + (j + 0.5) * h / GH - 0.5, X = Math.max(l, Math.min(r, Math.floor(sx))), Y = Math.max(t, Math.min(u, Math.floor(sy))), X1 = Math.min(r, X + 1), Y1 = Math.min(u, Y + 1), fx = Math.max(0, sx - X), fy = Math.max(0, sy - Y), v = (ink(X, Y) * (1 - fx) + ink(X1, Y) * fx) * (1 - fy) + (ink(X, Y1) * (1 - fx) + ink(X1, Y1) * fx) * fy; mask[j * GW + i] = v; if (v > peak) peak = v; }
  for (let i = 0; i < mask.length; i++) mask[i] /= peak; return { bg, mask, w: w / (b - a), h: h / (d - c) };
}
// How unlike two cells are: 0 the same, above 1 something else.
function unlike(a, b) {
  const c = Math.max(Math.abs(a.bg[0] - b.bg[0]), Math.abs(a.bg[1] - b.bg[1]), Math.abs(a.bg[2] - b.bg[2])) / 9; if (!a.mask !== !b.mask) return 9; if (!a.mask) return c;
  let s = 0; for (let i = 0; i < a.mask.length; i++) s += Math.abs(a.mask[i] - b.mask[i]); return Math.max(c, s / a.mask.length / 0.17, Math.abs(a.w - b.w) / 0.09, Math.abs(a.h - b.h) / 0.09);
}
function cells(f, rows, cols) { const out = []; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) out.push(cell(f, x * f.w / cols, y * f.h / rows, (x + 1) * f.w / cols, (y + 1) * f.h / rows)); return out; }
module.exports = { encode, decode, cut, changed, snap, lined, cells, unlike };
