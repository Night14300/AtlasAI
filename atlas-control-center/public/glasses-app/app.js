"use strict";
// The glasses web app's page (README 92-93, design in ../../../GLASSES_PLAN.md section 10).
// Swipe left/right: move inside a page, and from its outermost item change page. Up/down: move. Tap: open or act.
// Tap on the Core: ask Atlas (README 95). The text field opens Meta's own dictation; the answer shows and is read out
// in Atlas's own voice (README 96), or the glasses' voice if that can't play.
// In an open item, left/right goes back. Everything shown comes from /glasses-app/api/feed with the paired key;
// the page itself holds no personal data. ?boot=0 skips the boot, ?fps=1 shows frames per second.
(function () {
const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const q = new URLSearchParams(location.search);
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const OR = "#FF781E", OR2 = "#FFB45A";
const ICON = {
  mail: '<rect x="1" y="4" width="20" height="14" rx="1.5"/><path d="M1 5 L11 12 L21 5"/>',
  cal: '<rect x="1" y="3" width="20" height="17" rx="1.5"/><path d="M1 8 H21 M6 1 V5 M16 1 V5"/>',
  todo: '<rect x="2" y="2" width="18" height="18" rx="2"/><path d="M6 11 L10 15 L16 7"/>',
  atlas: '<path d="M11 1 L21 11 L11 21 L1 11 Z"/><circle cx="11" cy="11" r="3" fill="currentColor"/>',
  car: '<path d="M3 14 L5 8 H17 L19 14 Z M2 14 H20 V18 H2 Z"/><circle cx="6" cy="18" r="1.5"/><circle cx="16" cy="18" r="1.5"/>',
  bulb: '<path d="M11 2 A6 6 0 0 1 15 12.5 V15 H7 V12.5 A6 6 0 0 1 11 2 Z M8 18 H14 M9 21 H13"/>',
  lock: '<rect x="4" y="10" width="14" height="10" rx="1.5"/><path d="M7 10 V7 A4 4 0 0 1 15 7 V10"/>',
  therm: '<path d="M9 3 A2 2 0 0 1 13 3 V13 A4 4 0 1 1 9 13 Z"/><path d="M11 9 V16"/>',
  spk: '<rect x="4" y="1" width="14" height="20" rx="2"/><circle cx="11" cy="13" r="4"/><circle cx="11" cy="5" r="1" fill="currentColor"/>',
  garage: '<path d="M2 9 L11 3 L20 9 V20 H2 Z M6 20 V12 H16 V20 M6 15 H16"/>',
  plug: '<path d="M7 2 V7 M15 2 V7 M4 7 H18 V11 A7 7 0 0 1 4 11 Z M11 18 V21"/>',
  fan: '<circle cx="11" cy="11" r="2"/><path d="M11 9 C9 3 15 2 15 6 C15 8 13 9 11 9 Z M13 11 C19 9 20 15 16 15 C14 15 13 13 13 11 Z M11 13 C13 19 7 20 7 16 C7 14 9 13 11 13 Z M9 11 C3 13 2 7 6 7 C8 7 9 9 9 11 Z"/>',
  prev: '<path d="M18 4 L8 11 L18 18 Z M5 4 V18"/>', next: '<path d="M4 4 L14 11 L4 18 Z M17 4 V18"/>',
  play: '<path d="M6 3 L19 11 L6 19 Z"/>', pause: '<path d="M6 3 V19 M16 3 V19" stroke-width="4"/>',
  vup: '<path d="M2 8 H6 L11 4 V18 L6 14 H2 Z M15 7 A6 6 0 0 1 15 15 M18 4 A10 10 0 0 1 18 18"/>', vdn: '<path d="M2 8 H6 L11 4 V18 L6 14 H2 Z M15 7 A6 6 0 0 1 15 15"/>',
};
const ic = (k, c, s) => `<svg class="ic" viewBox="0 0 22 22" style="${s ? `width:${s}px;height:${s}px;` : ""}color:${c || OR}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${ICON[k] || ICON.atlas}</svg>`;

/* ---------------- talking to Atlas ---------------- */
const KEY = "atlasGlassesKey";
let key = ""; try { key = localStorage.getItem(KEY) || ""; } catch (e) { /* no storage: pair every time */ }
let F = null, offline = false, pairing = false;
function api(path, body) {
  return fetch("api/" + path, { method: body ? "POST" : "GET", headers: Object.assign({ Authorization: "Bearer " + key }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined, cache: "no-store" })
    .then((r) => r.json().catch(() => ({})).then((j) => { if (r.status === 401 && j.pair) { forget(); throw new Error("unpaired"); } setOffline(false); j._status = r.status; return j; }),
      (e) => { setOffline(true); throw e; });
}
function forget() { key = ""; try { localStorage.removeItem(KEY); } catch (e) { /* */ } startPairing(); }
function setOffline(v) { if (offline === v) return; offline = v; $("#offline").style.display = v ? "block" : "none"; $("#sbadge").style.opacity = v ? 0 : 1; }
let loading = false, again = false;
function load() {
  if (!key) return;
  if (loading) { again = true; return; }
  loading = true;
  api("feed" + (P[cur].name === "NOW PLAYING" ? "?music=1" : "")).then((f) => { if (f && f.notes) show(f); }).catch(() => { /* offline mark is shown */ })
    .then(() => { loading = false; if (again) { again = false; load(); } });
}
// The live stream: a line "event: hud" means the HUD changed. fetch() (not EventSource) so the key goes in a header.
let streamOn = false;
function stream() {
  if (!key || streamOn) return; streamOn = true;
  const ctl = new AbortController(); let dead = setTimeout(() => ctl.abort(), 60000); // heartbeats arrive every 25 s
  fetch("api/events", { headers: { Authorization: "Bearer " + key }, cache: "no-store", signal: ctl.signal }).then((r) => {
    if (r.status === 401) { forget(); throw new Error("unpaired"); }
    if (!r.ok || !r.body) throw new Error("stream " + r.status);
    setOffline(false); load();
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    const pump = () => rd.read().then(({ done, value }) => {
      if (done) throw new Error("closed");
      clearTimeout(dead); dead = setTimeout(() => ctl.abort(), 60000);
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf("\n\n")) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); if (/^event: hud/m.test(blk)) load(); }
      return pump();
    });
    return pump();
  }).catch(() => { if (key) setOffline(true); }).then(() => { clearTimeout(dead); streamOn = false; if (key) setTimeout(stream, 3000); });
}

