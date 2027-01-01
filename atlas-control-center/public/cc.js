/* Control center page logic. The server owns the conversation; this page shows it and sends to it. */
(function () {
  "use strict";
  var A = window.AtlasClient, H = window.AtlasHolo;
  function $(id) { return document.getElementById(id); }
  var logEl = $("log"), msgEl = $("msg"), sendBtn = $("send"), composer = $("composer"), modelSel = $("model"),
      connEl = $("conn"), connText = $("connText"), pingsEl = $("pings"),
      statesBtn = $("statesBtn"), phoneBtn = $("phoneBtn"), statesPanel = $("controls"), phonePanel = $("phonePanel");

  A.drive(H);

  // The header can wrap onto two rows on a narrow window, so the panels start wherever it ends.
  var headEl = document.querySelector(".chathead");
  function syncHead() { if (headEl && headEl.parentNode) headEl.parentNode.style.setProperty("--headH", (headEl.offsetHeight + 8) + "px"); }
  syncHead(); window.addEventListener("resize", syncHead);
  if (window.ResizeObserver && headEl) new ResizeObserver(syncHead).observe(headEl);

  /* ---------- chat log ---------- */
  function scrollDown() { logEl.scrollTop = logEl.scrollHeight; }
  function setText(node, text) {
    var near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 80;
    node.textContent = text;
    if (near) scrollDown();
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
  A.on("done", function (d) {
    var n = streams[d.id];
    if (n) { setText(n, A.shownText(d.message)); A.receipts(n.parentNode, d.message); A.askButtons(n.parentNode, d.message); if (d.message.text) A.rateBar(n.parentNode, d.message); if (d.message.pages && d.message.pages.length) { window.AtlasPages.render(d.message.pages, n.parentNode); scrollDown(); } if (d.message.cad && d.message.cad.length) { window.AtlasCad.render(d.message.cad, n.parentNode); scrollDown(); } delete streams[d.id]; } else addMsg(d.message);
  });
  A.on("failed", function (d) {
    var n = streams[d.id];
    if (n) { n.parentNode.remove(); delete streams[d.id]; }
    addSys(d.message);
  });
  A.on("cleared", function () { logEl.innerHTML = ""; streams = {}; });
  A.liveStatus(logEl, scrollDown);

  /* ---------- status, model, send button ---------- */
  function refresh() {
    var on = A.link && A.online;
    connEl.dataset.on = on ? "1" : "0";
    connText.textContent = !A.link ? (A.link === null ? "Connecting" : "Offline") : A.online ? "Connected" : "Ollama offline";
    sendBtn.textContent = A.busy ? "Stop" : "Send";
    sendBtn.disabled = !A.busy && !on;
    if (A.models.length) {
      modelSel.innerHTML = "";
      A.models.forEach(function (n) { var o = document.createElement("option"); o.value = n; o.textContent = n + (A.modelInfo && A.modelInfo[n] && A.modelInfo[n].vision ? " (sees images)" : ""); modelSel.appendChild(o); });
      modelSel.value = A.model;
    } else if (A.online) {
      modelSel.innerHTML = '<option value="">No models installed</option>';
    }
  }
  ["state", "link", "start", "done", "failed"].forEach(function (e) { A.on(e, refresh); });
  A.on("state", function () {
    var rc = $("roleChat"), rk = $("roleCalls"), rb = $("roleBuilds");
    if (rc) { rc.textContent = A.model || "-"; rk.textContent = A.callModel || A.model || "-"; rb.textContent = A.buildModel || A.model || "-"; }
    if (A.online && !A.models.length && !refresh.warned) { refresh.warned = true; addSys("No models installed yet. In a terminal, run: ollama pull " + (A.defaultModel || "llama3.1:8b")); }
  });
  modelSel.addEventListener("change", function () { A.setModel(modelSel.value).catch(function (e) { addSys(e.message); }); });

  /* ---------- composer ---------- */
  var att = window.AtlasAttach.mount({ button: $("attach"), input: $("fileIn"), tray: $("tray"), onError: function (m) { addSys(m); } });
  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0; }
  document.addEventListener("dragover", function (e) { if (hasFiles(e)) { e.preventDefault(); document.body.classList.add("dropping"); } });
  document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
  document.addEventListener("drop", function (e) { if (hasFiles(e)) { e.preventDefault(); document.body.classList.remove("dropping"); att.add(e.dataTransfer.files); } });
  msgEl.addEventListener("paste", function (e) {
    var fs = e.clipboardData && e.clipboardData.files;
    if (fs && fs.length) { e.preventDefault(); att.add(fs); }
  });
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
  var coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  msgEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !coarse) {
      e.preventDefault();
      if (composer.requestSubmit) composer.requestSubmit(); else sendBtn.click();
    }
  });
  msgEl.addEventListener("input", function () { autoGrow(); A.typing(!!msgEl.value.trim()); });
  msgEl.addEventListener("blur", function () { A.typing(false); });
  $("clear").addEventListener("click", function () { A.clear(); });

  /* ---------- pings ---------- */
  function renderPings() {
    pingsEl.innerHTML = "";
    // Suggestions from forwarded phone notifications are handled on the phone only.
    A.pings.filter(function (p) { return p.status === "open" && !p.fromNotify; }).forEach(function (p) {
      var card = document.createElement("div"); card.className = "ping";
      var q = document.createElement("div"); q.className = "q"; q.textContent = p.text; card.appendChild(q);
      if (p.detail) { var dt = document.createElement("pre"); dt.className = "detail"; dt.textContent = p.detail; card.appendChild(dt); }
      var opts = document.createElement("div"); opts.className = "opts";
      p.options.forEach(function (o) {
        var b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = o;
        b.addEventListener("click", function () { opts.querySelectorAll("button").forEach(function (x) { x.disabled = true; }); A.answer(p.id, o).catch(function (e) { addSys(e.message); renderPings(); }); });
        opts.appendChild(b);
      });
      card.appendChild(opts); pingsEl.appendChild(card);
    });
  }
  ["pings", "ping", "pingupdate"].forEach(function (e) { A.on(e, renderPings); });

  /* ---------- weather ---------- */
  function renderWx(v) {
    if (document.activeElement !== $("wxPlace")) $("wxPlace").value = v.settings.place;
    $("wxUnits").value = v.settings.units; $("wxProv").value = v.settings.provider; $("wxAlerts").checked = v.settings.alerts !== false;
    $("wxText").textContent = v.text || (v.error ? "" : "Loading...");
    $("wxStatus").textContent = v.error ? v.error : (v.settings.provider === "google" && !v.googleKey ? "Google weather needs \"googleWeatherKey\" in config.json." : "");
    $("wxShow").disabled = !v.data;
  }
  function loadWx() { return A.api("/api/weather").then(renderWx).catch(function () { $("wxStatus").textContent = "Couldn't load the weather."; }); }
  function wxSave(patch) { $("wxStatus").textContent = ""; return A.api("/api/weather", { body: Object.assign({ action: "settings" }, patch) }).then(renderWx).catch(function (e) { $("wxStatus").textContent = e.message; }); }
  $("wxSet").addEventListener("click", function () { var p = $("wxPlace").value.trim(); if (p) wxSave({ place: p }); });
  $("wxPlace").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("wxSet").click(); } });
  $("wxUnits").addEventListener("change", function () { wxSave({ units: $("wxUnits").value }); });
  $("wxProv").addEventListener("change", function () { wxSave({ provider: $("wxProv").value }); });
  $("wxAlerts").addEventListener("change", function () { wxSave({ alerts: $("wxAlerts").checked }); });
  /* ---------- email clean-up: marketing senders -> checklist -> approve -> archive ---------- */
  var mt = { picked: {}, view: null, timer: 0 };
  function mtFmt(n) { return Number(n || 0).toLocaleString("en-US"); }
  function mtPickedList() { return Object.keys(mt.picked).filter(function (k) { return mt.picked[k]; }); }
  function mtRenderPicked() {
    var n = mtPickedList().length, emails = 0;
    ((mt.view && mt.view.senders) || []).forEach(function (s) { if (mt.picked[s.key]) emails += s.count; });
    $("mtPicked").textContent = n ? n + " ticked (" + mtFmt(emails) + "+ emails found so far)" : "";
    $("mtCount").disabled = !n || !(mt.view && mt.view.modify) || !$("mtConfirm").hidden;
    Array.prototype.forEach.call($("mtList").children, function (row) { row.classList.toggle("on", !!mt.picked[row.dataset.key]); });
  }
  function mtRender(v) {
    mt.view = v;
    var st = "";
    if (!v.ready) st = "Connect Google with Gmail first (Notes tab).";
    else if (v.scanning) st = v.total ? "Reading senders: " + mtFmt(v.done) + " of " + mtFmt(v.total) + " emails..." : "Searching your inbox...";
    else if (v.error) st = v.error;
    else if (v.last) st = v.last;
    else if (v.scannedAt) st = "Found " + v.senders.length + " sender" + (v.senders.length === 1 ? "" : "s") + " in " + mtFmt(v.scanned) + " emails" + (v.more ? " (the newest " + mtFmt(v.scanned) + " only; run it again after archiving to find more)" : "") + "." + (v.missed ? " Gmail was busy, so " + mtFmt(v.missed) + " email" + (v.missed === 1 ? " wasn't" : "s weren't") + " read and " + (v.missed === 1 ? "isn't" : "aren't") + " counted here; search again to include them. Archiving still finds every email from a sender." : "");
    if (v.ready && !v.modify) st += (st ? " " : "") + "To archive, Atlas needs permission to change email: press Connect Google again in the Notes tab.";
    $("mtStatus").textContent = st;
    $("mtScan").disabled = !v.ready || v.scanning;
    $("mtScan").textContent = v.scannedAt ? "Search again" : "Find marketing senders";
    var known = {}; v.senders.forEach(function (s) { known[s.key] = 1; });
    Object.keys(mt.picked).forEach(function (k) { if (!known[k]) delete mt.picked[k]; });
    var list = $("mtList"); list.textContent = "";
    v.senders.forEach(function (s) {
      var row = document.createElement("label"); row.className = "mtRow"; row.dataset.key = s.key; row.title = s.emails.join(", ");
      var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!mt.picked[s.key];
      cb.addEventListener("change", function () { mt.picked[s.key] = cb.checked; mtHideConfirm(); mtRenderPicked(); });
      var who = document.createElement("div"); who.className = "mtWho";
      var b = document.createElement("b"); b.textContent = s.name || s.key;
      [[s.edu, "College", "edu"], [s.promo, "Promotions", ""], [s.unsub, "Unsubscribe link", ""]].forEach(function (t) { if (t[0]) { var g = document.createElement("span"); g.className = "mtTag " + t[2]; g.textContent = t[1]; b.appendChild(g); } });
      var sub = document.createElement("span"); sub.textContent = (s.emails.length > 1 ? s.emails.length + " addresses at " + s.domains.join(", ") : s.emails[0]) + " · " + s.subject;
      who.appendChild(b); who.appendChild(sub);
      if (s.otherNames && s.otherNames.length) { var al = document.createElement("span"); al.className = "mtAlso"; al.textContent = "Also as: " + s.otherNames.join(", ") + (s.moreNames ? " + " + s.moreNames + " more" : ""); who.appendChild(al); }
      var n = document.createElement("span"); n.className = "mtN"; n.textContent = mtFmt(s.count);
      row.appendChild(cb); row.appendChild(who); row.appendChild(n); list.appendChild(row);
    });
    $("mtListWrap").hidden = !v.senders.length;
    if (v.pending) mtShowConfirm(v.pending); else mtHideConfirm();
    mtRenderPicked();
    clearTimeout(mt.timer);
    if (v.scanning) mt.timer = setTimeout(loadMt, 1000);
  }
  function mtShowConfirm(p) {
    $("mtConfirmText").textContent = "Archive " + mtFmt(p.n) + " inbox email" + (p.n === 1 ? "" : "s") + " from " + (p.senders.length === 1 ? p.senders[0] : p.senders.length + " senders") + "? They stay in All Mail." + (p.more ? " More match than this; only these " + mtFmt(p.n) + " would be archived." : "");
    var fresh = $("mtConfirm").hidden;
    $("mtYes").dataset.token = p.token; $("mtConfirm").hidden = false; $("mtCount").disabled = true;
    if (fresh && $("mtConfirm").scrollIntoView) $("mtConfirm").scrollIntoView({ block: "nearest" });
  }
  function mtHideConfirm() { $("mtConfirm").hidden = true; delete $("mtYes").dataset.token; }
  function mtErr(e) { $("mtStatus").textContent = e.message; }
  function mtPost(body) { return A.api("/api/mailtidy", { body: body }).then(mtRender); }
  function loadMt() { return A.api("/api/mailtidy").then(mtRender).catch(function () { $("mtStatus").textContent = "Couldn't load email clean-up."; }); }
  $("mtScan").addEventListener("click", function () { mt.picked = {}; mtPost({ action: "scan" }).catch(mtErr); });
  $("mtAll").addEventListener("click", function () { ((mt.view && mt.view.senders) || []).forEach(function (s) { mt.picked[s.key] = true; }); mtRender(mt.view); });
  $("mtNone").addEventListener("click", function () { mt.picked = {}; mtRender(mt.view); });
  $("mtCount").addEventListener("click", function () {
    $("mtCount").disabled = true; $("mtStatus").textContent = "Counting every inbox email from those senders...";
    mtPost({ action: "count", senders: mtPickedList() }).catch(function (e) { mtErr(e); mtRenderPicked(); });
  });
  $("mtYes").addEventListener("click", function () {
    var token = $("mtYes").dataset.token; if (!token) return;
    $("mtYes").disabled = true; $("mtStatus").textContent = "Archiving...";
    mtPost({ action: "archive", token: token }).catch(mtErr).then(function () { $("mtYes").disabled = false; });
  });
  $("mtNo").addEventListener("click", function () { mtPost({ action: "cancel" }).catch(mtErr); });

  $("wxShow").addEventListener("click", function () { A.api("/api/weather", { body: { action: "show" } }).then(function (v) { renderWx(v); $("wxStatus").textContent = "Posted in the chat."; }).catch(function (e) { $("wxStatus").textContent = e.message; }); });

  /* ---------- morning summary ---------- */
  function renderMorning(o) {
    $("mnOn").checked = !!o.settings.on; if (document.activeElement !== $("mnTime")) $("mnTime").value = o.settings.time;
    var c = o.connected, names = [c.calendar && "Calendar", c.todoist && "Todoist", c.gmail && "Gmail"].filter(Boolean);
    $("mnStatus").textContent = names.length ? "Reads: " + names.join(", ") + "." + (o.latest ? " Last summary: " + new Date(o.latest.ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + "." : "") : "Nothing to read yet. Connect Google (Calendar, Gmail) or Todoist in the Notes tab first.";
    $("mnNow").disabled = !names.length;
    $("mnLatest").textContent = o.latest ? o.latest.text : "No summary yet. Press Summarize now.";
  }
  function loadMorning() { return A.api("/api/morning").then(renderMorning).catch(function () { $("mnStatus").textContent = "Couldn't load the morning summary."; }); }
  function mnSave() { return A.api("/api/morning", { body: { action: "settings", on: $("mnOn").checked, time: $("mnTime").value } }).then(renderMorning).catch(function (e) { $("mnStatus").textContent = e.message; }); }
  $("mnOn").addEventListener("change", mnSave); $("mnTime").addEventListener("change", mnSave);
  $("mnNow").addEventListener("click", function () {
    $("mnNow").disabled = true; $("mnStatus").textContent = "Gathering...";
    A.api("/api/morning", { body: { action: "generate" } }).then(renderMorning).catch(function (e) { $("mnStatus").textContent = e.message; $("mnNow").disabled = false; });
  });
  A.on("morning", function (o) { if (!morningPanel.hidden) renderMorning(o); });

  /* ---------- work sessions ---------- */
  var wkTimer = null;
  function wkWhen(ts) { return new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function renderWork(o) {
    var cur = o.current;
    $("wkStart").hidden = !!cur; $("wkStop").hidden = !cur; $("wkGoal").disabled = !!cur; $("wkMin").disabled = !!cur;
    $("wkStatus").textContent = cur ? A.sessionStatusText(cur) + (cur.untrusted ? " · read-only now (it read untrusted content)" : "") : "";
    var box = $("wkNotes"); box.textContent = "";
    if (!cur) { var n = document.createElement("p"); n.className = "note"; n.textContent = "No session running."; box.appendChild(n); }
    else (cur.notes || []).slice().reverse().forEach(function (x) { var d = document.createElement("div"); d.className = "wkN " + x.kind; var b = document.createElement("b"); b.textContent = x.kind; d.appendChild(b); d.appendChild(document.createTextNode(x.text)); box.appendChild(d); });
    var past = $("wkPast"); past.textContent = "";
    if (!o.past.length) { var e = document.createElement("p"); e.className = "note"; e.textContent = "Finished sessions appear here with their reports."; past.appendChild(e); }
    o.past.forEach(function (p) {
      var d = document.createElement("div"); d.className = "wkP";
      var w = document.createElement("div"); w.className = "when"; w.textContent = wkWhen(p.startedAt) + " · " + A.sessionStatusText(p) + " · " + p.turns + " turns";
      var g = document.createElement("div"); g.textContent = p.goal;
      var rp = document.createElement("pre"); rp.textContent = p.report || "";
      var row = document.createElement("div"); row.className = "row";
      var c = document.createElement("button"); c.type = "button"; c.className = "ghost"; c.textContent = "Continue this";
      c.disabled = !!cur; c.addEventListener("click", function () { wkPost({ action: "start", continueId: p.id, minutes: Number($("wkMin").value) || 30 }); });
      row.appendChild(c); d.appendChild(w); d.appendChild(g); if (p.report) d.appendChild(rp); d.appendChild(row); past.appendChild(d);
    });
    clearInterval(wkTimer); if (cur) wkTimer = setInterval(function () { if (!workPanel.hidden) $("wkStatus").textContent = A.sessionStatusText(cur) + (cur.untrusted ? " · read-only now (it read untrusted content)" : ""); }, 20000);
  }
  /* ---------- code sandbox, drafted tools, workspace files, backups (Work tab) ---------- */
  function cel(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function cbtn(label, fn, primary) { var b = cel("button", primary ? "btn" : "ghost", label); b.type = "button"; b.addEventListener("click", fn); return b; }
  function fileHref(p, dl) { return "/api/code/file?path=" + encodeURIComponent(p) + (dl ? "&download=1" : ""); }
  function loadCode() {
    A.api("/api/code").then(function (v) {
      var s = v.sandbox || {};
      $("cdStatus").textContent = !v.on ? "Code is switched off (atlas-settings.json, code.on)." : !s.engine ? (s.error || "Docker isn't running.") : s.building ? "Building the sandbox image (a few minutes, once)..." : !s.image ? "Docker " + s.version + " is running; the sandbox image isn't built yet." : "Ready: Docker " + s.version + ", sandbox image built. Coding uses " + (v.buildModel || "-") + "; CAD previews are checked by " + (v.visionModel || "no model that can see images") + ". Workspace: " + (v.dir || "");
      $("cdBuild").hidden = !(s.engine && !s.image && !s.building);
      var fl = $("cdFiles"); fl.textContent = "";
      (v.files || []).filter(function (f) { return !f.dir; }).slice(0, 200).forEach(function (f) { var row = cel("div", "row"); var a = cel("a", "", f.path + (f.link ? " (link, ignored)" : "")); if (!f.link) { a.href = fileHref(f.path, true); a.setAttribute("download", ""); } row.appendChild(a); row.appendChild(cel("span", "note", f.size != null ? " " + (f.size < 1024 ? f.size + " B" : Math.round(f.size / 1024) + " KB") : "")); fl.appendChild(row); });
      if (!fl.firstChild) fl.appendChild(cel("p", "note", "Empty."));
      var bk = $("cdBackups"); bk.textContent = "";
      (v.backups || []).slice(0, 60).forEach(function (b) { var row = cel("div", "row"); row.appendChild(cel("span", "note", persWhen(b.ts) + " · " + b.path + " · " + b.reason + " (" + b.by + ")")); row.appendChild(cbtn("Restore", function () { if (!window.confirm("Put back this version of " + b.path + "? The current file is backed up first.")) return; A.api("/api/code", { body: { action: "restore", id: b.id } }).then(function () { $("cdMsg").textContent = "Restored " + b.path + "."; loadCode(); }).catch(function (e) { $("cdMsg").textContent = e.message; }); })); bk.appendChild(row); });
      if (!bk.firstChild) bk.appendChild(cel("p", "note", "No backups yet."));
    }).catch(function () { $("cdStatus").textContent = "Couldn't load the code sandbox status."; });
    A.api("/api/drafts").then(renderDrafts).catch(function () {});
  }
  function draftPost(body) { return A.api("/api/drafts", { body: body }).then(function (r) { renderDrafts(r.drafts || r); }).catch(function (e) { $("cdMsg").textContent = e.message; loadCode(); }); }
  function renderDrafts(d) {
    var host = $("cdTools"); host.textContent = "";
    (d.proposals || []).forEach(function (p) {
      var box = cel("div", "group stack");
      box.appendChild(cel("strong", "", "Waiting for your approval: " + p.name + " v" + p.version + (p.replaces ? " (a change to the approved version)" : "")));
      box.appendChild(cel("p", "note", p.manifest.description));
      box.appendChild(cel("p", "note", "Permissions: network " + (p.manifest.permissions.network ? "ON" : "off") + ", " + p.manifest.permissions.timeoutSeconds + " s per run, sandbox only." + (p.manifest.ignored.length ? " Ignored (tools can't set these): " + p.manifest.ignored.join(", ") + "." : "")));
      box.appendChild(cel("p", "note", "Tests " + (p.tests.ok ? "passed" : "FAILED") + ":"));
      box.appendChild(cel("pre", "persBox", p.tests.output || "(no output)"));
      p.files.forEach(function (f) { box.appendChild(cel("p", "note", f.path)); box.appendChild(cel("pre", "persBox", f.text)); });
      var row = cel("div", "row");
      row.appendChild(cbtn("Approve", function () { draftPost({ action: "approve", id: p.id }); }, true));
      row.appendChild(cbtn("Decline", function () { draftPost({ action: "decline", id: p.id }); }));
      box.appendChild(row); host.appendChild(box);
    });
    (d.tools || []).forEach(function (t) {
      var row = cel("div", "row");
      row.appendChild(cel("span", "", "my_" + t.name + " v" + t.version + (t.on ? "" : " (off)") + " · used " + t.uses + "x · network " + (t.manifest.permissions.network ? "on" : "off")));
      row.appendChild(cbtn(t.on ? "Switch off" : "Switch on", function () { draftPost({ action: t.on ? "off" : "on", name: t.name }); }));
      row.appendChild(cbtn("Remove", function () { if (window.confirm("Remove the tool " + t.name + "? Atlas would have to draft it again and ask you.")) draftPost({ action: "remove", name: t.name }); }));
      host.appendChild(row);
    });
    if (!host.firstChild) host.appendChild(cel("p", "note", "None yet. When Atlas lacks an ability it can draft a tool; you'll see the code, tests and permissions here and on your phone before it's added."));
  }
  $("cdBuild").addEventListener("click", function () { $("cdMsg").textContent = "Building..."; A.api("/api/code", { body: { action: "build" } }).then(loadCode).catch(function (e) { $("cdMsg").textContent = e.message; }); });
  A.on("code", function () { if (!workPanel.hidden) loadCode(); }); A.on("drafts", function (d) { if (!workPanel.hidden) renderDrafts(d); }); A.on("cad", function () { if (!workPanel.hidden) loadCode(); });
  function loadWork() { return A.api("/api/session").then(function (o) { if (!$("wkGoal").value && !o.current) $("wkMin").value = o.defaultMinutes; renderWork(o); }).catch(function () { $("wkStatus").textContent = "Couldn't load sessions."; }); }
  function wkPost(body) { return A.api("/api/session", { body: body }).then(renderWork).catch(function (e) { $("wkStatus").textContent = e.message; }); }
  $("wkStart").addEventListener("click", function () { var g = $("wkGoal").value.trim(); if (g.length < 5) { $("wkStatus").textContent = "Describe the goal first."; return; } wkPost({ action: "start", goal: g, minutes: Number($("wkMin").value) || 30 }).then(function () { $("wkGoal").value = ""; }); });
  $("wkStop").addEventListener("click", function () { wkPost({ action: "stop" }); });
  A.on("session", function () { if (!workPanel.hidden) loadWork(); });

  /* ---------- personality ---------- */
  var persDirty = false;
  function persWhen(ts) { return ts ? new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never"; }
  function renderPers(v) {
    $("persOn").checked = !!v.enabled;
    $("persFound").textContent = v.foundation || "(persona.txt is empty, so Atlas uses a short built-in default.)";
    if (!persDirty || document.activeElement !== $("persGrown")) $("persGrown").value = v.grown || "";
    $("persCount").textContent = ($("persGrown").value.length) + " / " + v.max + " characters";
    $("persStatus").textContent = (v.reflecting ? "Atlas is reflecting right now... " : "") + (v.enabled ? "Growing." : "Paused: Atlas keeps what it has but adds nothing.") +
      " Last reflection: " + persWhen(v.lastReflectTs) + ". " + v.pendingMessages + " message" + (v.pendingMessages === 1 ? "" : "s") + " since then." + (v.lastSummary ? " Latest: " + v.lastSummary : "");
    $("persReflect").disabled = !!v.reflecting;
    var h = $("persHist"); h.textContent = "";
    if (!v.history.length) { var n = document.createElement("p"); n.className = "note"; n.textContent = "No changes yet. Atlas reflects when it goes to rest mode, every 24 messages, or when you press Reflect now."; h.appendChild(n); }
    v.history.forEach(function (x) {
      var d = document.createElement("div"); d.className = "persH";
      var w = document.createElement("div"); w.className = "when"; w.textContent = persWhen(x.ts) + " · " + ({ note: "Atlas noted", rest: "Reflection at rest", auto: "Reflection", manual: "Reflect now", you: "You", revert: "Revert", reset: "Reset" }[x.source] || x.source);
      var t = document.createElement("div"); t.textContent = x.reason || "Changed.";
      var r = document.createElement("div"); r.className = "row";
      var u = document.createElement("button"); u.type = "button"; u.className = "ghost"; u.textContent = "Undo this change";
      u.addEventListener("click", function () { persPost({ action: "undo", index: x.index }); });
      var b = document.createElement("button"); b.type = "button"; b.className = "ghost"; b.textContent = "Go back to this version";
      b.addEventListener("click", function () { persPost({ action: "revert", index: x.index }); });
      r.appendChild(u); r.appendChild(b); d.appendChild(w); d.appendChild(t); d.appendChild(r); h.appendChild(d);
    });
  }
  var trConfirm = "DELETE TRAINING DATA";
  $("trDelete").addEventListener("click", function () {
    var typed = window.prompt("This permanently deletes every saved exchange, rating, correction, tool trace and honesty pair. The chat is not affected, and this cannot be undone.\n\nType " + trConfirm + " to confirm.");
    if (typed === null) return;
    if (typed.trim() !== trConfirm) { window.alert("Nothing was deleted (the confirmation didn't match)."); return; }
    A.api("/api/training/delete", { body: { confirm: typed.trim() } }).then(function (r) { window.alert("Deleted " + r.deleted + " saved exchange(s)."); loadTraining(); }).catch(function (e) { window.alert("Not deleted: " + (e && e.message || e)); });
  });
  function loadTraining() { A.api("/api/training").then(function (c) { if (c.confirm) trConfirm = c.confirm; var s = c.store || {}; $("trStat").textContent = (s.exchanges || 0) + " exchanges saved" + (s.withTools ? " (" + s.withTools + " with tool use)" : "") + ". Rated: " + c.good + " good, " + c.bad + " bad (" + c.corrected + " with a correction). Around 500 or more rated replies is a good point to start fine-tuning.";
    var h = c.honesty || { total: 0 }; $("trHonStat").textContent = "Honesty pairs: " + h.total + (h.total ? " (" + ["critic_revision", "held_position", "disagreed", "caved"].filter(function (k) { return h[k]; }).map(function (k) { return h[k] + " " + k.replace("_", " "); }).join(", ") + ")" : "") + "."; }).catch(function () {}); }
  A.on("rated", loadTraining);
  function loadPers() { loadTraining(); return A.api("/api/personality").then(function (v) { persDirty = false; renderPers(v); }).catch(function () { $("persStatus").textContent = "Couldn't load the personality."; }); }
  function persPost(body) {
    $("persMsg").textContent = body.action === "reflect" ? "Reflecting..." : "";
    return A.api("/api/personality", { body: body }).then(function (v) { persDirty = false; renderPers(v); $("persMsg").textContent = v.message || ""; })
      .catch(function (e) { $("persMsg").textContent = e.message; });
  }
  $("persOn").addEventListener("change", function () { persPost({ action: "toggle", on: $("persOn").checked }); });
  $("persReflect").addEventListener("click", function () { persPost({ action: "reflect" }); });
  $("persSave").addEventListener("click", function () { persPost({ action: "save", text: $("persGrown").value }); });
  $("persGrown").addEventListener("input", function () { persDirty = true; });
  var persResetArmed = 0;
  $("persReset").addEventListener("click", function () {
    if (Date.now() - persResetArmed > 5000) { persResetArmed = Date.now(); $("persMsg").textContent = "Press Reset again within 5 seconds to wipe it (you can still undo from History)."; return; }
    persResetArmed = 0; persPost({ action: "reset" });
  });
  A.on("personality", function (d) { if (!persPanel.hidden) loadPers(); });

  /* ---------- panels ---------- */
  var voiceBtn = $("voiceBtn"), voicePanel = $("voicePanel"), modelsBtn = $("modelsBtn"), modelsPanel = $("modelsPanel"), notesBtn = $("notesBtn"), notesPanel = $("notesPanel"), persBtn = $("persBtn"), persPanel = $("persPanel"), workBtn = $("workBtn"), workPanel = $("workPanel"), morningBtn = $("morningBtn"), morningPanel = $("morningPanel"), weatherBtn = $("weatherBtn"), weatherPanel = $("weatherPanel"), emailBtn = $("emailBtn"), emailPanel = $("emailPanel"), connBtn = $("connBtn"), connPanel = $("connPanel");
  var panels = [
    { panel: statesPanel, btn: statesBtn, label: "States" },
    { panel: phonePanel, btn: phoneBtn, label: "Phone" },
    { panel: voicePanel, btn: voiceBtn, label: "Voice" },
    { panel: modelsPanel, btn: modelsBtn, label: "Models" },
    { panel: notesPanel, btn: notesBtn, label: "Notes" },
    { panel: persPanel, btn: persBtn, label: "Personality" },
    { panel: workPanel, btn: workBtn, label: "Work" },
    { panel: morningPanel, btn: morningBtn, label: "Morning" },
    { panel: weatherPanel, btn: weatherBtn, label: "Weather" },
    { panel: emailPanel, btn: emailBtn, label: "Email" },
    { panel: connPanel, btn: connBtn, label: "Connections" },
    { panel: $("jrPanel"), btn: $("jrBtn"), label: "Journal" },
    { panel: $("auPanel"), btn: $("auBtn"), label: "Autonomy" },
    { panel: $("hlPanel"), btn: $("hlBtn"), label: "Health" }
  ];
  function toggle(which) {
    var show = which.panel.hidden;
    panels.forEach(function (x) { x.panel.hidden = true; x.btn.setAttribute("aria-expanded", "false"); x.btn.textContent = x.label; });
    if (show) { which.panel.hidden = false; which.btn.setAttribute("aria-expanded", "true"); }
    return show;
  }
  statesBtn.addEventListener("click", function () { toggle(panels[0]); });
  /* ---------- health: everything Atlas depends on, and what the checks caught today ---------- */
  var MISS_NAMES = { claimed_memory_save: "said it saved to memory without saving", claimed_change: "said it changed something without a tool", claimed_approval: "said an approval was waiting when none was", ungrounded: "answered about your calendar or to-dos without looking", gate_sent_back: "asked you something it could do itself", gate_lookup_first: "asked before looking it up", gate_escalated: "asked for your call", empty_reply: "came back with an empty reply", false_change_replaced: "a false 'done' was corrected", false_memory_replaced: "a false 'saved' was corrected", false_approval_replaced: "a false 'waiting for approval' was corrected" };
  function hlItem(name, ok, text) { var d = document.createElement("div"); d.className = "hl-item" + (ok ? "" : " warn"); var b = document.createElement("b"); b.textContent = (ok ? "● " : "▲ ") + name; var s = document.createElement("span"); s.textContent = text; d.appendChild(b); d.appendChild(s); return d; }
  function loadHealth() {
    $("hlAt").textContent = "Checking...";
    A.api("/api/health").then(function (h) {
      var g = $("hlGrid"); g.textContent = "";
      g.appendChild(hlItem("Model", h.model.online && !!h.model.name, h.model.online ? (h.model.name || "none chosen") + (h.model.resting ? " (resting)" : h.model.loaded.length ? " (loaded)" : " (loads on the next message)") : "Ollama isn't answering"));
      g.appendChild(hlItem("Internet", h.internet, h.internet ? "Online" : "Offline: limp mode"));
      g.appendChild(hlItem("Services", h.services.configured && !h.services.error && !h.services.reconnect.length, !h.services.configured ? "Composio isn't set up" : h.services.error ? h.services.error : (h.services.connected.join(", ") || "none connected") + (h.services.reconnect.length ? "; reconnect: " + h.services.reconnect.join(", ") : "")));
      g.appendChild(hlItem("Voice", h.voice.ok, h.voice.ok ? "Ready" : "The voice server isn't answering"));
      g.appendChild(hlItem("Phone", h.phone.devices > 0, h.phone.devices + " paired device" + (h.phone.devices === 1 ? "" : "s") + ", notifications on " + h.phone.push));
      var hb = h.heartbeat, bpm = hb.bpm >= 1 ? Math.round(hb.bpm * 10) / 10 + " BPM" : "1/" + Math.round(1 / hb.bpm) + " BPM";
      g.appendChild(hlItem("Heartbeat", hb.on && hb.autonomyOn, !hb.autonomyOn ? "Autonomy is stopped" : !hb.on ? "Switched off" : bpm + (hb.running ? ", beating now" : hb.waiting ? ", waiting: " + hb.waiting : ", next " + auWhen(hb.nextAt))));
      g.appendChild(hlItem("Up for", true, Math.floor(h.upSeconds / 3600) + " h " + Math.floor(h.upSeconds % 3600 / 60) + " min"));
      var ks = Object.keys(h.misses.byKind);
      $("hlMissSum").textContent = h.misses.today ? h.misses.today + " today: " + ks.map(function (k) { return h.misses.byKind[k] + " × " + (MISS_NAMES[k] || k); }).join("; ") + "." : "Nothing caught today.";
      var m = $("hlMisses"); m.textContent = "";
      h.misses.recent.slice(0, 8).forEach(function (x) {
        var d = document.createElement("div"); d.className = "persH";
        auLine(d, auWhen(x.ts) + " · " + (MISS_NAMES[String(x.kind).split(":")[0]] || x.kind), "when");
        auLine(d, "You: " + (x.user || "") + (x.reply ? "  →  Atlas: " + x.reply : ""), "");
        m.appendChild(d);
      });
      $("hlAt").textContent = "Checked " + new Date(h.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }) + ".";
    }).catch(function (e) { $("hlAt").textContent = "Couldn't check: " + e.message; });
  }
  $("hlBtn").addEventListener("click", function () { if (toggle(panels[panels.length - 1])) loadHealth(); });
  $("hlRefresh").addEventListener("click", loadHealth);
  // Power switch (Healthy / Offline) and Restart, at the top of the Health panel. The page stays reachable while Atlas is off.
  A.powerSwitch({ sw: $("pwSw"), state: $("pwState"), note: $("pwNote") });
  A.on("power", function () { if (!$("hlPanel").hidden) loadHealth(); });
  var restarting = false;
  function restartAtlas(force) {
    $("pwNote").textContent = "Asking Atlas to restart.";
    A.api("/api/restart", { body: { force: !!force } }).then(function () { restarting = true; $("pwNote").textContent = "Restarting. This page reloads when Atlas is back."; }).catch(function (e) {
      if (e.data && e.data.needsForce) { if (window.confirm(e.message)) restartAtlas(true); else $("pwNote").textContent = "Not restarted."; }
      else $("pwNote").textContent = e.message;
    });
  }
  $("rsBtn").addEventListener("click", function () { if (window.confirm("Restart Atlas now?")) restartAtlas(false); });
  A.on("restarting", function () { restarting = true; });
  A.on("link", function (up) { if (up && restarting) location.reload(); });
  phoneBtn.addEventListener("click", function () { if (toggle(panels[1])) { loadDevices(); loadUrl(); loadCall(); } });
  voiceBtn.addEventListener("click", function () { if (toggle(panels[2])) V.refresh(); });
  modelsBtn.addEventListener("click", function () { if (toggle(panels[3])) loadModels(); });
  weatherBtn.addEventListener("click", function () { if (toggle(panels[8])) loadWx(); });
  /* ---------- home: the speaker, leave-by alerts, Spotify and Home Assistant (README 85) ---------- */
  var homeEntry = { panel: $("homePanel"), btn: $("homeBtn"), label: "Home" };
  panels.splice(panels.length - 1, 0, homeEntry); // before Health, which stays last
  function hmT(t) { return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
  function renderHome(v) {
    var sp = v.speaker, st = sp.settings, sel = $("hmDevice"), names = sp.devices.map(function (d) { return d.name; });
    if (st.device && names.indexOf(st.device) < 0) names.unshift(st.device);
    sel.textContent = "";
    [""].concat(names).forEach(function (n) { var o = document.createElement("option"); o.value = n; o.textContent = n || "None"; sel.appendChild(o); });
    sel.value = st.device || "";
    if (document.activeElement !== $("hmVol")) $("hmVol").value = st.volume || 0;
    $("hmLeave").checked = st.announce.leaveBy !== false; $("hmMorning").checked = st.announce.morning !== false; $("hmRem").checked = st.announce.reminders !== false;
    $("hmQs").value = st.quietStart || ""; $("hmQe").value = st.quietEnd || ""; $("hmInt").checked = !!st.interruptMusic;
    $("hmTest").disabled = !st.device && !st.host;
    var line = !sp.lan ? "This PC isn't on a home network, so a speaker can't reach it." : !st.device ? (sp.foundAt ? (sp.devices.length ? "Pick your speaker above." : "No speakers found. Is it on, set up in Google Home, and on the same Wi-Fi as this PC?") : "Press Find speakers.") :
      sp.last ? (sp.last.ok ? "Last said on " + sp.last.device + " at " + hmT(sp.last.at) + "." : "Last try failed: " + sp.last.error) : "Ready. Press Test to hear it.";
    $("hmSpStatus").textContent = (sp.quietNow ? "Quiet hours now. " : "") + line;
    var lb = v.leaveBy, ls = lb.settings;
    $("lbOn").checked = ls.on !== false;
    if (document.activeElement !== $("lbHome")) $("lbHome").value = ls.home || "";
    if (document.activeElement !== $("lbBuf")) $("lbBuf").value = ls.bufferMinutes;
    if (document.activeElement !== $("lbLead")) $("lbLead").value = ls.leadMinutes;
    $("lbStatus").textContent = !lb.calendar || !lb.maps ? "Connect " + [!lb.calendar ? "Google Calendar" : "", !lb.maps ? "Google Maps" : ""].filter(Boolean).join(" and ") + " in Connections to turn this on." :
      lb.upcoming.length ? "Drive times looked up today: " + lb.routesToday + "." : "No upcoming events with a place in the next " + ls.lookaheadHours + " hours.";
    var list = $("lbList"); list.textContent = "";
    lb.upcoming.forEach(function (x) { var d = document.createElement("div"); d.className = "note"; d.textContent = x.summary + " at " + hmT(x.at) + ": " + x.minutes + " min drive, leave by " + hmT(x.leaveAt) + "."; list.appendChild(d); });
    $("hmSpotify").textContent = v.spotify ? "Spotify is connected. Ask Atlas to play something, and say where (like \"on the speaker\")." : "Spotify: connect it in Connections (Premium is needed for Atlas to start and control music).";
    $("hmHa").textContent = v.home.configured ? "Home Assistant is connected. Ask Atlas to turn things on or off; locks, alarms and garage doors wait for your approval." : "Home Assistant: once it's running, put homeAssistantUrl and homeAssistantToken in config.json and restart Atlas (README 85 has the steps).";
  }
  function loadHome() { return A.api("/api/home").then(renderHome).catch(function () { $("hmSpStatus").textContent = "Couldn't load the home settings."; }); }
  function homePost(body, msgEl, busyText) {
    if (busyText) $(msgEl).textContent = busyText;
    return A.api("/api/home", { body: body }).then(function (v) { renderHome(v); return v; }).catch(function (e) { $(msgEl).textContent = e.message; });
  }
  function spSave(patch) { return homePost({ action: "speaker", patch: patch }, "hmSpStatus"); }
  $("homeBtn").addEventListener("click", function () { if (toggle(homeEntry)) { loadHome().then(function () { if (!$("hmDevice").value) homePost({ action: "find" }, "hmSpStatus", "Looking for speakers..."); }); } });
  $("hmFind").addEventListener("click", function () { homePost({ action: "find" }, "hmSpStatus", "Looking for speakers..."); });
  $("hmDevice").addEventListener("change", function () { spSave({ device: $("hmDevice").value }); });
  $("hmTest").addEventListener("click", function () { $("hmTest").disabled = true; homePost({ action: "test" }, "hmSpStatus", "Speaking...").then(function () { $("hmTest").disabled = false; }); });
  $("hmVol").addEventListener("change", function () { spSave({ volume: Math.max(0, Math.min(100, Number($("hmVol").value) || 0)) }); });
  ["hmLeave", "hmMorning", "hmRem"].forEach(function (id) { $(id).addEventListener("change", function () { spSave({ announce: { leaveBy: $("hmLeave").checked, morning: $("hmMorning").checked, reminders: $("hmRem").checked } }); }); });
  $("hmQs").addEventListener("change", function () { spSave({ quietStart: $("hmQs").value }); });
  $("hmQe").addEventListener("change", function () { spSave({ quietEnd: $("hmQe").value }); });
  $("hmInt").addEventListener("change", function () { spSave({ interruptMusic: $("hmInt").checked }); });
  function lbSave(patch) { return homePost({ action: "leaveBy", patch: patch }, "lbStatus"); }
  $("lbOn").addEventListener("change", function () { lbSave({ on: $("lbOn").checked }); });
  $("lbSave").addEventListener("click", function () { lbSave({ home: $("lbHome").value.trim(), bufferMinutes: Number($("lbBuf").value) || 0, leadMinutes: Number($("lbLead").value) || 0 }); });
  $("lbCheck").addEventListener("click", function () { homePost({ action: "check" }, "lbStatus", "Checking drive times..."); });
  A.on("leaveby", function () { if (!homeEntry.panel.hidden) loadHome(); });
  emailBtn.addEventListener("click", function () { if (toggle(panels[9])) loadMt(); });
  var conn = window.AtlasConnections.mount({ list: $("connList"), status: $("connStatus"), search: $("connSearch"), searchBtn: $("connGo"), results: $("connResults"), btnClass: "ghost", isOpen: function () { return !connPanel.hidden; } });
  var hubUi = window.AtlasHubUI ? window.AtlasHubUI.mount($("hubBox")) : null; // Atlas Hub (README 87), control center only
  connBtn.addEventListener("click", function () { if (toggle(panels[10])) { conn.open(); if (hubUi) hubUi.load(); } else conn.close(); });
  $("connRefresh").addEventListener("click", function () { conn.refresh(); if (hubUi) hubUi.load(); });
  A.on("connections", function () { if (hubUi && !connPanel.hidden) hubUi.load(); });
  morningBtn.addEventListener("click", function () { if (toggle(panels[7])) loadMorning(); });
  workBtn.addEventListener("click", function () { if (toggle(panels[6])) { loadWork(); loadCode(); } }); // the code panel loads when the tab opens, not on every session turn
  persBtn.addEventListener("click", function () { if (toggle(panels[5])) loadPers(); });
  notesBtn.addEventListener("click", function () { if (toggle(panels[4])) loadNotes(); });
  $("jrBtn").addEventListener("click", function () { if (toggle(panels[11])) loadJournal(); });
  $("auBtn").addEventListener("click", function () { if (toggle(panels[12])) loadAutonomy(); });

  /* ---------- autonomy: kill switch, heartbeat, activity log ---------- */
  var auOn = true, auBpm = window.AtlasViews ? window.AtlasViews.bpmSlider($("auBpm")) : null;
  function auWhen(ts) { return ts ? new Date(ts).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "never"; }
  function auLine(parent, text, cls) { var p = document.createElement("p"); p.className = cls || "note"; p.textContent = text; parent.appendChild(p); return p; }
  function renderAutonomy(v) {
    auOn = v.autonomyOn !== false;
    $("auKillState").textContent = auOn ? "Autonomy is on." : "STOPPED: Atlas does nothing on its own until you switch it back on.";
    $("auKill").textContent = auOn ? "Stop all autonomous activity" : "Switch autonomy back on";
    if (auBpm) auBpm.set(v);
    $("auStatus").textContent = (v.on ? "On (quiet " + v.quiet + "). " : "Switched off in atlas-settings.json. ") +
      (v.running ? "Running a tick now (" + v.step + ")... " : (v.waiting ? "Waiting: " + v.waiting + " " : "") + (v.on && auOn ? "Next tick around " + auWhen(v.nextAt) + ". " : "")) +
      "Last tick: " + auWhen(v.lastTickAt) + ". Heartbeat pings today: " + v.pingsToday + " of " + v.maxPingsPerDay + ".";
    $("auTick").disabled = !!v.running || !auOn;
    $("auResume").hidden = !v.loopPausedUntil;
    var t = $("auTicks"); t.textContent = "";
    (v.ticks || []).forEach(function (k) {
      var d = document.createElement("div"); d.className = "persH";
      auLine(d, auWhen(k.at) + " · " + k.status + (k.ms ? " · " + Math.round(k.ms / 1000) + "s" : "") + (k.reason === "manual" ? " · run by you" : ""), "when");
      auLine(d, k.summary || "", "");
      if (k.noticed && k.noticed.length) auLine(d, "Noticed: " + k.noticed.join("; "));
      t.appendChild(d);
    });
    if (!t.firstChild) auLine(t, "No ticks yet.");
  }
  function loadActivity() {
    return A.api("/api/activity?n=60").then(function (o) {
      var l = $("auLog"); l.textContent = "";
      (o.entries || []).forEach(function (e) { auLine(l, auWhen(e.ts) + " · " + e.kind + " · " + e.text); });
      if (!l.firstChild) auLine(l, "Nothing yet.");
    }).catch(function () {});
  }
  // The rest of the panel: queued approvals, ask-gate stats, connection health and usage.
  function renderExtras(o) {
    var ap = $("auApprovals"); ap.textContent = "";
    (o.approvals || []).forEach(function (p) {
      var d = document.createElement("div"); d.className = "persH";
      auLine(d, auWhen(p.ts), "when"); auLine(d, p.text, ""); if (p.detail) auLine(d, p.detail);
      var r = document.createElement("div"); r.className = "row";
      (p.options || []).forEach(function (opt, i) {
        var b = document.createElement("button"); b.type = "button"; b.className = i === 0 ? "btn" : "ghost"; b.textContent = opt;
        b.addEventListener("click", function () { b.disabled = true; A.api("/api/pings/" + p.id + "/answer", { body: { choice: opt } }).then(loadAutonomy).catch(function (e) { $("auMsg").textContent = e.message; }); });
        r.appendChild(b);
      });
      d.appendChild(r); ap.appendChild(d);
    });
    if (!ap.firstChild) auLine(ap, "Nothing is waiting for you.");
    var g = o.gate || {}, rs = g.reasons || {}, names = { irreversible: "can't be undone", costs_money: "costs money", other_person: "involves someone else", preference: "your preference", attempts_used: "attempts used up" };
    $("auGate").textContent = "Today: checked " + (g.checked || 0) + ", sent back to try alone " + (g.sentBack || 0) + ", solved alone " + (g.resolved || 0) + ", asked you " + (g.escalated || 0) +
      (Object.keys(rs).length ? " (" + Object.keys(rs).map(function (k) { return rs[k] + " " + (names[k] || k); }).join(", ") + ")" : "") + ", repeats refused " + (g.repeatsBlocked || 0) + ", let through " + (g.letThrough || 0) + ". All time: " + ((g.total || {}).checked || 0) + " checked, " + ((g.total || {}).resolved || 0) + " solved alone, " + ((g.total || {}).escalated || 0) + " asked.";
    var c = o.connections || {};
    $("auConn").textContent = !c.configured ? "Composio isn't set up (no API key)." : (!c.internet ? "The internet is down. " : "") + "Connected: " + ((c.connected || []).map(function (x) { return x.name; }).join(", ") || "nothing") + "." +
      ((c.reconnect || []).length ? " NEEDS RECONNECTING: " + c.reconnect.map(function (x) { return x.name; }).join(", ") + " (Connections tab)." : " All sign-ins are healthy.") + (c.error ? " Last check failed: " + c.error : "") + " Checked " + auWhen(c.refreshedAt) + ".";
    var u = o.usage || {}, L = u.limits || {};
    $("auUsage").textContent = "Calls to outside services today: " + (u.total || 0) + " of " + L.dailyCalls + " (" + (u.auto || 0) + " of " + L.dailyAutoCalls + " on its own, " + (u.refused || 0) + " refused at a limit). Autonomous phone pings today: " + ((o.pings || {}).today || 0) + " of " + (o.pings || {}).cap + "." + (o.session ? " Work session running" + (o.session.byHeartbeat ? " (started by Atlas)" : "") + ": " + o.session.goal : "");
  }
  var SK_NAMES = { memory: "Memory", calendar: "Calendar", todo: "To-dos", mail: "Email" };
  function renderSkills(v) {
    var g = $("skGrid"); g.textContent = "";
    Object.keys(SK_NAMES).forEach(function (k) {
      var s = v.skills[k] || {}, d = document.createElement("div"); d.className = "sk-item"; d.dataset.level = s.level || "learning";
      var b = document.createElement("b"); b.textContent = SK_NAMES[k]; d.appendChild(b);
      var lv = document.createElement("span"); lv.className = "lv"; lv.textContent = s.level || "learning"; d.appendChild(lv);
      var bar = document.createElement("div"); bar.className = "bar"; var i = document.createElement("i"); i.style.width = (s.rate || 0) + "%"; bar.appendChild(i); d.appendChild(bar);
      var t = document.createElement("span"); t.textContent = s.uses ? s.rate + "% of " + s.uses + " uses (" + s.caught + " caught)" : "No uses yet"; d.appendChild(t);
      g.appendChild(d);
    });
  }
  // The Trust Protocol: what Atlas may do without asking, and why. The same rules as Artisan's, with his own record.
  function trRow(name, sub, end) { var d = document.createElement("div"); d.className = "tr-row"; var l = document.createElement("div"), b = document.createElement("b"); b.textContent = name; l.appendChild(b); if (sub) { var s = document.createElement("span"); s.textContent = sub; l.appendChild(s); } d.appendChild(l); if (end) d.appendChild(end); return d; }
  function trNote(text) { var s = document.createElement("span"); s.textContent = text; return s; }
  function trSave(path, body) { $("trMsg").textContent = ""; return A.api(path, { body: body }).then(renderTrust).catch(function (e) { $("trMsg").textContent = e.message; A.api("/api/trust").then(renderTrust).catch(function () {}); }); }
  function renderTrust(v) {
    $("trHow").textContent = (v.paused ? "Autonomous work is stopped, so every change asks first, whatever is set here. " : "") + "The same rules as Artisan, with a record of his own. After " + v.needed + " approvals in a row, over at least " + v.days + " days, Atlas asks if he may do that kind of thing without asking. Wrong, a bad rating or a mistake takes it one step back at once, and then it takes " + v.again + ". Not now changes nothing. After reading something other people wrote, he always asks.";
    var g = $("trKinds"); g.textContent = "";
    v.kinds.forEach(function (k) {
      if (k.fixed) return g.appendChild(trRow(k.name, "", trNote(k.ceiling > 1 ? v.levels[k.level - 1] : "Always asks")));
      var s = document.createElement("select"); s.setAttribute("aria-label", k.name);
      for (var n = 1; n <= k.ceiling; n++) { var o = document.createElement("option"); o.value = n; o.textContent = v.levels[n - 1]; s.appendChild(o); }
      s.value = String(k.level); s.addEventListener("change", function () { trSave("/api/trust", { kind: k.kind, level: Number(s.value) }); });
      g.appendChild(trRow(k.name, (k.level < k.ceiling ? Math.min(k.run, k.target) + " of " + k.target + " in a row, over " + k.days + (k.days === 1 ? " day" : " days") + ". " : "") + k.approved + " approved, " + k.mistakes + (k.mistakes === 1 ? " mistake" : " mistakes"), s));
    });
    var a = $("trActs"); a.textContent = "";
    v.acts.forEach(function (x) {
      var b = null; if (!x.wrong) { b = document.createElement("button"); b.type = "button"; b.className = "ghost"; b.textContent = "That was wrong"; b.addEventListener("click", function () { b.disabled = true; trSave("/api/trust/wrong", { id: x.id }); }); }
      a.appendChild(trRow(x.label, auWhen(x.at) + (x.approved ? ", you approved it" : ", without asking"), b || trNote("Marked as wrong")));
    });
    if (!a.firstChild) auLine(a, "Nothing yet.");
    var l = $("trLog"); l.textContent = "";
    v.log.slice(0, 15).forEach(function (x) { auLine(l, auWhen(x.at) + " \u00b7 " + x.name + (x.from !== x.to ? ": now " + v.levels[x.to - 1].toLowerCase() : "") + " \u00b7 " + x.why); });
    if (!l.firstChild) auLine(l, "Nothing has changed yet.");
  }
  var trSure = 0;
  $("trReset").addEventListener("click", function () {
    if (Date.now() - trSure > 5000) { trSure = Date.now(); $("trReset").textContent = "Really reset?"; setTimeout(function () { $("trReset").textContent = "Everything back to asking first"; }, 5000); return; }
    trSure = 0; $("trReset").textContent = "Everything back to asking first"; trSave("/api/trust/reset", {});
  });
  function loadAutonomy() { A.api("/api/skills").then(renderSkills).catch(function () {}); A.api("/api/trust").then(renderTrust).catch(function () { $("trHow").textContent = "Couldn't load this."; }); loadActivity(); return A.api("/api/autonomy").then(function (o) { renderAutonomy(Object.assign({ autonomyOn: o.autonomyOn }, o.heartbeat)); renderExtras(o); }).catch(function () { $("auStatus").textContent = "Couldn't load the autonomy status."; }); }
  function auPost(action) {
    $("auMsg").textContent = "";
    return A.api("/api/heartbeat", { body: { action: action } }).then(function () { loadAutonomy(); }).catch(function (e) { $("auMsg").textContent = e.message; });
  }
  $("auKill").addEventListener("click", function () { auPost(auOn ? "stop" : "start"); });
  $("auTick").addEventListener("click", function () { auPost("tick"); });
  $("auResume").addEventListener("click", function () { auPost("resume"); });
  A.on("ping", function () { if (!$("auPanel").hidden) loadAutonomy(); });
  A.on("pingupdate", function () { if (!$("auPanel").hidden) loadAutonomy(); });
  $("auLogRefresh").addEventListener("click", loadActivity);
  A.on("heartbeat", function (v) { if (!$("auPanel").hidden) renderAutonomy(Object.assign({ autonomyOn: auOn }, v)); });
  A.on("activity", function () { if (!$("auPanel").hidden) loadActivity(); });

  /* ---------- journal ---------- */
  // Body of a journal file without its header paragraph, newest entries first for journal.md.
  function jrBody(t, newestFirst) {
    t = String(t || "").replace(/\r\n/g, "\n");
    var i = t.search(/^(### |\s*[-*] )/m), body = i >= 0 ? t.slice(i).trim() : "";
    if (newestFirst && body) body = body.split(/\n(?=### )/).reverse().join("\n\n");
    return body;
  }
  function renderJournal(v) {
    var st = v.state || {};
    $("jrStatus").textContent = (v.on ? "" : "Switched off in atlas-settings.json. ") + (v.busy ? "Atlas is writing in its journal right now... " : v.pending ? "An entry is waiting for the chat to go quiet. " : "") +
      v.counts.entries + " entr" + (v.counts.entries === 1 ? "y" : "ies") + ", " + v.counts.opinions + " opinion" + (v.counts.opinions === 1 ? "" : "s") + ", " + v.counts.open + " open question" + (v.counts.open === 1 ? "" : "s") + ". Last reflection: " + persWhen(st.lastReflectAt) + ". Last condensed: " + persWhen(st.lastConsolidateAt) + "." +
      (st.failures ? " Forms refused so far: " + st.failures + (st.lastError ? " (latest: " + st.lastError + ")" : "") + "." : "") + " Folder: " + v.folder;
    $("jrOpinions").textContent = jrBody(v.opinions) || "No opinions yet.";
    $("jrQuestions").textContent = jrBody(v.questions) || "No open questions yet.";
    $("jrEntries").textContent = jrBody(v.journal, true) || "No entries yet.";
    $("jrReflect").disabled = $("jrCondense").disabled = !!v.busy || !v.on;
    var a = $("jrActivity"); a.textContent = "";
    (v.activity || []).forEach(function (e) { var p = document.createElement("p"); p.className = "note"; p.textContent = persWhen(e.ts) + " · " + e.text; a.appendChild(p); });
    if (!a.firstChild) { var n = document.createElement("p"); n.className = "note"; n.textContent = "Nothing yet."; a.appendChild(n); }
  }
  var daysView = window.AtlasDays.mount({ host: $("daysHost"), btnClass: "ghost" });
  function mline(host, text, btn) { var row = document.createElement("div"); row.className = "row"; var s = document.createElement("span"); s.className = "note"; s.textContent = text; row.appendChild(s); if (btn) row.appendChild(btn); host.appendChild(row); }
  function renderMind(v) {
    var t = v.time || {}; $("mdTime").textContent = "Worked on its own today: " + t.usedMinutes + " of " + t.capMinutes + " minutes (heartbeat, its own work sessions, project and experiment steps). The cap is mind.dailyMinutes in atlas-settings.json.";
    var pj = $("mdProject"); pj.textContent = "";
    if (v.project) { mline(pj, "Project: " + v.project.title + " (" + v.project.why + ")"); (v.project.log || []).slice(-5).reverse().forEach(function (x) { mline(pj, persWhen(x.at) + " · " + x.step + " → " + x.result); }); if (v.project.steps && v.project.steps[0]) mline(pj, "Next: " + v.project.steps[0]); }
    else mline(pj, "No project of its own yet. It chooses one on a quiet beat.");
    (v.pastProjects || []).forEach(function (x) { mline(pj, "Earlier: " + x.title + " (" + x.status + ")"); });
    var rv = $("mdReviews"); rv.textContent = "";
    (v.reviews || []).forEach(function (r) {
      var p = r.proposal || {}, txt = persWhen(r.at) + " · " + (p.section ? p.section + ", " + p.kind + ": " + (p.kind === "remove" ? p.old_line : p.new_line) + " (why: " + p.why + ")" : "no proposal") + (r.applied ? (r.undone ? " · undone" : " · applied") : " · not applied: " + (r.note || ""));
      var b = null;
      if (r.applied && !r.undone) { b = document.createElement("button"); b.type = "button"; b.className = "ghost"; b.textContent = "Undo"; b.addEventListener("click", function () { A.api("/api/mind", { body: { action: "undo_review", id: r.id } }).then(function (x) { $("mdMsg").textContent = "Undone."; renderMind(x.mind); }).catch(function (e) { $("mdMsg").textContent = e.message; }); }); }
      mline(rv, txt, b);
    });
    if (!rv.firstChild) mline(rv, "No self-review yet.");
    var c = v.calibration || {}; $("mdCal").textContent = c.n ? c.right + " right, " + c.wrong + " wrong" + (c.unclear ? ", " + c.unclear + " unclear" : "") + " · Brier " + c.brier + " (0 is perfect) · " + c.lean : "Nothing scored yet. Predictions are scored each night when they're due.";
    var pr = $("mdPred"); pr.textContent = ""; (v.predictions || []).slice(0, 12).forEach(function (x) { mline(pr, (x.outcome ? x.outcome.toUpperCase() : "open, due " + persWhen(x.due)) + " · " + Math.round(x.confidence * 100) + "% · " + x.claim + (x.note ? " (" + x.note + ")" : "")); });
    var ex = $("mdExp"); ex.textContent = ""; (v.experiments || []).slice(0, 10).forEach(function (x) { mline(ex, persWhen(x.at) + " · " + x.theory + " · " + (x.status === "done" ? (x.supported === "yes" ? "supported" : x.supported === "no" ? "not supported" : "unclear") + (x.result ? ": " + x.result : "") : "running")); });
    if (!ex.firstChild) mline(ex, "None yet.");
    var hp = $("mdHelp"); hp.textContent = ""; (v.help || []).forEach(function (h) { mline(hp, persWhen(h.ts) + " · asked: " + h.question + (h.tried && h.tried.length ? " · tried first: " + h.tried.join("; ") : " · (nothing logged as tried)")); });
    if (!hp.firstChild) mline(hp, "It hasn't asked for help yet.");
  }
  $("mdReview").addEventListener("click", function () { $("mdMsg").textContent = "Reviewing..."; A.api("/api/mind", { body: { action: "review_now" } }).then(function (x) { $("mdMsg").textContent = x.ok ? "Applied one change." : "No change applied (see below)."; renderMind(x.mind); }).catch(function (e) { $("mdMsg").textContent = e.message; }); });
  function loadJournal() { daysView.load(); A.api("/api/mind").then(renderMind).catch(function () {}); return A.api("/api/journal").then(renderJournal).catch(function () { $("jrStatus").textContent = "Couldn't load the journal."; }); }
  function jrPost(action) {
    $("jrMsg").textContent = action === "reflect" ? "Reflecting..." : "Condensing...";
    $("jrReflect").disabled = $("jrCondense").disabled = true;
    return A.api("/api/journal", { body: { action: action } }).then(function (v) { renderJournal(v); $("jrMsg").textContent = v.message || ""; })
      .catch(function (e) { $("jrMsg").textContent = e.message; loadJournal(); });
  }
  $("jrReflect").addEventListener("click", function () { jrPost("reflect"); });
  $("jrCondense").addEventListener("click", function () { jrPost("consolidate"); });
  A.on("journal", function () { if (!$("jrPanel").hidden) loadJournal(); });

  /* ---------- notes ---------- */
  var ntOpen = null;
  function ntMsg(t) { $("ntMsg").textContent = t || ""; }
  function loadNotes() {
    return A.api("/api/notes").then(function (r) {
      $("ntNote").textContent = r.notes.length + (r.notes.length === 1 ? " note" : " notes") + " in " + r.dir;
      var list = $("ntList"); list.innerHTML = "";
      r.notes.slice(0, 200).forEach(function (n) {
        var row = document.createElement("div"); row.className = "mrow";
        var nm = document.createElement("span"); nm.className = "mn"; nm.textContent = n.name;
        var when = document.createElement("span"); when.className = "mi"; when.textContent = new Date(n.modified).toLocaleString();
        row.appendChild(nm); row.appendChild(mbtn("Open", function () { openNote(n.name); })); row.appendChild(when);
        list.appendChild(row);
      });
    }).catch(function (e) { $("ntNote").textContent = e.message; });
  }
  function openNote(name) {
    A.api("/api/notes/read?title=" + encodeURIComponent(name)).then(function (n) { ntOpen = n.name; $("ntTitle").value = n.name; $("ntText").value = n.text; ntMsg(""); })
      .catch(function (e) { ntMsg(e.message); });
  }
  $("ntNew").addEventListener("click", function () { ntOpen = null; $("ntTitle").value = ""; $("ntText").value = ""; ntMsg(""); $("ntTitle").focus(); });
  $("ntSave").addEventListener("click", function () {
    var t = $("ntTitle").value.trim(); if (!t) { ntMsg("Give the note a name."); return; }
    A.api("/api/notes/save", { body: { title: t, content: $("ntText").value } }).then(function (r) { ntOpen = r.name; ntMsg("Saved."); loadNotes(); }).catch(function (e) { ntMsg(e.message); });
  });
  $("ntDel").addEventListener("click", function () {
    if (!ntOpen) { ntMsg("Open a note first."); return; }
    if (ntDel.armed !== ntOpen) { ntDel.armed = ntOpen; ntMsg("Press Delete again to move this note to the trash."); return; }
    ntDel.armed = null;
    A.api("/api/notes/delete", { body: { title: ntOpen } }).then(function () { ntOpen = null; $("ntTitle").value = ""; $("ntText").value = ""; ntMsg("Moved to the trash."); loadNotes(); }).catch(function (e) { ntMsg(e.message); });
  });
  var ntDel = $("ntDel");

  /* ---------- models ---------- */
  var recs = [];
  function loadModels() {
    return A.api("/api/models").then(function (r) { recs = r.recommended || []; A.pull = r.pull; renderModels(); }).catch(function () {});
  }
  function mbtn(label, fn, on) {
    var b = document.createElement("button"); b.type = "button"; b.className = on ? "btn mbtn" : "ghost mbtn"; b.textContent = label; b.addEventListener("click", fn); return b;
  }
  function renderModels() {
    var list = $("mpList"), info = A.modelInfo || {}, names = A.models || [];
    list.innerHTML = "";
    var ld = A.loaded || [], slow = ld.filter(function (m) { return m.gpu < 95; });
    $("mpLoaded").textContent = !ld.length ? "" : "In memory now: " + ld.map(function (m) { return m.name + " (" + m.gb + " GB, " + m.gpu + "% on the graphics card)"; }).join("; ") +
      (slow.length ? ". Part of " + slow.map(function (m) { return m.name; }).join(", ") + " is running on the processor, which is slow. Try a smaller model, or close other programs that use the graphics card." : "");
    $("mpNote").textContent = !A.online ? "Ollama isn't reachable, so models can't be listed." : names.length ? "" : "No models installed yet.";
    names.forEach(function (n) {
      var i = info[n] || {}, row = document.createElement("div"); row.className = "mrow";
      var nm = document.createElement("div"); nm.className = "mn"; nm.textContent = n; row.appendChild(nm);
      if (n === A.model) { var b1 = document.createElement("span"); b1.className = "badge"; b1.textContent = "Chat"; row.appendChild(b1); }
      if (n === A.buildModel) { var b3 = document.createElement("span"); b3.className = "badge"; b3.textContent = "Builds"; row.appendChild(b3); }
      if (n === A.callModel) { var b2 = document.createElement("span"); b2.className = "badge"; b2.textContent = "Calls"; row.appendChild(b2); }
      if (n !== A.model) row.appendChild(mbtn("Use for chat", function () { A.setModel(n).catch(function (e) { addSys(e.message); }); }));
      if (n !== A.buildModel) row.appendChild(mbtn("Use for building", function () { A.api("/api/models/build", { body: { model: n } }).catch(function (e) { addSys(e.message); }); }));
      if (n !== A.callModel) row.appendChild(mbtn("Use for calls", function () { A.api("/api/models/call", { body: { model: n } }).catch(function (e) { addSys(e.message); }); }));
      var d = document.createElement("div"); d.className = "mi";
      d.textContent = (i.gb ? i.gb + " GB \u00b7 " : "") + [i.vision ? "sees images" : "text only", i.tools ? "uses tools" : "no tools", i.thinking ? "thinking model" : ""].filter(Boolean).join(" \u00b7 ");
      row.appendChild(d); list.appendChild(row);
    });
    var rec = $("mpRec"), busy = A.pull && !A.pull.done;
    rec.innerHTML = "";
    recs.forEach(function (r) {
      var row = document.createElement("div"); row.className = "mrow";
      var nm = document.createElement("div"); nm.className = "mn"; nm.textContent = r.name; row.appendChild(nm);
      var have = names.indexOf(r.name) >= 0 || names.indexOf(r.name + ":latest") >= 0;
      if (have) { var bd = document.createElement("span"); bd.className = "badge"; bd.textContent = "Installed"; row.appendChild(bd); }
      else { var g = mbtn("Download", function () { startPull(r.name); }, true); g.disabled = !!busy || !A.online; row.appendChild(g); }
      var d = document.createElement("div"); d.className = "mi"; d.textContent = r.note; row.appendChild(d); rec.appendChild(row);
    });
    $("mpGet").disabled = !!busy || !A.online;
    var p = A.pull, bar = $("mpBar");
    bar.hidden = !(p && !p.done); $("mpFill").style.width = (p ? p.pct : 0) + "%"; $("mpCancel").hidden = !(p && !p.done);
    $("mpStatus").textContent = !p ? "" : !p.done ? "Downloading " + p.model + ": " + p.status + (p.pct ? " (" + p.pct + "%)" : "") + ". You can keep using Atlas meanwhile."
      : p.error ? "Download of " + p.model + " failed: " + p.error : p.model + " is installed.";
  }
  function startPull(name) {
    A.api("/api/models/pull", { body: { model: name } }).then(function (r) { A.pull = r.pull; renderModels(); }).catch(function (e) { $("mpStatus").textContent = e.message; });
  }
  $("mpGet").addEventListener("click", function () { var v = $("mpName").value.trim(); if (v) { startPull(v); $("mpName").value = ""; } });
  $("mpName").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); $("mpGet").click(); } });
  $("mpCancel").addEventListener("click", function () { A.api("/api/models/pull/cancel", { method: "POST" }).catch(function () {}); });
  ["state", "pull"].forEach(function (e) { A.on(e, function () { if (!modelsPanel.hidden) renderModels(); }); });

  /* ---------- voice ---------- */
  var V = window.AtlasVoice;
  function renderVoice() {
    $("voiceStatus").textContent = V.error ? V.error : V.summary();
    $("voiceTime").textContent = V.lastMs ? "Last sentence took " + (V.lastMs / 1000).toFixed(1) + " seconds to make." : "";
    $("voiceSpeak").checked = V.on;
    $("voiceSay").disabled = !(V.status && V.status.ready);
    if (V.status) {
      if (V.status.voice && document.activeElement !== $("voiceSel")) $("voiceSel").value = V.status.voice;
      var sp = String(V.status.speed || 1), o = $("voiceSpeed");
      if (document.activeElement !== o) o.value = sp < 0.92 ? "0.85" : sp > 1.08 ? "1.15" : "1";
    }
  }
  V.onchange(renderVoice);
  function saveVoice() {
    V.config($("voiceSel").value, Number($("voiceSpeed").value)).then(function () { return V.refresh(); }).then(function () { V.say($("voiceText").value); }).catch(function (e) { $("voiceStatus").textContent = e.message; });
  }
  $("voiceSel").addEventListener("change", saveVoice);
  $("voiceSpeed").addEventListener("change", saveVoice);
  $("voiceSay").addEventListener("click", function () { V.say($("voiceText").value); });
  $("voiceStop").addEventListener("click", function () { V.stop(); });
  $("voiceSpeak").addEventListener("change", function () { V.setOn($("voiceSpeak").checked); });
  renderVoice();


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
  var faBox = $("fullAccess"), faBadge = $("faBadge");
  function renderFull() { if (faBox) faBox.checked = !!A.fullAccess; if (faBadge) faBadge.hidden = !A.fullAccess; }
  A.on("state", renderFull); A.on("start", renderFull); renderFull();
  if (faBox) faBox.addEventListener("change", function () { A.setFullAccess(faBox.checked).catch(function () { faBox.checked = !!A.fullAccess; }); });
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


  /* ---------- phone calls ---------- */
  var callBtn = $("callBtn"), callEnd = $("callEnd"), callStatus = $("callStatus"), callLog = $("callLog"), callState = { st: null, call: null };
  function renderCall() {
    var st = callState.st, c = callState.call, live = c && c.state !== "ended";
    callBtn.disabled = !st || !st.configured || live;
    $("rGo").disabled = !st || !st.configured || !st.realCalls;
    $("restNote").textContent = !st ? "Checking..." : !st.configured ? "Phone calls aren't set up yet." : !st.realCalls ? "Real calls are off. Add \"allowRealCalls\": true to config.json and restart Atlas to turn them on." : "Ready. Atlas will ask for your OK before dialing.";
    callEnd.hidden = !live;
    if (!st) callStatus.textContent = "Checking phone calls...";
    else if (!st.configured) callStatus.textContent = "Not set up yet. Add to config.json: " + st.missing.join(", ");
    else if (live && c.kind === "restaurant") callStatus.textContent = { dialing: "Calling " + c.who + "...", ringing: "Ringing " + c.who + "...", answered: "Connecting...", connected: "On the call with " + c.who + "." }[c.state] || "On a call.";
    else if (live && c.kind === "incoming") callStatus.textContent = "You are on a call with Atlas.";
    else if (live) callStatus.textContent = { dialing: "Calling your phone...", ringing: "Ringing...", answered: "Connecting...", connected: "On the call." }[c.state] || "On a call.";
    else if (c && c.reason) callStatus.textContent = "Last call ended" + (c.error ? ": " + c.error : " (" + c.reason + ").");
    else callStatus.textContent = "Ready. Calls go to the number in config.json" + (st.publicUrl ? "." : ". Tailscale address not found yet.") + (st.incoming && st.incomingUrl ? " You can also call your Twilio number from your own phone and Atlas answers. In Twilio, set the number's \"A call comes in\" webhook (HTTP POST) to " + st.incomingUrl : "");
    callLog.hidden = !(c && c.lines && c.lines.length);
    if (!callLog.hidden) {
      callLog.innerHTML = "";
      c.lines.forEach(function (l) { var d = document.createElement("div"); d.className = l.who; d.textContent = (l.who === "you" ? "You: " : l.who === "host" ? "Host: " : "Atlas: ") + l.text; callLog.appendChild(d); });
      callLog.scrollTop = callLog.scrollHeight;
    }
  }
  function loadCall() { return A.api("/api/call/status").then(function (st) { callState.st = st; callState.call = st.active || st.last; renderCall(); }).catch(function () {}); }
  A.on("call", function (c) { callState.call = c; renderCall(); if (c && c.state === "ended") loadCall(); });
  callBtn.addEventListener("click", function () {
    callBtn.disabled = true; callStatus.textContent = "Starting the call...";
    A.api("/api/call/test", { method: "POST" }).then(function (r) { callState.call = r.call; renderCall(); })
      .catch(function (e) { callStatus.textContent = e.message; setTimeout(loadCall, 4000); });
  });
  $("restForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var go = $("rGo"); go.disabled = true;
    A.book($("rName").value, $("rWhen").value, $("rParty").value, $("rPhone").value, $("rFlex").value, $("rNotes").value)
      .then(function () { if (!$("phonePanel").hidden) $("phoneBtn").click(); }) // close the panel so the approval is visible
      .catch(function (err) { $("restNote").textContent = err.message; })
      .then(function () { setTimeout(loadCall, 1500); });
  });
  callEnd.addEventListener("click", function () { A.api("/api/call/hangup", { method: "POST" }).then(loadCall).catch(function () {}); });

  var codeTimer = 0;
  $("pairBtn").addEventListener("click", function () {
    A.api("/api/pair/new", { method: "POST" }).then(function (r) {
      $("codebox").hidden = false; $("code").textContent = r.code;
      clearInterval(codeTimer);
      function tick() {
        var s = Math.max(0, Math.round((r.expires - Date.now()) / 1000));
        $("codeNote").textContent = s ? "Expires in " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : "Expired. Show a new code.";
        if (!s) { clearInterval(codeTimer); $("code").textContent = "------"; }
      }
      tick(); codeTimer = setInterval(tick, 1000);
    }).catch(function (e) { addSys(e.message); });
  });
  function loadUrl() {
    A.api("/api/phone-url").then(function (r) {
      $("phoneUrl").textContent = r.url || "Tailscale not found. Set it up (see README.txt), then your phone address will show here.";
    }).catch(function () {});
  }
  function ago(t) {
    if (!t) return "never";
    var s = Math.round((Date.now() - t) / 1000);
    return s < 90 ? "just now" : s < 5400 ? Math.round(s / 60) + " min ago" : s < 129600 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago";
  }
  function loadDevices() {
    A.api("/api/devices").then(function (r) {
      var box = $("devices"); box.innerHTML = "";
      if (!r.devices.length) { var n = document.createElement("p"); n.className = "note"; n.textContent = "No phones paired yet."; box.appendChild(n); return; }
      r.devices.forEach(function (d) {
        var row = document.createElement("div"); row.className = "dev";
        var s = document.createElement("span"); s.textContent = d.name;
        var sm = document.createElement("small"); sm.textContent = "Seen " + ago(d.lastSeen) + (d.push ? " · notifications on" : " · notifications off"); s.appendChild(sm);
        var b = document.createElement("button"); b.type = "button"; b.className = "ghost"; b.textContent = "Revoke";
        b.addEventListener("click", function () { A.api("/api/devices/" + d.id, { method: "DELETE" }).then(loadDevices); });
        row.appendChild(s); row.appendChild(b); box.appendChild(row);
      });
    }).catch(function () {});
  }
  $("testPing").addEventListener("click", function () {
    A.api("/api/pings", { body: { text: "Test: Table for two at 7:30 PM works?" } }).catch(function (e) { addSys(e.message); });
  });
  $("testPush").addEventListener("click", function () {
    A.api("/api/push/test", { method: "POST" }).then(function (r) {
      if (!r.subscriptions) addSys("No phone is subscribed to notifications yet. On the phone, open the installed Atlas app, tap the gear, and press Turn on under Notifications.");
      else if (r.failed.length && !r.sent) addSys("The notification could not be delivered (error " + r.failed.join(", ") + "). On the phone, turn notifications off and on again in the Atlas app settings.");
      else addSys("Sent to " + r.sent + " phone" + (r.sent === 1 ? "" : "s") + ". If nothing appeared on the phone, check Android's notification settings for Atlas.");
    }).catch(function (e) { addSys(e.message); });
  });
  $("testBook").addEventListener("click", function () {
    A.book("Test Bistro", "Friday 7:30 PM", 2).catch(function (e) { addSys(e.message); });
  });
  A.on("devices", loadDevices);
  window.AtlasReservations.mount($("reslist"));
  var views = window.AtlasViews.mount({ tabs: $("viewTabs"), host: $("left"), onChange: function (v) { $("left").classList.toggle("av-other", v !== "core"); } });

  /* ---------- Ctrl+K: jump to any tab or run a common action ---------- */
  (function () {
    var cmds = [
      ["Core view", function () { views.go("core"); }], ["Mission Control", function () { views.go("mission"); }], ["Memory map", function () { views.go("memory"); }], ["Board", function () { views.go("board"); }], ["Stack (how Atlas is connected)", function () { views.go("stack"); }],
      ["Message Atlas", function () { $("msg").focus(); }],
      ["Run a heartbeat now", function () { A.api("/api/heartbeat", { body: { action: "tick" } }).catch(function (e) { addSys(e.message); }); }]
    ];
    panels.forEach(function (x) { cmds.push([x.label + " panel", function () { if (x.panel.hidden) x.btn.click(); x.btn.focus(); }]); });
    var ov = document.createElement("div"); ov.className = "kpal"; ov.hidden = true; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Go to");
    var box = document.createElement("div"); box.className = "kpal-box"; var inp = document.createElement("input"); inp.type = "search"; inp.placeholder = "Go to... (tab, panel or action)"; inp.setAttribute("aria-label", "Go to");
    var list = document.createElement("div"); list.className = "kpal-list"; list.setAttribute("role", "listbox");
    box.appendChild(inp); box.appendChild(list); ov.appendChild(box); document.body.appendChild(ov);
    var shown = [], sel = 0;
    function paint() {
      var q = inp.value.trim().toLowerCase();
      shown = cmds.filter(function (c) { return !q || c[0].toLowerCase().indexOf(q) >= 0 || q.split(/\s+/).every(function (w) { return c[0].toLowerCase().indexOf(w) >= 0; }); });
      sel = Math.min(sel, Math.max(0, shown.length - 1)); list.textContent = "";
      shown.forEach(function (c, i) { var b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "option"); b.setAttribute("aria-selected", i === sel ? "true" : "false"); b.textContent = c[0]; b.addEventListener("click", function () { run(i); }); list.appendChild(b); });
      if (!shown.length) { var e = document.createElement("div"); e.className = "kpal-none"; e.textContent = "Nothing matches."; list.appendChild(e); }
    }
    function open() { ov.hidden = false; inp.value = ""; sel = 0; paint(); inp.focus(); }
    function close() { ov.hidden = true; }
    function run(i) { var c = shown[i]; close(); if (c) c[1](); }
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); if (ov.hidden) open(); else close(); }
      else if (!ov.hidden && e.key === "Escape") { e.preventDefault(); close(); }
    });
    inp.addEventListener("input", function () { sel = 0; paint(); });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
      else if (e.key === "Enter") { e.preventDefault(); run(sel); }
    });
    ov.addEventListener("click", function (e) { if (e.target === ov) close(); });
  })();

  A.start();
})();
