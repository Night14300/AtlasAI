/* Atlas hologram engine. Shared by the control center and the phone app.
   Needs a #stage element containing a #core canvas. Everything else is optional. */
(function () {
  "use strict";
  function el(id) { return document.getElementById(id) || document.createElement("div"); }
  var TAU = Math.PI * 2;
  var reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var motion = reduce ? 0.3 : 1;

  /* ---------- state definitions ---------- */
  var DEF = { spin: .3, pulse: .3, pAmp: .05, jit: 0, wAmp: .03, wFreq: 8, wSpd: 1, sweep: 0, sweepSpd: 1.2,
              ripple: 0, rippleDir: 1, drift: .05, orbit: .2, glow: .9, gap: .3, flicker: 0, squash: 0, rib: 6, pvis: 1, beam: 1 };
  var KEYS = Object.keys(DEF);
  function S(id, kind, label, c, c2, text, keys, p) {
    return { id: id, kind: kind, label: label, c: c, c2: c2, text: text, keys: keys, p: Object.assign({}, DEF, p) };
  }
  var STATES = [
    S("calm", "emotion", "Calm", [255,165,45], [255,228,150], "Here when you need me.",
      ["calm","relax","idle","standby","chill"], {}),
    S("neutral", "emotion", "Neutral", [226,100,20], [255,170,90], "Nothing to report.",
      ["neutral","normal","plain"], { spin:.2, pulse:.2, pAmp:.045, wAmp:.02, wFreq:6, wSpd:.6, drift:.02, orbit:.12, glow:.8, gap:.35 }),
    S("happy", "emotion", "Happy", [255,214,70], [255,246,200], "Good news. That went well.",
      ["happy","glad","joy","cheer"], { spin:.6, pulse:.9, pAmp:.12, wAmp:.05, wFreq:10, wSpd:2.2, drift:.25, orbit:.5, glow:1.15, gap:.08 }),
    S("excited", "emotion", "Excited", [255,70,170], [255,170,110], "This is going to be good.",
      ["excite","hype","thrill","pumped"], { spin:1.5, pulse:2, pAmp:.16, jit:.004, wAmp:.09, wFreq:14, wSpd:5, drift:.55, orbit:1.2, glow:1.3, gap:.2 }),
    S("curious", "emotion", "Curious", [165,125,255], [120,230,255], "Interesting. Tell me more.",
      ["curio","wonder","explore","intrigue"], { spin:.5, pulse:.5, pAmp:.08, jit:.002, wAmp:.05, wFreq:5, wSpd:1.4, ripple:.45, drift:.12, orbit:.3, glow:1, gap:.45 }),
    S("sad", "emotion", "Sad", [98,110,205], [140,160,220], "Quiet on my end. Still here.",
      ["sad","unhappy","gloom","down"], { spin:.08, pulse:.12, pAmp:.035, wAmp:.012, wFreq:3, wSpd:.35, drift:-.1, orbit:.05, glow:.55, gap:.65, squash:.14 }),
    S("angry", "emotion", "Angry", [235,30,60], [255,140,60], "That is not acceptable.",
      ["angry","mad","furious","rage","annoy"], { spin:2, pulse:1.6, pAmp:.14, jit:.012, wAmp:.1, wFreq:20, wSpd:7, drift:.7, orbit:.9, glow:1.35, gap:.3, flicker:.15 }),
    S("anxious", "emotion", "Anxious", [205,255,80], [255,255,170], "Something is off. Checking again.",
      ["anxious","nervous","worried","scared","afraid"], { spin:.35, pulse:2.6, pAmp:.06, jit:.01, wAmp:.05, wFreq:16, wSpd:4, drift:.1, orbit:.7, glow:.95, gap:.5, flicker:.35 }),
    S("listening", "task", "Listening", [90,200,255], [200,240,255], "I am listening.",
      ["listen","hear","ears"], { spin:.3, pulse:.5, pAmp:.05, wAmp:.07, wFreq:8, wSpd:3, ripple:.55, rippleDir:-1, drift:-.35, orbit:.2, glow:1, gap:.3 }),
    S("thinking", "task", "Thinking", [70,130,255], [170,200,255], "Give me a second. Working it out.",
      ["think","ponder","compute","hmm"], { spin:1.1, pulse:.8, pAmp:.07, jit:.002, wAmp:.03, wFreq:12, wSpd:3, sweep:.5, sweepSpd:1.2, drift:0, orbit:1, glow:1, gap:.5 }),
    S("searching", "task", "Searching", [40,230,210], [190,255,245], "Looking that up.",
      ["search","find","look up","lookup"], { spin:.5, pulse:.6, pAmp:.05, wAmp:.03, wFreq:8, wSpd:1.2, ripple:1, rippleDir:1, drift:.3, orbit:.3, glow:1, gap:.4 }),
    S("speaking", "task", "Speaking", [215,235,255], [255,215,150], "Here is what I found.",
      ["speak","talk","say","voice"], { spin:.35, pulse:1.4, pAmp:.07, wAmp:.13, wFreq:7, wSpd:6, drift:.15, orbit:.25, glow:1.1, gap:.2 }),
    S("scanning", "task", "Scanning", [90,255,110], [210,255,200], "Scanning the area. Nothing unusual.",
      ["scan","sweep","radar","perimeter"], { spin:.45, pulse:.4, pAmp:.04, wAmp:.02, wFreq:24, wSpd:1, sweep:1, sweepSpd:2.2, drift:0, orbit:.1, glow:1, gap:.3 }),
    S("analyzing", "task", "Analyzing", [215,110,255], [255,190,255], "Going through the data now.",
      ["analy","data","crunch","diagnos"], { spin:.9, pulse:.7, pAmp:.06, wAmp:.04, wFreq:18, wSpd:2.5, sweep:.35, sweepSpd:1.6, drift:0, orbit:.6, glow:1.05, gap:.15 }),
    S("alert", "task", "Alert", [255,75,35], [255,210,70], "Heads up. Something is approaching.",
      ["alert","danger","warning","threat","alarm"], { spin:1.8, pulse:3, pAmp:.12, jit:.006, wAmp:.06, wFreq:4, wSpd:5, sweep:.9, sweepSpd:4.5, drift:.4, orbit:.8, glow:1.3, gap:.4, flicker:.25 }),
    S("updating", "system", "Updating", [30,175,255], [170,235,255], "Updating. This will not take long.",
      ["updat","upgrade","install","patch"], { spin:.7, pulse:.5, pAmp:.05, wAmp:.03, wFreq:10, wSpd:2, sweep:.6, sweepSpd:1, ripple:.8, rippleDir:-1, drift:-.45, orbit:.9, glow:1.05, gap:.25 }),
    S("offline", "system", "Offline", [120,128,138], [175,182,192], "Offline. I cannot reach the PC.",
      ["offline","disconnect","no connection","shut down","power off"], { spin:.04, pulse:.08, pAmp:.02, wAmp:.005, wFreq:3, wSpd:.15, drift:0, orbit:.04, glow:.35, gap:.75, flicker:.1 }),
    // Resting: long inactivity. Dim, slow breathing, almost no ribbons. Any activity wakes it.
    S("rest", "system", "Rest", [95,130,175], [165,195,225], "Resting. Say the word and I am back.",
      ["rest","sleep","idle","standby","nap"], { spin:.06, pulse:.16, pAmp:.05, wAmp:.008, wFreq:3, wSpd:.2, drift:0, orbit:.05, glow:.42, gap:.7 }),
    // Starting: a model is loading into memory. Warm, building up, sweeping.
    S("starting", "system", "Starting", [255,185,70], [255,238,175], "Starting up. One moment.",
      ["start","boot","wake","load","warm"], { spin:.9, pulse:.9, pAmp:.08, jit:.002, wAmp:.04, wFreq:9, wSpd:2.2, sweep:.55, sweepSpd:1.4, ripple:.7, rippleDir:1, drift:.35, orbit:.7, glow:1, gap:.3 }),
    // Limp mode: the internet is down, so Atlas runs on its own with every online function off. Faint, stuttering.
    S("limp", "system", "Limp mode", [175,75,60], [215,120,95], "Limp mode. Internet is down, so online tools are off.",
      ["limp","degraded","no internet","internet down","fully offline"], { spin:.05, pulse:.35, pAmp:.03, jit:.007, wAmp:.012, wFreq:9, wSpd:.5, drift:-.05, orbit:.04, glow:.3, gap:.85, flicker:.55 }),
    // Full access: the person switched on Full access mode. Everything is raised: brighter, faster, denser, cool electric blue.
    S("full", "system", "Full access", [70,205,255], [205,246,255], "Full access. Everything is open to me.",
      ["full access","full effort","full output","everything open"], { spin:1.0, pulse:1.3, pAmp:.1, wAmp:.075, wFreq:12, wSpd:2.6, sweep:.25, sweepSpd:1.1, ripple:.25, drift:.3, orbit:.9, glow:1.4, gap:.1 })
  ];

  // How many ribbons the core keeps alive in each state: more when Atlas is energetic, few when it is low or offline.
  var RIBN = { calm: 6, neutral: 5, happy: 9, excited: 14, curious: 7, sad: 3, angry: 13, anxious: 9, listening: 7, thinking: 9,
               searching: 8, speaking: 9, scanning: 7, analyzing: 10, alert: 12, updating: 9, offline: 2, rest: 3, starting: 8, limp: 2, full: 13 };
  STATES.forEach(function (st) { st.p.rib = st.kind === "task" ? RIBN.neutral : (RIBN[st.id] || 6); st.p.pvis = st.id === "offline" ? .5 : st.id === "limp" ? .3 : st.id === "rest" ? .7 : 1; });

  /* ---------- tap reactions (emotions only; tasks and system states use the default pulse) ---------- */
  function ease(x) { x = Math.max(0, Math.min(1, x)); return 1 - (1 - x) * (1 - x); }
  // Sad: pull inward quickly, then drift back out slowly. The whole sphere contracts and dims, then recovers.
  function sadMode(t, r) {
    var k = .3, prof = t < k ? Math.sin(Math.PI / 2 * t / k) : Math.cos(Math.PI / 2 * (t - k) / (1 - k));
    var rr = t < k ? .06 + (r.reach - .06) * (1 - ease(t / k)) : .06 + (r.reach * .75 - .06) * ease((t - k) / (1 - k));
    return { sk: prof, b: r.bump * prof, rr: rr };
  }
  // Curious: push outward, then rebound back in past rest and settle.
  function curiousMode(t, r) {
    var raw = Math.sin(TAU * 1.1 * t) * Math.exp(-1.8 * t) / .69;
    var rr = t < .4545 ? .06 + (r.reach - .06) * ease(t / .4545) : .15 + (r.reach - .15) * (1 - ease((t - .4545) / .5455));
    return { sk: Math.min(1, Math.abs(raw)), b: r.bump * raw, rr: rr };
  }
  var RX_DEF = { dur: .8, beats: 1, ex: 1, fade: 0, reach: .56, dir: 1, shA: .9, width: .09, bump: .04, flash: .3, glow: .07, ring: .3,
                 shake: 0, flick: 0, scatter: 0, squash: 0, kick: 0, tilt: 0, heat: 0, dim: 0, mode: null, buzz: 12 };
  function RXF(o) { return Object.assign({}, RX_DEF, o); }
  var RX = {
    calm:    RXF({ dur: 1.7, reach: .9, shA: .5, width: .16, bump: .025, flash: .15, glow: .05, ring: .2, buzz: 8 }),
    neutral: RXF({ dur: .5, reach: .35, shA: .6, bump: .02, flash: .2, glow: .04, ring: 0, buzz: 8 }),
    happy:   RXF({ dur: 1.1, beats: 2, ex: 1.3, fade: .35, reach: .75, shA: 1, bump: .06, flash: .45, glow: .1, ring: .35, scatter: .12, kick: 1.4, buzz: [10, 50, 10] }),
    excited: RXF({ dur: 1, beats: 3, ex: 1.4, fade: .3, reach: 1, shA: 1.2, bump: .07, flash: .6, glow: .14, ring: .4, scatter: .2, kick: 3.2, shake: .006, buzz: [8, 30, 8, 30, 8] }),
    curious: RXF({ dur: 1.5, mode: curiousMode, reach: .8, shA: 1, width: .1, bump: .07, flash: .25, glow: .05, ring: .3, buzz: 10 }),
    sad:     RXF({ dur: 3.4, mode: sadMode, reach: .5, shA: .35, width: .12, bump: -.11, flash: -.3, glow: -.06, ring: 0, squash: .08, dim: .45, tilt: -.2, buzz: 25 }),
    angry:   RXF({ dur: .6, beats: 2, ex: 1.6, fade: .45, reach: .95, shA: 1.6, width: .06, bump: .08, flash: .9, glow: .22, ring: .6, shake: .045, flick: .3, heat: 1, buzz: [40, 30, 40] }),
    anxious: RXF({ dur: .9, beats: 3, ex: 2, fade: .5, reach: .4, shA: .7, width: .07, bump: -.09, flash: .5, glow: .1, ring: .25, shake: .035, flick: .55, squash: .07, kick: 1.1, buzz: [10, 40, 10, 40, 10] })
  };

  /* ---------- dom ---------- */
  var root = document.documentElement;
  var stage = document.getElementById("stage");
  var canvas = document.getElementById("core");
  var ctx = canvas.getContext("2d");
  var nameEl = el("name");
  var kindEl = el("kind");
  var sayEl = el("say");
  var tlEl = el("tl");
  var trEl = el("tr");
  var brEl = el("br");
  var tipEl = el("tip");
  var emoEl = el("emotions");
  var taskEl = el("tasks");
  var sysEl = el("system");
  var autoBtn = el("auto");
  var clockEl = el("clock");
  var mv = [0,1,2,3].map(function (i) { return el("mv" + i); });
  var mb = [0,1,2,3].map(function (i) { return el("mb" + i); });

  /* ---------- runtime values ---------- */
  var state = STATES[0];
  // Limp mode (no internet) is a mode, not just a face: every state is drawn as a limp version of itself,
  // measured from limp as the neutral. The idle face is the limp state; emotions deviate from it a little.
  var limpOn = false, fullOn = false, tgt = null;
  var LIMP = STATES.filter(function (x) { return x.id === "limp"; })[0], NEUT = STATES.filter(function (x) { return x.id === "neutral"; })[0];
  var FULL = STATES.filter(function (x) { return x.id === "full"; })[0];
  var SIGNED = { drift: 1, rippleDir: 1 };
  // Limp mode (no internet) and Full access mode are modes, not just faces: every state is drawn as a version of itself,
  // measured from that mode's own neutral. Limp wins if both are on (online tools are off then).
  // Full access: everything raised and tinted electric blue. Limp: everything lowered and tinted rust.
  // Angry in Full access mode only: a hard pure red and much more aggressive. Normal and limp angry are unchanged.
  var ANG_FULL = { id: "angry", kind: "emotion", c: [255,14,26], c2: [255,74,24],
    p: Object.assign({}, DEF, { spin:2.7, pulse:2.5, pAmp:.2, jit:.022, wAmp:.15, wFreq:25, wSpd:9.5, drift:.95, orbit:1.25, glow:1.55, gap:.22, flicker:.28, rib:16, pvis:1 }) };
  function modeId() { return limpOn ? "limp" : fullOn ? "full" : ""; }
  function target() {
    var m = modeId();
    if (!m || state.id === m || state.id === "offline" || (m === "full" && state.id === "rest")) return state;
    if (tgt && tgt.src === state && tgt.mode === m) return tgt;
    var base = m === "limp" ? LIMP : FULL, k0 = m === "limp" ? .5 : .75, p = {};
    var src = m === "full" && state.id === "angry" ? ANG_FULL : state;
    KEYS.forEach(function (k) {
      var v = base.p[k] + (src.p[k] - NEUT.p[k]) * k0;
      p[k] = SIGNED[k] ? v : Math.max(0, v);
    });
    p.rippleDir = state.p.rippleDir; p.rib = Math.max(2, Math.round(p.rib));
    var col;
    if (m === "limp") {
      p.gap = Math.min(.95, p.gap); p.glow = Math.max(.2, p.glow); p.flicker = Math.max(LIMP.p.flicker, p.flicker); p.pvis = state.kind === "emotion" ? LIMP.p.pvis : .42;
      col = function (c) { var q = mix(c, LIMP.c, .5); return [q[0] * .88, q[1] * .88, q[2] * .88]; };
    } else {
      p.gap = Math.min(.5, p.gap); p.glow = Math.max(1.05, p.glow); p.flicker = 0; p.pvis = 1; p.spin = Math.max(.5, p.spin); p.pulse = Math.max(.9, p.pulse);
      var fa = state.id === "angry"; // angry keeps its own red in full access, brighter but not tinted blue
      col = function (c) { var q = mix(c, FULL.c, fa ? .06 : .5), g = fa ? 1 : 1.08; if (fa) c = c === state.c ? src.c : src.c2; q = mix(c, FULL.c, fa ? .06 : .5); return [Math.min(255, q[0] * g), Math.min(255, q[1] * g), Math.min(255, q[2] * g)]; };
    }
    tgt = { src: state, mode: m, p: p, c: col(state.c), c2: col(state.c2) };
    return tgt;
  }
  var cur = Object.assign({}, DEF);
  var curC = state.c.slice(), curC2 = state.c2.slice();
  var phase = { ring: 0, sweep: 0, pulse: 0, wave: 0, ripple: 0 };
  var user = { yaw: 0, pitch: 0, vy: 0, drag: false, id: null, lx: 0, ly: 0, lt: 0, t0: 0, moved: 0 };
  var shock = { t: 1, r: RX_DEF };
  var W = 0, H = 0, R = 0;

  function rgba(c, a) { return "rgba(" + (c[0] | 0) + "," + (c[1] | 0) + "," + (c[2] | 0) + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")"; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function hueOf(c) {
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h;
    if (!d) return 0;
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; return Math.round(h < 0 ? h + 360 : h);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / .75; }
  function sgn() { return Math.random() < .5 ? -1 : 1; }
  function unit() { var z = rnd(-1, 1), t = rnd(0, TAU), s = Math.sqrt(1 - z * z); return [s * Math.cos(t), s * Math.sin(t), z]; }
  function basis(a) {
    var h = Math.abs(a[0]) < .9 ? [1, 0, 0] : [0, 1, 0];
    var u = [a[1] * h[2] - a[2] * h[1], a[2] * h[0] - a[0] * h[2], a[0] * h[1] - a[1] * h[0]];
    var l = Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
    u = [u[0] / l, u[1] / l, u[2] / l];
    var v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
    return [u, v];
  }

  /* ---------- particle cloud ---------- */
  var NB = 6, ALPHA = [.10, .18, .30, .48, .70, .95], WID = [.8, .8, 1, 1.2, 1.5, 1.9];
  var N = 0, ux, uy, uz, vx, vy, vz, ax, ay, az, th, om, rad, off, kk, sr, q2, br, fr, typ;
  var bk = [], bkN = new Int32Array(NB);
  var ribbons = [];
  var RP = 44, rxs = new Float32Array(RP + 1), rys = new Float32Array(RP + 1);

  function initParticles(n) {
    N = n;
    ux = new Float32Array(n); uy = new Float32Array(n); uz = new Float32Array(n);
    vx = new Float32Array(n); vy = new Float32Array(n); vz = new Float32Array(n);
    ax = new Float32Array(n); ay = new Float32Array(n); az = new Float32Array(n);
    th = new Float32Array(n); om = new Float32Array(n); rad = new Float32Array(n); off = new Float32Array(n);
    kk = new Float32Array(n); sr = new Float32Array(n); q2 = new Float32Array(n); br = new Float32Array(n);
    fr = new Float32Array(n); typ = new Uint8Array(n);
    bk = []; for (var b = 0; b < NB; b++) bk.push(new Float32Array(n * 4));

    var bands = [];
    for (var j = 0; j < 18; j++) {
      var a = unit(), f = basis(a);
      bands.push({ a: a, u: f[0], v: f[1], r: .5 + .5 * Math.sqrt(Math.random()), om: rnd(.15, .55) * sgn(), thick: rnd(.03, .2),
                   cl: [rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)] });
    }
    // dust and bands only: the center is left clear for the piston core
    var nBand = Math.floor(n * .32), nDust = n - nBand;
    for (var i = 0; i < n; i++) {
      var ax_, fu, o, t;
      if (i < nDust) {
        typ[i] = 0; ax_ = unit(); fu = basis(ax_);
        th[i] = rnd(0, TAU); om[i] = rnd(.2, 1.1) * sgn();
        rad[i] = 1 - .72 * Math.pow(Math.random(), 2); o = gauss() * .1;
        br[i] = .1 + .9 * Math.pow(Math.random(), 2.4); fr[i] = Math.random() < .2 ? rnd(2.5, 5) : rnd(.6, 1.6);
      } else {
        typ[i] = 1; var bd = bands[(Math.random() * bands.length) | 0];
        ax_ = bd.a; fu = [bd.u, bd.v];
        t = Math.random() < .3 ? rnd(0, TAU) : bd.cl[(Math.random() * 3) | 0] + gauss() * rnd(.25, .9);
        th[i] = ((t % TAU) + TAU) % TAU; om[i] = bd.om * rnd(.8, 1.25);
        rad[i] = bd.r * (1 + gauss() * .035); o = gauss() * bd.thick;
        br[i] = .22 + .78 * Math.pow(Math.random(), 1.7); fr[i] = rnd(.5, 1.5);
      }
      o = clamp(o, -.95, .95);
      off[i] = o; kk[i] = Math.sqrt(1 - o * o);
      ax[i] = ax_[0]; ay[i] = ax_[1]; az[i] = ax_[2];
      ux[i] = fu[0][0]; uy[i] = fu[0][1]; uz[i] = fu[0][2];
      vx[i] = fu[1][0]; vy[i] = fu[1][1]; vz[i] = fu[1][2];
      sr[i] = Math.random(); q2[i] = Math.random();
    }

    ribbons = []; ribSpawn = 0; ribCull = 0;
    for (var r = 0; r < Math.round(cur.rib); r++) ribbons.push(makeRibbon(rnd(2, 22)));
  }
  var ribSpawn = 0, ribCull = 0, RIB_MAX = 16;
  // A ribbon is born at the core, unfurls outward, lives about a minute, then breaks apart and dissolves.
  function makeRibbon(age) {
    var ra = unit(), rf = basis(ra);
    return { a: ra, u: rf[0], v: rf[1], r: rnd(.38, .9), span: rnd(1.8, 3.4), spd: rnd(.25, .7) * sgn(),
             ph: rnd(0, TAU), wob: rnd(0, TAU), off: rnd(-.25, .25), age: age || 0, life: rnd(52, 68), dis: 5, sd: (function () { var a = []; for (var i = 0; i < 11; i++) a.push(Math.random()); return a; })() };
  }
  function updateRibbons(dt) {
    var live = 0, i, rb;
    for (i = ribbons.length - 1; i >= 0; i--) {
      rb = ribbons[i]; rb.age += dt;
      if (rb.age > rb.life + rb.dis * .3) ribbons.splice(i, 1);
      else if (rb.age < rb.life - rb.dis) live++;
    }
    var want = Math.max(0, Math.min(RIB_MAX, Math.round(cur.rib)));
    ribSpawn -= dt; ribCull -= dt;
    if (live < want && ribSpawn <= 0 && ribbons.length < RIB_MAX + 4) { ribbons.push(makeRibbon(0)); ribSpawn = rnd(.25, .7); }
    else if (live > want && ribCull <= 0) {
      var old = null;
      for (i = 0; i < ribbons.length; i++) { rb = ribbons[i]; if (rb.age < rb.life - rb.dis && (!old || rb.age > old.age)) old = rb; }
      if (old) { old.dis = 2.5; old.life = old.age + old.dis; ribCull = rnd(.35, .8); } // too many for this mood: the oldest one breaks up now
    }
  }
  window.__ribbonCount = function () { return ribbons.filter(function (r) { return r.age < r.life - r.dis; }).length; };
  window.__ribbonAges = function (d) { return ribbons.map(function (r) { if (d) r.age += d; return [Math.round(r.age), Math.round(r.life)]; }); };
  window.__ribbonTotal = function () { return ribbons.length; };

  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.min(W, H) / 2 * .97;
    if (!N) initParticles(W > 520 ? 3200 : 2400);
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage); else window.addEventListener("resize", resize);

  /* ---------- the core: piston facets ---------- */
  // A ball of 80 flat tiles (each face of an icosahedron split in four). The tiles never bend: they only slide in and
  // out along their own normals, pushed by Atlas's voice, its mood and taps. Thinking and scanning send a raised band round.
  function norm(a) { var l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function rotYX(v, a, b) { var ca = Math.cos(a), sa = Math.sin(a), x = v[0] * ca + v[2] * sa, z = -v[0] * sa + v[2] * ca, cb = Math.cos(b), sb = Math.sin(b); return [x, v[1] * cb - z * sb, v[1] * sb + z * cb]; }
  var TILES = (function () {
    var P = (1 + Math.sqrt(5)) / 2, V = [], F = [], out = [], i, j, k;
    [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) { V.push(norm([0, a, b * P]), norm([a, b * P, 0]), norm([b * P, 0, a])); }); });
    function d(a, b) { return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2])); }
    for (i = 0; i < 12; i++) for (j = i + 1; j < 12; j++) for (k = j + 1; k < 12; k++) if (d(V[i], V[j]) < 1.2 && d(V[j], V[k]) < 1.2 && d(V[i], V[k]) < 1.2) F.push([V[i], V[j], V[k]]);
    F.forEach(function (f) {
      function G(a, b) { var c = 2 - a - b; return norm([(f[0][0] * c + f[1][0] * a + f[2][0] * b) / 2, (f[0][1] * c + f[1][1] * a + f[2][1] * b) / 2, (f[0][2] * c + f[1][2] * a + f[2][2] * b) / 2]); }
      // four tiles per face: three corner tiles and the middle one
      out.push([G(0, 0), G(1, 0), G(0, 1)], [G(1, 0), G(2, 0), G(1, 1)], [G(0, 1), G(1, 1), G(0, 2)], [G(1, 0), G(1, 1), G(0, 1)]);
    });
    return out.map(function (t) {
      var c = norm([t[0][0] + t[1][0] + t[2][0], t[0][1] + t[1][1] + t[2][1], t[0][2] + t[1][2] + t[2][2]]);
      // shrink each tile toward its middle so thin gaps show between tiles
      return { c: c, v: t.map(function (q) { return [c[0] + (q[0] - c[0]) * .88, c[1] + (q[1] - c[1]) * .88, c[2] + (q[2] - c[2]) * .88]; }), ext: 0, pl: 0, q: Math.random() };
    });
  })();
  var coreA = rnd(0, TAU);

  // How loud Atlas is right now, 0 to 1: the real speech clip when the voice is on, the microphone while it hears you,
  // otherwise a made-up syllable rhythm while a reply streams in, so Speaking still moves without sound.
  var voice = { level: 0, sim: 0, tgt: 0, timer: 0, on: false };
  function updateVoice(dt) {
    var VO = window.AtlasVoice, TK = window.AtlasTalk, out = null, mic = 0;
    try { out = VO && VO.level ? VO.level() : null; mic = TK && TK.level ? TK.level() : 0; } catch (e) { out = null; }
    var simOn = out === null && (state.id === "speaking" || (state.id === "listening" && !(TK && TK.on)));
    if (simOn) {
      voice.timer -= dt;
      if (voice.timer <= 0) {
        voice.on = !voice.on;
        var sp = state.id === "speaking";
        if (voice.on) { voice.tgt = sp ? rnd(.55, 1) : rnd(.15, .55); voice.timer = rnd(.09, .28); }
        else { voice.tgt = sp ? rnd(0, .15) : 0; voice.timer = Math.random() < .12 ? rnd(.4, .9) : rnd(.04, .14); }
      }
    } else voice.tgt = 0;
    var want = Math.max(out === null ? voice.tgt : out, mic * .8);
    voice.level += (want - voice.level) * (1 - Math.exp(-dt * 22));
  }
  // Seven bands, each pointing a different way through the ball, re-rolled every syllable. Their size follows the voice.
  var VF = { F: [2, 3, 4, 5, 6.5, 8, 10], dir: [], b: [], bt: [], ph: [], rt: 0 };
  for (var vk = 0; vk < 7; vk++) { VF.dir.push(unit()); VF.b.push(0); VF.bt.push(0); VF.ph.push(rnd(0, TAU)); }
  function updateBands(dt) {
    VF.rt -= dt;
    if (VF.rt <= 0) { VF.rt = rnd(.06, .16); for (var k = 0; k < 7; k++) VF.bt[k] = Math.random() * (cur.wAmp * .55 + voice.level * .42) / (1 + k * .35); }
    for (var j = 0; j < 7; j++) { VF.b[j] += (VF.bt[j] - VF.b[j]) * (1 - Math.exp(-dt * 14)); VF.ph[j] += dt * (j % 2 ? 1 : -1) * (.4 + cur.wSpd * .25 + j * .05); }
  }
  function field(p, amp) { var d = 0; for (var k = 0; k < 7; k++) { var D = VF.dir[k]; d += VF.b[k] * Math.sin(VF.F[k] * 1.6 * (D[0] * p[0] + D[1] * p[1] + D[2] * p[2]) + VF.ph[k]); } return d * amp; }
  function glowDisc(r, stops) { var g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); }

  function drawCore(dt, c, c2, gl, Sc, cy, sy, cp, sp, breathe, sq, sk, rx, rxb, jit, pulse) {
    updateVoice(dt); updateBands(dt);
    coreA += dt * (.2 + cur.spin * .5) * .8;
    var cb = .55 + .3 * Math.sin(coreA * .37), cA = Math.cos(coreA), sA = Math.sin(coreA), cB = Math.cos(cb), sB = Math.sin(cb);
    function P(v, s) { // spin the tile point with the core, then with the whole hologram, then project
      var x = v[0] * cA + v[2] * sA, z0 = -v[0] * sA + v[2] * cA, y = v[1] * cB - z0 * sB, z = v[1] * sB + z0 * cB;
      x *= s; y *= s; z *= s;
      var X = x * cy + z * sy, Z1 = -x * sy + z * cy, Y = y * cp - Z1 * sp, Z = y * sp + Z1 * cp, f = 1 / (1 - Z * .22);
      return [X * f * Sc, Y * f * Sc * sq, Z];
    }
    var s = .19 * breathe, hide = clamp((cur.gap - .34) * 1.4, 0, .8), amp = 1 + Math.max(0, rx.flash) * sk * 1.6;
    var hot = mix(c2, [255, 255, 255], .6), bright = mix(c2, [255, 255, 255], .3), rods = new Path2D(), k, v;
    glowDisc(s * Sc * 1.9, [[0, rgba(c, .14 * gl)], [.6, rgba(c, .05 * gl)], [1, rgba(c, 0)]]);
    if (Math.random() < dt * (.6 + cur.pulse)) TILES[(Math.random() * TILES.length) | 0].pl = .3 + cur.pAmp * 2;
    var dec = Math.exp(-dt * 2.5), ease = 1 - Math.exp(-dt * 20);
    for (k = 0; k < TILES.length; k++) {
      var tl = TILES[k], n = tl.c;
      tl.pl *= dec;
      var tgt = field(n, amp) * 1.8 + tl.pl * .4 - cur.squash * .6 + rxb * 3 + (jit ? gauss() * jit * 6 : 0);
      if (cur.sweep > .02) { var da = Math.atan2(n[0], n[2]) - phase.sweep; da -= TAU * Math.round(da / TAU); tgt += cur.sweep * .35 * Math.exp(-da * da * 30); }
      tl.ext += (tgt - tl.ext) * ease;
      if (tl.q < hide || (cur.flicker > .01 && Math.random() < cur.flicker * .2)) continue;
      var off = tl.ext * .3, pts = [], base = [];
      for (v = 0; v < 3; v++) {
        var q = tl.v[v], p = P([q[0] + n[0] * off, q[1] + n[1] * off, q[2] + n[2] * off], s);
        if (jit) { p[0] += gauss() * jit * R * .4; p[1] += gauss() * jit * R * .4; }
        pts.push(p);
        if (Math.abs(off) > .015) base.push(P(q, s));
      }
      var zc = (pts[0][2] + pts[1][2] + pts[2][2]) / 3, dA = .15 + .85 * clamp((zc / s + 1) / 2, 0, 1), en = clamp(tl.ext * 3, 0, 1);
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]); ctx.lineTo(pts[2][0], pts[2][1]); ctx.closePath();
      ctx.fillStyle = rgba(mix(c, c2, en), (.03 + en * .32) * gl * dA); ctx.fill();
      ctx.strokeStyle = rgba(mix(c, bright, .3 + en * .7), (.35 + .6 * en) * gl * dA); ctx.lineWidth = 1; ctx.stroke();
      if (base.length) for (v = 0; v < 3; v++) { rods.moveTo(base[v][0], base[v][1]); rods.lineTo(pts[v][0], pts[v][1]); }
    }
    ctx.strokeStyle = rgba(c, .22 * gl); ctx.lineWidth = 1; ctx.stroke(rods);
    // a small hot heart inside the ball
    var hr = R * (.035 + cur.pAmp * pulse * .2 + voice.level * .02);
    glowDisc(hr * 3.2, [[0, rgba(hot, .4 * gl)], [.35, rgba(c, .13 * gl)], [1, rgba(c, 0)]]);
    glowDisc(hr, [[0, rgba([255, 255, 255], .76)], [.5, rgba(hot, .56)], [1, rgba(c2, 0)]]);
  }
  window.__voiceLevel = function () { return voice.level; };

  /* ---------- drawing ---------- */
  function drawRibbons(dt, c, c2, gl, Sc, cy, sy, cp, sp, breathe, sq) {
    var gA = Math.min(1, gl);
    var cols = [rgba(c, 1), rgba(mix(c, c2, .35), 1), rgba(mix(c, c2, .75), 1), rgba(mix(c2, [255, 255, 255], .4), 1)];
    var alphas = [.10, .22, .45, .8], widths = [1, 1.4, 1.9, 2.4];
    for (var q = 0; q < ribbons.length; q++) {
      var rb = ribbons[q];
      rb.ph += dt * rb.spd * (.3 + cur.spin * .6 + cur.orbit * .6);
      var grow = Math.min(1, rb.age / 3), ga = grow * grow * (3 - 2 * grow), dstart = rb.life - rb.dis, NS = 11, SP = 4, dd = [];
      // each piece starts to come apart at its own moment, in random order, over about half of the dissolve time
      for (var sg = 0; sg < NS; sg++) { var dv = clamp((rb.age - dstart - rb.sd[sg] * rb.dis * .5) / (rb.dis * .5), 0, 1); dd.push(dv * dv * (3 - 2 * dv)); }
      for (var j = 0; j <= RP; j++) {
        var u = j / RP, t = rb.ph + u * rb.span, co = Math.cos(t), si = Math.sin(t);
        var o = rb.off + .1 * Math.sin(j * .22 + phase.wave * .3 + rb.wob), k = Math.sqrt(1 - o * o);
        var x = k * (co * rb.u[0] + si * rb.v[0]) + o * rb.a[0];
        var y = k * (co * rb.u[1] + si * rb.v[1]) + o * rb.a[1];
        var z = k * (co * rb.u[2] + si * rb.v[2]) + o * rb.a[2];
        var gl2 = clamp(grow * 1.7 - u * .7, 0, 1), ge = gl2 * gl2 * (3 - 2 * gl2), sdi = dd[Math.min(NS - 1, (j / SP) | 0)];
        var rr = rb.r * breathe * (1 + .05 * Math.sin(2.4 * t + phase.wave * .4)) * (.04 + .96 * ge) * (1 + .07 * sdi); // pieces drift gently outward as one
        var px = x * rr, py = y * rr, pz = z * rr;
        var X = px * cy + pz * sy, Z1 = -px * sy + pz * cy, Y = py * cp - Z1 * sp, Z = py * sp + Z1 * cp, f = 1 / (1 - Z * .22);
        rxs[j] = X * f * Sc; rys[j] = Y * f * Sc * sq;
      }
      for (var sgi = 0; sgi < NS; sgi++) {
        var dsg = dd[sgi], keep = ga * Math.pow(1 - dsg, 1.3);
        if (keep <= .01) continue;
        var cg = Math.min(3, ((sgi * 4) / NS) | 0);
        var fa = sgi * SP + SP * .45 * dsg, fb = (sgi + 1) * SP - SP * .45 * dsg; // the piece shrinks toward its middle, so gaps open between pieces
        var ia = Math.floor(fa), ib = Math.ceil(fb), x0 = rxs[ia] + (rxs[Math.min(RP, ia + 1)] - rxs[ia]) * (fa - ia), y0 = rys[ia] + (rys[Math.min(RP, ia + 1)] - rys[ia]) * (fa - ia);
        ctx.beginPath(); ctx.moveTo(x0, y0);
        for (var m = ia + 1; m < ib; m++) ctx.lineTo(rxs[m], rys[m]);
        var lb = Math.floor(fb), x1 = rxs[lb] + (rxs[Math.min(RP, lb + 1)] - rxs[lb]) * (fb - lb), y1 = rys[lb] + (rys[Math.min(RP, lb + 1)] - rys[lb]) * (fb - lb);
        ctx.lineTo(x1, y1);
        ctx.strokeStyle = rgba(c, alphas[cg] * .22 * gA * keep); ctx.lineWidth = widths[cg] * 4.5 * (1 - .3 * dsg); ctx.stroke();
        ctx.strokeStyle = cols[cg].replace(/[\d.]+\)$/, (alphas[cg] * gA * keep).toFixed(3) + ")"); ctx.lineWidth = widths[cg] * (1 - .3 * dsg); ctx.stroke();
        if (dsg > .05 && dsg < .95) { // a faint speck or two comes off as it fades
          ctx.fillStyle = rgba(c2, (1 - dsg) * .4 * gA);
          var mi = (sgi * SP + 2) | 0;
          ctx.beginPath(); ctx.arc(rxs[mi] + gauss() * dsg * R * .03, rys[mi] + gauss() * dsg * R * .03, 1 + Math.random(), 0, TAU); ctx.fill();
        }
      }
    }
  }

  function draw(dt) {
    var rx = shock.r, sk = 0, rxp = 0, rxb = 0, rxrr = 0;
    if (shock.t < 1) {
      if (rx.mode) { var ev = rx.mode(shock.t, rx); sk = ev.sk; rxb = ev.b; rxrr = ev.rr; }
      else {
        var rxx = shock.t * rx.beats, rxloc = rxx - Math.floor(rxx);
        sk = Math.pow(1 - rxloc, rx.ex) * (1 - shock.t * rx.fade); rxp = rxloc; rxb = rx.bump * sk * sk;
        var rxte = 1 - (1 - rxp) * (1 - rxp); rxrr = .06 + (rx.reach - .06) * (rx.dir > 0 ? rxte : 1 - rxte);
      }
    }
    var jit = reduce ? 0 : cur.jit + rx.shake * sk, fl = reduce ? 0 : cur.flicker + rx.flick * sk, gl = cur.glow * (1 - rx.dim * sk), c = curC, c2 = curC2;
    if (rx.heat && sk > .01) { c = mix(c, [255, 255, 255], .5 * rx.heat * sk); c2 = mix(c2, [255, 255, 255], .7 * rx.heat * sk); }
    var pulse = .5 + .5 * Math.sin(phase.pulse);
    var Sc = R * .92, breathe = 1 + cur.pAmp * (pulse - .5) + rxb, sq = 1 - cur.squash - rx.squash * sk * sk;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2 + (jit ? (Math.random() - .5) * jit * R * 1.2 : 0), H / 2 + (jit ? (Math.random() - .5) * jit * R * 1.2 : 0));
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (fl > .01 && Math.random() < .22) ? 1 - fl * (.3 + Math.random() * .6) : 1;
    ctx.lineCap = "round"; ctx.lineJoin = "round";

    // ambient glow
    var g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, rgba(c, .22 * gl + rx.glow * sk)); g.addColorStop(.5, rgba(c, .07 * gl)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();

    // soft sweep wedge
    // beam: 0 keeps the sweep on the inner core's tiles only (no wedge, no lit sweep through the particle cloud)
    var sweepOn = cur.sweep * cur.beam > .02;
    if (sweepOn && ctx.createConicGradient) {
      var cg = ctx.createConicGradient(phase.sweep, 0, 0);
      cg.addColorStop(0, rgba(c, 0)); cg.addColorStop(.78, rgba(c, 0)); cg.addColorStop(1, rgba(c, .24 * cur.sweep * cur.beam * gl));
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, R * .95, 0, TAU); ctx.fill();
    }

    // global rotation
    var gy = phase.ring * .5 + user.yaw, gp = .42 + .18 * Math.sin(phase.ring * .17) + user.pitch;
    var cy = Math.cos(gy), sy = Math.sin(gy), cp = Math.cos(gp), sp = Math.sin(gp);

    if (N) {
      // particle cloud
      var orbitMul = .35 + cur.orbit * 1.2, lenMul = .6 + cur.orbit * .9;
      var wA = cur.wAmp * 2.2, wF = cur.wFreq * .5, wP = phase.wave;
      var gapV = 1 - cur.gap * .6, gapS = cur.gap * .5;
      var ripOn = cur.ripple > .02, rho = [0, 0, 0], rA = [0, 0, 0];
      if (ripOn) {
        for (var k = 0; k < 3; k++) {
          var ph = (phase.ripple + k / 3) % 1; if (cur.rippleDir < 0) ph = 1 - ph;
          rho[k] = .1 + .95 * ph; rA[k] = cur.ripple * (cur.rippleDir > 0 ? 1 - ph : ph) * .9;
        }
      }
      bkN.fill(0);
      var shOn = sk > .01, shRho = rxrr, shA = rx.shA * sk;
      for (var i = 0; i < N; i++) {
        var t = th[i] + dt * om[i] * orbitMul;
        if (t > TAU) t -= TAU; else if (t < 0) t += TAU;
        th[i] = t;
        var r = rad[i];
        if (typ[i] === 0) {
          r += dt * cur.drift * (.15 + .5 * sr[i]) * .4;
          if (r > 1.02) r = .25 + Math.random() * .1; else if (r < .14) r = .97 + Math.random() * .04;
          rad[i] = r;
        }
        var vis = clamp((gapV - q2[i]) * 10, 0, 1);
        if (cur.pvis < .999) { vis *= clamp((cur.pvis - sr[i]) * 6 + .5, 0, 1) * (.4 + .6 * cur.pvis); }
        if (vis <= .01) continue;
        var re = r * (1 + (sr[i] - .5) * gapS) * breathe * (rx.scatter && typ[i] === 0 ? 1 + rx.scatter * sk * sk * (sr[i] + .3) : 1);
        var co = Math.cos(t), si = Math.sin(t), kq = kk[i], oq = off[i];
        var x = kq * (co * ux[i] + si * vx[i]) + oq * ax[i];
        var y = kq * (co * uy[i] + si * vy[i]) + oq * ay[i];
        var z = kq * (co * uz[i] + si * vz[i]) + oq * az[i];
        var tx = kq * (-si * ux[i] + co * vx[i]);
        var ty = kq * (-si * uy[i] + co * vy[i]);
        var tz = kq * (-si * uz[i] + co * vz[i]);
        var R2 = re * (wA ? 1 + wA * Math.sin(wF * (x + .6 * y + .4 * z) * 3 + wP) * .5 : 1);
        var px = x * R2, py = y * R2, pz = z * R2;
        var L = (.014 + .018 * sr[i]) * fr[i] * lenMul * R2;
        var qx = px - tx * L, qy = py - ty * L, qz = pz - tz * L;
        var X = px * cy + pz * sy, Z1 = -px * sy + pz * cy, Y = py * cp - Z1 * sp, Z = py * sp + Z1 * cp;
        var X2 = qx * cy + qz * sy, Z12 = -qx * sy + qz * cy, Y2 = qy * cp - Z12 * sp, Z2 = qy * sp + Z12 * cp;
        var f = 1 / (1 - Z * .22), f2 = 1 / (1 - Z2 * .22);
        var sX = X * f * Sc, sY = Y * f * Sc * sq, eX = X2 * f2 * Sc, eY = Y2 * f2 * Sc * sq;
        if (jit) { var jx = (Math.random() - .5) * jit * R * .5, jy = (Math.random() - .5) * jit * R * .5; sX += jx; eX += jx; sY += jy; eY += jy; }
        var b = br[i] * (.35 + .65 * (Z + 1) * .5) * vis;
        if (sweepOn) {
          var d = phase.sweep - Math.atan2(sY, sX); d -= TAU * Math.floor(d / TAU);
          var swb = cur.sweep * cur.beam;
          b = b * (1 - .3 * swb) + swb * Math.exp(-d * 2.4) * .9 * vis;
        }
        if (ripOn) {
          for (var kk2 = 0; kk2 < 3; kk2++) { var dd = (re - rho[kk2]) / .07; b += rA[kk2] * Math.exp(-dd * dd); }
        }
        if (shOn) { var ds = (re - shRho) / rx.width; b += shA * Math.exp(-ds * ds); }
        b *= gl;
        if (b < .03) continue;
        var bi = Math.min(NB - 1, (b * NB) | 0), arr = bk[bi], n4 = bkN[bi] * 4;
        arr[n4] = sX; arr[n4 + 1] = sY; arr[n4 + 2] = eX; arr[n4 + 3] = eY; bkN[bi]++;
      }
      var cols = [mix(c, [0, 0, 0], .25), c, c, mix(c, c2, .45), c2, mix(c2, [255, 255, 255], .55)];
      for (var bb = 0; bb < NB; bb++) {
        var cnt = bkN[bb]; if (!cnt) continue;
        var arr2 = bk[bb];
        ctx.beginPath();
        for (var s = 0; s < cnt; s++) { var o4 = s * 4; ctx.moveTo(arr2[o4], arr2[o4 + 1]); ctx.lineTo(arr2[o4 + 2], arr2[o4 + 3]); }
        if (bb >= 4) { ctx.strokeStyle = rgba(cols[bb], .09); ctx.lineWidth = WID[bb] * 4; ctx.stroke(); }
        ctx.strokeStyle = rgba(cols[bb], ALPHA[bb]); ctx.lineWidth = WID[bb]; ctx.stroke();
      }
      updateRibbons(dt);
      drawRibbons(dt, c, c2, gl, Sc, cy, sy, cp, sp, breathe, sq);
    }

    drawCore(dt, c, c2, gl, Sc, cy, sy, cp, sp, breathe, sq, sk, rx, rxb, jit, pulse);
    if (sk > .01 && rx.ring > 0) { ctx.beginPath(); ctx.arc(0, 0, rxrr * Sc, 0, TAU); ctx.strokeStyle = rgba(c2, rx.ring * sk); ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.restore();
  }

  /* ---------- state + readout ---------- */
  var sayTimer = 0;
  function say(text, instant) {
    clearInterval(sayTimer);
    if (instant || reduce) { sayEl.textContent = text; return; }
    var n = 0; sayEl.textContent = "";
    sayTimer = setInterval(function () { n++; sayEl.textContent = text.slice(0, n); if (n >= text.length) clearInterval(sayTimer); }, 16);
  }
  function setState(id, text, instant) {
    var s = STATES.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    state = s;
    tgt = null;
    nameEl.textContent = s.label;
    var kindLabel = s.kind.charAt(0).toUpperCase() + s.kind.slice(1);
    kindEl.textContent = kindLabel;
    tlEl.textContent = "Mode / " + kindLabel;
    var chips = document.querySelectorAll(".chip");
    for (var i = 0; i < chips.length; i++) chips[i].setAttribute("aria-pressed", chips[i].dataset.id === id ? "true" : "false");
    showTab(s.kind);
    if (!instant) {
      var act = document.querySelector('.chip[aria-pressed="true"]');
      if (act && act.scrollIntoView) { try { act.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) {} }
    }
    say(text || s.text, instant);
  }

  var timers = [];
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  var autoTimer = 0, autoIdx = 0;
  function stopAuto() { clearInterval(autoTimer); autoTimer = 0; autoBtn.setAttribute("aria-pressed", "false"); autoBtn.textContent = "Auto cycle"; }
  autoBtn.addEventListener("click", function () {
    clearTimers();
    if (autoTimer) { stopAuto(); return; }
    autoIdx = STATES.indexOf(state);
    autoBtn.setAttribute("aria-pressed", "true"); autoBtn.textContent = "Stop cycle";
    autoIdx = (autoIdx + 1) % STATES.length; setState(STATES[autoIdx].id);
    autoTimer = setInterval(function () { autoIdx = (autoIdx + 1) % STATES.length; setState(STATES[autoIdx].id); }, 4500);
  });

  var controls = el("controls");
  var tabBtns = document.querySelectorAll(".tab");
  function showTab(k) {
    controls.dataset.tab = k;
    Array.prototype.forEach.call(tabBtns, function (t) { t.setAttribute("aria-selected", t.dataset.tab === k ? "true" : "false"); });
  }
  Array.prototype.forEach.call(tabBtns, function (t) { t.addEventListener("click", function () { showTab(t.dataset.tab); }); });

  STATES.forEach(function (s) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.dataset.id = s.id; b.setAttribute("aria-pressed", "false");
    b.style.setProperty("--dot-rgb", s.c.join(" "));
    b.innerHTML = '<span class="dot" aria-hidden="true"></span><span class="lbl"></span>';
    b.querySelector(".lbl").textContent = s.label;
    b.addEventListener("click", function () {
      stopAuto(); clearTimers();
      if (s.id === "limp") setLimp(state !== s); // the Limp chip previews limp mode: emotions you pick next show their limp versions
      if (s.id === "full") setFull(state !== s); // and the Full access chip previews full access mode the same way
      setState(state === s ? "neutral" : s.id);
    });
    (s.kind === "emotion" ? emoEl : s.kind === "task" ? taskEl : sysEl).appendChild(b);
  });

  /* ---------- loop ---------- */
  var last = performance.now(), lastUI = 0, frames = 0, fpsT = last, fps = 60;
  function updateUI() {
    var ac = state.id === "offline" ? curC : limpOn ? LIMP.c : fullOn && state.id !== "rest" && state.id !== "angry" ? FULL.c : curC; // in a mode the words and borders keep the mode's colour whatever the emotion
    root.style.setProperty("--accent-rgb", (ac[0] | 0) + " " + (ac[1] | 0) + " " + (ac[2] | 0));
    trEl.textContent = "Hue " + hueOf(curC) + "°";
    var out = clamp(cur.glow / 1.35, 0, 1), tempo = cur.pulse * 60, rpm = Math.abs(cur.spin) * 9.55;
    var stab = clamp(1 - (reduce ? 0 : cur.jit * 40 + cur.flicker * .8), 0, 1);
    var vals = [Math.round(out * 100) + "%", Math.round(tempo) + " bpm", Math.round(rpm) + " rpm", Math.round(stab * 100) + "%"];
    var bars = [out, clamp(cur.pulse / 3, 0, 1), clamp(cur.spin / 2, 0, 1), stab];
    for (var i = 0; i < 4; i++) { mv[i].textContent = vals[i]; mb[i].style.width = (bars[i] * 100).toFixed(1) + "%"; }
  }
  function frame(now) {
    var raw = Math.min(.05, (now - last) / 1000); last = now;
    var dt = raw * motion, k = 1 - Math.exp(-raw * 3.2);
    var T = withBeat(target()), beamWas = cur.beam;
    for (var i = 0; i < KEYS.length; i++) { var key = KEYS[i]; cur[key] += (T.p[key] - cur[key]) * k; }
    // The beam switches off at once and only comes back once a fading sweep is gone, so a beat never flashes the wedge.
    if (T.p.beam < beamWas) cur.beam = T.p.beam; else if (T.p.sweep < .02 && cur.sweep > .02) cur.beam = beamWas;
    for (var j = 0; j < 3; j++) { curC[j] += (T.c[j] - curC[j]) * k; curC2[j] += (T.c2[j] - curC2[j]) * k; }
    if (!user.drag) phase.ring += dt * cur.spin; phase.sweep += dt * cur.sweepSpd; phase.pulse += dt * cur.pulse * TAU;
    phase.wave += dt * cur.wSpd; phase.ripple += dt * .45;
    if (!user.drag) { user.yaw += user.vy * raw; user.vy *= Math.exp(-raw * 2.2); user.pitch *= Math.exp(-raw * .9); }
    if (shock.t < 1) shock.t = Math.min(1, shock.t + raw / shock.r.dur);
    if (W) draw(dt);
    frames++;
    if (now - fpsT > 500) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; brEl.textContent = "FPS " + fps; }
    if (now - lastUI > 80) { lastUI = now; updateUI(); }
    requestAnimationFrame(frame);
  }

  /* ---------- touch and mouse interaction ---------- */
  var tipShown = true;
  function hideTip() { if (tipShown) { tipShown = false; tipEl.classList.add("gone"); } }
  function tap() {
    var rxn = RX[state.id] || RX_DEF;
    shock.r = rxn; shock.t = 0; hideTip();
    if (rxn.kick) user.vy += rxn.kick * (Math.random() < .5 ? -1 : 1);
    if (rxn.tilt) user.pitch = clamp(user.pitch + rxn.tilt, -1.2, 1.2);
    try { if (navigator.vibrate) navigator.vibrate(rxn.buzz); } catch (x) {}
  }
  canvas.addEventListener("pointerdown", function (e) {
    if (user.drag) return;
    user.drag = true; user.id = e.pointerId; user.lx = e.clientX; user.ly = e.clientY;
    user.moved = 0; user.t0 = performance.now(); user.lt = user.t0; user.vy = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch (x) {}
    stage.classList.add("drag");
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!user.drag || e.pointerId !== user.id) return;
    var dx = e.clientX - user.lx, dy = e.clientY - user.ly;
    user.lx = e.clientX; user.ly = e.clientY;
    user.moved += Math.abs(dx) + Math.abs(dy);
    if (user.moved > 8) hideTip();
    var k = 3.2 / Math.max(120, R);
    user.yaw += dx * k;
    user.pitch = clamp(user.pitch - dy * k, -1.2, 1.2);
    var now = performance.now(), dtm = Math.max(8, now - user.lt); user.lt = now;
    user.vy = user.vy * .6 + (dx * k / (dtm / 1000)) * .4;
  });
  function endDrag(e) {
    if (!user.drag || e.pointerId !== user.id) return;
    user.drag = false; stage.classList.remove("drag");
    if (performance.now() - user.lt > 80) user.vy = 0;
    if (e.type === "pointerup" && user.moved < 8 && performance.now() - user.t0 < 400) tap();
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);


  function tickClock() {
    try { clockEl.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch (e) {}
  }
  tickClock(); setInterval(tickClock, 1000);

  setState("neutral", "Connecting.", true);
  resize(); updateUI();
  requestAnimationFrame(frame);

  /* ---------- heartbeat: sweep + tide for the whole beat ---------- */
  // While a heartbeat runs, a band of raised tiles circles the inner core (sweep, no beam) and ripples roll through the
  // particle field: inward while Atlas looks and reflects, outward while it decides and acts. The sweep speeds up each step.
  // It is laid over whatever state the core is in, tinted toward Atlas orange; the core eases in and back out by itself.
  var BEAT_C = [255, 120, 30], BEAT_C2 = [255, 210, 140], BEAT_STEPS = ["observe", "think", "decide", "act", "reflect"];
  var beatFx = null, beatOut = null;
  function beat(step) {
    if (step == null || step === false) { beatFx = null; beatOut = null; return; }
    var i = typeof step === "number" ? step : BEAT_STEPS.indexOf(step === "curiosity" ? "act" : step);
    if (i < 0) i = 0;
    var out = i === 2 || i === 3;
    beatFx = { t: out ? .8 : .55, p: { sweep: 1.1, beam: 0, sweepSpd: [1.3, 1.7, 2.4, 3.4, 1.1][i], ripple: i === 1 ? .55 : 1, rippleDir: out ? 1 : -1, glow: i === 3 ? 1.2 : 1, drift: out ? .25 : -.2 } };
    beatOut = null;
  }
  function withBeat(T) {
    if (!beatFx || T.id === "offline") return T;
    if (beatOut && beatOut.src === T) return beatOut;
    var p = Object.assign({}, T.p, beatFx.p);
    p.glow = Math.max(T.p.glow, beatFx.p.glow);
    beatOut = { src: T, id: T.id, p: p, c: mix(T.c, BEAT_C, beatFx.t), c2: mix(T.c2, BEAT_C2, beatFx.t) };
    return beatOut;
  }

  function setFull(v) { v = !!v; if (v === fullOn) return; fullOn = v; tgt = null; }
  function setLimp(v) {
    v = !!v; if (v === limpOn) return;
    limpOn = v; tgt = null;
  }
  window.AtlasHolo = {
    STATES: STATES,
    setLimp: setLimp,
    setFull: setFull,
    isLimp: function () { return limpOn; },
    setState: setState,
    beat: beat, // beat("observe" | "think" | "decide" | "act" | "reflect" | 0-4) during a heartbeat, beat(null) when it ends
    beating: function () { return !!beatFx; },
    getId: function () { return state.id; },
    stopAuto: function () { stopAuto(); clearTimers(); },
    isEmotion: function (id) { return STATES.some(function (s) { return s.kind === "emotion" && s.id === id; }); },
    exists: function (id) { return STATES.some(function (s) { return s.id === id; }); }
  };
})();
