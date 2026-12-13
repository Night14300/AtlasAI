/* Mission Control, Memory map and Board: the tabs next to the core, shared by the control center and the phone app.
   AtlasViews.mount(o) builds the tab strip and the three panes. o: { tabs: element for the tab strip, host: element the panes go
   in, core: elements that make up the core view (hidden while another tab shows), onChange(name) }.
   Everything shown comes from /api/mission, /api/memory and /api/board, and live events refresh it. Email and fact text is
   always put on the page as text, never as HTML. */
(function () {
  "use strict";
  var A = window.AtlasClient;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn, label) { var b = el("button", "av-btn" + (cls ? " " + cls : ""), text); b.type = "button"; if (label) b.setAttribute("aria-label", label); if (fn) b.addEventListener("click", fn); return b; }
  function clock(ts) { return ts ? new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "-"; }
  function ago(ts) {
    if (!ts) return "never";
    var s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return "just now"; if (s < 3600) return Math.round(s / 60) + " min ago"; if (s < 86400) return Math.round(s / 3600) + " h ago";
    return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
  }
  function busy(b, on, text) { b.disabled = on; if (text) { if (on) { b.dataset.t = b.textContent; b.textContent = text; } else if (b.dataset.t) b.textContent = b.dataset.t; } }
  function act(path, body, b, doing) {
    if (b) busy(b, true, doing);
    return A.api(path, { body: body }).then(function (v) { if (b) busy(b, false); return v; }, function (e) { if (b) busy(b, false); throw e; });
  }

  /* ---------------- Mission Control ---------------- */
  var GROUP_NAMES = { urgent: "Urgent", high: "High", normal: "Normal", later: "Later" };
  var STATUS = { done: ["Done", "ok"], time: ["Time up", "hot"], stopped: ["Stopped", ""], failed: ["Failed", "bad"] };
  function Mission(pane) {
    var data = null, err = el("p", "av-err"), timer = 0, dragId = null;
    var now = el("div", "av-panel av-now"), stats = el("div", "av-stats");
    var form = el("form", "av-panel"), groups = el("div", "av-groups"), done = el("div", "av-done");
    var feedCalls = el("div", "av-feed"), feedAct = el("div", "av-feed");
    pane.appendChild(err);
    pane.appendChild(el("h3", "av-h", "Now")); pane.appendChild(now); pane.appendChild(stats);
    pane.appendChild(el("h3", "av-h", "Task queue"));
    pane.appendChild(el("p", "av-sub", "Atlas works through the queue on its own when it is idle: Urgent first, then High, Normal and Later, each task as a work session. Drag tasks between groups, or use the arrows. Sending, changing and deleting still need your OK."));
    pane.appendChild(form); pane.appendChild(groups);
    var doneHead = el("h3", "av-h", "Finished"); pane.appendChild(doneHead); pane.appendChild(done);
    var split = el("div", "av-split"), c1 = el("div"), c2 = el("div");
    c1.appendChild(el("h3", "av-h", "Tool calls")); c1.appendChild(feedCalls);
    c2.appendChild(el("h3", "av-h", "Activity")); c2.appendChild(feedAct);
    split.appendChild(c1); split.appendChild(c2); pane.appendChild(split);

    // add form
    var fTitle = el("input"); fTitle.type = "text"; fTitle.placeholder = "What should Atlas work on?"; fTitle.maxLength = 300; fTitle.className = "av-grow"; fTitle.setAttribute("aria-label", "New task");
    var fDetail = el("textarea"); fDetail.rows = 2; fDetail.maxLength = 1500; fDetail.placeholder = "Details (optional): what done looks like, where to look"; fDetail.setAttribute("aria-label", "Task details");
    var fGroup = el("select"); fGroup.setAttribute("aria-label", "Priority");
    Object.keys(GROUP_NAMES).forEach(function (g) { var op = el("option", null, GROUP_NAMES[g]); op.value = g; if (g === "normal") op.selected = true; fGroup.appendChild(op); });
    var fMin = el("input"); fMin.type = "number"; fMin.min = 1; fMin.max = 240; fMin.value = 20; fMin.style.width = "72px"; fMin.setAttribute("aria-label", "Minutes");
    var fAdd = btn("Add task"); fAdd.type = "submit";
    var r1 = el("div", "av-row"); r1.appendChild(fTitle); form.appendChild(r1); form.appendChild(fDetail);
    var r2 = el("div", "av-row"); r2.appendChild(fGroup); var ml = el("label", "av-sub", "Minutes "); ml.appendChild(fMin); r2.appendChild(ml); r2.appendChild(fAdd); form.appendChild(r2);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (fTitle.value.trim().length < 3) { fTitle.focus(); return; }
      act("/api/tasks", { action: "add", title: fTitle.value, detail: fDetail.value, group: fGroup.value, minutes: Number(fMin.value) || 20 }, fAdd).then(function (v) { fTitle.value = ""; fDetail.value = ""; render(v); }).catch(showErr);
    });

    function showErr(e) { err.textContent = e.message; setTimeout(function () { if (err.textContent === e.message) err.textContent = ""; }, 8000); }
    function send(body, b) { err.textContent = ""; return act("/api/tasks", body, b).then(render).catch(showErr); }
    function load() { return A.api("/api/mission").then(render).catch(showErr); }

    function taskCard(t, g, i, n) {
      var c = el("div", "av-task" + (t.status === "running" ? " running" : "")); c.dataset.id = t.id;
      c.appendChild(el("div", "t", t.title));
      if (t.detail) c.appendChild(el("div", "d", t.detail));
      c.appendChild(el("div", "meta", t.minutes + " min" + (t.by === "atlas" ? " · added by Atlas" : "")));
      if (t.status !== "queued") return c;
      c.draggable = true;
      c.addEventListener("dragstart", function (e) { dragId = t.id; c.classList.add("dragging"); try { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; } catch (x) {} });
      c.addEventListener("dragend", function () { dragId = null; c.classList.remove("dragging"); });
      var row = el("div", "av-row");
      var up = btn("↑", "plain icon", function () { send({ action: "move", id: t.id, group: g, index: i - 1 }); }, "Move up"); up.disabled = i === 0;
      var dn = btn("↓", "plain icon", function () { send({ action: "move", id: t.id, group: g, index: i + 1 }); }, "Move down"); dn.disabled = i === n - 1;
      var sel = el("select"); sel.setAttribute("aria-label", "Priority group"); sel.style.minHeight = "28px"; sel.style.fontSize = "12px";
      Object.keys(GROUP_NAMES).forEach(function (k) { var op = el("option", null, GROUP_NAMES[k]); op.value = k; if (k === g) op.selected = true; sel.appendChild(op); });
      sel.addEventListener("change", function () { send({ action: "move", id: t.id, group: sel.value }); });
      row.appendChild(up); row.appendChild(dn); row.appendChild(sel);
      var row2 = el("div", "av-row");
      var run = btn("Run now", null, function () { send({ action: "run", id: t.id }, run); });
      var ed = btn("Edit", "plain", function () { edit(c, t); });
      var del = btn("Delete", "danger", function () { if (del.dataset.sure) send({ action: "delete", id: t.id }, del); else { del.dataset.sure = "1"; del.textContent = "Sure?"; setTimeout(function () { delete del.dataset.sure; del.textContent = "Delete"; }, 3000); } });
      row2.appendChild(run); row2.appendChild(ed); row2.appendChild(del);
      c.appendChild(row); c.appendChild(row2);
      return c;
    }
    function edit(c, t) {
      c.textContent = ""; c.draggable = false;
      var ti = el("input"); ti.type = "text"; ti.value = t.title; ti.maxLength = 300; ti.setAttribute("aria-label", "Task");
      var de = el("textarea"); de.rows = 3; de.value = t.detail || ""; de.maxLength = 1500; de.setAttribute("aria-label", "Details");
      var mi = el("input"); mi.type = "number"; mi.min = 1; mi.max = 240; mi.value = t.minutes; mi.style.width = "72px"; mi.setAttribute("aria-label", "Minutes");
      var row = el("div", "av-row"), sv = btn("Save"), cn = btn("Cancel", "plain", function () { render(data); });
      sv.addEventListener("click", function () { send({ action: "edit", id: t.id, title: ti.value, detail: de.value, minutes: Number(mi.value) }, sv); });
      row.appendChild(mi); row.appendChild(sv); row.appendChild(cn);
      c.appendChild(ti); c.appendChild(de); c.appendChild(row); ti.focus();
    }
    function groupBox(g, list, running) {
      var box = el("div", "av-group"); box.dataset.g = g;
      var h = el("h4"); h.appendChild(el("i")); h.appendChild(document.createTextNode(GROUP_NAMES[g])); h.appendChild(el("small", null, String(list.length))); box.appendChild(h);
      if (running && running.group === g) box.appendChild(taskCard(running, g, 0, 1));
      list.forEach(function (t, i) { box.appendChild(taskCard(t, g, i, list.length)); });
      if (!list.length && !(running && running.group === g)) box.appendChild(el("div", "av-empty", "Nothing here."));
      box.addEventListener("dragover", function (e) { if (!dragId) return; e.preventDefault(); box.classList.add("drop"); });
      box.addEventListener("dragleave", function (e) { if (!box.contains(e.relatedTarget)) box.classList.remove("drop"); });
      box.addEventListener("drop", function (e) {
        e.preventDefault(); box.classList.remove("drop"); if (!dragId) return;
        // the drop position: before the first card whose middle is below the pointer
        var cards = [].slice.call(box.querySelectorAll(".av-task[draggable='true']")).filter(function (x) { return x.dataset.id !== dragId; }), idx = cards.length;
        for (var k = 0; k < cards.length; k++) { var r = cards[k].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { idx = k; break; } }
        send({ action: "move", id: dragId, group: g, index: idx });
      });
      return box;
    }
    function render(v) {
      if (!v) return; data = v;
      // now
      now.textContent = ""; now.classList.toggle("live", !!v.session);
      if (v.session) {
        var s = v.session, total = Math.max(1, s.deadline - s.startedAt), pct = Math.min(100, Math.max(0, (Date.now() - s.startedAt) / total * 100));
        var top = el("div", "av-row"); top.appendChild(el("span", "av-dot")); top.appendChild(el("span", "av-pill hot", v.queue.running ? "Task" : "Work session"));
        top.appendChild(el("span", "av-sub", "Turn " + (s.turns + 1) + " · ends " + clock(s.deadline)));
        var stop = btn("Stop", "danger", function () { send({ action: "stop" }, stop); }); stop.style.marginLeft = "auto"; top.appendChild(stop);
        now.appendChild(top); now.appendChild(el("div", "goal", s.goal));
        var bar = el("div", "av-bar"), b = el("b"); b.style.width = pct.toFixed(1) + "%"; bar.appendChild(b); now.appendChild(bar);
        var notes = el("div", "av-notes");
        (s.notes || []).slice(-12).reverse().forEach(function (n) { var d = el("div"); d.appendChild(el("b", null, n.kind)); d.appendChild(document.createTextNode(n.text)); notes.appendChild(d); });
        if (!(s.notes || []).length) notes.appendChild(el("div", null, "Planning..."));
        now.appendChild(notes);
      } else {
        var hb = v.heartbeat || {}, nxt = (v.queue.groups && Object.keys(v.queue.groups).reduce(function (a, g) { return a.concat(v.queue.groups[g]); }, [])) || [];
        var t2 = el("div", "av-row"); t2.appendChild(el("span", "av-pill" + (hb.autonomyOn ? " ok" : " bad"), hb.autonomyOn ? "Autonomy on" : "Autonomy stopped"));
        if (v.busy) t2.appendChild(el("span", "av-pill hot", "Answering"));
        if (hb.running) t2.appendChild(el("span", "av-pill hot", "Heartbeat: " + (hb.step || "running")));
        now.appendChild(t2);
        now.appendChild(el("div", "goal", nxt.length ? "Next: " + nxt[0].title : "Idle. The queue is empty."));
        if (nxt.length && v.waiting) now.appendChild(el("p", "av-sub", "Waiting: " + v.waiting));
        var last = (hb.ticks || [])[0];
        now.appendChild(el("p", "av-sub", "Heartbeat: " + (hb.on ? "every " + hb.everyMinutes + " min, next " + (hb.nextAt ? clock(hb.nextAt) : "-") + (hb.waiting ? " (" + hb.waiting + ")" : "") : "off") + (last ? ". Last tick " + ago(last.at) + ": " + (last.summary || last.status) : "")));
      }
      // stats
      stats.textContent = "";
      var u = v.usage || {}, L = u.limits || {}, q = 0; Object.keys(v.queue.groups).forEach(function (g) { q += v.queue.groups[g].length; });
      [["Queued", q], ["Calls today", (u.total || 0) + (L.dailyCalls ? " / " + L.dailyCalls : "")], ["On its own", (u.auto || 0) + (L.dailyAutoCalls ? " / " + L.dailyAutoCalls : "")], ["Pings today", (v.heartbeat && v.heartbeat.pingsToday) || 0]].forEach(function (x) {
        var d = el("div", "av-stat"); d.appendChild(el("span", null, x[0])); d.appendChild(el("b", null, String(x[1]))); stats.appendChild(d);
      });
      // groups
      groups.textContent = "";
      (v.queue.order || Object.keys(GROUP_NAMES)).forEach(function (g) { groups.appendChild(groupBox(g, v.queue.groups[g] || [], v.queue.running)); });
      // finished
      done.textContent = "";
      var fin = v.queue.finished || [];
      doneHead.hidden = !fin.length;
      fin.slice(0, 12).forEach(function (t) {
        var d = el("details"), s = el("summary"), st = STATUS[t.status] || [t.status, ""];
        s.appendChild(el("span", "av-pill " + st[1], st[0])); s.appendChild(el("span", "av-grow", t.title)); s.appendChild(el("span", "av-sub", ago(t.ended)));
        d.appendChild(s);
        if (t.report) d.appendChild(el("pre", null, t.report));
        var row = el("div", "av-row");
        row.appendChild(btn("Queue again", "plain", function (e) { send({ action: "requeue", id: t.id }, e.target); }));
        row.appendChild(btn("Remove", "plain", function (e) { send({ action: "delete", id: t.id }, e.target); }));
        d.appendChild(row); done.appendChild(d);
      });
      if (fin.length) { var cl = btn("Clear finished", "plain", function () { send({ action: "clear" }, cl); }); cl.style.justifySelf = "start"; done.appendChild(cl); }
      // feeds
      feedCalls.textContent = "";
      (v.calls || []).slice(0, 40).forEach(function (c) {
        var d = el("div"); d.appendChild(el("time", null, clock(c.ts || c.at)));
        var w = el("span", "what"); w.appendChild(el("code", null, c.slug || c.kind)); if (c.source) w.appendChild(document.createTextNode(" · " + c.source)); if (c.error) w.appendChild(document.createTextNode(" · " + c.error)); d.appendChild(w);
        var ok = c.code === "needs_approval" ? ["asks you", "hot"] : c.ok ? [c.tier || "ok", "ok"] : [c.code || "failed", "bad"];
        d.appendChild(el("span", "av-pill " + ok[1], ok[0])); feedCalls.appendChild(d);
      });
      if (!feedCalls.childNodes.length) feedCalls.appendChild(el("div", "av-empty", "No calls yet today."));
      feedAct.textContent = "";
      (v.activity || []).slice(0, 30).forEach(function (a) {
        var d = el("div"); d.appendChild(el("time", null, clock(a.ts || a.at))); d.appendChild(el("span", "what", a.text)); d.appendChild(el("span", "av-pill", a.kind)); feedAct.appendChild(d);
      });
      if (!feedAct.childNodes.length) feedAct.appendChild(el("div", "av-empty", "Nothing yet."));
    }
    function soon() { clearTimeout(timer); timer = setTimeout(function () { if (!pane.hidden) load(); }, 300); }
    ["tasks", "session", "heartbeat", "activity", "done", "failed"].forEach(function (ev) { A.on(ev, soon); });
    var tick = 0;
    return {
      show: function () { load(); clearInterval(tick); tick = setInterval(function () { if (!pane.hidden && !document.hidden) load(); }, 8000); },
      hide: function () { clearInterval(tick); },
      count: function (v) { var q = 0; if (v && v.queue) Object.keys(v.queue.groups).forEach(function (g) { q += v.queue.groups[g].length; }); return q; }
    };
  }

  /* ---------------- Memory map ---------------- */
  var SVGNS = "http://www.w3.org/2000/svg";
  function sv(tag, attrs) { var e = document.createElementNS(SVGNS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }
  // One colour per group, used on the map, the chips and the list.
  var HUES = { People: "#ff7a45", Work: "#4fb3e8", Preferences: "#b48cff", Routines: "#58d68d", Health: "#ff5d73", Places: "#ffcc4d", Interests: "#3fe0d0", Projects: "#7aa2ff", Other: "#9fb3c1", Unsorted: "#6b7f8c" };
  function hue(c) { return HUES[c] || "#9fb3c1"; }
  // Fact labels: up to two lines, broken at words.
  var LINE = 24;
  function lines(t) {
    var words = String(t).split(/\s+/), out = [""];
    for (var i = 0; i < words.length; i++) {
      var w = words[i], cur = out[out.length - 1];
      if (!cur) out[out.length - 1] = w.length > LINE ? w.slice(0, LINE - 1) + "…" : w;
      else if ((cur + " " + w).length <= LINE) out[out.length - 1] = cur + " " + w;
      else if (out.length < 2) out.push(w.length > LINE ? w.slice(0, LINE - 1) + "…" : w);
      else { out[1] = (out[1].length > LINE - 2 ? out[1].slice(0, LINE - 2) : out[1]) + "…"; break; }
    }
    return out;
  }
  var CH = 10.2, LH = 24; // label character width and line height in map units (19px text)
  function Memory(pane) {
    var data = null, sel = null, hub = null, query = "", view = { x: 0, y: 0, k: 1 }, fresh = true;
    var err = el("p", "av-err"), grid = el("div", "av-memgrid"), left = el("div"), right = el("div");
    pane.appendChild(el("h3", "av-h", "What Atlas knows about you"));
    pane.appendChild(el("p", "av-sub", "Every fact in Atlas's memory, grouped. Tap a fact to change or delete it, tap a group to focus it, or add one below. Atlas reads this in every conversation."));
    var chips = el("div", "av-chips"); chips.setAttribute("role", "toolbar"); chips.setAttribute("aria-label", "Groups");
    pane.appendChild(err); pane.appendChild(chips); pane.appendChild(grid); grid.appendChild(left); grid.appendChild(right);
    var wrap = el("div", "av-mapwrap"), svg = sv("svg", { class: "av-map", viewBox: "-500 -500 1000 1000", role: "img", "aria-label": "Memory map" });
    var defs = sv("defs");
    defs.innerHTML = '<filter id="avGlow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<radialGradient id="avCore"><stop offset="0" stop-color="#ffd9b8"/><stop offset=".35" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent)" stop-opacity=".08"/></radialGradient>';
    svg.appendChild(defs);
    var gBack = sv("g", { class: "back" }), gEdges = sv("g"), gNodes = sv("g"), world = sv("g");
    world.appendChild(gBack); world.appendChild(gEdges); world.appendChild(gNodes); svg.appendChild(world);
    var tools = el("div", "av-maptools"), tip = el("div", "av-tip"), hud = el("div", "av-hud");
    tools.appendChild(btn("+", "plain icon", function () { zoom(1.25); }, "Zoom in")); tools.appendChild(btn("−", "plain icon", function () { zoom(0.8); }, "Zoom out")); tools.appendChild(btn("⟲", "plain icon", function () { view = { x: 0, y: 0, k: 1 }; hub = null; apply(); draw(); paintList(); paintChips(); }, "Reset view"));
    wrap.appendChild(svg); wrap.appendChild(hud); wrap.appendChild(tools); wrap.appendChild(tip); left.appendChild(wrap);
    // editor
    var ed = el("div", "av-panel av-editor"), edTitle = el("h3", "av-h", "Add a memory");
    var edText = el("textarea"); edText.rows = 3; edText.maxLength = 300; edText.placeholder = "A fact about you, like: My sister Ana lives in Denver"; edText.setAttribute("aria-label", "Memory text");
    var edCat = el("select"); edCat.setAttribute("aria-label", "Group");
    var edSave = btn("Add"), edDel = btn("Delete", "danger"), edNew = btn("New", "plain"), edSort = btn("Sort unsorted", "plain");
    var r = el("div", "av-row"); r.appendChild(edCat); r.appendChild(edSave); r.appendChild(edDel); r.appendChild(edNew);
    ed.appendChild(edTitle); ed.appendChild(edText); ed.appendChild(r);
    var search = el("input"); search.type = "search"; search.placeholder = "Search memories"; search.setAttribute("aria-label", "Search memories");
    var tools2 = el("div", "av-row"); search.className = "av-grow"; tools2.appendChild(search); tools2.appendChild(edSort);
    var list = el("div", "av-mlist");
    right.appendChild(ed); right.appendChild(tools2); right.appendChild(list);

    function showErr(e) { err.textContent = e.message; }
    function send(body, b, doing) { err.textContent = ""; return act("/api/memory", body, b, doing).then(function (v) { render(v); return v; }).catch(function (e) { showErr(e); throw e; }); }
    function load() { return A.api("/api/memory").then(render).catch(showErr); }
    function paintEd() { ed.style.setProperty("--g", hue(edCat.value)); }
    function pick(f) {
      sel = f ? f.id : null;
      edTitle.textContent = f ? "Edit memory" : "Add a memory";
      edText.value = f ? f.text : ""; edSave.textContent = f ? "Save" : "Add"; edDel.hidden = !f;
      edCat.value = f ? f.category : (hub || "Other"); paintEd();
      draw(); paintList();
      if (f) edText.focus();
    }
    function focusHub(c) { hub = hub === c ? null : c; draw(); paintList(); paintChips(); if (!sel) { edCat.value = hub || "Other"; paintEd(); } }
    edCat.addEventListener("change", paintEd);
    edNew.addEventListener("click", function () { pick(null); edText.focus(); });
    edSave.addEventListener("click", function () {
      if (edText.value.trim().length < 3) { edText.focus(); return; }
      var body = sel ? { action: "edit", id: sel, text: edText.value, category: edCat.value } : { action: "add", text: edText.value, category: edCat.value };
      send(body, edSave, "Saving").then(function () { if (!sel) edText.value = ""; else pick(null); }).catch(function () {});
    });
    edDel.addEventListener("click", function () {
      if (!sel) return;
      if (!edDel.dataset.sure) { edDel.dataset.sure = "1"; edDel.textContent = "Sure?"; setTimeout(function () { delete edDel.dataset.sure; edDel.textContent = "Delete"; }, 3000); return; }
      send({ action: "delete", id: sel }, edDel).then(function () { pick(null); }).catch(function () {});
    });
    edSort.addEventListener("click", function () { send({ action: "sort" }, edSort, "Sorting").then(function (v) { if (v.message) tip.textContent = v.message; }).catch(function () {}); });
    search.addEventListener("input", function () { query = search.value.trim().toLowerCase(); draw(); paintList(); });

    // layout: you in the middle, each group a hub on a ring, its facts fanned out beyond it; a short pass keeps labels apart
    var pos = {}, R = 0, box = { x0: -300, x1: 300, y0: -300, y1: 300 };
    function labelBox(p) { var w = 22 + p.w, h = p.lines * LH + 12; return p.right ? { x0: p.x - 12, x1: p.x + w, y0: p.y - h / 2, y1: p.y + h / 2 } : { x0: p.x - w, x1: p.x + 12, y0: p.y - h / 2, y1: p.y + h / 2 }; }
    function layout(facts, cats) {
      var used = cats.filter(function (c) { return facts.some(function (f) { return f.category === c; }); });
      var nodes = [];
      R = used.length > 1 ? 190 + used.length * 30 : 0;
      used.forEach(function (c, i) {
        var a = (i / used.length) * Math.PI * 2 - Math.PI / 2, hx = Math.cos(a) * R, hy = Math.sin(a) * R;
        pos["hub:" + c] = { x: hx, y: hy, a: a };
        var mine = facts.filter(function (f) { return f.category === c; });
        mine.forEach(function (f, j) {
          var spread = Math.min(Math.PI * 1.5, 0.4 + mine.length * 0.32), b = a + (mine.length > 1 ? (j / (mine.length - 1) - 0.5) * spread : 0), d = 130 + (j % 2) * 60;
          var p = pos[f.id] && pos[f.id].c === c ? pos[f.id] : { x: hx + Math.cos(b) * d, y: hy + Math.sin(b) * d };
          var ls = lines(f.text);
          p.hx = hx; p.hy = hy; p.c = c; p.lines = ls.length; p.w = Math.max.apply(null, ls.map(function (s) { return s.length; })) * CH; p.right = Math.cos(b) >= -0.15;
          pos[f.id] = p; nodes.push(p);
        });
      });
      for (var it = 0; it < 140; it++) {
        for (var i = 0; i < nodes.length; i++) {
          var n = nodes[i], ang = Math.atan2(n.y - n.hy, n.x - n.hx);
          var fx = (n.hx + Math.cos(ang) * 150 - n.x) * 0.06, fy = (n.hy + Math.sin(ang) * 150 - n.y) * 0.06, bi = labelBox(n);
          for (var k = 0; k < nodes.length; k++) {
            if (k === i) continue;
            var bk = labelBox(nodes[k]), ox = Math.min(bi.x1, bk.x1) - Math.max(bi.x0, bk.x0), oy = Math.min(bi.y1, bk.y1) - Math.max(bi.y0, bk.y0);
            if (ox > 0 && oy > 0) { var s = n.y >= nodes[k].y ? 1 : -1; if (oy < ox) fy += s * Math.min(oy, 12) * 0.6; else fx += (n.x >= nodes[k].x ? 1 : -1) * Math.min(ox, 12) * 0.4; }
          }
          used.forEach(function (c) { var h = pos["hub:" + c], dx = n.x - h.x, dy = n.y - h.y, d = Math.hypot(dx, dy) || 1; if (d < 90) { fx += dx / d * 5; fy += dy / d * 5; } });
          var dc = Math.hypot(n.x, n.y) || 1; if (dc < 160) { fx += n.x / dc * 5; fy += n.y / dc * 5; }
          n.x += Math.max(-9, Math.min(9, fx)); n.y += Math.max(-9, Math.min(9, fy));
        }
      }
      box = { x0: -110, x1: 110, y0: -110, y1: 110 };
      used.forEach(function (c) { var h = pos["hub:" + c]; box.x0 = Math.min(box.x0, h.x - 100); box.x1 = Math.max(box.x1, h.x + 100); box.y0 = Math.min(box.y0, h.y - 60); box.y1 = Math.max(box.y1, h.y + 90); });
      nodes.forEach(function (p) { var b = labelBox(p); box.x0 = Math.min(box.x0, b.x0); box.x1 = Math.max(box.x1, b.x1); box.y0 = Math.min(box.y0, b.y0); box.y1 = Math.max(box.y1, b.y1); });
      if (R) { box.x0 = Math.min(box.x0, -R - 30); box.x1 = Math.max(box.x1, R + 30); box.y0 = Math.min(box.y0, -R - 30); box.y1 = Math.max(box.y1, R + 30); }
      fit();
      return used;
    }
    // the view box: everything drawn, labels included, shaped like the map on screen
    function fit() {
      var rc = wrap.getBoundingClientRect(), ar = rc.width > 10 && rc.height > 10 ? rc.width / rc.height : 1;
      var w = box.x1 - box.x0 + 60, h = box.y1 - box.y0 + 200, cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2 - 30; // room for the stats at the top and the hint at the bottom
      w = Math.max(w, 560); h = Math.max(h, 420);
      if (w / h < ar) w = h * ar; else h = w / ar;
      vb = { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
      svg.setAttribute("viewBox", vb.x.toFixed(0) + " " + vb.y.toFixed(0) + " " + vb.w.toFixed(0) + " " + vb.h.toFixed(0));
      apply();
    }
    var vb = { x: -500, y: -500, w: 1000, h: 1000 };
    var used = [];
    function match(f) { return !query || f.text.toLowerCase().indexOf(query) >= 0 || f.category.toLowerCase().indexOf(query) >= 0; }
    function curve(x1, y1, x2, y2, bend) { var mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1; return "M" + x1.toFixed(1) + " " + y1.toFixed(1) + " Q" + (mx - dy * bend).toFixed(1) + " " + (my + dx * bend).toFixed(1) + " " + x2.toFixed(1) + " " + y2.toFixed(1); }
    function node(cls, x, y, i, attrs) { // outer g places it; the inner g carries the entry animation (CSS transforms would replace the placement)
      var o = sv("g", Object.assign({ class: cls, transform: "translate(" + x.toFixed(1) + "," + y.toFixed(1) + ")" }, attrs || {})), inner = sv("g", { class: "in" + (fresh ? " intro" : "") });
      if (fresh) inner.style.animationDelay = Math.min(900, i * 45) + "ms";
      o.appendChild(inner); return { o: o, g: inner };
    }
    function draw() {
      if (!data) return;
      gBack.textContent = ""; gEdges.textContent = ""; gNodes.textContent = "";
      var facts = data.facts;
      // orbit rings and a faint radial grid
      if (R) {
        gBack.appendChild(sv("circle", { r: R, class: "orbit" }));
        gBack.appendChild(sv("circle", { r: R * 0.5, class: "orbit faint" }));
        gBack.appendChild(sv("circle", { r: R + 170, class: "orbit faint" }));
        for (var s = 0; s < 12; s++) { var a = s / 12 * Math.PI * 2; gBack.appendChild(sv("line", { x1: Math.cos(a) * 70, y1: Math.sin(a) * 70, x2: Math.cos(a) * (R + 170), y2: Math.sin(a) * (R + 170), class: "spoke" })); }
      }
      used.forEach(function (c, i) {
        var h = pos["hub:" + c], on = hub === c, off = hub && !on, col = hue(c);
        var path = curve(0, 0, h.x, h.y, 0.12);
        gEdges.appendChild(sv("path", { d: path, class: "link", stroke: col, opacity: off ? ".15" : ".55" }));
        if (!off) { var fl = sv("path", { d: path, class: "flow", stroke: col }); fl.style.animationDelay = (-i * 0.4) + "s"; gEdges.appendChild(fl); }
        var n = facts.filter(function (f) { return f.category === c; }).length, hr = 26 + Math.min(14, n * 2);
        var nd = node("hub" + (on ? " on" : "") + (off ? " off" : ""), h.x, h.y, i + 1, { tabindex: "0", role: "button", "aria-label": c + " group", style: "--g:" + col });
        var g = nd.g;
        g.appendChild(sv("circle", { r: hr + 12, class: "halo" }));
        g.appendChild(sv("circle", { r: hr + 7, class: "arc" }));
        g.appendChild(sv("circle", { r: hr, class: "body", filter: "url(#avGlow)" }));
        var cnt = sv("text", { "text-anchor": "middle", dy: "8", class: "cnt" }); cnt.textContent = n; g.appendChild(cnt);
        // label below the hub, or above it for hubs in the top half
        var below = h.y >= -10, ly = below ? hr + 40 : -hr - 26, lw = c.length * 17 + 26;
        g.appendChild(sv("rect", { x: -lw / 2, y: ly - 22, width: lw, height: 32, rx: 16, class: "tag" }));
        var t = sv("text", { "text-anchor": "middle", y: ly, class: "name" }); t.textContent = c; g.appendChild(t);
        nd.o.addEventListener("click", function (e) { e.stopPropagation(); focusHub(c); });
        nd.o.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); focusHub(c); } });
        nd.o.addEventListener("mouseenter", function () { tip.textContent = c + ": " + n + " memor" + (n === 1 ? "y" : "ies") + ". Tap to focus."; });
        gNodes.appendChild(nd.o);
      });
      facts.forEach(function (f, i) {
        var p = pos[f.id]; if (!p) return;
        var dim = (hub && f.category !== hub) || !match(f), isSel = sel === f.id, col = hue(f.category);
        gEdges.appendChild(sv("path", { d: curve(p.hx, p.hy, p.x, p.y, p.right ? 0.18 : -0.18), class: "twig" + (isSel ? " hl" : ""), stroke: col, opacity: dim ? ".1" : isSel ? "1" : ".5" }));
        var nd = node("fact" + (isSel ? " sel" : "") + (dim ? " dim" : "") + (query && match(f) ? " hl" : ""), p.x, p.y, used.length + 1 + i, { tabindex: "0", role: "button", "aria-label": f.text, style: "--g:" + col });
        var g = nd.g, ls = lines(f.text), w = p.w + 26, h = ls.length * LH + 12;
        var bx = p.right ? 14 : -14 - w;
        g.appendChild(sv("rect", { class: "pill", x: bx, y: -h / 2, width: w, height: h, rx: 10 }));
        if (isSel) g.appendChild(sv("circle", { r: 16, class: "ping" }));
        g.appendChild(sv("circle", { r: isSel ? 9 : 7, class: "dot", filter: "url(#avGlow)" }));
        ls.forEach(function (s, j) { var t = sv("text", { x: p.right ? bx + 13 : bx + w - 13, y: -h / 2 + 6 + LH * (j + 1) - 6, "text-anchor": p.right ? "start" : "end" }); t.textContent = s; g.appendChild(t); });
        var title = sv("title"); title.textContent = f.category + ": " + f.text; g.appendChild(title);
        nd.o.addEventListener("click", function (e) { e.stopPropagation(); pick(f); });
        nd.o.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(f); } });
        nd.o.addEventListener("mouseenter", function () { tip.textContent = f.category + ": " + f.text; });
        gNodes.appendChild(nd.o);
      });
      // you, in the middle
      var cn = node("core", 0, 0, 0), cg = cn.g;
      cg.appendChild(sv("circle", { r: 92, class: "ring2" }));
      cg.appendChild(sv("circle", { r: 76, class: "ring" }));
      cg.appendChild(sv("circle", { r: 58, class: "body" }));
      cg.appendChild(sv("circle", { r: 58, class: "glow", fill: "url(#avCore)" }));
      var ct = sv("text", { "text-anchor": "middle", dy: "9" }); ct.textContent = (data.owner || "You").split(" ")[0]; cg.appendChild(ct);
      gNodes.appendChild(cn.o);
      fresh = false;
    }
    function paintChips() {
      chips.textContent = "";
      if (!data || !used.length) return;
      var all = btn("All " + data.facts.length, "av-chip" + (hub ? "" : " on"), function () { if (hub) focusHub(hub); });
      all.setAttribute("aria-pressed", String(!hub)); chips.appendChild(all);
      used.forEach(function (c) {
        var n = data.facts.filter(function (f) { return f.category === c; }).length;
        var b = btn("", "av-chip" + (hub === c ? " on" : ""), function () { focusHub(c); });
        b.style.setProperty("--g", hue(c)); b.setAttribute("aria-pressed", String(hub === c));
        b.appendChild(el("i")); b.appendChild(document.createTextNode(c + " ")); b.appendChild(el("b", null, String(n)));
        chips.appendChild(b);
      });
    }
    function paintHud() {
      hud.textContent = "";
      if (!data) return;
      [["Memories", data.facts.length], ["Groups", used.length], ["Unsorted", data.unsorted || 0]].forEach(function (x) { var d = el("div"); d.appendChild(el("b", null, String(x[1]))); d.appendChild(el("span", null, x[0])); hud.appendChild(d); });
    }
    function paintList() {
      list.textContent = "";
      if (!data) return;
      if (!data.facts.length) { list.appendChild(el("div", "av-empty", "Atlas doesn't remember anything yet. Add a fact above, or tell Atlas \"remember that...\" in the chat.")); return; }
      var cats = data.categories.concat(["Unsorted"]);
      cats.forEach(function (c) {
        if (hub && c !== hub) return;
        var mine = data.facts.filter(function (f) { return f.category === c && match(f); });
        if (!mine.length) return;
        var sec = el("div", "av-mgroup"); sec.style.setProperty("--g", hue(c));
        var h4 = el("h4"); h4.appendChild(el("i")); h4.appendChild(document.createTextNode(c)); h4.appendChild(el("span", null, String(mine.length))); sec.appendChild(h4);
        mine.forEach(function (f) { var b = el("button", null, f.text); b.type = "button"; if (sel === f.id) b.setAttribute("aria-current", "true"); b.addEventListener("click", function () { pick(f); }); sec.appendChild(b); });
        list.appendChild(sec);
      });
      if (!list.childNodes.length) list.appendChild(el("div", "av-empty", "Nothing matches."));
    }
    function render(v) {
      if (!v) return;
      if (!data || v.facts.length !== data.facts.length) fresh = true;
      data = v;
      if (!edCat.options.length) data.categories.concat(["Unsorted"]).forEach(function (c) { var op = el("option", null, c); op.value = c; edCat.appendChild(op); });
      if (sel && !data.facts.some(function (f) { return f.id === sel; })) sel = null;
      if (hub && !data.facts.some(function (f) { return f.category === hub; })) hub = null;
      used = layout(data.facts, data.categories.concat(["Unsorted"]));
      edSort.hidden = !data.unsorted; edSort.textContent = data.sorting ? "Sorting..." : "Sort " + data.unsorted + " unsorted"; edSort.disabled = !!data.sorting;
      edDel.hidden = !sel; if (!sel) { edSave.textContent = "Add"; edTitle.textContent = "Add a memory"; }
      paintEd();
      tip.textContent = data.facts.length ? "Drag to move, scroll or pinch to zoom, tap a group to focus it." : "Nothing here yet. Add your first memory below.";
      draw(); paintList(); paintChips(); paintHud();
    }
    if (window.ResizeObserver) new ResizeObserver(function () { if (data) fit(); }).observe(wrap);
    // pan and zoom
    function apply() { // zoom around the middle of the view box, then pan
      var cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
      world.setAttribute("transform", "translate(" + (view.x + cx * (1 - view.k)).toFixed(1) + "," + (view.y + cy * (1 - view.k)).toFixed(1) + ") scale(" + view.k.toFixed(3) + ")");
    }
    function zoom(f) { view.k = Math.max(0.5, Math.min(4, view.k * f)); apply(); }
    function toWorld(dx) { var r2 = svg.getBoundingClientRect(); return dx * vb.w / Math.max(1, r2.width); }
    var drag = null, pts = {};
    svg.addEventListener("pointerdown", function (e) { pts[e.pointerId] = { x: e.clientX, y: e.clientY }; if (Object.keys(pts).length === 1) drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; });
    svg.addEventListener("pointermove", function (e) {
      if (!pts[e.pointerId]) return;
      var ids = Object.keys(pts);
      if (ids.length === 2) {
        var a = pts[ids[0]], b = pts[ids[1]], d0 = Math.hypot(a.x - b.x, a.y - b.y);
        pts[e.pointerId] = { x: e.clientX, y: e.clientY };
        a = pts[ids[0]]; b = pts[ids[1]];
        var d1 = Math.hypot(a.x - b.x, a.y - b.y); if (d0 > 0) zoom(d1 / d0); drag = null; return;
      }
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (!drag.moved) { drag.moved = true; svg.classList.add("panning"); try { svg.setPointerCapture(e.pointerId); } catch (x) {} }
      view.x = drag.vx + toWorld(dx); view.y = drag.vy + toWorld(dy); apply();
    });
    function up(e) { delete pts[e.pointerId]; if (drag && drag.moved) { var stop = function (ev) { ev.stopPropagation(); svg.removeEventListener("click", stop, true); }; svg.addEventListener("click", stop, true); setTimeout(function () { svg.removeEventListener("click", stop, true); }, 0); } drag = null; svg.classList.remove("panning"); }
    svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("wheel", function (e) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.12 : 0.89); }, { passive: false });
    svg.addEventListener("click", function () { if (sel) pick(null); });

    A.on("memory", function (v) { if (!pane.hidden) render(v); else data = null; });
    return { show: load, hide: function () {} };
  }

  /* ---------------- Board ---------------- */
  function Board(pane) {
    var data = null, err = el("p", "av-err"), open = {};
    var head = el("div", "av-row"), status = el("span", "av-sub av-grow"), check = btn("Check now", "plain");
    head.appendChild(status); head.appendChild(check);
    var mailH = el("h3", "av-h", "Important email"), mail = el("div", "av-cards"), todoH = el("h3", "av-h", "To-dos due"), todos = el("div", "av-todos");
    pane.appendChild(head); pane.appendChild(err); pane.appendChild(mailH);
    pane.appendChild(el("p", "av-sub", "Email from the last three days that Atlas thinks needs you. Respond: write a quick answer, Atlas turns it into a professional reply, and you read it before it is sent."));
    pane.appendChild(mail); pane.appendChild(todoH); pane.appendChild(todos);

    function showErr(e) { err.textContent = e.message; }
    function send(body, b, doing) { err.textContent = ""; return act("/api/board", body, b, doing).then(function (v) { render(v); return v; }).catch(function (e) { showErr(e); throw e; }); }
    function load() { return A.api("/api/board").then(render).catch(showErr); }
    check.addEventListener("click", function () { send({ action: "check" }, check, "Checking").catch(function () {}); });

    function replyBox(c, card) {
      var box = el("div", "av-reply"), st = open[c.id] || (open[c.id] = { step: c.draft ? "draft" : "brief", brief: c.brief || "", draft: c.draft || "" });
      function paint() {
        box.textContent = "";
        if (st.step === "brief") {
          var lb = el("label", null, "What do you want to say? A few words is enough."); var ta = el("textarea"); ta.rows = 3; ta.maxLength = 1500; ta.value = st.brief; ta.placeholder = "e.g. thursday works, send the contract"; lb.htmlFor = ta.id = "avb-" + c.id;
          ta.addEventListener("input", function () { st.brief = ta.value; });
          var row = el("div", "av-row"), go = btn("Write reply"), cn = btn("Cancel", "plain", function () { delete open[c.id]; box.remove(); });
          go.addEventListener("click", function () {
            if (ta.value.trim().length < 2) { ta.focus(); return; }
            err.textContent = "";
            act("/api/board", { action: "draft", id: c.id, brief: ta.value }, go, "Writing").then(function (v) { st.draft = v.draft.draft; st.to = v.draft.to; st.subject = v.draft.subject; st.step = "draft"; render(v); }).catch(showErr);
          });
          row.appendChild(go); row.appendChild(cn); box.appendChild(lb); box.appendChild(ta); box.appendChild(row); ta.focus();
        } else {
          box.appendChild(el("div", "to", "To: " + (st.to || c.fromEmail) + "\n" + (st.subject || "Re: " + c.subject)));
          var dl = el("label", null, "Atlas's reply. Edit anything before you send it."), da = el("textarea"); da.rows = 9; da.value = st.draft; da.maxLength = 10000; dl.htmlFor = da.id = "avd-" + c.id;
          da.addEventListener("input", function () { st.draft = da.value; });
          var row2 = el("div", "av-row"), sendB = btn("Send"), redo = btn("Rewrite", "plain", function () { st.step = "brief"; paint(); }), cn2 = btn("Cancel", "plain", function () { delete open[c.id]; box.remove(); });
          sendB.addEventListener("click", function () {
            if (!sendB.dataset.sure) { sendB.dataset.sure = "1"; sendB.textContent = "Send to " + (c.from || c.fromEmail).split(" ")[0] + "?"; setTimeout(function () { delete sendB.dataset.sure; sendB.textContent = "Send"; }, 4000); return; }
            send({ action: "send", id: c.id, body: da.value }, sendB, "Sending").then(function () { delete open[c.id]; }).catch(function () {});
          });
          row2.appendChild(sendB); row2.appendChild(redo); row2.appendChild(cn2);
          box.appendChild(dl); box.appendChild(da); box.appendChild(row2);
        }
      }
      paint(); return box;
    }
    function render(v) {
      if (!v) return; data = v;
      status.textContent = v.checking ? "Atlas is checking your inbox and to-dos..." : v.checkedAt ? "Checked " + ago(v.checkedAt) + "." : "Not checked yet.";
      check.disabled = !!v.checking;
      err.textContent = v.error || "";
      mail.textContent = "";
      if (!v.gmail) mail.appendChild(el("div", "av-empty", "Gmail isn't connected. Connect it in Connections."));
      else if (!v.emails.length) mail.appendChild(el("div", "av-empty", v.checkedAt ? "Nothing important waiting. Nice." : "Press Check now."));
      v.emails.forEach(function (c) {
        var card = el("article", "av-card" + (c.urgency === "high" ? " high" : ""));
        var f = el("div", "from"); f.appendChild(el("span", null, c.from || c.fromEmail)); f.appendChild(el("span", "av-pill" + (c.urgency === "high" ? " hot" : ""), c.urgency === "high" ? "Today" : ago(c.at)));
        card.appendChild(f); card.appendChild(el("div", "subj", c.subject));
        if (c.why) card.appendChild(el("div", "why", c.why));
        var sn = el("div", "snip", c.snippet); sn.addEventListener("click", function () { sn.classList.toggle("open"); }); card.appendChild(sn);
        var row = el("div", "av-row");
        var resp = btn("Respond", null, function () { if (!card.querySelector(".av-reply")) card.appendChild(replyBox(c, card)); });
        var arc = btn("Archive", "plain", function () { send({ action: "archive", id: c.id }, arc, "Archiving").catch(function () {}); });
        var dis = btn("Not important", "plain", function () { send({ action: "dismiss", id: c.id }, dis).catch(function () {}); });
        row.appendChild(resp); row.appendChild(arc); row.appendChild(dis); card.appendChild(row);
        if (open[c.id]) card.appendChild(replyBox(c, card));
        mail.appendChild(card);
      });
      todos.textContent = "";
      if (!v.todoist) todos.appendChild(el("div", "av-empty", "Todoist isn't connected. Connect it in Connections."));
      else if (!v.tasks.length) todos.appendChild(el("div", "av-empty", v.tasksAt ? "Nothing due today." : "Press Check now."));
      v.tasks.forEach(function (t) {
        var d = el("div", "av-todo"); d.dataset.p = t.priority; d.appendChild(el("i"));
        var c = el("div", "c", t.content); if (t.due) c.appendChild(el("small", null, t.due)); d.appendChild(c);
        var b = btn("Done", "plain", function () { send({ action: "done", id: t.id }, b, "...").catch(function () {}); }); d.appendChild(b);
        todos.appendChild(d);
      });
    }
    // a live update waits while you are typing a reply, so the box you are in isn't rebuilt under you
    var later = null;
    A.on("board", function (v) { if (pane.hidden) return; if (pane.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA") later = v; else render(v); });
    pane.addEventListener("focusout", function () { setTimeout(function () { if (later && !(pane.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA")) { var x = later; later = null; render(x); } }, 0); });
    return { show: load, hide: function () {} };
  }

  /* ---------------- tabs ---------------- */
  var TABS = [["core", "Core"], ["mission", "Mission"], ["memory", "Memory"], ["board", "Board"]];
  function mount(o) {
    var panes = {}, ctl = {}, btns = {}, cur = "core";
    o.tabs.classList.add("av-tabs"); o.tabs.setAttribute("role", "tablist"); o.tabs.setAttribute("aria-label", "Views");
    TABS.forEach(function (t) {
      var b = el("button"); b.type = "button"; b.setAttribute("role", "tab"); b.id = "avtab-" + t[0]; b.appendChild(document.createTextNode(t[1]));
      if (t[0] !== "core") b.appendChild(el("span", "av-count"));
      b.setAttribute("aria-selected", t[0] === "core" ? "true" : "false");
      b.addEventListener("click", function () { go(t[0]); });
      o.tabs.appendChild(b); btns[t[0]] = b;
      if (t[0] === "core") return;
      var p = el("section", "av-pane"); p.hidden = true; p.setAttribute("role", "tabpanel"); p.setAttribute("aria-labelledby", b.id); p.id = "avpane-" + t[0];
      o.host.appendChild(p); panes[t[0]] = p;
    });
    ctl.mission = Mission(panes.mission); ctl.memory = Memory(panes.memory); ctl.board = Board(panes.board);
    o.tabs.addEventListener("keydown", function (e) {
      var i = TABS.findIndex(function (t) { return t[0] === cur; });
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); var n = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0]; go(n); btns[n].focus(); }
    });
    function go(name) {
      if (name === cur) return;
      if (ctl[cur]) ctl[cur].hide();
      cur = name;
      Object.keys(btns).forEach(function (k) { btns[k].setAttribute("aria-selected", k === name ? "true" : "false"); btns[k].tabIndex = k === name ? 0 : -1; });
      Object.keys(panes).forEach(function (k) { panes[k].hidden = k !== name; });
      (o.core || []).forEach(function (e) { e.hidden = name !== "core"; });
      if (ctl[name]) ctl[name].show();
      try { localStorage.setItem("atlasView", name); } catch (x) {}
      if (o.onChange) o.onChange(name);
    }
    // the little counts on the tabs: queued tasks and board cards
    function counts() {
      A.api("/api/mission").then(function (v) { btns.mission.querySelector(".av-count").textContent = ctl.mission.count(v) || ""; }).catch(function () {});
      A.api("/api/board").then(function (v) { btns.board.querySelector(".av-count").textContent = (v.emails.length + v.tasks.length) || ""; }).catch(function () {});
    }
    A.on("tasks", function (v) { var q = 0; Object.keys(v.groups || {}).forEach(function (g) { q += v.groups[g].length; }); btns.mission.querySelector(".av-count").textContent = q || ""; });
    A.on("board", function (v) { btns.board.querySelector(".av-count").textContent = (v.emails.length + v.tasks.length) || ""; });
    setTimeout(counts, 1500);
    // While a heartbeat runs, the core shows it for the whole beat (sweep + tide in holo.js), following each step.
    // A missed "done" event can't leave it on: it stops on its own after the longest a beat may run.
    // A very quick beat still shows for at least 2.5 seconds, so it reads as a beat and not a flicker.
    var beatStop = 0, beatFrom = 0;
    function beatFx(step) {
      var H = window.AtlasHolo; if (!H || !H.beat) return;
      clearTimeout(beatStop);
      if (!step) {
        if (!beatFrom) return;
        var left = beatFrom + 2500 - Date.now();
        if (left > 0) { beatStop = setTimeout(function () { beatFx(null); }, left); return; }
        beatFrom = 0; H.beat(null); document.documentElement.removeAttribute("data-beat"); return;
      }
      if (!beatFrom) beatFrom = Date.now();
      H.beat(step); document.documentElement.setAttribute("data-beat", step);
      beatStop = setTimeout(function () { beatFrom = 1; beatFx(null); }, 7 * 60000);
    }
    A.on("beat", function () { beatFx("observe"); });
    A.on("heartbeat", function (v) { if (v && typeof v.running === "boolean") beatFx(v.running ? (v.step || "observe") : null); });
    try { var last = localStorage.getItem("atlasView"); if (last && last !== "core" && panes[last]) go(last); } catch (x) {}
    return { go: go, current: function () { return cur; } };
  }
  /* ---------------- Heartbeat BPM slider (Autonomy tab, PC and phone) ---------------- */
  // Stops from one beat an hour (1/60 BPM) to one a second (60 BPM), slow on the left. Seconds between beats.
  var STOPS = [3600, 2700, 1800, 1200, 900, 600, 300, 120, 60, 30, 15, 10, 5, 2, 1], DEFAULT_SEC = 1800;
  function bpmText(sec) { var b = 60 / sec; return (b >= 1 ? String(Math.round(b * 10) / 10) : "1/" + Math.round(1 / b)) + " BPM"; }
  function everyText(sec) { return sec >= 3600 ? "every hour" : sec >= 60 ? "every " + (sec / 60 === 1 ? "minute" : (sec / 60) + " minutes") : "every " + (sec === 1 ? "second" : sec + " seconds"); }
  function nearest(sec) { var best = 0; STOPS.forEach(function (s, i) { if (Math.abs(Math.log(s / sec)) < Math.abs(Math.log(STOPS[best] / sec))) best = i; }); return best; }
  function bpmSlider(host) {
    var box = el("div", "av-bpm"), top = el("div", "av-bpm-top"), big = el("b"), sub = el("span"), msg = el("span", "av-bpm-msg");
    top.appendChild(big); top.appendChild(sub); box.appendChild(top);
    var range = el("input"); range.type = "range"; range.min = "0"; range.max = String(STOPS.length - 1); range.step = "1"; range.setAttribute("aria-label", "Heartbeat speed");
    var marks = el("div", "av-bpm-marks"); [["1/hr", 0], ["1/min", 8], ["1/sec", 14]].forEach(function (m) { var s = el("span", null, m[0]); s.style.setProperty("--p", (m[1] / (STOPS.length - 1) * 100) + "%"); marks.appendChild(s); });
    var note = el("p", "av-bpm-note"), row = el("div", "av-row"), reset = btn("Back to every 30 minutes", "plain");
    box.appendChild(range); box.appendChild(marks); box.appendChild(note); row.appendChild(reset); row.appendChild(msg); box.appendChild(row);
    host.appendChild(box);
    var saved = DEFAULT_SEC, feeds = 15, busyNow = false;
    function show(sec) {
      big.textContent = bpmText(sec); sub.textContent = "one beat " + everyText(sec);
      range.style.setProperty("--fill", (nearest(sec) / (STOPS.length - 1) * 100) + "%");
      box.classList.toggle("fast", sec < 60);
      note.textContent = sec / 60 < feeds
        ? "Faster than every " + feeds + " minutes, each beat thinks again with what Gmail, Calendar and Todoist last showed; those are still read at most every " + feeds + " minutes." + (sec < 60 ? " Every beat uses the local model, so your graphics card stays busy most of the time." : "")
        : "Each beat Atlas looks at your calendar, to-dos, email and notes, thinks, and may act. Beats never overlap, and chatting always comes first.";
      reset.hidden = sec === DEFAULT_SEC;
    }
    function commit(sec) {
      if (busyNow) return; busyNow = true; msg.textContent = "Saving...";
      A.api("/api/heartbeat", { body: { action: "bpm", bpm: 60 / sec } }).then(function () { saved = sec; msg.textContent = "Saved."; setTimeout(function () { if (msg.textContent === "Saved.") msg.textContent = ""; }, 2500); }, function (e) { msg.textContent = e.message; show(saved); range.value = String(nearest(saved)); }).then(function () { busyNow = false; });
    }
    range.addEventListener("input", function () { show(STOPS[Number(range.value)]); });
    range.addEventListener("change", function () { commit(STOPS[Number(range.value)]); });
    reset.addEventListener("click", function () { range.value = String(nearest(DEFAULT_SEC)); show(DEFAULT_SEC); commit(DEFAULT_SEC); });
    show(saved); range.value = String(nearest(saved));
    return {
      set: function (v) { // v: the heartbeat view (everyMinutes, feedsEveryMinutes)
        if (!v || document.activeElement === range) return;
        if (v.feedsEveryMinutes != null) feeds = Number(v.feedsEveryMinutes) || 0;
        var sec = Math.max(1, Math.min(3600, Math.round((Number(v.everyMinutes) || 30) * 60)));
        saved = sec; range.value = String(nearest(sec)); show(sec);
      }
    };
  }
  window.AtlasViews = { mount: mount, bpmSlider: bpmSlider };
})();
