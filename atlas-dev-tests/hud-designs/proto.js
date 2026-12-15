// HUD design prototypes: 600x600 frames exactly as the glasses display would show them (black = see-through).
// node proto.js <outdir> [version]  -> writes <concept>-<tab>.svg
"use strict";
const fs = require("fs"), path = require("path");
const OUT = process.argv[2] || ".", VER = process.argv[3] || "v1";

// Atlas orange (the heartbeat core), its light tint, and white accents.
const OR = "#FF781E", OR2 = "#FFB45A", ORD = "#8A3E0C", WH = "#FFFFFF", WH2 = "#D9DEE3";
const F = "Bahnschrift, 'Segoe UI', sans-serif";

// Made-up sample data.
const D = {
  time: "2:14", ampm: "PM", date: "MON  DEC 14",
  wx: { temp: 48, cond: "Partly cloudy", hi: 52, lo: 39, rain: 20, wind: 8, hours: [["3P", 49], ["4P", 47], ["5P", 44], ["6P", 42]] },
  brief: "Two meetings this afternoon, the first is the design review at 3:00. Your car registration is due today, and Dana asked about Saturday.",
  notes: [
    { k: "cal", t: "Design review", m: "3:00 PM" },
    { k: "mail", t: "Dana Ruiz: Saturday plans?", m: "12 MIN" },
    { k: "todo", t: "Renew car registration", m: "TODAY" },
    { k: "atlas", t: "Found a cheaper flight to Denver", m: "1 HR" }
  ],
  more: 2,
  health: { status: "HEALTHY", task: "Reading new email", step: "OBSERVE", next: "12:40", nextFrac: 0.58, beat: "Every 30 min", auto: 18, cap: 60, model: "gemma4:26b", link: "Linked", uptime: "6h 12m", last: "Noticed Dana's email" }
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Rough line wrap for Bahnschrift: average glyph width is about 0.5 of the font size.
function wrap(text, size, width, maxLines) {
  const per = Math.floor(width / (size * 0.5)), out = []; let cur = "";
  for (const w of String(text).split(/\s+/)) {
    if ((cur + " " + w).trim().length > per) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].replace(/\s*\S*$/, "") + "…"; }
  return out;
}
const T = (x, y, s, o) => { o = o || {};
  return `<text x="${x}" y="${y}" font-family="${F}" font-size="${o.size || 22}" font-weight="${o.w || 400}" fill="${o.fill || WH}"` +
    (o.anchor ? ` text-anchor="${o.anchor}"` : "") + (o.ls ? ` letter-spacing="${o.ls}"` : "") + (o.op ? ` opacity="${o.op}"` : "") + (o.glow ? ` filter="url(#g)"` : "") + `>${esc(s)}</text>`; };
