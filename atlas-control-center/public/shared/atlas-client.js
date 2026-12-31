/* Atlas client. Shared by the control center and the phone app.
   Talks to the control center API, keeps one live event stream open, and can drive the hologram. */
(function () {
  "use strict";
  var listeners = {};
  function on(name, fn) { (listeners[name] = listeners[name] || []).push(fn); }
  function fire(name, data) { (listeners[name] || []).forEach(function (f) { try { f(data); } catch (e) { console.error(e); } }); }

  var C = {
    on: on, link: null, online: false, busy: false, model: "", models: [], idle: "neutral", defaultModel: "",
    history: [], pings: [], reservations: [], authed: null, local: false, device: null
  };

  function api(path, opts) {
    opts = opts || {};
    opts.credentials = "same-origin"; opts.cache = "no-store";
    if (opts.body && typeof opts.body !== "string") {
      opts.body = JSON.stringify(opts.body); opts.headers = { "Content-Type": "application/json" }; opts.method = opts.method || "POST";
    }
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) fire("unauthorized");
        if (!r.ok) { var e = new Error(j.error || ("Error " + r.status)); e.status = r.status; e.data = j; throw e; }
        return j;
      });
    });
  }
  // Receipts: what a reply really did, as chips under it (from the server's tool results). When a message has them, the
  // server's own fact lines ("(Changed: ...)", "(Waiting for your approval ...)") are left out of the text shown.
  var FACT = /\(\s*(?:Changed:|Waiting for your approval)[^()]*(?:\([^()]*\)[^()]*)*\)/gi;
  C.shownText = function (m) { var t = String((m && m.text) || ""); return m && m.receipts && m.receipts.length ? t.replace(FACT, "").replace(/\n{3,}/g, "\n\n").trim() : t; };
  C.receipts = function (wrap, m) {
    var old = wrap.querySelector(".receipts"); if (old) old.remove();
    if (!m || !m.receipts || !m.receipts.length) return;
    var box = document.createElement("div"); box.className = "receipts"; box.setAttribute("aria-label", "What Atlas did");
    m.receipts.forEach(function (r) {
      var c = document.createElement("span"); c.className = "receipt " + (r.kind === "waiting" ? "waiting" : "done");
      var i = document.createElement("i"); i.setAttribute("aria-hidden", "true"); i.textContent = r.kind === "waiting" ? "…" : "✓";
      c.appendChild(i); c.appendChild(document.createTextNode((r.kind === "waiting" ? "Waiting for your OK: " : "") + r.text));
      // Something Atlas did without asking: one tap says it was wrong, which takes a level of trust away (trust.js).
      if (r.act) {
        var w = document.createElement("button"); w.type = "button"; w.className = "receipt-wrong"; w.textContent = r.wrong ? "Marked as wrong" : "That was wrong"; w.disabled = !!r.wrong;
        w.addEventListener("click", function () { w.disabled = true; C.api("/api/trust/wrong", { body: { id: r.act } }).then(function () { r.wrong = true; w.textContent = "Marked as wrong"; }).catch(function (e) { w.textContent = e.message; }); });
        c.appendChild(w);
      }
      box.appendChild(c);
    });
    var txt = wrap.querySelector(".txt"); if (txt && txt.nextSibling) wrap.insertBefore(box, txt.nextSibling); else wrap.appendChild(box);
  };
  // Answer buttons inside the chat for a question or approval a reply asked (the same card also goes to the phone).
  // Answered here or anywhere else, every copy updates.
  C.askButtons = function (wrap, m) {
    var old = wrap.querySelector(".askrow"); if (old) old.remove();
    if (!m || !m.ask || !m.ask.length) return;
    var box = document.createElement("div"); box.className = "askrow";
    m.ask.forEach(function (a) {
      var p = (C.pings || []).find(function (x) { return x.id === a.id; }) || { id: a.id, options: a.options, status: "open" };
      var row = document.createElement("div"); row.className = "askopts"; row.dataset.ping = a.id;
      if (p.status !== "open") { var d = document.createElement("span"); d.className = "askdone"; d.textContent = p.answer ? "You answered: " + p.answer : "Answered"; row.appendChild(d); }
      else (p.options || a.options || []).forEach(function (opt, i) {
        var b = document.createElement("button"); b.type = "button"; b.className = "askbtn" + (i === 0 ? " first" : ""); b.textContent = opt;
        b.addEventListener("click", function () {
          [].forEach.call(row.querySelectorAll("button"), function (x) { x.disabled = true; });
          C.api("/api/pings/" + a.id + "/answer", { body: { choice: opt } }).catch(function (e) { [].forEach.call(row.querySelectorAll("button"), function (x) { x.disabled = false; }); alert(e.message); });
        });
        row.appendChild(b);
      });
      box.appendChild(row);
    });
    var rate = wrap.querySelector(".rate"); if (rate) wrap.insertBefore(box, rate); else wrap.appendChild(box);
    wrap._ask = m;
  };
  // A live status row at the bottom of the chat while Atlas works ("Using Google Calendar.", "Double-checking...").
  C.liveStatus = function (logEl, scroll) {
    var row = null, timer = null;
    function show(text) {
      if (!row) { row = document.createElement("div"); row.className = "livestatus"; row.setAttribute("role", "status"); row.innerHTML = '<span class="ls-dot" aria-hidden="true"></span><span class="ls-t"></span>'; }
      row.querySelector(".ls-t").textContent = text;
      if (row.parentNode !== logEl || logEl.lastChild !== row) logEl.appendChild(row);
      if (scroll) scroll();
    }
    function hide() { clearTimeout(timer); if (row && row.parentNode) row.parentNode.removeChild(row); }
    on("start", function () { clearTimeout(timer); timer = setTimeout(function () { show("Thinking..."); }, 400); });
    on("working", function (d) { if (d && d.text) { clearTimeout(timer); show(String(d.text).slice(0, 120)); } });
    on("delta", function (d) { if (d && d.text && String(d.text).replace(/^\s*\[state:[a-z]+\]\s*/i, "").trim()) hide(); });
    on("done", hide); on("failed", hide); on("cleared", hide); on("history", hide);
  };
  on("pings", function () { [].forEach.call(document.querySelectorAll(".askrow"), function (box) { var w = box.closest(".msg"); if (w && w._ask) C.askButtons(w, w._ask); }); });
  on("pingupdate", function (p) {
    [].forEach.call(document.querySelectorAll('.askopts[data-ping="' + p.id + '"]'), function (row) { var w = row.closest(".msg"); if (w && w._ask) C.askButtons(w, w._ask); });
  });
  // Good reply / bad reply buttons under an Atlas message. Ratings become training examples on the PC.
  C.rateBar = function (wrap, m) {
    if (!m || !m.id || m.role !== "assistant" || wrap.querySelector(".rate")) return;
    var bar = document.createElement("div"); bar.className = "rate";
    var good = document.createElement("button"), bad = document.createElement("button"), note = document.createElement("span");
    good.type = bad.type = "button"; good.textContent = "Good reply"; bad.textContent = "Bad reply"; note.className = "rnote";
    good.setAttribute("aria-label", "Mark this reply as good"); bad.setAttribute("aria-label", "Mark this reply as bad");
    var cur = m.rating || "", form = null;
    function paint() { good.setAttribute("aria-pressed", cur === "good" ? "true" : "false"); bad.setAttribute("aria-pressed", cur === "bad" ? "true" : "false"); note.textContent = cur === "bad" && m.better ? "Correction saved" : ""; }
    function send(r, better) {
      return api("/api/rate", { body: { id: m.id, rating: r, better: better || "" } }).then(function () { cur = r; m.rating = r; m.better = better || undefined; paint(); }).catch(function (e) { note.textContent = e.message; });
    }
    function closeForm() { if (form) { form.remove(); form = null; } }
    good.addEventListener("click", function () { closeForm(); send(cur === "good" ? "" : "good"); });
    bad.addEventListener("click", function () {
      if (cur === "bad") { closeForm(); send(""); return; }
      send("bad").then(function () {
        if (form) return;
        form = document.createElement("div"); form.className = "rform";
        var ta = document.createElement("textarea"); ta.rows = 3; ta.maxLength = 4000; ta.placeholder = "Optional: what should Atlas have said?"; ta.setAttribute("aria-label", "What Atlas should have said");
        var row = document.createElement("div"); row.className = "rrow";
        var save = document.createElement("button"); save.type = "button"; save.textContent = "Save correction";
        var skip = document.createElement("button"); skip.type = "button"; skip.textContent = "Skip";
        save.addEventListener("click", function () { var t = ta.value.trim(); closeForm(); if (t) send("bad", t); });
        skip.addEventListener("click", closeForm);
        row.appendChild(save); row.appendChild(skip); form.appendChild(ta); form.appendChild(row); wrap.appendChild(form);
      });
    });
    bar.appendChild(good); bar.appendChild(bad); bar.appendChild(note); wrap.appendChild(bar); paint();
  };
  // Work sessions: shared rendering helpers.
  C.sessionLeft = function (s) { var m = Math.max(0, Math.round((s.deadline - Date.now()) / 60000)); return m >= 60 ? Math.floor(m / 60) + " h " + (m % 60) + " min" : m + " min"; };
  C.sessionStatusText = function (s) {
    if (!s) return "";
    var lab = { done: "Finished", time: "Time ran out", stopped: "Stopped", stalled: "Stopped: no progress", error: "Stopped: error", interrupted: "Interrupted by a restart", running: "Working" }[s.status] || s.status;
    return lab + (s.status === "running" ? " · " + C.sessionLeft(s) + " left · " + s.turns + " turn" + (s.turns === 1 ? "" : "s") + " · " + s.noteCount + " notes" : "");
  };
  C.api = api;
  // The power switch next to Restart (PC Health panel and phone Settings). el = { sw, state, note }: a role="switch" button,
  // a status label (Healthy / Offline) and an optional note. Switching off asks first; mid-call or mid-reply asks again.
  C.power = { on: true, status: "Healthy" };
  C.powerSwitch = function (el) {
    function render() {
      var on = C.power.on !== false;
      el.sw.setAttribute("aria-checked", on ? "true" : "false");
      el.state.textContent = on ? "Healthy" : "Offline"; el.state.setAttribute("data-on", on ? "1" : "0");
      if (el.note) el.note.textContent = on ? "Atlas is on. Switch it off to stop chat, calls, glasses and everything it does on its own, and free the GPU." : "Atlas is off: it won't answer or do anything on its own, and its models are unloaded. Switch it on to bring it back.";
    }
    function send(want, force) {
      el.sw.disabled = true;
      return api("/api/power", { body: { on: want, force: !!force } }).then(function (v) { C.power = v; render(); fire("power", v); }).catch(function (e) {
        if (e.data && e.data.needsForce && window.confirm(e.message)) return send(want, true);
        if (el.note) el.note.textContent = e.message;
      }).then(function () { el.sw.disabled = false; });
    }
    el.sw.addEventListener("click", function () {
      var isOn = C.power.on !== false;
      if (isOn && !window.confirm("Switch Atlas off? It stops answering and doing anything on its own until you switch it back on.")) return;
      send(!isOn, false);
    });
    on("power", render); render();
    api("/api/power").then(function (v) { C.power = v; render(); }).catch(function () {});
  };

  /* ---------- live event stream ---------- */
  var ctrl = null, retry = 1000, watchdog = 0, stopped = false, needSync = true, retryTimer = 0, lastRx = 0;
  function setLink(v) { if (C.link !== v) { C.link = v; fire("link", v); } }
  function arm(ms) { clearTimeout(watchdog); watchdog = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 45000); }

  function applyState(d) {
    C.online = !!d.online; C.busy = !!d.busy; C.model = d.model || ""; C.models = d.models || [];
    C.idle = d.idleState || "neutral"; C.defaultModel = d.defaultModel || "";
    C.loaded = d.loaded || []; C.modelInfo = d.modelInfo || {}; C.callModel = d.callModel || ""; C.buildModel = d.buildModel || ""; if (d.pull !== undefined) C.pull = d.pull; C.loading = d.loading || []; C.internet = d.internet !== false; C.restMinutes = d.restMinutes === undefined ? 20 : d.restMinutes; C.resting = !!d.resting; C.fullAccess = !!d.fullAccess; C.autonomyOn = d.autonomyOn !== false;
    if (d.power) { var was = C.powerKnown ? C.power.on : null; C.power = d.power; C.powerKnown = true; if (was !== d.power.on) fire("power", d.power); }
    fire("state", C);
  }
  function sync() {
    return Promise.all([api("/api/history"), api("/api/pings"), api("/api/reservations")]).then(function (r) {
      C.history = r[0].messages || []; C.pings = r[1].pings || []; C.reservations = r[2].reservations || [];
      fire("history", C.history); fire("pings", C.pings); fire("reservations", C.reservations);
    }).catch(function () {});
  }
  var lastAct = Date.now();
  C.poke = function () { lastAct = Date.now(); fire("poke"); };
  C.restFor = function () { return Date.now() - lastAct; };
  function handle(ev, d) {
    if (ev === "start" || ev === "delta" || ev === "done" || ev === "working" || ev === "demo" || ev === "reservation" || ev === "ping" || ev === "failed" || ev === "call" || ev === "message") lastAct = Date.now();
    if (ev === "state") { applyState(d); if (needSync) { needSync = false; sync(); } }
    else if (ev === "message") { if (!C.history.some(function (m) { return m.id === d.id; })) { C.history.push(d); fire("message", d); } }
    else if (ev === "start") { C.busy = true; fire("start", d); }
    else if (ev === "working") { fire("working", d); }
    else if (ev === "call") { fire("call", d); }
    else if (ev === "demo") { fire("demo", d); }
    else if (ev === "delta") { fire("delta", d); }
    else if (ev === "done") { C.busy = false; C.history.push(d.message); fire("done", d); }
    else if (ev === "failed") { C.busy = false; fire("failed", d); }
    else if (ev === "personality") { fire("personality", d); }
    else if (ev === "rated") { fire("rated", d); }
    else if (ev === "session") { fire("session", d); }
    else if (ev === "morning") { fire("morning", d); }
    else if (ev === "connections") { fire("connections", d); }
    else if (ev === "desk" || ev === "journal" || ev === "activity" || ev === "heartbeat" || ev === "tasks" || ev === "memory" || ev === "brain" || ev === "leaveby" || ev === "board" || ev === "beat" || ev === "nightly" || ev === "code" || ev === "cad" || ev === "drafts" || ev === "sandbox") { fire(ev, d); }
    else if (ev === "notify") { fire("notify", d); }
    else if (ev === "restarting") { fire("restarting", d); }
    else if (ev === "power") { C.power = d; fire("power", d); }
    else if (ev === "pull") { C.pull = d; fire("pull", d); }
    else if (ev === "cleared") { C.history = []; fire("cleared"); }
    else if (ev === "ping") { if (!C.pings.some(function (p) { return p.id === d.id; })) C.pings.push(d); fire("ping", d); }
    else if (ev === "devices") { fire("devices", d); }
    else if (ev === "reservation") {
      var i = -1; C.reservations.forEach(function (x, n) { if (x.id === d.id) i = n; });
      if (i >= 0) C.reservations[i] = d; else C.reservations.push(d);
      fire("reservation", d);
    }
    else if (ev === "pingupdate") {
      C.pings = C.pings.map(function (p) { return p.id === d.id ? d : p; }); fire("pingupdate", d);
    }
  }
  function frame(text) {
    var ev = "message", data = "";
    text.split("\n").forEach(function (l) {
      if (l.indexOf("event:") === 0) ev = l.slice(6).trim();
      else if (l.indexOf("data:") === 0) data += l.slice(5).trim();
    });
    if (!data) return;
    var d; try { d = JSON.parse(data); } catch (e) { return; }
    handle(ev, d);
  }
  function connect() {
    if (stopped) return;
    clearTimeout(retryTimer);
    if (ctrl) { try { ctrl.abort(); } catch (e) {} }
    var my = ctrl = new AbortController();
    needSync = true;
    arm(15000); // a connection attempt that hangs (phone just woke up, network not ready) is abandoned and retried
    fetch("/api/events", { credentials: "same-origin", cache: "no-store", signal: my.signal }).then(function (res) {
      if (res.status === 401) { stopped = true; fire("unauthorized"); return; }
      if (!res.ok || !res.body) throw new Error("bad response");
      var reader = res.body.getReader(), dec = new TextDecoder(), buf = "";
      setLink(true); retry = 1000; lastRx = Date.now(); arm();
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) throw new Error("closed");
          lastRx = Date.now(); arm();
          buf += dec.decode(r.value, { stream: true });
          var parts = buf.split("\n\n"); buf = parts.pop(); parts.forEach(frame);
          return pump();
        });
      }
      return pump();
    }).catch(function () {}).then(function () {
      if (my !== ctrl) return;
      clearTimeout(watchdog); setLink(false);
      if (!stopped) { retryTimer = setTimeout(connect, retry); retry = Math.min(retry * 1.7, 10000); }
    });
  }
  // After the phone sleeps, the old connection can look open but be dead. When the app comes back,
  // reconnect straight away unless data has arrived in the last few seconds.
  function nudge() {
    if (stopped || C.authed === false) return;
    if (C.link === true && Date.now() - lastRx < 20000) return;
    if (C.link === true) setLink(null);
    retry = 1000; connect();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) nudge(); });
  window.addEventListener("online", nudge);
  window.addEventListener("pageshow", nudge);
  window.addEventListener("focus", nudge);

  C.start = function () {
    return api("/api/whoami").then(function (w) {
      C.authed = !!w.authed; C.local = !!w.local; C.device = w.device || null;
      if (!C.authed) { fire("unauthorized"); return; }
      connect();
    }).catch(function () { setLink(false); retryTimer = setTimeout(C.start, 3000); });
  };
  C.resume = function () { stopped = false; C.start(); };

  /* ---------- actions ---------- */
  C.send = function (text, opts) { return api("/api/send", { body: { text: text, spoken: !!(opts && opts.spoken), attachments: (opts && opts.attachments) || [] } }); };
  C.setFullAccess = function (on) { return api("/api/fullaccess", { body: { on: !!on } }); };
  C.stop = function () { return api("/api/stop", { method: "POST" }); };
  C.clear = function () { return api("/api/clear", { method: "POST" }); };
  C.setModel = function (m) { return api("/api/model", { body: { model: m } }); };
  C.book = function (restaurant, when, partySize, phone, flex, notes) { return api("/api/reservations", { body: { restaurant: restaurant, when: when, partySize: partySize, phone: phone || undefined, flex: flex || undefined, notes: notes || undefined } }); };
  C.answer = function (id, choice) { return api("/api/pings/" + id + "/answer", { body: { choice: choice } }); };

  /* ---------- hologram driver ---------- */
  C.drive = function (holo) {
    var hold = 0, linger = false, typing = false, speaking = false, seen = {};
    function onCall() { return C.reservations.some(function (r) { return r.status === "looking_up" || r.status === "calling" || r.status === "confirming"; }); }
    function callName() {
      var r = C.reservations.filter(function (x) { return x.status === "looking_up" || x.status === "calling" || x.status === "confirming"; })[0];
      return r ? r.restaurant : "";
    }
    var demoing = false, curId = "";
    function go(id, text, ms, force) {
      if (demoing && !force) return; // the emotion demo owns the face until it ends
      var limpFlag = C.internet === false && C.link === true && C.online && id !== "offline";
      if (holo.setLimp) holo.setLimp(limpFlag);
      if (holo.setFull) holo.setFull(!!C.fullAccess && !limpFlag && C.link === true && id !== "offline");
      curId = id; clearTimeout(hold); linger = false; holo.stopAuto(); holo.setState(id, text);
      if (ms) { linger = true; hold = setTimeout(rest, ms); }
    }
    function line() { return C.model ? C.model + " ready" : "No model installed."; }
    function rest() {
      linger = false; speaking = false;
      var cold = C.model && C.loaded && !C.loaded.some(function (m) { return m.name === C.model; });
      if (C.busy && !cold) return go("thinking", "Thinking.");
      if (C.busy && cold) return go("starting", "Loading " + C.model + ".");
      if (C.pull && !C.pull.done && !C.pull.error) return go("updating", "Downloading " + C.pull.model + (C.pull.pct ? " " + Math.round(C.pull.pct) + "%" : "") + ".");
      if (C.loading && C.loading.length) return go("updating", "Loading " + C.loading[0] + ".");
      if (typing) return go("listening", "Listening.");
      if (onCall()) return go("searching", "On a call to " + callName() + ".");
      if (C.link === false) return go("offline", "Can't reach your PC.");
      if (C.link === null) return go("starting", "Connecting.");
      if (!C.online) return go("offline", "Cannot reach Ollama on the PC.");
      if (C.resting) return go("rest", "Resting. Send a message to wake me.");
      var limpNow = C.internet === false;
      if (C.restMinutes > 0 && C.restFor() > C.restMinutes * 60000) return go("rest", "Resting. Tap or type to wake me.");
      if (limpNow) return go("limp", "No internet. Online tools are off.");
      if (C.fullAccess) return go("full", "Full access. Everything is open to me.");
      go(holo.exists(C.idle) ? C.idle : "neutral", line());
    }
    on("link", function () { if (!linger) rest(); });
    on("state", function () { if (C.resting ? curId !== "rest" : (!linger && !speaking)) rest(); }); // going to rest cuts any lingering emotion short
    on("start", function () {
      speaking = false; typing = false;
      var cold = C.model && C.loaded && !C.loaded.some(function (m) { return m.name === C.model; });
      if (cold) go("starting", "Loading " + C.model + "."); else go("thinking", "Thinking.");
    });
    on("pull", function () { if (!linger && !speaking) rest(); });
    on("working", function (d) { speaking = false; go("searching", String((d && d.text) || "Looking it up.").slice(0, 80)); });
    on("delta", function () { if (!speaking) { speaking = true; go("speaking", "Speaking."); } });
    on("done", function (d) {
      speaking = false;
      var tag = d.message && d.message.tag;
      if (tag && !d.aborted && !C.resting && holo.isEmotion(tag)) go(tag, line(), 12000); else rest();
    });
    on("demo", function (d) {
      var list = (d && d.states || []).filter(function (x) { return holo.isEmotion(x); }), i = 0;
      demoing = true;
      (function next() {
        if (i >= list.length) { demoing = false; return rest(); }
        var id = list[i++]; go(id, id.charAt(0).toUpperCase() + id.slice(1) + ".", 0, true);
        linger = true; hold = setTimeout(next, 2200);
      })();
    });
    on("failed", function (d) { speaking = false; go("alert", String(d.message || "Something went wrong.").slice(0, 80), 3500); });
    on("cleared", function () { rest(); });
    on("reservation", function (r) {
      var prev = seen[r.id]; seen[r.id] = r.status;
      if (prev === r.status) return;
      if (r.status === "booked") go("happy", "Booked at " + r.restaurant + ".", 6000);
      else if (r.status === "failed") go("sad", "No table at " + r.restaurant + ".", 6000);
      else if (!linger && !C.busy) rest();
    });
    on("reservations", function () { C.reservations.forEach(function (r) { seen[r.id] = r.status; }); });
    on("ping", function () { go("alert", "Atlas needs your answer.", 5000); });
    ["pointerdown", "keydown", "touchstart", "wheel"].forEach(function (n) {
      window.addEventListener(n, function () { var was = C.restFor() > (C.restMinutes || 20) * 60000; C.poke(); if (was && !linger && !speaking) rest(); }, { passive: true });
    });
    setInterval(function () { if (!linger && !speaking && !C.busy && !typing && !demoing && curId !== "rest" && C.restMinutes > 0 && C.restFor() > C.restMinutes * 60000) rest(); }, 5000);
    C.typing = function (v) {
      v = !!v;
      if (C.busy || typing === v) return;
      typing = v;
      if (v) go("listening", "Listening."); else if (!linger) rest();
    };
    rest();
  };

  window.AtlasClient = C;
})();
