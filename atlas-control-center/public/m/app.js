/* Atlas phone app. A thin client: everything real happens on the PC. */
(function () {
  "use strict";
  var A = window.AtlasClient, H = window.AtlasHolo;
  function $(id) { return document.getElementById(id); }
  var logEl = $("log"), msgEl = $("msg"), sendBtn = $("send"), composer = $("composer"), connEl = $("conn"), connText = $("connText"), pingsEl = $("pings");

  A.drive(H);

  var att = window.AtlasAttach.mount({ button: $("attach"), input: $("fileIn"), tray: $("tray"), onError: function (m) { addSys(m); } });

  /* ---------- chat ---------- */
  function scrollDown() { logEl.scrollTop = logEl.scrollHeight; }
  function setText(node, text) {
    var near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 80;
    node.textContent = text; if (near) scrollDown();
  }
  function addMsg(m) {
    var kind = m.role === "user" ? "user" : m.role === "assistant" ? "atlas" : "sys";
    var wrap = document.createElement("div"); wrap.className = "msg " + kind;
    if (kind !== "sys") { var who = document.createElement("div"); who.className = "who"; who.textContent = kind === "user" ? "You" : "Atlas"; wrap.appendChild(who); }
    var t = document.createElement("div"); t.className = "txt"; t.textContent = A.shownText(m); wrap.appendChild(t);
    if (m.receipts) A.receipts(wrap, m);
    if (m.ask) A.askButtons(wrap, m);
    if (m.files && m.files.length) { window.AtlasAttach.render(m.files, wrap); if (!m.text) t.hidden = true; }
    if (m.pages && m.pages.length) window.AtlasPages.render(m.pages, wrap);
    if (m.cad && m.cad.length) window.AtlasCad.render(m.cad, wrap);
    if (m.role === "assistant" && m.id && m.text) A.rateBar(wrap, m);
    logEl.appendChild(wrap); scrollDown();
    return t;
  }
  function addSys(text) { return addMsg({ role: "event", text: text }); }
  var streams = {};
  A.on("history", function (list) { logEl.innerHTML = ""; streams = {}; list.forEach(addMsg); scrollDown(); });
  A.on("message", addMsg);
  A.on("delta", function (d) { var n = streams[d.id] || (streams[d.id] = addMsg({ role: "assistant", text: "" })); setText(n, d.text); });
  A.on("done", function (d) { var n = streams[d.id]; if (n) { setText(n, A.shownText(d.message)); A.receipts(n.parentNode, d.message); A.askButtons(n.parentNode, d.message); if (d.message.text) A.rateBar(n.parentNode, d.message); if (d.message.pages && d.message.pages.length) { window.AtlasPages.render(d.message.pages, n.parentNode); scrollDown(); } if (d.message.cad && d.message.cad.length) { window.AtlasCad.render(d.message.cad, n.parentNode); scrollDown(); } delete streams[d.id]; } else addMsg(d.message); });
  A.on("failed", function (d) { var n = streams[d.id]; if (n) { n.parentNode.remove(); delete streams[d.id]; } addSys(d.message); });
  A.on("cleared", function () { logEl.innerHTML = ""; streams = {}; });
  A.liveStatus(logEl, scrollDown);

  function refresh() {
    var on = A.link && A.online;
    connEl.dataset.on = on ? "1" : "0";
    connText.textContent = A.link === null ? "Connecting" : !A.link ? "PC unreachable" : A.online ? "Connected" : "Model offline";
    sendBtn.textContent = A.busy ? "Stop" : "Send";
    sendBtn.disabled = !A.busy && !on;
    var sel = $("model");
    sel.innerHTML = "";
    A.models.forEach(function (n) { var o = document.createElement("option"); o.value = n; o.textContent = n; sel.appendChild(o); });
    if (A.model) sel.value = A.model;
  }
  ["state", "link", "start", "done", "failed"].forEach(function (e) { A.on(e, refresh); });
  $("model").addEventListener("change", function () { A.setModel($("model").value).catch(function (e) { addSys(e.message); }); });

  function autoGrow() { msgEl.style.height = "auto"; msgEl.style.height = Math.min(112, msgEl.scrollHeight) + "px"; }
  composer.addEventListener("submit", function (e) {
    e.preventDefault();
    if (A.busy) { A.stop(); return; }
    var t = msgEl.value.trim();
    if (att.busy()) { addSys("Wait for the upload to finish."); return; }
    var ids = att.ids();
    if (!t && !ids.length) return;
    msgEl.value = ""; autoGrow(); A.typing(false);
    A.send(t, { attachments: ids }).then(function () { att.clear(); }).catch(function (err) { addSys(err.message); msgEl.value = t; autoGrow(); });
  });
  msgEl.addEventListener("input", function () { autoGrow(); A.typing(!!msgEl.value.trim()); });
  msgEl.addEventListener("blur", function () { A.typing(false); });

  /* ---------- pings ---------- */
  function renderPings() {
    pingsEl.innerHTML = "";
    A.pings.filter(function (p) { return p.status === "open"; }).forEach(function (p) {
      var card = document.createElement("div"); card.className = "ping";
      var q = document.createElement("div"); q.className = "q"; q.textContent = p.text; card.appendChild(q);
      if (p.detail) { var dt = document.createElement("pre"); dt.className = "detail"; dt.textContent = p.detail; card.appendChild(dt); }
      var opts = document.createElement("div"); opts.className = "opts";
      p.options.forEach(function (o) {
        var b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = o;
        b.addEventListener("click", function () {
          opts.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
          A.answer(p.id, o).catch(function (e) { if (e.status !== 409) addSys(e.message); renderPings(); });
        });
        opts.appendChild(b);
      });
      card.appendChild(opts); pingsEl.appendChild(card);
    });
  }
  ["pings", "ping", "pingupdate"].forEach(function (e) { A.on(e, renderPings); });
  A.on("ping", function () { try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (e) {} });

  /* ---------- pairing ---------- */
  var pairEl = $("pair"), codeEl = $("code");
  $("devName").value = /Android/i.test(navigator.userAgent) ? "My Android phone" : "My phone";
  A.on("unauthorized", function () { pairEl.hidden = false; });
  $("pairForm").addEventListener("submit", function (e) {
    e.preventDefault();
    $("pairErr").textContent = ""; $("pairBtn").disabled = true;
    A.api("/api/pair", { body: { code: codeEl.value, name: $("devName").value } }).then(function () {
      pairEl.hidden = true; codeEl.value = ""; A.resume();
    }).catch(function (err) { $("pairErr").textContent = err.message; }).then(function () { $("pairBtn").disabled = false; });
  });

  /* ---------- full access mode ---------- */
  function renderFull() { $("faBtn").textContent = A.fullAccess ? "On" : "Off"; $("faBtn").setAttribute("aria-pressed", A.fullAccess ? "true" : "false"); $("faBadge").hidden = !A.fullAccess; }
  A.on("state", renderFull); A.on("start", renderFull); renderFull();
  // The kill switch: stops the heartbeat, self-started work sessions, journal writing and the automatic morning summary.
  function renderAuto() { var on = A.autonomyOn !== false; $("auBtn").textContent = on ? "Stop" : "Stopped: turn on"; $("auBtn").setAttribute("aria-pressed", on ? "true" : "false"); $("auNote").textContent = on ? "Atlas works on its own on a heartbeat (speed below), keeps its journal and can start short work sessions. Stop stops all of it at once." : "Stopped. Atlas does nothing on its own until you turn it back on. Chat and approvals still work."; }
  A.on("state", renderAuto); renderAuto();
  // The heartbeat BPM slider (shared with the PC): loads the current speed, and follows changes made on other devices.
  var auBpm = window.AtlasViews ? window.AtlasViews.bpmSlider($("auBpm")) : null;
  if (auBpm) { A.api("/api/heartbeat").then(function (v) { auBpm.set(v); }).catch(function () {}); A.on("heartbeat", function (v) { auBpm.set(v); }); }
  $("auBtn").addEventListener("click", function () { var on = A.autonomyOn !== false; A.api("/api/heartbeat", { body: { action: on ? "stop" : "start" } }).then(function (v) { A.autonomyOn = v.autonomyOn; renderAuto(); }).catch(function (e) { addSys(e.message); }); });
  var wxState = { alerts: true };
  function renderWxM(v) {
    if (!v || !v.settings) return;
    wxState = v.settings; $("wxAlerts").textContent = wxState.alerts !== false ? "Alerts on" : "Alerts off"; $("wxAlerts").setAttribute("aria-pressed", wxState.alerts !== false ? "true" : "false");
    $("wxNote").textContent = v.error ? v.error : v.data ? v.data.place + ": " + v.data.current.temp + (v.data.units === "metric" ? "\u00b0C" : "\u00b0F") + ", " + v.data.current.cond + ". High " + v.data.days[0].hi + ", low " + v.data.days[0].lo + "." : "Real forecast for your place.";
    $("wxShow").disabled = !v.data;
  }
  function loadWxM() { return A.api("/api/weather").then(renderWxM).catch(function () {}); }
  $("wxAlerts").addEventListener("click", function () { A.api("/api/weather", { body: { action: "settings", alerts: wxState.alerts === false } }).then(renderWxM).catch(function (e) { $("wxNote").textContent = e.message; }); });
  $("wxShow").addEventListener("click", function () { $("wxShow").disabled = true; A.api("/api/weather", { body: { action: "show" } }).then(function (v) { renderWxM(v); $("settings").hidden = true; }).catch(function (e) { $("wxNote").textContent = e.message; $("wxShow").disabled = false; }); });
  var mnState = { on: true, time: "07:30" };
  function renderMn(o) {
    if (!o || !o.settings) return;
    mnState = o.settings; $("mnOn").textContent = mnState.on ? "On" : "Off"; $("mnOn").setAttribute("aria-pressed", mnState.on ? "true" : "false");
    if (document.activeElement !== $("mnTime")) $("mnTime").value = mnState.time;
    var c = o.connected || {}, any = c.calendar || c.todoist || c.gmail;
    $("mnNote").textContent = any ? (o.latest ? "Last summary: " + new Date(o.latest.ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "." : "Today's calendar, to-dos, unread email and reminders, in the chat and as a ping.") : "Connect Google or Todoist on the PC first.";
    $("mnNow").disabled = !any;
  }
  function loadMn() { return A.api("/api/morning").then(renderMn).catch(function () {}); }
  function saveMn(patch) { return A.api("/api/morning", { body: Object.assign({ action: "settings", on: mnState.on, time: mnState.time }, patch) }).then(renderMn).catch(function (e) { $("mnNote").textContent = e.message; }); }
  $("mnOn").addEventListener("click", function () { saveMn({ on: !mnState.on }); });
  $("mnTime").addEventListener("change", function () { saveMn({ time: $("mnTime").value }); });
  $("mnNow").addEventListener("click", function () {
    $("mnNow").disabled = true; $("mnNote").textContent = "Gathering...";
    A.api("/api/morning", { body: { action: "generate" } }).then(function (o) { renderMn(o); $("settings").hidden = true; }).catch(function (e) { $("mnNote").textContent = e.message; $("mnNow").disabled = false; });
  });
  A.on("morning", renderMn);
  function renderWs(o) {
    var cur = o && o.current;
    $("wsStart").hidden = !!cur; $("wsStop").hidden = !cur; $("wsGoal").disabled = !!cur; $("wsMin").disabled = !!cur;
    var last = o && o.past && o.past[0];
    $("wsNote").textContent = cur ? A.sessionStatusText(cur) : (last ? "Last session: " + A.sessionStatusText(last) + ". Reports appear in the chat." : "Give Atlas a goal and let it work on its own. It pings you at milestones and when it is done.");
  }
  function loadWs() { return A.api("/api/session").then(renderWs).catch(function () {}); }
  $("wsStart").addEventListener("click", function () {
    var g = $("wsGoal").value.trim(); if (g.length < 5) { $("wsNote").textContent = "Describe the goal first."; return; }
    A.api("/api/session", { body: { action: "start", goal: g, minutes: Number($("wsMin").value) || 30 } }).then(function (o) { $("wsGoal").value = ""; renderWs(o); $("settings").hidden = true; }).catch(function (e) { $("wsNote").textContent = e.message; });
  });
  $("wsStop").addEventListener("click", function () { A.api("/api/session", { body: { action: "stop" } }).then(renderWs).catch(function () {}); });
  A.on("session", function () { loadWs(); });
  A.on("link", function () { loadWs(); });
  $("faBtn").addEventListener("click", function () { A.setFullAccess(!A.fullAccess).catch(function (e) { addSys(e.message); }); });

  /* ---------- power switch and restart ---------- */
  A.powerSwitch({ sw: $("pwSw"), state: $("pwState"), note: $("pwNote") });
  var lastPower = null;
  A.on("power", function (v) { if (!v) return; if (lastPower === null) { lastPower = v.on; return; } if (v.on !== lastPower) { lastPower = v.on; addSys(v.on ? "Atlas is switched on." : "Atlas is switched off."); } });
  var restarting = false;
  function restartAtlas(force) {
    $("rsNote").textContent = "Asking Atlas to restart.";
    A.api("/api/restart", { body: { force: !!force } }).then(function () { restarting = true; $("rsNote").textContent = "Restarting. This page reloads when Atlas is back."; }).catch(function (e) {
      if (e.data && e.data.needsForce) { if (window.confirm(e.message)) restartAtlas(true); else $("rsNote").textContent = "Not restarted."; }
      else $("rsNote").textContent = e.message;
    });
  }
  $("rsBtn").addEventListener("click", function () { if (window.confirm("Restart Atlas now?")) restartAtlas(false); });
  A.on("restarting", function () { restarting = true; addSys("Atlas is restarting."); });
  A.on("link", function (up) { if (up && restarting) location.reload(); });

  /* ---------- notification manager ---------- */
  // Its own full screen, opened from the bell. Only suggestions waiting for Add or Dismiss are listed.
  var notifsEl = $("notifs"), nmMsg = "";
  function setBell(n) { var c = $("bellCount"); c.hidden = !n; c.textContent = n > 9 ? "9+" : String(n || ""); $("bell").setAttribute("aria-label", "Notification manager" + (n ? ", " + n + " waiting" : "")); }
  function nmCmd(body) { return A.api("/api/notify", { body: body }).then(function (o) { renderNm(o); return o; }).catch(function (e) { nmMsg = e.message; $("nmNote").textContent = e.message; }); }
  function loadNm() { A.api("/api/notify").then(renderNm).catch(function () {}); }
  function renderNm(o) {
    setBell(o.log.length);
    var on = $("nmOn"); on.textContent = o.on ? "On" : "Off"; on.setAttribute("aria-pressed", o.on ? "true" : "false");
    $("nmNote").textContent = nmMsg || (o.hasToken ? (o.on ? "Sorting everything MacroDroid forwards." : "Off. Forwarded notifications are ignored.") : "Create a token, then set up Tasker or MacroDroid.");
    var cl = $("nmAuto"); cl.textContent = o.autoClear ? "Clear spam: on" : "Clear spam: off"; cl.setAttribute("aria-pressed", o.autoClear ? "true" : "false");
    $("nmToken").textContent = o.hasToken ? "Replace token" : "Create token";
    if (o.endpoint) $("nmUrl").textContent = o.endpoint;
    var log = $("nmLog"); log.innerHTML = "";
    if (!o.log.length) { var none = document.createElement("p"); none.textContent = "Nothing needs your answer."; log.appendChild(none); }
    o.log.forEach(function (e) {
      var p = e.proposal || {};
      var row = document.createElement("div"); row.className = "nm-item";
      var head = document.createElement("strong");
      head.textContent = e.outcome === "todo" ? "Add to Todoist: \"" + p.title + "\", due " + (p.due || "today at 7 PM") : "Add to calendar: \"" + p.title + "\" on " + p.start;
      row.appendChild(head);
      var body = [e.title, e.text].filter(Boolean).join(": ");
      if (body) { var t = document.createElement("div"); t.textContent = "From " + (e.app || "an app") + ". " + body; row.appendChild(t); }
      var meta = document.createElement("small"); meta.textContent = new Date(e.ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); row.appendChild(meta);
      var btns = document.createElement("div"); btns.style.cssText = "display:flex;gap:8px;margin-top:4px";
      ["Add", "Dismiss"].forEach(function (choice) {
        var b = document.createElement("button"); b.type = "button"; b.className = choice === "Add" ? "btn" : "btn plain"; b.textContent = choice;
        b.addEventListener("click", function () { btns.querySelectorAll("button").forEach(function (x) { x.disabled = true; }); nmCmd({ action: "answer", id: e.id, choice: choice }); });
        btns.appendChild(b);
      });
      row.appendChild(btns);
      log.appendChild(row);
    });
  }
  $("nmOn").addEventListener("click", function () { nmCmd({ action: "settings", on: $("nmOn").getAttribute("aria-pressed") !== "true" }); });
  $("nmAuto").addEventListener("click", function () { nmCmd({ action: "settings", autoClear: $("nmAuto").getAttribute("aria-pressed") !== "true" }); });
  $("nmToken").addEventListener("click", function () {
    if ($("nmToken").textContent === "Replace token" && !window.confirm("Replace the token? Tasker or MacroDroid will need the new one.")) return;
    nmCmd({ action: "token" }).then(function (o) { if (o && o.token) { $("nmSecret").hidden = false; $("nmSecret").textContent = o.token; nmMsg = "Copy this token now. It is only shown once."; $("nmNote").textContent = nmMsg; } });
  });
  $("nmTest").addEventListener("click", function () { nmCmd({ action: "test" }).then(function (o) { if (o) { nmMsg = "Test sent. Result: " + o.result + ". It shows above only if it needs your answer."; $("nmNote").textContent = nmMsg; } }); });
  function openNotifs() { nmMsg = ""; $("nmSecret").hidden = true; $("nmSecret").textContent = ""; notifsEl.hidden = false; loadNm(); }
  $("bell").addEventListener("click", openNotifs);
  $("nmOpen").addEventListener("click", openNotifs);
  $("closeNotifs").addEventListener("click", function () { notifsEl.hidden = true; nmMsg = ""; $("nmSecret").hidden = true; $("nmSecret").textContent = ""; });
  // The live update carries the waiting count, so the bell stays current without asking the PC each time.
  A.on("notify", function (d) { if (!notifsEl.hidden) loadNm(); else if (d && typeof d.waiting === "number") setBell(d.waiting); });
  A.on("link", function (up) { if (up) loadNm(); });

  /* ---------- email clean-up: marketing senders -> checklist -> approve -> archive (same API as the PC tab) ---------- */
  var mt = { picked: {}, view: null, timer: 0, el: $("mailtidy") };
  function mtFmt(n) { return Number(n || 0).toLocaleString("en-US"); }
  function mtPickedList() { return Object.keys(mt.picked).filter(function (k) { return mt.picked[k]; }); }
  function mtBar() {
    var v = mt.view || {}, p = v.pending, n = mtPickedList().length, emails = 0;
    (v.senders || []).forEach(function (s) { if (mt.picked[s.key]) emails += s.count; });
    $("mtBar").hidden = !p && !n;
    $("mtCount").hidden = !!p; $("mtYes").hidden = !p; $("mtNo").hidden = !p;
    $("mtCount").disabled = !n || !v.modify;
    $("mtCount").textContent = n ? "Archive " + n + " sender" + (n === 1 ? "" : "s") : "Archive selected";
    if (p) {
      $("mtConfirmText").textContent = "Archive " + mtFmt(p.n) + " inbox email" + (p.n === 1 ? "" : "s") + " from " + (p.senders.length === 1 ? p.senders[0] : p.senders.length + " senders") + "? They stay in All Mail." + (p.more ? " More match than this; only these " + mtFmt(p.n) + " would be archived." : "");
      $("mtYes").dataset.token = p.token;
    } else {
      $("mtConfirmText").textContent = n ? n + " ticked (" + mtFmt(emails) + "+ emails found so far)" : "";
      delete $("mtYes").dataset.token;
    }
    $("mtPicked").textContent = "";
    Array.prototype.forEach.call($("mtList").children, function (row) { row.classList.toggle("on", !!mt.picked[row.dataset.key]); });
  }
  function renderMt(v) {
    mt.view = v;
    var st = "";
    if (!v.ready) st = "Connect Google with Gmail first (on the PC: Notes tab).";
    else if (v.scanning) st = v.total ? "Reading senders: " + mtFmt(v.done) + " of " + mtFmt(v.total) + " emails..." : "Searching your inbox...";
    else if (v.error) st = v.error;
    else if (v.last) st = v.last;
    else if (v.scannedAt) st = "Found " + v.senders.length + " sender" + (v.senders.length === 1 ? "" : "s") + " in " + mtFmt(v.scanned) + " emails" + (v.more ? " (the newest " + mtFmt(v.scanned) + " only; search again after archiving to find more)" : "") + "." + (v.missed ? " Gmail was busy, so " + mtFmt(v.missed) + " email" + (v.missed === 1 ? " wasn't" : "s weren't") + " read and " + (v.missed === 1 ? "isn't" : "aren't") + " counted here; search again to include them. Archiving still finds every email from a sender." : "");
    if (v.ready && !v.modify) st += (st ? " " : "") + "To archive, Atlas needs permission to change email: press Connect Google again on the PC (Notes tab).";
    $("mtStatus").textContent = st;
    $("mtScan").disabled = !v.ready || v.scanning;
    $("mtScan").textContent = v.scannedAt ? "Search again" : "Find marketing senders";
    var known = {}; v.senders.forEach(function (s) { known[s.key] = 1; });
    Object.keys(mt.picked).forEach(function (k) { if (!known[k]) delete mt.picked[k]; });
    var list = $("mtList"); list.textContent = "";
    v.senders.forEach(function (s) {
      var row = document.createElement("label"); row.className = "mtRow"; row.dataset.key = s.key; row.title = s.emails.join(", ");
      var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!mt.picked[s.key];
      cb.addEventListener("change", function () {
        mt.picked[s.key] = cb.checked;
        if (mt.view && mt.view.pending) { mt.view.pending = null; mtCmd({ action: "cancel" }); } // ticks changed, so the old count is wrong
        mtBar();
      });
      var who = document.createElement("div"); who.className = "mtWho";
      var b = document.createElement("b"); b.textContent = s.name || s.key;
      [[s.edu, "College", "edu"], [s.promo, "Promo", ""], [s.unsub, "Unsub", ""]].forEach(function (t) { if (t[0]) { var g = document.createElement("span"); g.className = "mtTag " + t[2]; g.textContent = t[1]; b.appendChild(g); } });
      var sub = document.createElement("span"); sub.textContent = (s.emails.length > 1 ? s.emails.length + " addresses at " + s.domains.join(", ") : s.emails[0]) + " · " + s.subject;
      who.appendChild(b); who.appendChild(sub);
      if (s.otherNames && s.otherNames.length) { var al = document.createElement("span"); al.className = "mtAlso"; al.textContent = "Also as: " + s.otherNames.join(", ") + (s.moreNames ? " + " + s.moreNames + " more" : ""); who.appendChild(al); }
      var n = document.createElement("span"); n.className = "mtN"; n.textContent = mtFmt(s.count);
      row.appendChild(cb); row.appendChild(who); row.appendChild(n); list.appendChild(row);
    });
    $("mtListWrap").hidden = !v.senders.length;
    mtBar();
    clearTimeout(mt.timer);
    if (v.scanning && !mt.el.hidden) mt.timer = setTimeout(loadMt, 1000);
  }
  function mtErr(e) { $("mtStatus").textContent = e.message; }
  function mtCmd(body) { return A.api("/api/mailtidy", { body: body }).then(renderMt); }
  function loadMt() { return A.api("/api/mailtidy").then(renderMt).catch(function () { $("mtStatus").textContent = "Couldn't reach Atlas."; }); }
  $("mtOpen").addEventListener("click", function () { mt.el.hidden = false; mt.el.scrollTop = 0; loadMt(); });
  var connPanel = $("connections"), conn = window.AtlasConnections.mount({ list: $("connList"), status: $("connStatus"), search: $("connSearch"), searchBtn: $("connGo"), results: $("connResults"), btnClass: "btn plain", isOpen: function () { return !connPanel.hidden; } });
  $("connOpen").addEventListener("click", function () { connPanel.hidden = false; connPanel.scrollTop = 0; conn.open(); });
  var daysPanel = $("days"), daysView = window.AtlasDays.mount({ host: $("daysHost"), btnClass: "btn plain" });
  $("daysOpen").addEventListener("click", function () { daysPanel.hidden = false; daysPanel.scrollTop = 0; daysView.load(); });
  $("closeDays").addEventListener("click", function () { daysPanel.hidden = true; });
  $("closeConn").addEventListener("click", function () { connPanel.hidden = true; conn.close(); });
  $("closeMt").addEventListener("click", function () { mt.el.hidden = true; clearTimeout(mt.timer); });
  $("mtScan").addEventListener("click", function () { mt.picked = {}; mtCmd({ action: "scan" }).catch(mtErr); });
  $("mtAll").addEventListener("click", function () { ((mt.view && mt.view.senders) || []).forEach(function (s) { mt.picked[s.key] = true; }); renderMt(mt.view); });
  $("mtNone").addEventListener("click", function () { mt.picked = {}; renderMt(mt.view); });
  $("mtCount").addEventListener("click", function () {
    $("mtCount").disabled = true; $("mtConfirmText").textContent = "Counting every inbox email from those senders...";
    mtCmd({ action: "count", senders: mtPickedList() }).catch(function (e) { mtErr(e); mtBar(); });
  });
  $("mtYes").addEventListener("click", function () {
    var token = $("mtYes").dataset.token; if (!token) return;
    $("mtYes").disabled = true; $("mtConfirmText").textContent = "Archiving...";
    mtCmd({ action: "archive", token: token }).catch(function (e) { mtErr(e); mtBar(); }).then(function () { $("mtYes").disabled = false; });
  });
  $("mtNo").addEventListener("click", function () { mtCmd({ action: "cancel" }).catch(mtErr); });

  /* ---------- settings ---------- */
  var settingsEl = $("settings");
  $("gear").addEventListener("click", function () { settingsEl.hidden = false; loadWs(); loadMn(); loadWxM(); loadGl(); loadHubPhone(); $("deviceNote").textContent = A.device || ""; refresh(); updateNotif(); loadCall(); });

  // Glasses (Visor): the address, key and model to paste into Visor. The key is shown once, right after it is made.
  function glLine(label, value, secret) {
    var row = document.createElement("div"); row.className = "connRow"; row.style.gridTemplateColumns = "1fr auto"; row.style.alignItems = "center";
    var info = document.createElement("div"); info.className = "connInfo";
    var s = document.createElement("strong"); s.textContent = label; info.appendChild(s);
    var v = document.createElement("small"); v.textContent = value; v.style.color = "var(--text)"; if (secret) v.className = "glKeyValue"; info.appendChild(v);
    row.appendChild(info);
    var b = document.createElement("button"); b.className = "btn plain"; b.type = "button"; b.textContent = "Copy";
    b.addEventListener("click", function () {
      var ok = function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 1500); };
      try { navigator.clipboard.writeText(value).then(ok, function () { b.textContent = "Select and copy"; }); } catch (e) { b.textContent = "Select and copy"; }
    });
    row.appendChild(b); return row;
  }
  // The glasses web app (README 92): pair with the code the glasses show; unpair stops its key at once.
  function renderGw(w) {
    if (!w) return;
    $("gwNote").textContent = w.paired ? "Paired" + (w.by ? " from " + w.by : "") + (w.lastUsed ? "; last used " + new Date(w.lastUsed).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "; not used yet") + ". To pair again, open the web app on the glasses, then type its new code here. The old pairing stops working." : "Atlas's HUD on the glasses. Open the Atlas web app on the glasses: it shows a 6-digit code. Type it here to pair.";
    $("gwUnpair").hidden = !w.paired;
  }
  function renderGl(v) {
    var box = $("glInfo"); box.textContent = "";
    if (!v) return;
    renderGw(v.web);
    if (v.on === false) { $("glNote").textContent = "The glasses address is turned off (glasses.on in atlas-settings.json on the PC)."; return; }
    box.appendChild(glLine("Address (base URL)", v.address || "Turn on Tailscale on the PC first"));
    box.appendChild(glLine("Model", v.model));
    if (v.key) box.appendChild(glLine("Key (shown only now)", v.key, true));
    else if (v.hasKey) { var n = document.createElement("small"); n.textContent = "A key is set" + (v.lastUsed ? "; last used " + new Date(v.lastUsed).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "; not used yet") + ". It is only shown when it is made. Make a new key if you need it again (the old one stops working)."; n.style.color = "var(--dim)"; box.appendChild(n); }
    $("glKey").textContent = v.hasKey ? "New key" : "Make key";
    $("glRemove").hidden = !v.hasKey;
  }
  function loadGl() { return A.api("/api/glasses").then(renderGl).catch(function () {}); }
  $("glKey").addEventListener("click", function () {
    if ($("glKey").textContent === "New key" && !confirm("Make a new key? The key Visor uses now stops working.")) return;
    A.api("/api/glasses", { body: { action: "key" } }).then(renderGl).catch(function (e) { $("glNote").textContent = e.message; });
  });
  $("gwPair").addEventListener("click", function () {
    var code = $("gwCode").value.replace(/\D/g, "");
    if (code.length !== 6) { $("gwNote").textContent = "Type the 6 digits showing on the glasses."; return; }
    $("gwPair").disabled = true;
    A.api("/api/glasses", { body: { action: "webpair", code: code } }).then(function (v) { $("gwCode").value = ""; renderGl(v); $("gwNote").textContent = "Paired. The glasses show the HUD in a moment."; })
      .catch(function (e) { $("gwNote").textContent = e.message; }).then(function () { $("gwPair").disabled = false; });
  });
  $("gwUnpair").addEventListener("click", function () {
    if (!confirm("Unpair the glasses web app? It stops getting Atlas's data until you pair it again.")) return;
    A.api("/api/glasses", { body: { action: "webunpair" } }).then(renderGl).catch(function (e) { $("gwNote").textContent = e.message; });
  });
  $("glRemove").addEventListener("click", function () {
    if (!confirm("Remove the key? Visor can't reach Atlas until you make a new one.")) return;
    A.api("/api/glasses", { body: { action: "remove" } }).then(renderGl).catch(function (e) { $("glNote").textContent = e.message; });
  });
  // Atlas Hub from the phone (README 88, 89): paste keys (never shown back), switch services, and sign in to Google.
  // Google's sign-in ends on the PC's own address, which doesn't load on the phone: the person pastes that address here.
  var HUB_HELP = {
    todoist: "Todoist website (app.todoist.com, Desktop site on): Settings > Integrations > Developer > Copy API token",
    github: "GitHub: Settings > Developer settings > Personal access tokens > Fine-grained (see README 87 for permissions)",
    google_maps: "Google Cloud: APIs & Services > Credentials > your API key (restricted to the Routes API)",
    google: "Google Cloud: Google Auth Platform > Clients > your Desktop app client",
    spotify: "developer.spotify.com > Dashboard > your app > Settings > Client ID"
  };
  var HUB_STATE = { active: "Connected", expired: "Signed out; sign in again", "not connected": "Not connected" };
  function hubEl(tag, text, css) { var e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; return e; }
  function hubInput(label, secret) {
    var i = document.createElement("input"); i.type = secret ? "password" : "text"; i.autocomplete = "off"; i.spellcheck = false; i.autocapitalize = "off";
    i.placeholder = label; i.setAttribute("aria-label", label); i.style.cssText = "width:100%;box-sizing:border-box;font-size:16px;min-width:0"; return i;
  }
  function hubBtn(text, plain, fn) { var b = document.createElement("button"); b.className = plain ? "btn plain" : "btn"; b.type = "button"; b.textContent = text; b.addEventListener("click", function () { fn(b); }); return b; }
  function hubNote(t) { $("hubNote").textContent = t; }
  // Errors also show next to the button (local), since the note at the top of the section is often off screen.
  function hubCall(path, body, done, btn, local) {
    if (btn) btn.disabled = true;
    if (local) { local.textContent = "Working..."; local.style.color = "var(--dim)"; }
    return A.api(path, { body: body }).then(function (r) { if (done) done(r); if (r && r.services) renderHubPhone(r); if (done) $("hubNote").scrollIntoView({ block: "center" }); return r; })
      .catch(function (e) { hubNote(e.message); if (local) { local.textContent = e.message; local.style.color = "var(--danger, #ff6b6b)"; } if (btn) btn.disabled = false; });
  }
  function hubCard(title, status) {
    var row = document.createElement("div"); row.className = "connRow hubPhoneRow";
    var info = document.createElement("div"); info.className = "connInfo";
    info.appendChild(hubEl("strong", title)); if (status) info.appendChild(hubEl("small", status, "color:var(--text)"));
    row.appendChild(info); return row;
  }
  function hubButtons(row) { var d = hubEl("div", "", "display:flex;gap:8px;flex-wrap:wrap"); row.appendChild(d); return d; }
  function renderHubPhone(v) {
    var box = $("hubPhone"); box.textContent = "";
    if (!v || !v.services) return;
    // The Composio backup switch (README 91): everything through Composio at once; off puts each service back on its own choice.
    var bk = hubCard("Composio backup", v.backup ? "On: everything runs through Composio (with its call limit)" : "Off");
    bk.dataset.toolkit = "backup";
    bk.appendChild(hubEl("small", v.backup ? "Turn it off to put each service back on its own choice." : "If Atlas Hub has trouble, switch everything to Composio in one tap. Each service's own choice is kept.", "font-size:12px;color:var(--dim)"));
    hubButtons(bk).appendChild(hubBtn(v.backup ? "Back to my choices" : "Switch all to Composio", !v.backup, function (b) {
      hubCall("/api/hub/phone/backup", { on: !v.backup }, function () { hubNote(v.backup ? "Each service is back on its own choice." : "Everything now runs through Composio."); }, b);
    }));
    box.appendChild(bk);
    // The Google client (for Gmail and Calendar)
    var g = hubCard("Google client (for Gmail and Calendar)", v.googleClient ? "Saved" : "Not saved yet");
    var gid = hubInput(v.googleClient ? "Paste a new client ID to replace it" : "Client ID (ends in .apps.googleusercontent.com)", false), gsec = hubInput("Client secret", true);
    g.appendChild(gid); g.appendChild(gsec); g.appendChild(hubEl("small", HUB_HELP.google, "font-size:12px;color:var(--dim);overflow-wrap:anywhere"));
    hubButtons(g).appendChild(hubBtn("Save", false, function (b) {
      hubCall("/api/hub/phone/secret", { toolkit: "google", values: { google_client_id: gid.value, google_client_secret: gsec.value } }, function () { hubNote("Google client saved on the PC (encrypted). Now sign in under Gmail and Calendar."); }, b);
    }));
    box.appendChild(g);
    v.services.forEach(function (s) {
      var row = hubCard(s.name, (HUB_STATE[s.state] || s.state) + " · runs through " + (s.mode === "hub" ? "Atlas Hub" : "Composio") + (v.backup && s.own === "hub" ? " for now (backup)" : ""));
      row.dataset.toolkit = s.toolkit;
      var btns;
      if (s.auth === "google" || s.auth === "spotify") {
        var sp = s.auth === "spotify", hasClient = sp ? v.spotifyClient : v.googleClient;
        if (sp) { // README 94: the Spotify app's client ID (no secret: Spotify sign-in uses PKCE)
          var cid = hubInput(v.spotifyClient ? "Paste a new client ID to replace it" : "Spotify client ID", false); row.appendChild(cid);
          row.appendChild(hubEl("small", HUB_HELP.spotify + ". The app's Redirect URI must be exactly " + (v.spotifyRedirect || ""), "font-size:12px;color:var(--dim);overflow-wrap:anywhere"));
        }
        btns = hubButtons(row);
        if (sp) btns.appendChild(hubBtn("Save client ID", true, function (b) {
          if (!cid.value.trim()) { hubNote("Paste the Spotify client ID first."); return; }
          hubCall("/api/hub/phone/secret", { toolkit: "spotify", value: cid.value }, function () { cid.value = ""; hubNote("Spotify client ID saved on the PC (encrypted). Now tap Sign in with Spotify."); }, b);
        }));
        var signIn = hubBtn(s.state === "active" ? "Sign in again" : sp ? "Sign in with Spotify" : "Sign in with Google", false, function (b) {
          hubCall("/api/hub/phone/connect", { toolkit: s.toolkit }, function (r) {
            b.disabled = false; if (!r || !r.url) return;
            var step = hubEl("div", "", "display:grid;gap:8px");
            var link = document.createElement("a"); link.href = r.url; link.target = "_blank"; link.rel = "noopener"; link.className = "btn"; link.textContent = sp ? "1. Open Spotify sign-in" : "1. Open Google sign-in"; link.style.cssText = "display:flex;align-items:center;justify-content:center;text-decoration:none";
            step.appendChild(link);
            step.appendChild(hubEl("small", sp ? "2. Log in to Spotify and tap Agree. The last page won't load: that's expected. Copy that page's whole address (starts with http://127.0.0.1) and paste it below within 10 minutes." : "2. Pick your account, tap Continue on \"Google hasn't verified this app\", and tick every box. The last page won't load: that's expected. Copy that page's whole address (starts with http://127.0.0.1) and paste it below within 10 minutes.", "font-size:12px;color:var(--dim)"));
            var back = hubInput("Paste the address of the page that didn't load", false); step.appendChild(back);
            var said = hubEl("small", "", "font-size:13px;overflow-wrap:anywhere");
            step.appendChild(hubBtn("3. Finish sign-in", false, function (b2) {
              if (!back.value.trim()) { said.textContent = "Paste the address first."; said.style.color = "var(--danger, #ff6b6b)"; return; }
              hubCall("/api/hub/phone/finish", { url: back.value }, function () { hubNote(s.name + " is signed in. Press \"Use Atlas Hub\" to switch it over."); }, b2, said);
            }));
            step.appendChild(said);
            var old = row.querySelector(".hubStep"); if (old) old.remove();
            step.className = "hubStep"; row.insertBefore(step, btns);
          }, b);
        });
        signIn.disabled = !hasClient; btns.appendChild(signIn);
        if (!hasClient) row.insertBefore(hubEl("small", sp ? "Save the client ID first." : "Save the Google client above first.", "font-size:12px;color:var(--dim)"), btns);
      } else {
        var key = s.toolkit === "google_maps" ? "API key" : "token";
        var inp = hubInput(s.state === "active" ? "Paste a new " + key + " to replace it" : "Paste the " + key, true); row.appendChild(inp);
        row.appendChild(hubEl("small", HUB_HELP[s.toolkit] || "", "font-size:12px;color:var(--dim);overflow-wrap:anywhere"));
        btns = hubButtons(row);
        btns.appendChild(hubBtn("Save " + key, false, function (b) {
          if (!inp.value.trim()) { hubNote("Paste the " + s.name + " " + key + " first."); return; }
          hubCall("/api/hub/phone/secret", { toolkit: s.toolkit, value: inp.value }, function () { inp.value = ""; hubNote(s.name + " " + key + " saved on the PC (encrypted)."); }, b);
        }));
      }
      var mine = s.own || s.mode;
      var sw = hubBtn(mine === "hub" ? "Use Composio" : "Use Atlas Hub", true, function (b) {
        hubCall("/api/hub/phone/mode", { toolkit: s.toolkit, mode: mine === "hub" ? "composio" : "hub" }, function () { hubNote(s.name + " now runs through " + (mine === "hub" ? "Composio." : "Atlas Hub.")); }, b);
      });
      sw.disabled = !!v.backup || (mine !== "hub" && s.state !== "active"); if (!s.hubOnly) btns.appendChild(sw);
      box.appendChild(row);
    });
  }
  function loadHubPhone() { return A.api("/api/hub/phone").then(renderHubPhone).catch(function () {}); }
  $("closeSettings").addEventListener("click", function () { settingsEl.hidden = true; });
  $("clearBtn").addEventListener("click", function () { A.clear().then(function () { settingsEl.hidden = true; }); });
  // Forget this phone's pairing and every saved file, then reload so the pairing screen comes up fresh.
  function resetPairing() {
    var done = function () { location.reload(); };
    var wipe = function () {
      var jobs = [];
      try { if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); })); } catch (e) {}
      try { if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); })); } catch (e) {}
      Promise.all(jobs).then(done, done);
    };
    fetch("/api/signout", { method: "POST", credentials: "same-origin", cache: "no-store" }).then(wipe, wipe);
  }
  $("signOut").addEventListener("click", resetPairing);
  $("hintReset").addEventListener("click", resetPairing);

  // If the PC can't be reached for a while, say why instead of sitting on "PC unreachable".
  var hintTimer = null;
  function checkHint() {
    clearTimeout(hintTimer);
    if (A.link !== false) { $("connHint").hidden = true; return; }
    hintTimer = setTimeout(function () {
      if (A.link !== false) return;
      fetch("/api/whoami", { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.json(); }).then(function (w) {
        $("connHintText").textContent = w.authed ? "The PC answers but the live link keeps dropping. Check Tailscale on both devices." : "This phone is no longer paired.";
        $("connHint").hidden = false;
        if (!w.authed) pairEl.hidden = false;
      }).catch(function () {
        $("connHintText").textContent = "Can't reach the PC. Is Atlas running, and is Tailscale on for both devices?";
        $("connHint").hidden = false;
      });
    }, 6000);
  }
  A.on("link", checkHint); checkHint();

  var deferredInstall = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferredInstall = e; $("installRow").hidden = false; });
  window.addEventListener("appinstalled", function () { $("installRow").hidden = true; });
  $("installBtn").addEventListener("click", function () {
    if (!deferredInstall) return;
    deferredInstall.prompt(); deferredInstall.userChoice.then(function () { deferredInstall = null; $("installRow").hidden = true; });
  });

  /* ---------- notifications ---------- */
  var swReg = null;
  function b64(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function pushSupported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function subscribe() {
    return A.api("/api/push/key").then(function (k) {
      if (!k.enabled) throw new Error("Notifications are not available on the PC server.");
      var key = b64(k.publicKey);
      function make() { return swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
      function same(sub) {
        var cur = sub.options && sub.options.applicationServerKey;
        if (!cur) return false;
        var x = new Uint8Array(cur);
        if (x.length !== key.length) return false;
        for (var i = 0; i < x.length; i++) if (x[i] !== key[i]) return false;
        return true;
      }
      return swReg.pushManager.getSubscription().then(function (sub) {
        if (!sub) return make();
        // A subscription made with different keys (for example by an earlier copy of the control center) is rejected with 403, so replace it.
        return same(sub) ? sub : sub.unsubscribe().then(make);
      });
    }).then(function (sub) { return A.api("/api/push/subscribe", { body: { subscription: sub.toJSON() } }); });
  }
  function updateNotif() {
    var note = $("notifNote"), btn = $("notifBtn");
    if (!pushSupported()) { note.textContent = "Not supported here. Install the app from the browser menu first."; btn.hidden = true; return; }
    var off = $("notifOff");
    btn.hidden = false; off.hidden = true; notifOn = false;
    if (Notification.permission === "denied") { note.textContent = "Blocked. Allow notifications for Atlas in your phone's site settings."; btn.hidden = true; return; }
    if (Notification.permission !== "granted" || !swReg) { note.textContent = "Get pinged when Atlas needs you."; btn.textContent = "Turn on"; return; }
    swReg.pushManager.getSubscription().then(function (sub) {
      notifOn = !!sub;
      if (sub) { note.textContent = "On. Atlas can ping you."; btn.textContent = "Test"; off.hidden = false; }
      else { note.textContent = "Off. Atlas won't send notifications to this phone."; btn.textContent = "Turn on"; }
    }).catch(function () { note.textContent = "Get pinged when Atlas needs you."; btn.textContent = "Turn on"; });
  }
  var notifOn = false;
  $("notifOff").addEventListener("click", function () {
    if (!swReg) return;
    swReg.pushManager.getSubscription().then(function (sub) { return sub ? sub.unsubscribe() : true; })
      .then(function () { return A.api("/api/push/unsubscribe", { method: "POST" }); })
      .then(function () { updateNotif(); $("notifNote").textContent = "Off. Atlas won't send notifications to this phone."; })
      .catch(function (e) { $("notifNote").textContent = "Couldn't turn off: " + e.message; });
  });
  $("notifBtn").addEventListener("click", function () {
    if (!swReg) return;
    function test() {
      return A.api("/api/push/test", { method: "POST" }).then(function (r) {
        $("notifNote").textContent = !r.subscribed ? "This phone isn't subscribed yet. Try again."
          : r.sent ? "Test sent. If nothing appeared, check Android's notification settings for Atlas."
          : "Could not deliver (error " + r.failed.join(", ") + "). Turn notifications off and on again.";
        $("notifOff").hidden = false; $("notifBtn").textContent = "Test";
      });
    }
    if (Notification.permission === "granted") { subscribe().then(test).catch(function (e) { $("notifNote").textContent = e.message; }); return; }
    Notification.requestPermission().then(function (p) {
      updateNotif();
      if (p === "granted") return subscribe().then(test);
    }).catch(function (e) { $("notifNote").textContent = e.message; });
  });


  /* ---------- talk (live conversation) ---------- */
  var T = window.AtlasTalk, talkBtn = $("talk"), talkBar = $("talkbar");
  var TALK_TEXT = { listening: "Listening. Go ahead and speak.", hearing: "Hearing you...", transcribing: "Working out what you said...",
    thinking: "Atlas is thinking. Tap here to interrupt.", speaking: "Atlas is speaking. Tap here to interrupt.",
    waiting: "Waiting for you to say \"Hey Atlas\"." };
  function renderTalk() {
    talkBtn.setAttribute("aria-pressed", T.talking ? "true" : "false");
    talkBtn.textContent = T.talking ? "End" : "Talk";
    talkBar.hidden = !T.on && !T.error;
    talkBar.setAttribute("data-s", T.state);
    talkBar.textContent = T.on ? (TALK_TEXT[T.state] || "") : "";
    if (T.error) { var e = document.createElement("span"); e.className = "err"; e.textContent = T.error; talkBar.appendChild(e); }
  }
  T.onchange(renderTalk);
  talkBtn.addEventListener("click", function () { if (T.talking) T.endTalk(); else if (T.on) T.talkNow(); else T.start().catch(function () {}); });
  var wakeBox = $("wakeOn");
  if (wakeBox) {
    wakeBox.checked = T.wake;
    wakeBox.addEventListener("change", function () { T.setWake(wakeBox.checked).catch(function () { wakeBox.checked = false; T.wake = false; try { localStorage.setItem("atlas.wake", "0"); } catch (e) { /* optional */ } }); });
  }
  // Come back armed after a reload. Browsers sometimes need one tap first before they let the microphone start.
  function armWake() { if (T.wake && !T.on) T.start({ wakeOnly: true }).catch(function () {}); }
  armWake();
  document.addEventListener("pointerdown", function () { if (T.wake && !T.on) armWake(); }, { passive: true });
  talkBar.addEventListener("click", function () { if (T.on && (T.state === "thinking" || T.state === "speaking")) T.interrupt(); });
  renderTalk();


  /* ---------- test call ---------- */
  var callBtn = $("callBtn"), callEnd = $("callEnd"), callNote = $("callNote"), callState = { st: null, call: null };
  function renderCall() {
    var st = callState.st, c = callState.call, live = c && c.state !== "ended";
    callBtn.disabled = !st || !st.configured || live;
    callEnd.hidden = !live;
    if (!st) callNote.textContent = "Atlas phones this number for a test conversation.";
    else if (!st.configured) callNote.textContent = "Not set up on the PC yet (config.json is missing: " + st.missing.join(", ") + ").";
    else if (live && c.kind === "restaurant") callNote.textContent = "On a call with " + c.who + ". Tap End call to stop it.";
    else if (live) callNote.textContent = { dialing: "Calling...", ringing: "Ringing...", answered: "Connecting...", connected: "On the call." }[c.state] || "On a call.";
    else if (c && c.reason) callNote.textContent = "Last call ended" + (c.error ? ": " + c.error : " (" + c.reason + ").");
    else callNote.textContent = "Atlas phones the number on the PC for a test conversation.";
  }
  function loadCall() { return A.api("/api/call/status").then(function (st) { callState.st = st; callState.call = st.active || st.last; renderCall(); }).catch(function () {}); }
  A.on("call", function (c) { callState.call = c; renderCall(); if (c && c.state === "ended") loadCall(); });
  callBtn.addEventListener("click", function () {
    callBtn.disabled = true; callNote.textContent = "Starting the call...";
    A.api("/api/call/test", { method: "POST" }).then(function (r) { callState.call = r.call; renderCall(); })
      .catch(function (e) { callNote.textContent = e.message; setTimeout(loadCall, 4000); });
  });
  callEnd.addEventListener("click", function () { A.api("/api/call/hangup", { method: "POST" }).then(loadCall).catch(function () {}); });

  /* ---------- voice ---------- */
  var V = window.AtlasVoice;
  function renderVoice() {
    var btn = $("voiceBtn"), note = $("voiceNote"), s = V.status;
    btn.textContent = V.on ? "Turn off" : "Turn on";
    if (V.error) note.textContent = V.error;
    else if (V.on) note.textContent = "On. Atlas speaks his replies.";
    else if (s && !(s.enabled && s.installed && s.running && s.ready)) note.textContent = V.summary();
    else note.textContent = "Atlas talks out loud, using the voice on your PC.";
  }
  V.onchange(renderVoice);
  [["stWhisper", "[whisper] I have a secret to tell you."], ["stSoft", "[soft] Everything is going to be okay."], ["stShout", "[shout] We did it! That worked!"], ["stLaugh", "[laughs] Okay, that one got me."]].forEach(function (x) {
    $(x[0]).addEventListener("click", function () {
      $("styleNote").textContent = V.styles ? "Playing. App version 29, voice styles available." : "This phone is running old files. Close the app completely and reopen it.";
      V.say(x[1]);
      setTimeout(function () { if (V.error) $("styleNote").textContent = "Voice problem: " + V.error; }, 2500);
    });
  });
  $("voiceBtn").addEventListener("click", function () { V.setOn(!V.on); V.refresh(); });
  renderVoice();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/m/sw.js", { scope: "/m/" }).then(function (reg) {
      swReg = reg; return navigator.serviceWorker.ready;
    }).then(function (reg) {
      swReg = reg;
      // If notifications were already allowed, keep the PC's copy of this phone's subscription fresh.
      // Only when this phone is still subscribed, so turning notifications off stays off.
      A.on("history", function () {
        if (!pushSupported() || Notification.permission !== "granted") return;
        swReg.pushManager.getSubscription().then(function (sub) { if (sub) return subscribe(); }).catch(function () {});
      });
    }).catch(function () {});
  }

  window.AtlasReservations.mount($("reslist"));
  var appEl = document.querySelector(".app");
  window.AtlasViews.mount({ tabs: $("viewTabs"), host: $("viewHost"), onChange: function (v) { appEl.classList.toggle("av-other", v !== "core"); } });
  A.start();
})();