const L = (x1, y1, x2, y2, o) => { o = o || {}; return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c || OR}" stroke-width="${o.sw || 2}"${o.op ? ` opacity="${o.op}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""} stroke-linecap="round"/>`; };
const polar = (cx, cy, r, deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
function arc(cx, cy, r, a0, a1, o) { o = o || {};
  const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1), large = (a1 - a0) % 360 > 180 ? 1 : 0;
  return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="${o.c || OR}" stroke-width="${o.sw || 2}" stroke-linecap="${o.cap || "round"}"${o.op ? ` opacity="${o.op}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}${o.glow ? ` filter="url(#g)"` : ""}/>`; }
function ticks(cx, cy, r1, r2, n, o) { o = o || {}; let s = "";
  for (let i = 0; i < n; i++) { const a = (o.from || 0) + i * ((o.span || 360) / n); const [x1, y1] = polar(cx, cy, r1, a), [x2, y2] = polar(cx, cy, (i % (o.major || 1e9) === 0) ? r2 - (o.majorExtra || 0) : r2, a);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${o.c || OR}" stroke-width="${o.sw || 1.5}" opacity="${o.op || 0.6}"/>`; }
  return s; }
// Small line icons, drawn (no icon fonts), 20 px boxes.
function icon(k, x, y, c) { c = c || OR; const s = `stroke="${c}" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="round"`;
  if (k === "mail") return `<g ${s}><rect x="${x}" y="${y + 3}" width="20" height="14" rx="1.5"/><path d="M${x} ${y + 4} L${x + 10} ${y + 11} L${x + 20} ${y + 4}"/></g>`;
  if (k === "cal") return `<g ${s}><rect x="${x}" y="${y + 2}" width="20" height="17" rx="1.5"/><path d="M${x} ${y + 7} H${x + 20} M${x + 5} ${y} V${y + 4} M${x + 15} ${y} V${y + 4}"/></g>`;
  if (k === "todo") return `<g ${s}><rect x="${x + 1}" y="${y + 1}" width="18" height="18" rx="2"/><path d="M${x + 5} ${y + 10} L${x + 9} ${y + 14} L${x + 15} ${y + 6}"/></g>`;
  if (k === "atlas") return `<g ${s}><path d="M${x + 10} ${y} L${x + 20} ${y + 10} L${x + 10} ${y + 20} L${x} ${y + 10} Z"/><circle cx="${x + 10}" cy="${y + 10}" r="3" fill="${c}"/></g>`;
  if (k === "sun") { let r = `<g ${s}><circle cx="${x + 10}" cy="${y + 10}" r="5"/>`; for (let i = 0; i < 8; i++) { const a = i * 45; const [a1, b1] = polar(x + 10, y + 10, 8, a), [a2, b2] = polar(x + 10, y + 10, 11, a); r += `<path d="M${a1} ${b1} L${a2} ${b2}"/>`; } return r + "</g>"; }
  if (k === "cloud") return `<path ${s} d="M${x + 4} ${y + 17} H${x + 17} A4.5 4.5 0 0 0 ${x + 16} ${y + 8} A6 6 0 0 0 ${x + 5} ${y + 9} A4 4 0 0 0 ${x + 4} ${y + 17} Z"/>`;
  return ""; }
// Partly cloudy glyph, larger.
function pcloud(x, y, k) { k = k || 1; return `<g transform="translate(${x} ${y}) scale(${k})">${icon("sun", 0, -4, OR2)}${icon("cloud", 6, 4, WH)}</g>`; }
function pulse(x, y, w, h, o) { o = o || {}; // an EKG-style line
  const pts = [[0, 0], [0.30, 0], [0.34, -0.25], [0.38, 0.2], [0.42, -1], [0.46, 0.7], [0.50, 0], [0.62, 0], [0.66, -0.3], [0.70, 0], [1, 0]];
  return `<polyline points="${pts.map(([a, b]) => (x + a * w).toFixed(1) + "," + (y + b * h).toFixed(1)).join(" ")}" fill="none" stroke="${o.c || OR}" stroke-width="${o.sw || 2.5}" stroke-linejoin="round" stroke-linecap="round"${o.glow ? ' filter="url(#g)"' : ""}/>`; }
function bracket(x, y, w, h, len, o) { o = o || {}; const c = o.c || OR, sw = o.sw || 2;
  return `<path d="M${x} ${y + len} V${y} H${x + len} M${x + w - len} ${y} H${x + w} V${y + len} M${x + w} ${y + h - len} V${y + h} H${x + w - len} M${x + len} ${y + h} H${x} V${y + h - len}" fill="none" stroke="${c}" stroke-width="${sw}"${o.op ? ` opacity="${o.op}"` : ""}/>`; }
// Tab marker shared by all concepts.
function tabs(active, y, style) {
  const names = ["DASHBOARD", "HEALTH"];
  if (style === "dots") { return names.map((n, i) => `<circle cx="${288 + i * 24}" cy="${y}" r="${i === active ? 5 : 3.5}" fill="${i === active ? OR : "none"}" stroke="${OR}" stroke-width="1.5"/>`).join("") + T(300, y + 26, names[active], { size: 15, fill: OR2, anchor: "middle", ls: 3 }); }
  if (style === "bar") { let s = ""; names.forEach((n, i) => { const x = 40 + i * 140; s += T(x, y, n, { size: 16, w: i === active ? 600 : 400, fill: i === active ? WH : OR, op: i === active ? 1 : 0.7, ls: 2.5 }); if (i === active) s += L(x, y + 9, x + (n.length * 11), y + 9, { sw: 2.5 }); }); return s; }
  return names.map((n, i) => T(300 + (i === 0 ? -16 : 16), y, n, { size: 16, anchor: i === 0 ? "end" : "start", fill: i === active ? WH : OR, w: i === active ? 600 : 400, op: i === active ? 1 : 0.65, ls: 2.5 })).join("") + `<circle cx="300" cy="${y - 6}" r="2.5" fill="${OR}"/>`;
}
const frame = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
<defs><filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<rect width="600" height="600" fill="#000"/>${body}</svg>`;

/* ===== Concept A: CORE (the Atlas core ring is the anchor) ===== */
function A_dash() {
  let s = tabs(0, 40);
  const cx = 126, cy = 168, r = 86;
  s += arc(cx, cy, r, 20, 340, { sw: 2.5, glow: true }) + arc(cx, cy, r + 10, 200, 300, { sw: 1.5, op: 0.6 }) + ticks(cx, cy, r - 6, r - 14, 60, { major: 5, op: 0.45 });
  s += T(cx + 6, cy + 18, D.wx.temp + "°", { size: 54, w: 300, anchor: "middle" }) + T(cx, cy + 44, D.wx.cond.toUpperCase(), { size: 13, fill: OR2, anchor: "middle", ls: 2 });
  s += pcloud(cx - 16, cy - 60, 1.3);
  s += T(250, 140, D.time, { size: 64, w: 300 }) + T(250 + D.time.length * 30, 140, D.ampm, { size: 22, fill: OR2 });
  s += T(252, 172, D.date, { size: 18, fill: OR, ls: 3 });
  s += L(252, 190, 560, 190, { sw: 1, op: 0.5 });
  s += T(252, 216, `H ${D.wx.hi}°   L ${D.wx.lo}°   RAIN ${D.wx.rain}%`, { size: 17, fill: WH2, ls: 1 });
  // briefing
  s += T(40, 300, "BRIEFING", { size: 15, fill: OR, ls: 3 }) + L(126, 295, 560, 295, { sw: 1, op: 0.4 });
  wrap(D.brief, 22, 520, 3).forEach((l, i) => { s += T(40, 332 + i * 29, l, { size: 22 }); });
  // notifications
  s += T(40, 446, "NOTIFICATIONS", { size: 15, fill: OR, ls: 3 }) + T(560, 446, "+" + D.more, { size: 15, fill: OR, anchor: "end" });
  D.notes.slice(0, 3).forEach((n, i) => { const y = 462 + i * 38; if (i === 0) s += bracket(32, y - 6, 536, 36, 8, { sw: 1.5 });
    s += icon(n.k, 44, y + 2) + T(78, y + 20, n.t, { size: 20 }) + T(556, y + 20, n.m, { size: 15, fill: OR2, anchor: "end", ls: 1 }); });
  return frame(s);
}
function A_health() {
  let s = tabs(1, 40);
  const cx = 300, cy = 250, r = 140, h = D.health;
  s += ticks(cx, cy, r + 14, r + 22, 120, { major: 10, majorExtra: -6, op: 0.4 });
  s += arc(cx, cy, r, 0, 359.9, { sw: 1.5, op: 0.3 });
  s += arc(cx, cy, r, 0, 360 * h.nextFrac, { sw: 6, glow: true, cap: "butt" });
  s += arc(cx, cy, r - 18, 210, 330, { sw: 1.5, op: 0.6 }) + arc(cx, cy, r - 18, 30, 150, { sw: 1.5, op: 0.6 });
  s += pulse(cx - 90, cy - 50, 180, 34, { glow: true });
  s += T(cx, cy + 6, h.status, { size: 40, w: 600, anchor: "middle", ls: 4 });
  s += T(cx, cy + 46, "NEXT BEAT", { size: 14, fill: OR, anchor: "middle", ls: 3 }) + T(cx, cy + 82, h.next, { size: 34, w: 300, anchor: "middle" });
  // task
  s += T(40, 452, "CURRENT TASK", { size: 15, fill: OR, ls: 3 }) + T(560, 452, h.step, { size: 15, fill: OR2, anchor: "end", ls: 2 });
  s += T(40, 484, h.task, { size: 26 });
  // autonomy bar
  s += T(40, 534, "AUTONOMY", { size: 14, fill: OR, ls: 3 }) + T(560, 534, h.auto + " / " + h.cap + " MIN", { size: 15, fill: WH2, anchor: "end" });
  for (let i = 0; i < 30; i++) s += `<rect x="${40 + i * 17.4}" y="548" width="12" height="8" fill="${i < Math.round(30 * h.auto / h.cap) ? OR : "none"}" stroke="${OR}" stroke-width="1" opacity="${i < Math.round(30 * h.auto / h.cap) ? 1 : 0.4}"/>`;
  return frame(s);
}

/* ===== Concept B: FRAME (corner brackets, left-aligned readouts) ===== */
function B_dash() {
  let s = bracket(14, 14, 572, 572, 34, { sw: 2.5 }) + tabs(0, 52, "bar");
  s += T(560, 54, D.time + " " + D.ampm, { size: 22, anchor: "end" });
  s += L(40, 74, 560, 74, { sw: 1, op: 0.45 });
  // weather strip
  s += pcloud(40, 100, 1.6) + T(88, 136, D.wx.temp + "°", { size: 52, w: 300 }) + T(176, 112, D.wx.cond.toUpperCase(), { size: 15, fill: OR2, ls: 2 }) + T(176, 136, `H ${D.wx.hi}°  L ${D.wx.lo}°  RAIN ${D.wx.rain}%`, { size: 16, fill: WH2 });
  D.wx.hours.forEach((hh, i) => { const x = 420 + i * 38; s += T(x, 112, hh[0], { size: 13, fill: OR, anchor: "middle" }) + T(x, 136, hh[1] + "°", { size: 17, anchor: "middle" }); });
  s += L(40, 162, 560, 162, { sw: 1, op: 0.45, dash: "2 6" });
  // briefing with a left rail
  s += L(40, 190, 40, 290, { sw: 3 }) + T(56, 198, "BRIEFING", { size: 14, fill: OR, ls: 3 });
  wrap(D.brief, 22, 500, 3).forEach((l, i) => { s += T(56, 230 + i * 29, l, { size: 22 }); });
  // notifications as a list with counters
  s += T(40, 336, "NOTIFICATIONS", { size: 14, fill: OR, ls: 3 }) + T(560, 336, (D.notes.length + D.more) + " NEW", { size: 14, fill: OR2, anchor: "end", ls: 2 });
  D.notes.forEach((n, i) => { const y = 352 + i * 50, sel = i === 0;
    if (sel) s += `<rect x="40" y="${y}" width="520" height="42" fill="none" stroke="${OR}" stroke-width="2"/>` + `<rect x="40" y="${y}" width="5" height="42" fill="${OR}"/>`;
    else s += L(40, y + 46, 560, y + 46, { sw: 1, op: 0.25 });
    s += icon(n.k, 58, y + 11) + T(92, y + 28, n.t, { size: 20 }) + T(548, y + 28, n.m, { size: 14, fill: OR2, anchor: "end", ls: 1 }); });
  return frame(s);
}
function B_health() {
  let s = bracket(14, 14, 572, 572, 34, { sw: 2.5 }) + tabs(1, 52, "bar"), h = D.health;
  s += T(560, 54, D.time + " " + D.ampm, { size: 22, anchor: "end" }) + L(40, 74, 560, 74, { sw: 1, op: 0.45 });
  // status
  s += T(40, 112, "STATUS", { size: 14, fill: OR, ls: 3 });
  s += `<circle cx="54" cy="146" r="10" fill="${OR}" filter="url(#g)"/>` + T(78, 158, h.status, { size: 40, w: 600, ls: 3 });
  s += T(560, 158, h.uptime + " UP", { size: 16, fill: WH2, anchor: "end" });
  s += pulse(40, 200, 520, 30, { glow: true });
  // task
  s += L(40, 238, 560, 238, { sw: 1, op: 0.45, dash: "2 6" });
  s += T(40, 270, "CURRENT TASK", { size: 14, fill: OR, ls: 3 }) + T(560, 270, "STEP: " + h.step, { size: 14, fill: OR2, anchor: "end", ls: 2 });
  s += T(40, 306, h.task, { size: 28 });
  ["OBSERVE", "THINK", "DECIDE", "ACT", "REFLECT"].forEach((st, i) => { const x = 40 + i * 106; s += `<rect x="${x}" y="322" width="96" height="6" fill="${i === 0 ? OR : "none"}" stroke="${OR}" stroke-width="1" opacity="${i === 0 ? 1 : 0.45}"/>` + T(x, 348, st, { size: 12, fill: i === 0 ? WH : OR, op: i === 0 ? 1 : 0.6, ls: 1.5 }); });
  // heartbeat countdown
  s += L(40, 372, 560, 372, { sw: 1, op: 0.45, dash: "2 6" });
  s += T(40, 404, "NEXT HEARTBEAT", { size: 14, fill: OR, ls: 3 }) + T(560, 404, h.beat.toUpperCase(), { size: 14, fill: OR2, anchor: "end", ls: 1.5 });
  s += T(40, 462, h.next, { size: 60, w: 300 });
  s += `<rect x="210" y="430" width="350" height="12" fill="none" stroke="${OR}" stroke-width="1.5"/><rect x="210" y="430" width="${350 * h.nextFrac}" height="12" fill="${OR}"/>`;
  s += T(210, 466, "LAST: " + h.last, { size: 15, fill: WH2 });
  // autonomy + model
  s += L(40, 494, 560, 494, { sw: 1, op: 0.45, dash: "2 6" });
  s += T(40, 530, "AUTONOMY", { size: 14, fill: OR, ls: 3 }) + T(40, 558, h.auto + " / " + h.cap + " min today", { size: 20 });
  s += T(330, 530, "MODEL", { size: 14, fill: OR, ls: 3 }) + T(330, 558, h.model, { size: 20 });
  return frame(s);
}

/* ===== Concept C: ARC (notifications ride a curved rail on the left) ===== */
function C_dash() {
  let s = tabs(0, 36, "dots");
  const cx = -330, cy = 330, R = 420;
  s += arc(cx, cy, R, 38, 142, { sw: 2.5, glow: true }) + arc(cx, cy, R + 14, 48, 132, { sw: 1, op: 0.45, dash: "2 7" });
  // time and weather top right
  s += T(560, 118, D.time, { size: 62, w: 300, anchor: "end" }) + T(560, 146, D.ampm + "  ·  " + D.date, { size: 16, fill: OR, anchor: "end", ls: 2 });
  s += pcloud(310, 176, 1.3) + T(350, 200, D.wx.temp + "°", { size: 34, w: 300 }) + T(410, 186, D.wx.cond.toUpperCase(), { size: 13, fill: OR2, ls: 1.5 }) + T(410, 204, `H${D.wx.hi}° L${D.wx.lo}° • ${D.wx.rain}% RAIN`, { size: 14, fill: WH2 });
  // briefing block
  s += T(150, 258, "BRIEFING", { size: 14, fill: OR, ls: 3 }) + L(240, 253, 560, 253, { sw: 1, op: 0.4 });
  wrap(D.brief, 21, 410, 3).forEach((l, i) => { s += T(150, 284 + i * 26, l, { size: 21 }); });
  // nodes on the rail
  const angs = [97, 105, 113, 121];
  D.notes.forEach((n, i) => { const [x, y] = polar(cx, cy, R, angs[i]); const sel = i === 0;
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${sel ? 7 : 5}" fill="${sel ? OR : "#000"}" stroke="${OR}" stroke-width="2"${sel ? ' filter="url(#g)"' : ""}/>`;
    s += L(x + 10, y, x + 30, y, { sw: 1.5, op: 0.7 }) + icon(n.k, x + 36, y - 10, sel ? WH : OR) + T(x + 66, y + 7, n.t, { size: sel ? 21 : 19, w: sel ? 500 : 400, fill: sel ? WH : WH2 }) ;
    s += T(560, y + 7, n.m, { size: 13, fill: OR2, anchor: "end", ls: 1.5 }); });
  return frame(s);
}
function C_health() {
  let s = tabs(1, 36, "dots"), h = D.health;
  // a big half gauge
  const cx = 300, cy = 330, r = 210;
  s += ticks(cx, cy, r + 10, r + 20, 61, { from: -90, span: 183, major: 10, majorExtra: -6, op: 0.45 });
  s += arc(cx, cy, r, -90, 90, { sw: 2, op: 0.3 }) + arc(cx, cy, r, -90, -90 + 180 * h.nextFrac, { sw: 8, glow: true, cap: "butt" });
  s += arc(cx, cy, r - 26, -80, 80, { sw: 1.5, op: 0.5, dash: "3 9" });
  s += T(cx, 210, "NEXT HEARTBEAT", { size: 15, fill: OR, anchor: "middle", ls: 3 }) + T(cx, 280, h.next, { size: 76, w: 300, anchor: "middle" });
  s += T(cx, 318, h.beat.toUpperCase(), { size: 14, fill: OR2, anchor: "middle", ls: 2 });
  s += L(40, 350, 560, 350, { sw: 1, op: 0.5 });
  // status + task below the gauge
  s += `<circle cx="52" cy="392" r="8" fill="${OR}" filter="url(#g)"/>` + T(72, 403, h.status, { size: 32, w: 600, ls: 3 }) + pulse(330, 392, 230, 26);
  s += T(40, 452, "CURRENT TASK  ·  " + h.step, { size: 14, fill: OR, ls: 3 }) + T(40, 486, h.task, { size: 26 });
  s += T(40, 536, "AUTONOMY " + h.auto + "/" + h.cap + " MIN", { size: 14, fill: OR, ls: 2 }) + `<rect x="250" y="525" width="310" height="10" fill="none" stroke="${OR}" stroke-width="1.5"/><rect x="250" y="525" width="${310 * h.auto / h.cap}" height="10" fill="${OR}"/>`;
  s += T(40, 566, h.model + "  ·  " + h.uptime + " UP", { size: 14, fill: WH2, ls: 1 });
  return frame(s);
}