/* ---------------- pairing ---------------- */
function startPairing() {
  if (pairing) return; pairing = true;
  const pr = $("#pair"); pr.style.display = "block";
  let pair = "", until = 0, tm = 0;
  const draw = (code) => { pr.innerHTML = `<div style="position:absolute;left:150px;top:70px;width:300px;height:300px" id="pring">${ringSvg(300, 1)}<div style="position:absolute;inset:0;display:grid;place-items:center"><div><div class="lbl">Pair with your phone</div><div class="code mono">${esc(code)}</div><div class="lbl mono" id="pleft" style="color:var(--gr)"></div></div></div></div>
    <div style="position:absolute;left:50px;right:50px;top:410px;font-size:24px;line-height:1.35;color:var(--gr)">On your phone: Atlas &gt; Settings &gt; <b style="color:#fff">Glasses web app</b>. Type this code and tap Pair.</div>`; };
  const fresh = () => fetch("api/pair/start", { method: "POST", cache: "no-store" }).then((r) => r.json().then((j) => ({ r, j }))).then(({ r, j }) => {
    if (!r.ok) { pr.innerHTML = `<div class="empty"><b>CAN'T PAIR YET</b>${esc(j.error || "Try again in a few minutes.")}</div>`; setTimeout(fresh, 30000); return; }
    setOffline(false); pair = j.pair; until = Date.now() + (j.expiresIn || 300000); draw(j.code); poll();
  }, () => { setOffline(true); pr.innerHTML = '<div class="empty"><b>CAN\'T REACH ATLAS</b>Trying again…</div>'; setTimeout(fresh, 5000); });
  const poll = () => { clearTimeout(tm); tm = setTimeout(() => fetch("api/pair/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pair }), cache: "no-store" })
    .then((r) => r.json().then((j) => ({ r, j }))).then(({ r, j }) => {
      if (j.key) { key = j.key; try { localStorage.setItem(KEY, key); } catch (e) { /* */ } pairing = false; pr.style.display = "none"; pr.innerHTML = ""; stream(); load(); return; }
      if (r.status === 404 || Date.now() > until) return fresh();
      const left = Math.max(0, until - Date.now()), el = $("#pleft"); if (el) el.textContent = Math.floor(left / 60000) + ":" + String(Math.floor(left / 1000) % 60).padStart(2, "0") + " LEFT";
      const rg = $("#pring svg circle:last-child"); if (rg) { const c = 2 * Math.PI * 144; rg.setAttribute("stroke-dasharray", (c * left / 300000) + " " + c); }
      poll();
    }, poll), 2000); };
  fresh();
}

/* ---------------- pages ---------------- */
const P = [];
const page = (name, def) => { P.push(Object.assign({ name, items: () => [], enter() {}, render() {} }, def)); };
const qs = () => (F ? F.notes.filter((n) => n.ping && n.ask) : []);
const t12 = (ms) => { const d = new Date(ms); return (d.getHours() % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0"); };
const ampm = (ms) => (new Date(ms).getHours() < 12 ? "AM" : "PM");

page("CORE", {
  build(el) { el.innerHTML = '<div id="stage"><canvas id="core"></canvas></div><div id="cstate"></div><div id="cdoing"></div><div id="chint">TAP TO ASK</div>'; },
  enter() { if (F.glasses && F.glasses.ask) askAtlas(); },
  render() {
    const c = (F.glasses && F.glasses.core) || { state: "calm", doing: "" };
    const col = COLORS[c.state] || OR2;
    if (window.AtlasHolo && coreId !== c.state) { try { AtlasHolo.setState(c.state); coreId = c.state; } catch (e) { /* unknown state */ } }
    $("#cstate").textContent = c.state.toUpperCase(); $("#cstate").style.color = col; $("#cstate").style.textShadow = "0 0 14px " + col; $("#cdoing").textContent = c.doing || "";
    $("#chint").style.display = F.glasses && F.glasses.ask ? "block" : "none";
  },
});
const COLORS = { calm: "#FFA52D", neutral: "#FFB45A", happy: "#FFD646", excited: "#FF8C3C", curious: "#28E6D2", sad: "#6E8CFF", angry: "#FF5A3C", anxious: "#C878FF", thinking: "#4682FF", searching: "#28E6D2", speaking: "#D7EBFF", listening: "#5AC8FF", rest: "#8A7CFF", offline: "#8C8C8C" };
let coreId = "";
page("DASHBOARD", {
  build(el) {
    let tk = ""; for (let i = 0; i < 72; i++) { const a = i * 5 * Math.PI / 180, r1 = 92, r2 = i % 6 ? 86 : 82; tk += `<line x1="${105 + r1 * Math.sin(a)}" y1="${105 - r1 * Math.cos(a)}" x2="${105 + r2 * Math.sin(a)}" y2="${105 - r2 * Math.cos(a)}"/>`; }
    el.innerHTML = `<div class="ringwrap"><svg viewBox="0 0 210 210" width="210" height="210">
      <defs><filter id="gl"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="${OR}" stop-opacity="0"/><stop offset="1" stop-color="${OR}" stop-opacity=".9"/></linearGradient></defs>
      <g class="spin" stroke="${OR}" stroke-width="1.5" opacity=".55">${tk}</g>
      <circle cx="105" cy="105" r="100" fill="none" stroke="${OR}" stroke-width="3" stroke-dasharray="120 18 60 18 90 18 40 264" filter="url(#gl)" class="spinr"/>
      <circle cx="105" cy="105" r="72" fill="none" stroke="${OR}" stroke-width="1" opacity=".5"/>
      <g class="sweep"><path d="M105 5 A100 100 0 0 1 192 55" fill="none" stroke="url(#sw)" stroke-width="5" stroke-linecap="round" filter="url(#gl)"/></g>
      </svg><div id="dwx"></div></div>
      <div id="dtemp"></div>
      <div id="dclock" class="mono"><span id="dtime"></span><small id="dampm"></small></div>
      <div id="ddate"></div>
      <div id="dcond"><div class="c" id="dc1"></div><div class="h" id="dc2"></div></div>
      <div id="dbrief"><div class="lbl">Briefing <span style="display:inline-block;width:330px;height:1px;background:var(--or3);vertical-align:middle;margin-left:8px"></span></div><div class="tx" id="dbtx"></div></div>
      <div id="dnotes"><div class="head"><span class="lbl">Notifications</span><span class="lbl mono" id="dcount"></span></div><div id="dlist"><div class="inner"></div></div></div>`;
  },
  render() {
    const w = F.weather;
    $("#dwx").innerHTML = w ? wxGlyph(w.cond) : "";
    $("#dtemp").textContent = w ? Math.round(w.temp) + "°" : "";
    $("#dc1").textContent = w ? String(w.cond || "").toUpperCase() : "NO WEATHER YET";
    $("#dc2").textContent = w ? "H " + Math.round(w.hi) + "° · L " + Math.round(w.lo) + "°" + (w.rain != null ? " · RAIN " + w.rain + "%" : "") : "";
    $("#dbtx").textContent = (F.briefing && F.briefing.text) || "";
    const inner = $("#dlist .inner"); inner.innerHTML = "";
    if (!F.notes.length) inner.innerHTML = '<div class="row"><span class="t" style="color:var(--gr)">Nothing new.</span></div>';
    F.notes.forEach((n) => { const r = h("div", "row note", ic(n.k) + `<span class="t">${esc(n.t)}</span><span class="m">${esc(n.m)}</span>`); inner.appendChild(r); });
  },
  items: () => $$("#dlist .row.note"),
  scroll(i) { const n = F.notes.length, off = Math.max(0, Math.min(i - 1, n - 3)); $("#dlist .inner").style.transform = `translateY(${-off * 44}px)`; $("#dcount").textContent = n ? (i + 1) + " / " + n + (F.more ? " +" + F.more : "") : ""; },
  enter(i) {
    const n = F.notes[i]; if (!n) return;
    if (n.ping && n.ask) { const qi = qs().indexOf(n); go(PI("QUESTIONS"), qi); return; }
    if (n.k === "cal") { const ti = /^Leave for (.+)$/.exec(n.t), name = ti ? ti[1] : n.t, evs = todayEvents(), j = evs.findIndex((e) => e.t === name); if (j >= 0) { go(PI("TODAY"), j); return; } }
    openSheet(`<div class="lbl">${{ mail: "Email", todo: "Task", atlas: "From Atlas", cal: "Calendar" }[n.k] || ""} · ${esc(n.m)}</div><h2>${esc(n.t)}</h2><p>Ask Atlas about it for more.</p>`);
  },
});
const todayEvents = () => ((F && F.glasses && F.glasses.today) || []);
page("TODAY", {
  build(el) { el.innerHTML = `<div class="ph"><span class="big" id="tdname"></span><span class="lbl" id="tdsub"></span></div><div id="tday"><div class="inner"></div></div>`; },
  render() {
    const evs = todayEvents(), now = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0); const tomorrow = d0.getTime() + 864e5;
    $("#tdname").textContent = new Date().toLocaleDateString("en-US", { weekday: "long" });
    const left = evs.filter((e) => e.at < tomorrow && !e.allDay && e.at > now).length;
    $("#tdsub").textContent = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " · " + (left ? left + " event" + (left > 1 ? "s" : "") + " left" : "nothing left today");
    const inner = $("#tday .inner"); inner.innerHTML = "";
    if (!evs.length) { inner.innerHTML = '<div class="empty" style="position:static;padding-top:120px"><b>NOTHING ON THE CALENDAR</b>Today and tomorrow are clear.</div>'; return; }
    let nowDone = false, dayDone = false;
    evs.forEach((e, j) => {
      if (!dayDone && e.at >= tomorrow) { if (!nowDone) { inner.appendChild(nowRow()); nowDone = true; } dayDone = true; inner.appendChild(h("div", "day lbl", "TOMORROW · " + esc(new Date(tomorrow).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).toUpperCase()))); }
      const past = !e.allDay && e.at < now - 30 * 60000 && e.at < tomorrow;
      if (!nowDone && !past && !e.allDay && e.at > now && e.at < tomorrow) { inner.appendChild(nowRow()); nowDone = true; }
      const mins = Math.round((e.at - now) / 60000);
      const chip = e.leave ? `<span class="chip">${esc(e.leave.replace(/^BY /, "LEAVE BY "))}</span>` : (!e.allDay && mins > 0 && mins <= 60 ? `<span class="chip">STARTS IN ${mins} MIN</span>` : (!e.allDay && mins <= 0 && mins > -60 && e.at < tomorrow ? '<span class="chip soft">NOW</span>' : ""));
      const d = h("div", "ev" + (past ? " past" : ""), `<div class="tm mono">${e.allDay ? "ALL DAY" : t12(e.at)}</div><div class="ax"></div><div class="bd"><div class="ti">${esc(e.t)}</div>${e.place ? `<div class="pl">${esc(e.place)}</div>` : ""}${chip}</div>`);
      d.dataset.ev = j; inner.appendChild(d);
    });
    if (!nowDone) inner.appendChild(nowRow());
  },
  items: () => $$("#tday .ev:not(.past)"),
  scroll(i, items) { const top = items[i].offsetTop; $("#tday .inner").style.transform = `translateY(${-Math.max(0, top - 60)}px)`; },
  enter(i, items) {
    const e = todayEvents()[+items[i].dataset.ev]; if (!e) return;
    const leave = e.leave ? `<div class="leave"><div style="font-size:24px;font-weight:600">${ic("car", OR2, 26)} ${esc(e.leave.replace(/^BY /, "Leave by ").replace("LEAVE NOW", "Leave now"))}</div></div><p>Atlas reminds you when it's time to go.</p>` : "";
    openSheet(`<div class="lbl">${e.allDay ? "All day" : t12(e.at) + " " + ampm(e.at)}${e.place ? " · " + esc(e.place) : ""}</div><h2>${esc(e.t)}</h2>${leave}`);
  },
});
function nowRow() { const d = new Date(); return h("div", "now", `<span class="tm mono">NOW ${(d.getHours() % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0")}</span><div class="ln"></div>`); }
page("QUESTIONS", {
  build(el) { el.innerHTML = '<div class="ph"><span class="big" id="qbig"></span><span class="lbl">Tap to answer</span></div><div id="ql"></div>'; },
  render() {
    const ql = $("#ql"), list = qs(); ql.innerHTML = "";
    $("#qbig").textContent = list.length ? list.length + " waiting" : "All clear";
    if (!list.length) ql.innerHTML = '<div class="empty" style="top:120px"><b>NOTHING WAITING</b>Atlas will ask here when it needs you.</div>';
    list.slice(0, 4).forEach((n) => ql.appendChild(h("div", "q", `<div class="k${n.ask.confirm ? " red" : ""}">${n.ask.confirm ? "◆ NEEDS A SECOND TAP" : n.m === "APPROVE" ? "APPROVAL" : "QUESTION"}</div><div class="tx">${esc(n.t)}</div>`)));
  },
  items: () => $$("#ql .q"),
  enter(i) { askSheet(qs()[i]); },
});
const HOME_IC = { light: "bulb", switch: "plug", fan: "fan", climate: "therm", lock: "lock", cover: "garage", media_player: "spk", input_boolean: "plug", scene: "atlas", script: "atlas" };
const isOn = (d) => /^(on|open|opening|playing|unlocked|heat|cool|auto|heat_cool)$/.test(d.state);
function homeState(d) {
  if (d.domain === "climate") return (d.state === "off" ? "Off" : "Set to " + (d.target != null ? Math.round(d.target) + "°" : d.state));
  if (d.domain === "lock") return d.state === "locked" ? "Locked" : d.state === "unlocked" ? "Unlocked" : cap(d.state);
  if (d.domain === "cover") return cap(d.state);
  if (d.domain === "light" && d.state === "on" && d.bri != null) return "On · " + d.bri + "%";
  if (d.domain === "media_player") return cap(d.state) + (d.vol != null && d.state === "playing" ? " · " + d.vol + "%" : "");
  return cap(d.state);
}
const cap = (s) => { s = String(s || "").replace(/_/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };
page("HOME", {
  build(el) { el.innerHTML = '<div class="ph"><span class="big">Home</span><span class="lbl" id="hsub"></span></div><div id="hg"></div><div id="hmsg"></div>'; },
  render() {
    const H = (F.glasses && F.glasses.home) || { on: false }, g = $("#hg"); g.innerHTML = ""; $("#hmsg").innerHTML = "";
    if (!H.on || !H.configured) { $("#hsub").textContent = ""; $("#hmsg").innerHTML = `<div class="empty" style="top:220px"><b>HOME ASSISTANT ISN'T SET UP</b>${H.on ? "Add its address and token to Atlas to see your home here." : "Home control is turned off in Atlas."}</div>`; return; }
    const ds = H.devices || [], on = ds.filter((d) => isOn(d) && d.domain !== "lock").length;
    $("#hsub").textContent = on + " on" + (F.weather ? " · " + Math.round(F.weather.temp) + "° outside" : "");
    if (H.error && !ds.length) { $("#hmsg").innerHTML = `<div class="empty" style="top:220px"><b>CAN'T REACH HOME ASSISTANT</b>${esc(H.error)}</div>`; return; }
    if (!ds.length) { $("#hmsg").innerHTML = '<div class="empty" style="top:220px"><b>NO DEVICES YET</b>Atlas will show them once Home Assistant answers.</div>'; return; }
    ds.forEach((d) => {
      const o = isOn(d) && d.domain !== "lock", lvl = d.bri != null ? d.bri + "%" : "70%";
      const big = d.domain === "climate" && d.cur != null ? Math.round(d.cur) + "°" : d.domain === "light" && d.bri != null && o ? d.bri + "%" : "";
      const t = h("div", "tile" + (o ? " on" : ""), `<div class="glow"></div><div class="nm">${esc(d.name)}</div><div class="st">${esc(homeState(d))}</div>${ic(HOME_IC[d.domain] || "plug", o ? "#fff" : OR, 30).replace('class="ic"', 'class="ic" style="position:absolute;left:16px;bottom:14px"')}<div class="big mono">${big}</div>${d.confirm ? `<div class="lockmsg">TAP AGAIN TO ${esc(d.tap.replace(/_cover$/, "").replace(/_/g, " ").toUpperCase())}</div>` : ""}`);
      t.style.setProperty("--lvl", lvl); t.dataset.id = d.id; g.appendChild(t);
    });
  },
  items: () => $$("#hg .tile"),
  enter(i, items) {
    const t = items[i], d = ((F.glasses.home || {}).devices || []).find((x) => x.id === t.dataset.id); if (!d) return;
    if (!d.tap) { toast(HOME_IC[d.domain] || "atlas", "HOME", "Ask Atlas to change " + d.name + "."); return; }
    if (d.confirm && !t.classList.contains("arm")) { t.classList.add("arm"); t._arm = setTimeout(() => t.classList.remove("arm"), 4000); return; }
    clearTimeout(t._arm); t.classList.remove("arm"); t.classList.add("busy");
    api("home", { entity: d.id, confirm: d.confirm }).then((r) => {
      t.classList.remove("busy");
      if (r._status !== 200) return toast("atlas", "HOME", r.error || "That didn't work.");
      if (r.home) { F.glasses.home = r.home; P[PI("HOME")].render(); place(); }
    }, () => { t.classList.remove("busy"); toast("atlas", "OFFLINE", "Couldn't reach Atlas."); });
  },
});
page("NOW PLAYING", {
  build(el) {
    el.innerHTML = `<div id="art"><div class="a1"></div><div class="a2"></div></div>
      <div id="mt"><div class="lbl">Spotify</div><div class="ti" id="mti"></div><div class="ar" id="mar"></div>
      <div class="dv lbl" style="color:var(--gr);font-size:15px" id="mdv"></div><div id="eq">${[0, .2, .5, .1, .35, .6, .15].map((d) => `<i style="animation-delay:-${d}s"></i>`).join("")}</div></div>
      <div id="prog"><div class="bar"><i></i></div><div class="tms mono"><span id="pt"></span><span id="pd"></span></div></div>
      <div id="ctl">${["prev", "play", "next", "vdn", "vup"].map((k) => `<div class="b" data-k="${k}">${ic(k, "#fff", 34)}</div>`).join("")}</div><div id="mmsg"></div>`;
  },
  render() {
    const m = (F.glasses && F.glasses.music) || { on: false }, msg = $("#mmsg");
    const shown = m.on && m.title;
    ["#art", "#mt", "#prog"].forEach((s) => { $(s).style.visibility = shown ? "visible" : "hidden"; });
    msg.innerHTML = !m.on ? '<div class="empty" style="top:200px"><b>SPOTIFY ISN\'T CONNECTED</b>Connect it in Atlas to see and control your music here.</div>'
      : !m.at ? '<div class="empty" style="top:200px"><b>CHECKING SPOTIFY</b>One moment…</div>'
      : !m.title ? `<div class="empty" style="top:200px"><b>NOTHING PLAYING</b>${esc(m.error || "Start something on Spotify, then tap play.")}</div>` : "";
    $("#ctl").style.visibility = m.on ? "visible" : "hidden";
    if (!m.on) return;
    $("#mti").textContent = m.title || ""; $("#mar").textContent = m.artist || "";
    $("#mdv").innerHTML = m.device ? ic("spk", OR2, 18) + " " + esc(m.device) + (m.vol != null ? " · " + m.vol + "%" : "") : "";
    const b = $('#ctl .b[data-k="play"], #ctl .b[data-k="pause"]'); b.dataset.k = m.playing ? "pause" : "play"; b.innerHTML = ic(m.playing ? "pause" : "play", "#fff", 34);
    $("#art").classList.toggle("paused", !m.playing); $("#eq").classList.toggle("paused", !m.playing);
    tune = { playing: !!m.playing, pos: m.pos || 0, dur: m.dur || 0, at: performance.now() };
  },
  items: () => ((F && F.glasses && F.glasses.music && F.glasses.music.on) ? $$("#ctl .b") : []),
  enter(i, items) {
    const b = items[i], k = b.dataset.k; b.classList.add("busy");
    api("music", { cmd: k }).then((r) => {
      b.classList.remove("busy");
      if (r._status !== 200) return toast("spk", "SPOTIFY", r.error || "That didn't work.");
      if (r.music) { F.glasses.music = r.music; P[PI("NOW PLAYING")].render(); }
      if (k === "vup" || k === "vdn") toast("spk", "VOLUME", (r.music && r.music.device ? r.music.device + " · " : "") + (r.music && r.music.vol != null ? r.music.vol + "%" : ""));
    }, () => { b.classList.remove("busy"); toast("atlas", "OFFLINE", "Couldn't reach Atlas."); });
  },
  onShow() { load(); },
});
page("HEALTH", {
  build(el) {
    el.innerHTML = `<svg id="hring" viewBox="0 0 340 340"></svg><div id="hstat"></div>
      <div id="hnext"><div class="lbl" style="font-size:15px">Next beat</div><div class="v mono" id="hbeat"></div></div>
      <div id="hlist"><div class="inner"></div></div>`;
  },
  render() {
    const hl = F.health || {}, c = (F.glasses && F.glasses.conn) || null, au = hl.autonomy || {};
    $("#hstat").textContent = hl.status || "";
    const segs = au.cap ? Math.round(24 * Math.min(1, au.used / au.cap)) : 0, up = hl.uptime || 0;
    const rows = [
      ["CURRENT TASK", `<span class="m lbl" style="font-size:15px">${esc(hl.step || "")}</span>`],
      [null, esc(hl.task || "Idle")],
      ["AUTONOMY", `<span class="mono">${au.used || 0}${au.cap ? " / " + au.cap : ""} MIN</span>`],
    ];
    let s = rows.map(([k, v], j) => `<div class="kv"${k ? "" : ' style="margin-top:-10px"'}>${k ? `<span class="k">${k}</span>` : ""}<span>${v}</span></div>`).join("");
    if (au.cap) s += `<div class="seg">${Array.from({ length: 24 }, (_, i) => `<i class="${i < segs ? "on" : ""}"></i>`).join("")}</div>`;
    const kv = (k, v, style) => `<div class="kv"${style ? ` style="${style}"` : ""}><span class="k">${k}</span><span>${v}</span></div>`;
    if (c) { s += kv("CONNECTIONS", c.backup ? "All on Composio" : "Atlas Hub · " + c.hub + " of " + c.total, "margin-top:12px"); s += kv("COMPOSIO BACKUP", c.backup ? "On" : "Off"); if (c.signedOut && c.signedOut.length) s += kv("SIGNED OUT", esc(c.signedOut.join(", "))); }
    s += kv("MODEL", esc(hl.model || "None")) + kv("UP FOR", `<span class="mono">${up >= 60 ? Math.floor(up / 60) + " h " + (up % 60) + " min" : up + " min"}</span>`);
    if (hl.last) s += kv("LAST", esc(hl.last));
    $("#hlist .inner").innerHTML = s;
    beat = { nextAt: (hl.beat && hl.beat.nextAt) || 0, on: !!(hl.beat && hl.beat.on), running: !!(hl.beat && hl.beat.running), every: 0 };
    const m = /Every (\d+) min/.exec((hl.beat && hl.beat.every) || ""); beat.every = m ? +m[1] * 60000 : 1800000;
  },
  items: () => $$("#hlist .kv"),
  scroll(i, items) { $("#hlist .inner").style.transform = `translateY(${-Math.max(0, items[i].offsetTop - 88)}px)`; },
});
const PI = (name) => P.findIndex((x) => x.name === name);

/* ---------------- shell: paging, focus, sheets, toasts (as designed) ---------------- */
let cur = 1, sel = P.map(() => 0), sheetOn = null;
const pagesEl = $("#pages");
P.forEach((p, i) => { const el = h("section", "page"); el.dataset.i = i; pagesEl.appendChild(el); p.el = el; p.build(el); $("#dots").appendChild(h("i")); });
function go(i, item) {
  if (i < 0 || i >= P.length) { pagesEl.classList.remove("bump-l", "bump-r"); void pagesEl.offsetWidth; pagesEl.classList.add(i < 0 ? "bump-l" : "bump-r"); return; }
  const was = cur; cur = i; if (item != null && item >= 0) sel[i] = item;
  pagesEl.style.transform = `translateX(${-600 * i}px)`;
  P.forEach((p, j) => p.el.classList.toggle("away", j !== i));
  $("#pname").textContent = P[i].name;
  $$("#dots i").forEach((d, j) => d.classList.toggle("on", j === i));
  $("#sclock").style.opacity = P[i].name === "DASHBOARD" ? 0 : 1;
  if (was !== i && P[i].onShow) P[i].onShow();
  setTimeout(place, 30); setTimeout(place, 400);
}
function place() {
  const p = P[cur], items = p.items(), f = $("#focus");
  if (!items.length || sheetOn) { f.style.opacity = 0; return; }
  sel[cur] = Math.max(0, Math.min(sel[cur], items.length - 1));
  if (p.scroll) p.scroll(sel[cur], items);
  requestAnimationFrame(() => {
    // A scrolled list is still gliding to its new place: aim the brackets at where the row will end up.
    const it = items[sel[cur]], r = it.getBoundingClientRect(), inner = it.closest(".inner");
    let shift = 0;
    if (inner) { const want = /translateY\((-?[\d.]+)px\)/.exec(inner.style.transform || ""), now = new DOMMatrixReadOnly(getComputedStyle(inner).transform); shift = (want ? +want[1] : 0) - now.m42; }
    f.style.left = (r.left - 4) + "px"; f.style.top = (r.top + shift - 3) + "px"; f.style.width = (r.width + 8) + "px"; f.style.height = (r.height + 6) + "px"; f.style.opacity = 1;
  });
}
function openSheet(html, onEnter, onKey) { const s = $("#sheet"); s.innerHTML = html + '<div class="back">SWIPE SIDEWAYS TO GO BACK</div>'; s.classList.add("open"); sheetOn = { onEnter, onKey }; place(); }
function closeSheet() { const i = $("#askin"); sheetOn = null; if (i) i.blur(); hush(); $("#sheet").classList.remove("open"); sheetOn = null; place(); }
let toastT = 0;
function toast(k, label, text) { $("#toast svg").outerHTML = ic(k); $("#toastk").textContent = label; $("#toastt").textContent = text; $("#toast").classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => $("#toast").classList.remove("show"), 3500); }
function badge() { const n = qs().length; $("#sbadge").innerHTML = n ? ic("atlas", OR, 18) + n : ""; }
// The question sheet: up/down picks a choice. Approvals that reach people or code need a second tap.
function askSheet(n) {
  if (!n) return; const opts = n.ask.options.length ? n.ask.options : ["OK"]; let c = 0, armed = false, armT = 0, busy = false;
  openSheet(`<div class="lbl"${n.ask.confirm ? ' style="color:#fff"' : ""}>${n.ask.confirm ? "◆ NEEDS A SECOND TAP" : n.m === "APPROVE" ? "APPROVAL" : "QUESTION"}</div><h2>${esc(n.t)}</h2>${n.ask.detail && n.ask.detail !== n.t ? `<p>${esc(n.ask.detail)}</p>` : ""}<div class="choices">${opts.map((o) => `<div class="choice"><span>${esc(o)}</span><div class="fill"></div></div>`).join("")}</div>`,
    () => {
      if (busy) return;
      const ch = $$("#sheet .choice"), pick = opts[c], yes = !/^(decline|no|not now|wrong|deny|cancel)$/i.test(pick), lab = $("span", ch[c]);
      if (n.ask.confirm && yes && !armed) { armed = true; ch[c].classList.add("arm"); lab.textContent = "Tap again to confirm"; armT = setTimeout(() => { armed = false; ch[c].classList.remove("arm"); lab.textContent = pick; }, 4000); return; }
      clearTimeout(armT); busy = true;
      const fill = $(".fill", ch[c]); fill.style.transition = "width .45s"; fill.style.width = "100%";
      api("answer", { ping: n.ping, choice: pick, confirm: armed }).then((r) => {
        busy = false; closeSheet();
        if (r._status !== 200) return toast("atlas", "NOT SENT", r.error || "That didn't work.");
        toast("atlas", yes ? (n.m === "APPROVE" ? "APPROVED" : "ANSWERED") : "DECLINED", n.t); load();
      }, () => { busy = false; closeSheet(); toast("atlas", "OFFLINE", "Couldn't reach Atlas. Nothing was sent."); });
    },
    (dir) => { if (armed || busy) return; c = (c + dir + opts.length) % opts.length; $$("#sheet .choice").forEach((e, j) => e.classList.toggle("sel", j === c)); });
  $$("#sheet .choice")[0].classList.add("sel");
}
// Ask: tap the core, speak into Meta's dictation (the text field opens it), and the question is sent when it's done.
let askBusy = false;
// The answer is read in Atlas's own voice (README 96): a piece at a time, the next one fetched while one plays.
// If Atlas's voice can't be had or the glasses won't play it, the rest is read in the glasses' own voice.
let sayGen = 0, sayAudio = null;
function glassesVoice(t) { try { if (!t || !window.speechSynthesis) return; speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)); } catch (e) { /* no speech on this device */ } }
function pieces(text) {
  const parts = String(text || "").replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [];
  const out = []; let cur = "";
  parts.forEach((p) => { cur = (cur + " " + p.trim()).trim(); if (cur.length >= 60) { out.push(cur); cur = ""; } });
  if (cur) { if (out.length && cur.length < 20) out[out.length - 1] += " " + cur; else out.push(cur); }
  return out.map((x) => x.slice(0, 600));
}
function clip(t) {
  return fetch("api/voice", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify({ text: t }), cache: "no-store" })
    .then((r) => { if (!r.ok) throw new Error("voice " + r.status); return r.blob(); }).then((b) => URL.createObjectURL(b));
}
function speak(t) {
  if (!t || !(F.glasses && F.glasses.speak)) return;
  const gen = ++sayGen;
  if (!F.glasses.voice) return glassesVoice(t);
  const list = pieces(t); let i = 0, next = clip(list[0]);
  let fell = false;
  const fallback = () => { if (gen !== sayGen || fell) return; fell = true; glassesVoice(list.slice(i).join(" ")); };
  const step = () => {
    if (gen !== sayGen || i >= list.length) return;
    const cur = next; next = i + 1 < list.length ? clip(list[i + 1]) : null; if (next) next.catch(() => {});
    cur.then((url) => {
      if (gen !== sayGen) return URL.revokeObjectURL(url);
      const a = sayAudio = new Audio(url);
      a.onended = () => { URL.revokeObjectURL(url); i++; step(); };
      a.onerror = () => { URL.revokeObjectURL(url); fallback(); };
      return a.play();
    }).catch(fallback);
  };
  step();
}
function hush() { sayGen++; try { if (sayAudio) sayAudio.pause(); } catch (e) { /* */ } sayAudio = null; try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* */ } }
function askAtlas() {
  if (askBusy) return;
  hush();
  openSheet('<div class="lbl">ASK ATLAS</div><input id="askin" type="text" maxlength="1000" autocomplete="off" enterkeyhint="send" placeholder="Speak your question"><p id="askhelp">Speak when the dictation opens. Tap again to open it.</p><div id="askout"></div>',
    () => { const i = $("#askin"); if (!i || askBusy) return; if (i.value.trim()) send(); else i.focus(); },
    (dir) => { const o = $("#askout"); if (o) o.scrollTop += dir * 90; });
  const inp = $("#askin");
  let sent = false;
  const send = () => {
    const text = inp.value.trim(); if (!text || sent || !sheetOn) return; sent = true; askBusy = true; inp.blur();
    $("#sheet").innerHTML = '<div class="lbl">YOU ASKED</div><h2 id="askq"></h2><div class="lbl thinking" id="askst">THINKING…</div><div id="askout"></div><div class="back">SWIPE SIDEWAYS TO GO BACK</div>';
    $("#askq").textContent = text;
    api("ask", { text }).then((r) => {
      askBusy = false;
      if (!sheetOn || !$("#askst")) { if (r._status === 200) toast("atlas", "ATLAS", r.text); return; }
      if (r._status !== 200) { $("#askst").textContent = "NOT SENT"; $("#askout").textContent = r.error || "That didn't work."; return; }
      $("#askst").textContent = "ATLAS"; $("#askst").classList.remove("thinking"); $("#askout").textContent = r.text; speak(r.speech);
    }, () => { askBusy = false; if ($("#askst")) { $("#askst").textContent = "OFFLINE"; $("#askout").textContent = "Couldn't reach Atlas. Nothing was sent."; } });
  };
  inp.addEventListener("change", send);
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && inp.value.trim()) { e.preventDefault(); e.stopPropagation(); send(); } });
  inp.focus();
}
function swipe(k) {
  if ($("#pair").style.display === "block") return;
  if (sheetOn) {
    if (k === "ArrowLeft" || k === "ArrowRight") return closeSheet();
    if ((k === "ArrowUp" || k === "ArrowDown") && sheetOn.onKey) return sheetOn.onKey(k === "ArrowDown" ? 1 : -1);
    if (k === "Enter" && sheetOn.onEnter) return sheetOn.onEnter();
    return;
  }
  if (k === "ArrowLeft" || k === "ArrowRight") {
    const dx = k === "ArrowRight" ? 1 : -1, items = P[cur].items(), j = items.length ? near(items, sel[cur], dx, 0) : -1;
    if (j >= 0) { sel[cur] = j; place(); } else enterPage(cur + dx, dx);
  }
  else if (k === "ArrowUp" || k === "ArrowDown") { const items = P[cur].items(); if (!items.length) return; const j = near(items, sel[cur], 0, k === "ArrowDown" ? 1 : -1); if (j >= 0) { sel[cur] = j; place(); } }
  else if (k === "Enter" && F) P[cur].enter(sel[cur], P[cur].items());
}
const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
function near(items, i, dx, dy) {
  const a = box(items[i]); let best = -1, score = Infinity;
  items.forEach((e, j) => {
    if (j === i) return; const b = box(e), ox = b.x - a.x, oy = b.y - a.y;
    if (dx && (Math.sign(ox) !== dx || Math.abs(ox) < 12 || Math.abs(oy) > (a.h + b.h) / 2)) return;
    if (dy && (Math.sign(oy) !== dy || Math.abs(oy) < 12)) return;
    const s = dx ? Math.abs(ox) + 3 * Math.abs(oy) : Math.abs(oy) + 2 * Math.abs(ox);
    if (s < score) { score = s; best = j; }
  });
  return best;
}
function enterPage(i, dx) {
  if (i < 0 || i >= P.length) return go(i);
  const y0 = $("#focus").style.opacity === "1" ? parseFloat($("#focus").style.top) || 300 : 300;
  go(i);
  const items = P[i].items(); if (!items.length) return;
  const bs = items.map(box), edge = dx > 0 ? Math.min(...bs.map((b) => b.x)) : Math.max(...bs.map((b) => b.x));
  const onEdge = (j) => Math.abs(bs[j].x - edge) < 20;
  if (onEdge(sel[i])) return;
  let best = 0, d = Infinity; bs.forEach((b, j) => { if (onEdge(j) && Math.abs(b.y - y0) < d) { d = Math.abs(b.y - y0); best = j; } });
  sel[i] = best; place();
}
document.addEventListener("keydown", (e) => {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
  if (e.target && e.target.id === "askin" && (e.key === "Enter" || e.key === "ArrowUp" || e.key === "ArrowDown")) return; // the field and the dictation have these
  e.preventDefault(); if (!e.repeat) swipe(e.key);
});

