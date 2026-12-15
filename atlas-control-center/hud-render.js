"use strict";
/*
  Draws the glasses HUD (README 82) as a 600x600 SVG: exactly what the Meta Ray-Ban Display shows. The display adds
  light, so black is see-through: only the orange and white parts are visible. Four designs (settings hud.design):
  core, frame, arc, glance; each has a dashboard and a health tab. render(feed, { tab, sel, design }) -> SVG text.
  Atlas orange is the heartbeat core's rgb(255,120,30); white is for what you read (numbers, titles, replies).
*/
const OR = "#FF781E", OR2 = "#FFB45A", WH = "#FFFFFF", WH2 = "#D9DEE3";
const F = "Bahnschrift, 'Barlow Semi Condensed', 'Segoe UI', sans-serif";
const DESIGNS = ["core", "frame", "arc", "glance"], TABS = ["dashboard", "health"];

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Bahnschrift's average glyph is about half its size wide: enough to keep text inside its box.
const fit = (s, size, width) => { s = String(s == null ? "" : s); const n = Math.floor(width / (size * 0.5)); return s.length > n ? s.slice(0, Math.max(1, n - 1)).replace(/\s+$/, "") + "…" : s; };
function wrap(text, size, width, maxLines) {
  const per = Math.floor(width / (size * 0.5)), out = []; let cur = "";
  for (const w of String(text || "").split(/\s+/).filter(Boolean)) {
    if ((cur + " " + w).trim().length > per && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = fit(out[maxLines - 1] + " …", size, width).replace(/\s*\S*…?$/, "") + "…"; }
  return out.map((l) => fit(l, size, width));
}
const T = (x, y, s, o) => { o = o || {};
  return `<text x="${x}" y="${y}" font-family="${F}" font-size="${o.size || 22}" font-weight="${o.w || 400}" fill="${o.fill || WH}"` +
    (o.anchor ? ` text-anchor="${o.anchor}"` : "") + (o.ls ? ` letter-spacing="${o.ls}"` : "") + (o.op ? ` opacity="${o.op}"` : "") + `>${esc(s)}</text>`; };
const L = (x1, y1, x2, y2, o) => { o = o || {}; return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c || OR}" stroke-width="${o.sw || 2}"${o.op ? ` opacity="${o.op}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""} stroke-linecap="round"/>`; };
const polar = (cx, cy, r, deg) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
function arc(cx, cy, r, a0, a1, o) { o = o || {}; if (a1 - a0 <= 0.01) return "";
  const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, Math.min(a1, a0 + 359.9)), large = (a1 - a0) > 180 ? 1 : 0;
  return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="${o.c || OR}" stroke-width="${o.sw || 2}" stroke-linecap="${o.cap || "round"}"${o.op ? ` opacity="${o.op}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}${o.glow ? ` filter="url(#g)"` : ""}/>`; }
function ticks(cx, cy, r1, r2, n, o) { o = o || {}; let s = "";
  for (let i = 0; i < n; i++) { const a = (o.from || 0) + i * ((o.span || 360) / n); const [x1, y1] = polar(cx, cy, r1, a), [x2, y2] = polar(cx, cy, (i % (o.major || 1e9) === 0) ? r2 - (o.majorExtra || 0) : r2, a);
    s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${o.c || OR}" stroke-width="${o.sw || 1.5}" opacity="${o.op || 0.6}"/>`; }
  return s; }
// Line icons drawn as shapes (no icon font on the glasses), in 20 px boxes.
function icon(k, x, y, c) { c = c || OR; x = Math.round(x); y = Math.round(y); const s = `stroke="${c}" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="round"`;
  if (k === "mail") return `<g ${s}><rect x="${x}" y="${y + 3}" width="20" height="14" rx="1.5"/><path d="M${x} ${y + 4} L${x + 10} ${y + 11} L${x + 20} ${y + 4}"/></g>`;
  if (k === "cal") return `<g ${s}><rect x="${x}" y="${y + 2}" width="20" height="17" rx="1.5"/><path d="M${x} ${y + 7} H${x + 20} M${x + 5} ${y} V${y + 4} M${x + 15} ${y} V${y + 4}"/></g>`;
  if (k === "todo") return `<g ${s}><rect x="${x + 1}" y="${y + 1}" width="18" height="18" rx="2"/><path d="M${x + 5} ${y + 10} L${x + 9} ${y + 14} L${x + 15} ${y + 6}"/></g>`;
  if (k === "atlas") return `<g ${s}><path d="M${x + 10} ${y} L${x + 20} ${y + 10} L${x + 10} ${y + 20} L${x} ${y + 10} Z"/><circle cx="${x + 10}" cy="${y + 10}" r="3" fill="${c}"/></g>`;
  if (k === "sun") { let r = `<g ${s}><circle cx="${x + 10}" cy="${y + 10}" r="5"/>`; for (let i = 0; i < 8; i++) { const [a1, b1] = polar(x + 10, y + 10, 8, i * 45), [a2, b2] = polar(x + 10, y + 10, 11, i * 45); r += `<path d="M${a1.toFixed(1)} ${b1.toFixed(1)} L${a2.toFixed(1)} ${b2.toFixed(1)}"/>`; } return r + "</g>"; }
  if (k === "cloud") return `<path ${s} d="M${x + 4} ${y + 17} H${x + 17} A4.5 4.5 0 0 0 ${x + 16} ${y + 8} A6 6 0 0 0 ${x + 5} ${y + 9} A4 4 0 0 0 ${x + 4} ${y + 17} Z"/>`;
  if (k === "rain") return icon("cloud", x, y - 4, c) + `<path ${s} d="M${x + 7} ${y + 16} l-2 4 M${x + 12} ${y + 16} l-2 4 M${x + 17} ${y + 16} l-2 4"/>`;
  if (k === "snow") return icon("cloud", x, y - 4, c) + `<g fill="${c}"><circle cx="${x + 6}" cy="${y + 18}" r="1.6"/><circle cx="${x + 11}" cy="${y + 20}" r="1.6"/><circle cx="${x + 16}" cy="${y + 18}" r="1.6"/></g>`;
  if (k === "storm") return icon("cloud", x, y - 4, c) + `<path ${s} d="M${x + 11} ${y + 14} l-3 5 h4 l-3 5"/>`;
  return ""; }
// A weather glyph from the condition words.
function wxIcon(cond, x, y, k) {
  const c = String(cond || "").toLowerCase(); k = k || 1; let g;
  if (/thunder|storm/.test(c)) g = icon("storm", 0, 0, WH);
  else if (/snow|sleet|ice/.test(c)) g = icon("snow", 0, 0, WH);
  else if (/rain|drizzle|shower/.test(c)) g = icon("rain", 0, 0, WH);
  else if (/clear|sunny/.test(c)) g = icon("sun", 0, 0, OR2);
  else if (/partly|mostly clear|mainly clear/.test(c)) g = icon("sun", 0, -4, OR2) + icon("cloud", 6, 4, WH);
  else g = icon("cloud", 0, 0, WH);
  return `<g transform="translate(${x} ${y}) scale(${k})">${g}</g>`;
}
function pulse(x, y, w, h, o) { o = o || {};
  const pts = o.flat ? [[0, 0], [1, 0]] : [[0, 0], [0.30, 0], [0.34, -0.25], [0.38, 0.2], [0.42, -1], [0.46, 0.7], [0.50, 0], [0.62, 0], [0.66, -0.3], [0.70, 0], [1, 0]];
  return `<polyline points="${pts.map(([a, b]) => (x + a * w).toFixed(1) + "," + (y + b * h).toFixed(1)).join(" ")}" fill="none" stroke="${o.c || OR}" stroke-width="${o.sw || 2.5}" stroke-linejoin="round" stroke-linecap="round"${o.glow ? ' filter="url(#g)"' : ""}${o.op ? ` opacity="${o.op}"` : ""}/>`; }
function bracket(x, y, w, h, len, o) { o = o || {};
  return `<path d="M${x} ${y + len} V${y} H${x + len} M${x + w - len} ${y} H${x + w} V${y + len} M${x + w} ${y + h - len} V${y + h} H${x + w - len} M${x + len} ${y + h} H${x} V${y + h - len}" fill="none" stroke="${o.c || OR}" stroke-width="${o.sw || 2}"${o.op ? ` opacity="${o.op}"` : ""}/>`; }
function tabs(active, y, style) {
  const names = ["DASHBOARD", "HEALTH"];
  if (style === "dots") return names.map((n, i) => `<circle cx="${288 + i * 24}" cy="${y}" r="${i === active ? 5 : 3.5}" fill="${i === active ? OR : "none"}" stroke="${OR}" stroke-width="1.5"/>`).join("") + T(300, y + 26, names[active], { size: 15, fill: OR2, anchor: "middle", ls: 3 });
  if (style === "bar") { let s = ""; names.forEach((n, i) => { const x = 40 + i * 140; s += T(x, y, n, { size: 16, w: i === active ? 600 : 400, fill: i === active ? WH : OR, op: i === active ? 1 : 0.7, ls: 2.5 }); if (i === active) s += L(x, y + 9, x + n.length * 11, y + 9, { sw: 2.5 }); }); return s; }
  return names.map((n, i) => T(300 + (i === 0 ? -16 : 16), y, n, { size: 16, anchor: i === 0 ? "end" : "start", fill: i === active ? WH : OR, w: i === active ? 600 : 400, op: i === active ? 1 : 0.65, ls: 2.5 })).join("") + `<circle cx="300" cy="${y - 6}" r="2.5" fill="${OR}"/>`;
}
const frame = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">` +
  `<defs><filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>` +
  `<rect width="600" height="600" fill="#000"/>${body}</svg>`;

/* ----- the feed, in the words each design shows ----- */
function view(f) {
  const w = f.weather, h = f.health;
  return {
    time: f.clock.time, ampm: f.clock.ampm, date: f.clock.date,
    wx: w ? { temp: w.temp == null ? "--" : w.temp, cond: w.cond || "", hi: w.hi == null ? "--" : w.hi, lo: w.lo == null ? "--" : w.lo, rain: w.rain == null ? "--" : w.rain, hours: w.hours || [], alert: w.alert || "" } : null,
    brief: f.briefing.text || "", notes: f.notes || [], more: f.more || 0, total: (f.notes || []).length + (f.more || 0), counts: f.counts || {},
    h: { status: h.status, ok: h.status === "HEALTHY", task: h.task, step: h.step, next: h.beat.next, frac: h.beat.frac, beatOn: h.beat.on, every: (h.beat.every || "").toUpperCase(), waiting: h.beat.waiting,
      auto: h.autonomy.used, cap: h.autonomy.cap, model: h.model, uptime: h.uptime >= 60 ? Math.floor(h.uptime / 60) + "h " + (h.uptime % 60) + "m" : h.uptime + "m", last: h.last }
  };
}
const wxLine = (x) => x ? `H ${x.hi}°   L ${x.lo}°   RAIN ${x.rain}%` : "NO WEATHER RIGHT NOW";
const noNotes = (x, y, o) => T(x, y, "All clear. Nothing waiting.", Object.assign({ size: 20, fill: WH2 }, o || {}));
const autoText = (h) => h.cap == null ? h.auto + " MIN (NO CAP)" : h.auto + " / " + h.cap + " MIN";

/* ===== core: the Atlas core ring is the anchor ===== */
function coreDash(d, sel) {
  let s = tabs(0, 40);
  const cx = 126, cy = 168, r = 86;
  s += arc(cx, cy, r, 20, 340, { sw: 2.5, glow: true }) + arc(cx, cy, r + 10, 200, 300, { sw: 1.5, op: 0.6 }) + ticks(cx, cy, r - 6, r - 14, 60, { major: 5, op: 0.45 });
  // Inside the ring: only the sky glyph and the temperature, with room between them and the tick marks.
  // The condition words and H/L/rain sit in the right column, where there is space.
  if (d.wx) s += wxIcon(d.wx.cond, cx - 12, cy - 54, 1.2) + T(cx + 5, cy + 30, d.wx.temp + "°", { size: 50, w: 300, anchor: "middle" });
  else s += T(cx + 5, cy + 18, "--°", { size: 50, w: 300, anchor: "middle", op: 0.6 });
  s += T(250, 140, d.time, { size: 64, w: 300 }) + T(250 + d.time.length * 30, 140, d.ampm, { size: 22, fill: OR2 });
  s += T(252, 172, d.date, { size: 18, fill: OR, ls: 3 }) + L(252, 190, 560, 190, { sw: 1, op: 0.5 });
  if (d.wx) s += T(252, 216, fit(d.wx.alert ? "ALERT: " + d.wx.alert.toUpperCase() : d.wx.cond.toUpperCase(), 17, 270), { size: 17, fill: OR2, ls: 1 }) +
    T(252, 242, wxLine(d.wx), { size: 17, fill: WH2, ls: 1 });
  else s += T(252, 216, wxLine(d.wx), { size: 17, fill: WH2, ls: 1 });
  s += T(40, 300, "BRIEFING", { size: 15, fill: OR, ls: 3 }) + L(126, 295, 560, 295, { sw: 1, op: 0.4 });
  wrap(d.brief, 22, 520, 3).forEach((l, i) => { s += T(40, 332 + i * 29, l, { size: 22 }); });
  s += T(40, 446, "NOTIFICATIONS", { size: 15, fill: OR, ls: 3 }) + (d.total > 3 ? T(560, 446, "+" + (d.total - 3), { size: 15, fill: OR, anchor: "end" }) : "");
  if (!d.notes.length) s += noNotes(40, 484);
  rows(d.notes, sel, 3).forEach(({ n, i, hi }) => { const y = 462 + i * 38; if (hi) s += bracket(32, y - 6, 536, 36, 8, { sw: 1.5 });
    s += icon(n.k, 44, y + 2) + T(78, y + 20, fit(n.t, 20, 380), { size: 20 }) + T(556, y + 20, n.m, { size: 15, fill: OR2, anchor: "end", ls: 1 }); });
  return frame(s);
}
function coreHealth(d) {
  let s = tabs(1, 40); const cx = 300, cy = 250, r = 140, h = d.h;
  s += ticks(cx, cy, r + 14, r + 22, 120, { major: 10, majorExtra: -6, op: 0.4 }) + arc(cx, cy, r, 0, 359.9, { sw: 1.5, op: 0.3 });
  s += arc(cx, cy, r, 0, 360 * h.frac, { sw: 6, glow: true, cap: "butt" });
  s += arc(cx, cy, r - 18, 210, 330, { sw: 1.5, op: 0.6 }) + arc(cx, cy, r - 18, 30, 150, { sw: 1.5, op: 0.6 });
  s += pulse(cx - 90, cy - 50, 180, 34, { glow: h.ok, flat: !h.ok, op: h.ok ? 1 : 0.5 });
  s += T(cx, cy + 6, h.status, { size: h.status.length > 8 ? 34 : 40, w: 600, anchor: "middle", ls: 4 });
  s += T(cx, cy + 46, "NEXT BEAT", { size: 14, fill: OR, anchor: "middle", ls: 3 }) + T(cx, cy + 82, h.next, { size: 34, w: 300, anchor: "middle" });
  s += T(40, 452, "CURRENT TASK", { size: 15, fill: OR, ls: 3 }) + T(560, 452, h.step, { size: 15, fill: OR2, anchor: "end", ls: 2 });
  s += T(40, 484, fit(h.task, 26, 520), { size: 26 });
  s += T(40, 534, "AUTONOMY", { size: 14, fill: OR, ls: 3 }) + T(560, 534, autoText(h), { size: 15, fill: WH2, anchor: "end" });
  const on = h.cap ? Math.min(30, Math.round(30 * h.auto / h.cap)) : 0;
  for (let i = 0; i < 30; i++) s += `<rect x="${(40 + i * 17.4).toFixed(1)}" y="548" width="12" height="8" fill="${i < on ? OR : "none"}" stroke="${OR}" stroke-width="1" opacity="${i < on ? 1 : 0.4}"/>`;
  return frame(s);
}

/* ===== frame: corner brackets, left-aligned readouts ===== */
function frameDash(d, sel) {
  let s = bracket(14, 14, 572, 572, 34, { sw: 2.5 }) + tabs(0, 52, "bar") + T(560, 54, d.time + " " + d.ampm, { size: 22, anchor: "end" }) + L(40, 74, 560, 74, { sw: 1, op: 0.45 });
  if (d.wx) {
    s += wxIcon(d.wx.cond, 40, 100, 1.6) + T(88, 136, d.wx.temp + "°", { size: 52, w: 300 }) + T(176, 112, fit(d.wx.alert ? "ALERT: " + d.wx.alert.toUpperCase() : d.wx.cond.toUpperCase(), 15, 230), { size: 15, fill: OR2, ls: 2 }) + T(176, 136, wxLine(d.wx).replace(/ {3}/g, "  "), { size: 16, fill: WH2 });
    d.wx.hours.slice(0, 4).forEach((hh, i) => { const x = 420 + i * 38; s += T(x, 112, hh.h, { size: 13, fill: OR, anchor: "middle" }) + T(x, 136, hh.temp + "°", { size: 17, anchor: "middle" }); });
  } else s += T(40, 130, "NO WEATHER RIGHT NOW", { size: 16, fill: WH2, ls: 2 });
  s += L(40, 162, 560, 162, { sw: 1, op: 0.45, dash: "2 6" });
  s += L(40, 190, 40, 290, { sw: 3 }) + T(56, 198, "BRIEFING", { size: 14, fill: OR, ls: 3 });
  wrap(d.brief, 22, 500, 3).forEach((l, i) => { s += T(56, 230 + i * 29, l, { size: 22 }); });
  s += T(40, 336, "NOTIFICATIONS", { size: 14, fill: OR, ls: 3 }) + (d.total ? T(560, 336, d.total + " NEW", { size: 14, fill: OR2, anchor: "end", ls: 2 }) : "");
  if (!d.notes.length) s += noNotes(40, 380);
  rows(d.notes, sel, 4).forEach(({ n, i, hi }) => { const y = 352 + i * 50;
    if (hi) s += `<rect x="40" y="${y}" width="520" height="42" fill="none" stroke="${OR}" stroke-width="2"/><rect x="40" y="${y}" width="5" height="42" fill="${OR}"/>`;
    else s += L(40, y + 46, 560, y + 46, { sw: 1, op: 0.25 });
    s += icon(n.k, 58, y + 11) + T(92, y + 28, fit(n.t, 20, 360), { size: 20 }) + T(548, y + 28, n.m, { size: 14, fill: OR2, anchor: "end", ls: 1 }); });
  return frame(s);
}
function frameHealth(d) {
  const h = d.h; let s = bracket(14, 14, 572, 572, 34, { sw: 2.5 }) + tabs(1, 52, "bar") + T(560, 54, d.time + " " + d.ampm, { size: 22, anchor: "end" }) + L(40, 74, 560, 74, { sw: 1, op: 0.45 });
  s += T(40, 112, "STATUS", { size: 14, fill: OR, ls: 3 });
  s += `<circle cx="54" cy="146" r="10" fill="${h.ok ? OR : "none"}" stroke="${OR}" stroke-width="2"${h.ok ? ' filter="url(#g)"' : ""}/>` + T(78, 158, h.status, { size: 40, w: 600, ls: 3 });
  s += T(560, 158, h.uptime + " UP", { size: 16, fill: WH2, anchor: "end" }) + pulse(40, 200, 520, 30, { glow: h.ok, flat: !h.ok, op: h.ok ? 1 : 0.5 });
  s += L(40, 238, 560, 238, { sw: 1, op: 0.45, dash: "2 6" });
  s += T(40, 270, "CURRENT TASK", { size: 14, fill: OR, ls: 3 }) + (h.step ? T(560, 270, "STEP: " + h.step, { size: 14, fill: OR2, anchor: "end", ls: 2 }) : "");
  s += T(40, 306, fit(h.task, 28, 520), { size: 28 });
  const steps = ["OBSERVE", "THINK", "DECIDE", "ACT", "REFLECT"], at = steps.indexOf(h.step);
  steps.forEach((st, i) => { const x = 40 + i * 106; s += `<rect x="${x}" y="322" width="96" height="6" fill="${i === at ? OR : "none"}" stroke="${OR}" stroke-width="1" opacity="${i === at ? 1 : 0.45}"/>` + T(x, 348, st, { size: 12, fill: i === at ? WH : OR, op: i === at ? 1 : 0.6, ls: 1.5 }); });
  s += L(40, 372, 560, 372, { sw: 1, op: 0.45, dash: "2 6" });
  s += T(40, 404, "NEXT HEARTBEAT", { size: 14, fill: OR, ls: 3 }) + T(560, 404, h.every, { size: 14, fill: OR2, anchor: "end", ls: 1.5 });
  s += T(40, 462, h.next, { size: h.next.length > 5 ? 44 : 60, w: 300 });
  s += `<rect x="210" y="430" width="350" height="12" fill="none" stroke="${OR}" stroke-width="1.5"/><rect x="210" y="430" width="${(350 * h.frac).toFixed(1)}" height="12" fill="${OR}"/>`;
  s += T(210, 466, fit(h.beatOn ? (h.last ? "LAST: " + h.last : "") : h.waiting, 15, 350), { size: 15, fill: WH2 });
  s += L(40, 494, 560, 494, { sw: 1, op: 0.45, dash: "2 6" });
  s += T(40, 530, "AUTONOMY", { size: 14, fill: OR, ls: 3 }) + T(40, 558, autoText(h).toLowerCase() + " today", { size: 20 });
  s += T(330, 530, "MODEL", { size: 14, fill: OR, ls: 3 }) + T(330, 558, fit(h.model, 20, 230), { size: 20 });
  return frame(s);
}

/* ===== arc: notifications ride a curved rail on the left ===== */
function arcDash(d, sel) {
  let s = tabs(0, 36, "dots"); const cx = -330, cy = 330, R = 420;
  s += arc(cx, cy, R, 38, 142, { sw: 2.5, glow: true }) + arc(cx, cy, R + 14, 48, 132, { sw: 1, op: 0.45, dash: "2 7" });
  s += T(560, 118, d.time, { size: 62, w: 300, anchor: "end" }) + T(560, 146, d.ampm + "  ·  " + d.date, { size: 16, fill: OR, anchor: "end", ls: 2 });
  if (d.wx) s += wxIcon(d.wx.cond, 310, 176, 1.3) + T(350, 200, d.wx.temp + "°", { size: 34, w: 300 }) + T(410, 186, fit((d.wx.alert ? "ALERT: " + d.wx.alert : d.wx.cond).toUpperCase(), 13, 150), { size: 13, fill: OR2, ls: 1.5 }) + T(410, 204, `H${d.wx.hi}° L${d.wx.lo}° • ${d.wx.rain}% RAIN`, { size: 14, fill: WH2 });
  else s += T(560, 200, "NO WEATHER RIGHT NOW", { size: 14, fill: WH2, anchor: "end", ls: 2 });
  s += T(150, 258, "BRIEFING", { size: 14, fill: OR, ls: 3 }) + L(240, 253, 560, 253, { sw: 1, op: 0.4 });
  wrap(d.brief, 21, 410, 3).forEach((l, i) => { s += T(150, 284 + i * 26, l, { size: 21 }); });
  const angs = [97, 105, 113, 121];
  if (!d.notes.length) s += noNotes(150, 420);
  rows(d.notes, sel, 4).forEach(({ n, i, hi }) => { const [x, y] = polar(cx, cy, R, angs[i]);
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${hi ? 7 : 5}" fill="${hi ? OR : "#000"}" stroke="${OR}" stroke-width="2"${hi ? ' filter="url(#g)"' : ""}/>`;
    s += L(x + 10, y, x + 30, y, { sw: 1.5, op: 0.7 }) + icon(n.k, x + 36, y - 10, hi ? WH : OR) + T(x + 66, y + 7, fit(n.t, hi ? 21 : 19, 470 - (x + 66) + 30), { size: hi ? 21 : 19, w: hi ? 500 : 400, fill: hi ? WH : WH2 });
    s += T(560, y + 7, n.m, { size: 13, fill: OR2, anchor: "end", ls: 1.5 }); });
  return frame(s);
}
function arcHealth(d) {
  const h = d.h; let s = tabs(1, 36, "dots"); const cx = 300, cy = 330, r = 210;
  s += ticks(cx, cy, r + 10, r + 20, 61, { from: -90, span: 183, major: 10, majorExtra: -6, op: 0.45 });
  s += arc(cx, cy, r, -90, 90, { sw: 2, op: 0.3 }) + arc(cx, cy, r, -90, -90 + 180 * h.frac, { sw: 8, glow: true, cap: "butt" }) + arc(cx, cy, r - 26, -80, 80, { sw: 1.5, op: 0.5, dash: "3 9" });
  s += T(cx, 210, "NEXT HEARTBEAT", { size: 15, fill: OR, anchor: "middle", ls: 3 }) + T(cx, 280, h.next, { size: h.next.length > 5 ? 56 : 76, w: 300, anchor: "middle" });
  s += T(cx, 318, h.beatOn ? h.every : fit(h.waiting.toUpperCase(), 14, 380), { size: 14, fill: OR2, anchor: "middle", ls: 2 }) + L(40, 350, 560, 350, { sw: 1, op: 0.5 });
  s += `<circle cx="52" cy="392" r="8" fill="${h.ok ? OR : "none"}" stroke="${OR}" stroke-width="2"${h.ok ? ' filter="url(#g)"' : ""}/>` + T(72, 403, h.status, { size: 32, w: 600, ls: 3 }) + pulse(330, 392, 230, 26, { flat: !h.ok, op: h.ok ? 1 : 0.5 });
  s += T(40, 452, "CURRENT TASK" + (h.step ? "  ·  " + h.step : ""), { size: 14, fill: OR, ls: 3 }) + T(40, 486, fit(h.task, 26, 520), { size: 26 });
  s += T(40, 536, "AUTONOMY " + autoText(h), { size: 14, fill: OR, ls: 2 }) + `<rect x="250" y="525" width="310" height="10" fill="none" stroke="${OR}" stroke-width="1.5"/><rect x="250" y="525" width="${h.cap ? (310 * Math.min(1, h.auto / h.cap)).toFixed(1) : 0}" height="10" fill="${OR}"/>`;
  s += T(40, 566, fit(h.model + "  ·  " + h.uptime + " UP", 14, 520), { size: 14, fill: WH2, ls: 1 });
  return frame(s);
}

/* ===== glance: as little as possible, low in the view ===== */
function glanceDash(d) {
  let s = tabs(0, 262, "dots") + arc(300, 660, 340, -38, 38, { sw: 1.5, op: 0.55 }) + ticks(300, 660, 352, 360, 25, { from: -36, span: 75, major: 6, majorExtra: -5, op: 0.4 });
  s += T(300, 400, d.time, { size: 72, w: 300, anchor: "middle" });
  s += T(300, 432, fit((d.wx ? d.wx.temp + "°  " + d.wx.cond.toUpperCase() + "  ·  " : "") + d.date, 16, 520), { size: 16, fill: OR, anchor: "middle", ls: 2 });
  wrap(d.brief, 20, 480, 2).forEach((l, i) => { s += T(300, 474 + i * 26, l, { size: 20, anchor: "middle", fill: WH2 }); });
  const chips = [["mail", d.counts.mail], ["cal", d.counts.cal], ["todo", d.counts.todo], ["atlas", d.counts.atlas]].filter((c) => c[1]);
  const x0 = 300 - chips.length * 35;
  chips.forEach(([k, n], i) => { const x = x0 + i * 70 + 8; s += icon(k, x, 540) + T(x + 28, 557, n, { size: 18, w: 600 }); });
  if (!chips.length) s += T(300, 557, "ALL CLEAR", { size: 15, fill: OR, anchor: "middle", ls: 3 });
  return frame(s);
}
function glanceHealth(d) {
  const h = d.h; let s = tabs(1, 262, "dots") + arc(300, 660, 340, -38, 38, { sw: 1.5, op: 0.3 }) + arc(300, 660, 340, -38, -38 + 76 * h.frac, { sw: 4, glow: true });
  s += pulse(110, 380, 380, 40, { glow: h.ok, flat: !h.ok, op: h.ok ? 1 : 0.5 });
  s += T(300, 450, h.status, { size: 34, w: 600, anchor: "middle", ls: 6 }) + T(300, 486, fit(h.task, 21, 500), { size: 21, anchor: "middle", fill: WH2 });
  s += T(300, 532, "NEXT BEAT " + h.next + "   ·   AUTONOMY " + h.auto + (h.cap ? "/" + h.cap : ""), { size: 15, fill: OR, anchor: "middle", ls: 2 });
  return frame(s);
}

// The rows on screen: a window of `n` that keeps the selected one visible (sel = index into all notes; -1 = none).
function rows(notes, sel, n) {
  const start = sel > n - 1 ? sel - n + 1 : 0;
  return notes.slice(start, start + n).map((x, i) => ({ n: x, i, hi: start + i === sel }));
}

const DRAW = { core: [coreDash, coreHealth], frame: [frameDash, frameHealth], arc: [arcDash, arcHealth], glance: [glanceDash, glanceHealth] };
function render(feed, o) {
  o = o || {};
  const design = DESIGNS.indexOf(o.design) >= 0 ? o.design : DESIGNS.indexOf(feed.design) >= 0 ? feed.design : "core";
  const tab = TABS.indexOf(o.tab) >= 0 ? o.tab : "dashboard", sel = Number.isInteger(o.sel) ? o.sel : 0;
  const d = view(feed);
  return DRAW[design][tab === "health" ? 1 : 0](d, Math.max(-1, Math.min(sel, d.notes.length - 1)));
}
module.exports = { render, DESIGNS, TABS, wrap, fit };