/* ===== Concept D: GLANCE (as little as possible, low in the view) ===== */
function D_dash() {
  let s = tabs(0, 262, "dots") + arc(300, 660, 340, -38, 38, { sw: 1.5, op: 0.55 }) + ticks(300, 660, 352, 360, 25, { from: -36, span: 75, major: 6, majorExtra: -5, op: 0.4 });
  s += T(300, 400, D.time, { size: 72, w: 300, anchor: "middle" });
  s += T(300, 432, D.wx.temp + "°  " + D.wx.cond.toUpperCase() + "  ·  " + D.date, { size: 16, fill: OR, anchor: "middle", ls: 2 });
  wrap(D.brief, 20, 480, 2).forEach((l, i) => { s += T(300, 474 + i * 26, l, { size: 20, anchor: "middle", fill: WH2 }); });
  const chips = [["mail", "1"], ["cal", "2"], ["todo", "1"], ["atlas", "2"]];
  chips.forEach(([k, n], i) => { const x = 170 + i * 70; s += icon(k, x, 540) + T(x + 28, 557, n, { size: 18, w: 600 }); });
  return frame(s);
}
function D_health() {
  let s = tabs(1, 262, "dots") + arc(300, 660, 340, -38, 38, { sw: 1.5, op: 0.3 }) + arc(300, 660, 340, -38, -38 + 76 * D.health.nextFrac, { sw: 4, glow: true }), h = D.health;
  s += pulse(110, 380, 380, 40, { glow: true });
  s += T(300, 450, h.status, { size: 34, w: 600, anchor: "middle", ls: 6 });
  s += T(300, 486, h.task, { size: 21, anchor: "middle", fill: WH2 });
  s += T(300, 532, "NEXT BEAT " + h.next + "   ·   AUTONOMY " + h.auto + "/" + h.cap, { size: 15, fill: OR, anchor: "middle", ls: 2 });
  return frame(s);
}

const set = { "A-core": [A_dash, A_health], "B-frame": [B_dash, B_health], "C-arc": [C_dash, C_health], "D-glance": [D_dash, D_health] };
fs.mkdirSync(OUT, { recursive: true });
for (const [name, [d, h]] of Object.entries(set)) {
  fs.writeFileSync(path.join(OUT, `${VER}-${name}-dashboard.svg`), d());
  fs.writeFileSync(path.join(OUT, `${VER}-${name}-health.svg`), h());
}
console.log("ok");