/* ---------------- showing a new feed ---------------- */
let seenIds = null;
function show(f) {
  const first = !F; F = f;
  P.forEach((p) => { try { p.render(); } catch (e) { console.error(p.name, e); } });
  badge();
  // Something new (not on the first load): a toast on any page.
  const ids = new Set(f.notes.map((n) => n.id));
  if (seenIds && !sheetOn) { const n = f.notes.find((x) => !seenIds.has(x.id)); if (n) toast(n.k, n.ping ? (n.m === "APPROVE" ? "APPROVAL" : "QUESTION") : { mail: "NEW EMAIL", cal: n.m, todo: "TO-DO", atlas: "ATLAS" }[n.k] || "NEW", n.t); }
  seenIds = ids;
  if (first) go(cur); else place();
}

/* ---------------- live bits ---------------- */
function wxGlyph(cond) {
  const c = String(cond || "").toLowerCase(), sun = !/(rain|snow|storm|drizzle|shower|fog|overcast)/.test(c), cloud = !/^(clear|sunny|mostly clear|mostly sunny)$/.test(c);
  const rays = sun ? `<g stroke="${OR2}"><circle cx="16" cy="14" r="7"/>${Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return `<path d="M${16 + 10 * Math.cos(a)} ${14 + 10 * Math.sin(a)} L${16 + 13 * Math.cos(a)} ${14 + 13 * Math.sin(a)}"/>`; }).join("")}</g>` : "";
  const drops = /(rain|drizzle|shower|storm)/.test(c) ? `<path stroke="${OR2}" d="M18 37 L16 40 M25 37 L23 40 M32 37 L30 40"/>` : /snow/.test(c) ? `<g fill="${OR2}"><circle cx="18" cy="38" r="1.3"/><circle cx="25" cy="39" r="1.3"/><circle cx="32" cy="38" r="1.3"/></g>` : "";
  return `<svg width="44" height="42" viewBox="0 0 44 42" fill="none" stroke-width="2.2" stroke-linecap="round">${rays}${cloud ? `<path stroke="#fff" fill="#000" d="M14 34 H35 A6 6 0 0 0 34 22 A8 8 0 0 0 19 23 A5.5 5.5 0 0 0 14 34 Z"/>` : ""}${drops}</svg>`;
}
function ringSvg(size, frac) { const r = size / 2 - 6, c = 2 * Math.PI * r; return `<svg width="${size}" height="${size}" style="position:absolute;inset:0;transform:rotate(-90deg)"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${OR}" stroke-opacity=".25" stroke-width="5"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${OR}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c * frac} ${c}" style="filter:drop-shadow(0 0 4px ${OR})"/></svg>`; }
let beat = { nextAt: 0, on: false, running: false, every: 1800000 };
function drawHealth(t) {
  const sv = $("#hring"); if (!sv) return; const cx = 170, cy = 170; let s = "";
  for (let i = 0; i < 90; i++) { const a = i * 4 * Math.PI / 180, r1 = 160, r2 = i % 5 ? 154 : 148; s += `<line x1="${cx + r1 * Math.sin(a)}" y1="${cy - r1 * Math.cos(a)}" x2="${cx + r2 * Math.sin(a)}" y2="${cy - r2 * Math.cos(a)}" stroke="${OR}" stroke-width="1.5" opacity=".45"/>`; }
  const left = beat.nextAt ? Math.max(0, beat.nextAt - Date.now()) : 0, fr = beat.on ? (beat.running ? 1 : Math.max(0, Math.min(1, 1 - left / beat.every))) : 0, r = 138, c = 2 * Math.PI * r;
  s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${OR}" stroke-opacity=".2" stroke-width="5"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${OR}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c * fr} ${c}" transform="rotate(-90 ${cx} ${cy})" style="filter:drop-shadow(0 0 5px ${OR})"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="112" fill="none" stroke="${OR}" stroke-width="1" opacity=".5" stroke-dasharray="4 6"/>`;
  if (!offline && F && F.health && F.health.on) { let d = ""; const w = 200, x0 = cx - w / 2, y0 = 112;
    for (let x = 0; x <= w; x += 2) { const ph = ((x + t * 0.09) % 120) / 120; let y = 0; if (ph > .40 && ph < .44) y = -6; else if (ph > .46 && ph < .48) y = 8; else if (ph > .48 && ph < .52) y = -34; else if (ph > .52 && ph < .55) y = 22; else if (ph > .62 && ph < .68) y = -8; d += (x ? "L" : "M") + (x0 + x) + " " + (y0 + y); }
    s += `<path d="${d}" fill="none" stroke="${OR}" stroke-width="2.5" stroke-linejoin="round" style="filter:drop-shadow(0 0 4px ${OR})"/>`; }
  sv.innerHTML = s;
  const el = $("#hbeat"); if (el) el.textContent = !beat.on ? "OFF" : beat.running ? "NOW" : Math.floor(left / 60000) + ":" + String(Math.floor(left / 1000) % 60).padStart(2, "0");
}
let tune = { playing: false, pos: 0, dur: 0, at: 0 };
const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
let frames = 0, fpsT = performance.now();
function tick(now) {
  if (P[cur].name === "HEALTH") drawHealth(now);
  if (P[cur].name === "NOW PLAYING" && tune.dur) { const pos = Math.min(tune.dur, tune.pos + (tune.playing ? now - tune.at : 0)); $("#pt").textContent = mmss(pos); $("#pd").textContent = mmss(tune.dur); $("#prog .bar i").style.width = (pos / tune.dur * 100) + "%"; }
  frames++; if (now - fpsT > 1000) { $("#fps").textContent = frames + " fps"; frames = 0; fpsT = now; }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
function clock() {
  const d = new Date(), hh = d.getHours() % 12 || 12, mm = String(d.getMinutes()).padStart(2, "0");
  $("#sclock").textContent = hh + ":" + mm; $("#dtime").textContent = hh + ":" + mm; $("#dampm").textContent = d.getHours() < 12 ? "AM" : "PM";
  $("#ddate").textContent = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
}
clock(); setInterval(clock, 1000);
// A gentle refresh: every minute anyway (the beat and times), every 10 s on Now playing (Atlas reads Spotify at most that often).
setInterval(() => { if (P[cur].name === "NOW PLAYING" || Date.now() - (F ? F.at : 0) > 60000) load(); }, 10000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
{ const hs = document.createElement("script"); hs.src = "holo.js"; hs.onload = () => { coreId = ""; if (F) P[0].render(); }; document.body.appendChild(hs); }
if (q.get("fps") === "1") $("#fps").style.display = "block";
go(1);
if (key) { stream(); load(); } else startPairing();
// Boot first (black pause, then the animation, which ends where the dashboard ring sits), unless ?boot=0.
if (q.get("boot") !== "0") {
  const black = h("div"); black.style.cssText = "position:absolute;inset:0;background:#000;z-index:71"; $("#hud").appendChild(black);
  setTimeout(() => {
    const f = document.createElement("iframe"); f.id = "boot"; f.src = "boot.html?v=s2&live=1"; f.setAttribute("tabindex", "-1"); $("#hud").appendChild(f);
    f.addEventListener("load", () => black.remove());
    let gone = false; const end = () => { if (gone) return; gone = true; black.remove(); f.style.opacity = 0; setTimeout(() => f.remove(), 320); window.focus(); };
    window.addEventListener("message", (e) => { if (e.source === f.contentWindow && e.data === "atlas-boot-done") end(); });
    setTimeout(end, 10000);
  }, Math.max(0, Math.min(5000, Number(q.get("wait") || 1500) || 0)));
}
window.__hud = { P, get cur() { return cur; }, get sel() { return sel; }, get F() { return F; }, go, load }; // for the tests
})();
