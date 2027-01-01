/* Mission Control, Memory map and Board: the tabs next to the core, shared by the control center and the phone app.
   AtlasViews.mount(o) builds the tab strip and the three panes. o: { tabs: element for the tab strip, host: element the panes go
   in, core: elements that make up the core view (hidden while another tab shows), onChange(name) }.
   Everything shown comes from /api/mission, /api/brain and /api/board, and live events refresh it. Email and memory text is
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

  /* ---------------- Memory: Atlas's brain (brain.js, README 83) ----------------
     A 3D constellation drawn on a canvas: each dot is a memory Atlas wrote, each line a link it made. It turns slowly;
     drag to turn it, scroll or pinch to zoom, tap a dot to read it. Live "brain" events show recalls as signals running
     along the links. The person can delete a memory or tell Atlas what's wrong with it (Atlas rewrites it). */
  var BR_OR = [255, 122, 40], BR_COL = { fact: [217, 230, 238], feeling: [255, 122, 40], lesson: [255, 192, 112], question: [217, 230, 238], self: [255, 255, 255] };
  var BR_TYPE = { fact: "Fact", feeling: "Feeling", lesson: "Lesson", question: "Question", self: "About me" };
  function rgba(c, a) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + Math.max(0, Math.min(1, a)).toFixed(3) + ")"; }
  function Memory(pane) {
    var data = null, nodes = [], byId = {}, edges = [], pulses = [], hover = null, pinned = null, raf = 0, last = 0, clock = 0, lastThink = -10;
    var cam = { yaw: 0.6, pitch: -0.32, dist: 1, held: 0 }, W = 600, H = 480, drag = null, pts = {}, shownV = -1;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var err = el("p", "av-err");
    pane.appendChild(el("h3", "av-h", "Atlas's brain"));
    pane.appendChild(el("p", "av-sub", "Memories Atlas wrote itself, in its own words, and the connections it made between them. It grows after conversations and tasks, and what Atlas doesn't use slowly fades. Tap a memory to read it, delete it, or tell Atlas what's wrong."));
    pane.appendChild(err);
    var working = el("p", "av-sub av-brainwork"); working.hidden = true; pane.appendChild(working);
    var stage = el("div", "av-brain"), cv = el("canvas"), ctx = cv.getContext("2d");
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", "Atlas's brain: memories as dots, connections as lines");
    var hud = el("div", "av-bhud"), think = el("div", "av-bthink"), card = el("div", "av-bcard"), legend = el("div", "av-blegend"), empty = el("div", "av-bempty");
    [["fact", "Fact"], ["feeling", "Feeling"], ["lesson", "Lesson"], ["question", "Question"], ["self", "About itself"]].forEach(function (x) { var s = el("span"), i = el("i", "t-" + x[0]); s.appendChild(i); s.appendChild(document.createTextNode(x[1])); legend.appendChild(s); });
    stage.appendChild(cv); stage.appendChild(hud); stage.appendChild(think); stage.appendChild(empty); stage.appendChild(card); stage.appendChild(legend);
    pane.appendChild(stage);
    card.hidden = true; empty.hidden = true;

    function showErr(e) { err.textContent = e ? e.message : ""; }
    function load() { return A.api("/api/brain").then(render).catch(showErr); }
    var kind = function (n) { return n.type === "self" ? "self" : n.type; };

    /* ----- 3D layout: a force simulation; only Atlas's links pull memories together. Old positions are kept. ----- */
    var seed = 11; function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    function relax(iters, only) {
      var n = nodes.length; if (n < 2) return;
      for (var it = 0; it < iters; it++) {
        var cool = 1 - it / iters, i, j, a, b;
        for (i = 0; i < n; i++) { a = nodes[i]; a.fx = -a.x * 0.006; a.fy = -a.y * 0.006; a.fz = -a.z * 0.006; }
        for (i = 0; i < n; i++) for (j = i + 1; j < n; j++) { a = nodes[i]; b = nodes[j];
          var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz + 60, d = Math.sqrt(d2), f = 3600 / d2;
          a.fx += dx / d * f; a.fy += dy / d * f; a.fz += dz / d * f; b.fx -= dx / d * f; b.fy -= dy / d * f; b.fz -= dz / d * f; }
        edges.forEach(function (e) { var dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, dz = e.b.z - e.a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, f = (d - 70 * (1.3 - e.w * 0.5)) * 0.02 * (0.5 + e.w);
          e.a.fx += dx / d * f; e.a.fy += dy / d * f; e.a.fz += dz / d * f; e.b.fx -= dx / d * f; e.b.fy -= dy / d * f; e.b.fz -= dz / d * f; });
        for (i = 0; i < n; i++) { a = nodes[i]; if (only && !only[a.id]) continue; var c = function (v) { return Math.max(-8, Math.min(8, v)) * cool; }; a.x += c(a.fx); a.y += c(a.fy); a.z += c(a.fz); }
      }
    }
    function build(v) {
      var old = byId, regions = [], fresh = {};
      v.neurons.forEach(function (n) { if (regions.indexOf(n.region) < 0) regions.push(n.region); });
      byId = {}; seed = 11;
      nodes = v.neurons.map(function (n) {
        var o = old[n.id], x = { id: n.id, text: n.text, type: n.type, region: n.region, s: n.s, age: n.age, uses: n.uses, pending: n.pending, act: o ? o.act : 0, born: o ? 1 : (data ? 0 : 1) };
        if (o) { x.x = o.x; x.y = o.y; x.z = o.z; }
        else { var k = regions.indexOf(n.region), a = k / Math.max(1, regions.length) * Math.PI * 2, b = (k % 3 - 1) * 0.7; fresh[n.id] = 1;
          x.x = Math.cos(a) * Math.cos(b) * 170 + (rnd() - 0.5) * 90; x.y = Math.sin(b) * 170 + (rnd() - 0.5) * 90; x.z = Math.sin(a) * Math.cos(b) * 170 + (rnd() - 0.5) * 90; }
        byId[n.id] = x; return x;
      });
      var oldEdges = {}; edges.forEach(function (e) { oldEdges[e.a.id + "|" + e.b.id] = e; });
      edges = v.links.filter(function (l) { return byId[l.a] && byId[l.b]; }).map(function (l) { var o = oldEdges[l.a + "|" + l.b]; return { a: byId[l.a], b: byId[l.b], w: l.w, why: l.why, act: o ? o.act : 0, born: o ? 1 : (data ? 0 : 1) }; });
      // New memories settle among their neighbours; the first build lays out everything (fewer rounds for a big brain).
      var nf = Object.keys(fresh).length;
      if (nf === nodes.length) relax(Math.max(80, Math.min(420, Math.round(90000 / Math.max(1, nodes.length)))));
      else if (nf) { nodes.forEach(function (n) { if (!fresh[n.id]) return; var near = edges.filter(function (e) { return e.a === n || e.b === n; }).map(function (e) { return e.a === n ? e.b : e.a; }).filter(function (m) { return !fresh[m.id]; });
        if (near.length) { n.x = near.reduce(function (s, m) { return s + m.x; }, 0) / near.length + 25; n.y = near.reduce(function (s, m) { return s + m.y; }, 0) / near.length - 20; n.z = near.reduce(function (s, m) { return s + m.z; }, 0) / near.length + 15; } });
        relax(60, fresh); }
    }
    function render(v) {
      if (!v || !v.neurons) return;
      showErr(null);
      build(v); data = v; shownV = v.v;
      working.hidden = !v.working; working.textContent = v.working ? v.working + "…" : "";
      empty.hidden = !!nodes.length;
      empty.textContent = v.on === false ? "The brain is switched off in settings." : v.migrated ? "Atlas's brain is empty. It grows as you talk and Atlas works." : "Atlas will move its saved memories into its brain, in its own words, the next time it's idle.";
      paintHud();
      if (pinned) { pinned = byId[pinned.id] || null; showCard(pinned); }
      size(); start();
    }
    function paintHud() {
      hud.textContent = "";
      var oldest = nodes.reduce(function (m, n) { return Math.max(m, n.age || 0); }, 0);
      [["Memories", nodes.length], ["Connections", edges.length], ["Oldest", nodes.length ? (oldest ? oldest + (oldest === 1 ? " day" : " days") : "today") : "-"]].forEach(function (x) { var d = el("div"); d.appendChild(el("b", null, String(x[1]))); d.appendChild(el("span", null, x[0])); hud.appendChild(d); });
    }

    /* ----- camera ----- */
    function project(x, y, z) {
      var cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      var x1 = x * cy - z * sy, z1 = x * sy + z * cy, y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
      var s = 620 / (620 + z2) * cam.dist * Math.min(W, H) / 560;
      return { x: W / 2 + x1 * s, y: H / 2 + 20 + y1 * s, s: s, z: z2 };
    }
    function depthOf(z) { return Math.max(0, Math.min(1, 0.5 - z / 420)); }

    /* ----- recall: a signal runs from each lit memory along its links, weaker each hop ----- */
    function len3(e) { return Math.sqrt(Math.pow(e.b.x - e.a.x, 2) + Math.pow(e.b.y - e.a.y, 2) + Math.pow(e.b.z - e.a.z, 2)) || 1; }
    function fire(n, energy, wave) {
      if (n.act < energy) n.act = energy;
      if (wave.seen[n.id]) return; wave.seen[n.id] = 1;
      edges.forEach(function (e) { if (e.born < 1) return; var o = e.a === n ? e.b : e.b === n ? e.a : null; if (!o || wave.seen[o.id]) return;
        var pass = energy * (0.45 + 0.5 * e.w); if (pass < 0.2) return;
        pulses.push({ e: e, from: n, to: o, t: 0, speed: (200 + 240 * e.w) / len3(e), energy: pass, wave: wave }); });
    }
    function recallShow(ids) {
      var lit = ids.map(function (id) { return byId[id]; }).filter(Boolean); if (!lit.length) return;
      var wave = { seen: {} }; lit.forEach(function (n, i) { fire(n, 1 - i * 0.08, wave); });
      think.textContent = ""; think.appendChild(document.createTextNode("Recalling: ")); think.appendChild(el("b", null, lit[0].text)); think.classList.add("on"); lastThink = clock;
      start();
    }

    /* ----- drawing ----- */
    function draw() {
      var dpr = window.devicePixelRatio || 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      nodes.forEach(function (n) { var p = project(n.x, n.y, n.z); n.px = p.x; n.py = p.y; n.ps = p.s; n.pz = p.z; n.dep = depthOf(p.z); });
      var focus = hover || pinned, hl = null;
      if (focus) { hl = {}; hl[focus.id] = 1; edges.forEach(function (e) { if (e.a === focus || e.b === focus) { hl[e.a.id] = 1; hl[e.b.id] = 1; } }); }
      ctx.globalCompositeOperation = "lighter";
      edges.forEach(function (e) {
        var fog = 0.25 + 0.75 * (e.a.dep + e.b.dep) / 2, on = focus && (e.a === focus || e.b === focus), dim = focus && !on;
        var base = (0.07 + 0.28 * e.w) * e.born, a = (dim ? base * 0.25 : base + e.act * 0.6 + (on ? 0.25 : 0)) * fog;
        ctx.beginPath(); ctx.moveTo(e.a.px, e.a.py); ctx.lineTo(e.a.px + (e.b.px - e.a.px) * e.born, e.a.py + (e.b.py - e.a.py) * e.born);
        ctx.strokeStyle = rgba(e.act > 0.05 ? [255, 160, 90] : [120, 150, 170], a); ctx.lineWidth = (0.5 + e.w * 1.3 + e.act * 1.5) * (0.6 + 0.5 * fog); ctx.stroke();
      });
      pulses.forEach(function (p) { var a = p.from, b = p.to, q = project(a.x + (b.x - a.x) * p.t, a.y + (b.y - a.y) * p.t, a.z + (b.z - a.z) * p.t), r = (2 + p.energy * 2.5) * q.s;
        var g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * 4); g.addColorStop(0, "rgba(255,240,220,.95)"); g.addColorStop(0.3, rgba(BR_OR, 0.7 * p.energy + 0.2)); g.addColorStop(1, rgba(BR_OR, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, r * 4, 0, Math.PI * 2); ctx.fill(); });
      nodes.slice().sort(function (p, q) { return q.pz - p.pz; }).forEach(function (n) {
        var k = kind(n), col = BR_COL[k] || BR_COL.fact, dim = hl && !hl[n.id], tw = reduce ? 1 : 0.85 + 0.15 * Math.sin(clock * 1.3 + n.x * 0.05), act = n.act, fog = 0.2 + 0.8 * n.dep;
        var r = ((2.2 + n.s * 3.2) * (0.3 + 0.7 * n.born) + act * 2.5) * n.ps, glow = r * (3 + n.s * 2 + act * 4), alpha = (dim ? 0.25 : 1) * fog;
        var g = ctx.createRadialGradient(n.px, n.py, 0, n.px, n.py, glow); g.addColorStop(0, rgba(k === "fact" || k === "question" ? [255, 190, 140] : col, (0.22 + 0.3 * n.s + 0.5 * act) * alpha * tw)); g.addColorStop(1, rgba(BR_OR, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(n.px, n.py, glow, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(n.px, n.py, r, 0, Math.PI * 2);
        if (k === "question") { ctx.strokeStyle = rgba(col, (0.6 + 0.4 * act) * alpha); ctx.lineWidth = 1.4 * n.ps; ctx.stroke(); }
        else { ctx.fillStyle = rgba(col, (0.55 + 0.45 * n.s + act) * alpha * tw); ctx.fill(); }
        if (n === focus) { ctx.beginPath(); ctx.arc(n.px, n.py, r + 6, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = 1.2; ctx.stroke(); }
      });
      ctx.globalCompositeOperation = "source-over";
    }
    function step(dt) {
      clock += dt;
      if (!reduce && !drag && !hover && !pinned && clock > cam.held) cam.yaw += 0.07 * dt;
      pulses.forEach(function (p) { p.t += p.speed * dt; p.e.act = Math.max(p.e.act, p.energy * 0.8); });
      pulses.filter(function (p) { return p.t >= 1; }).forEach(function (p) { fire(p.to, p.energy, p.wave); });
      pulses = pulses.filter(function (p) { return p.t < 1; });
      nodes.forEach(function (n) { n.act *= Math.pow(0.25, dt); if (n.born < 1) n.born = Math.min(1, n.born + dt * 1.2); });
      edges.forEach(function (e) { e.act *= Math.pow(0.3, dt); if (e.born < 1) e.born = Math.min(1, e.born + dt * 0.9); });
      if (clock - lastThink > 4) think.classList.remove("on");
    }
    // The loop runs only while the tab shows. With reduced motion it draws once per change and doesn't spin.
    function frame(now) {
      raf = 0; if (pane.hidden) return;
      var dt = Math.min(0.05, (now - (last || now)) / 1000); last = now; step(dt); draw();
      var busy = pulses.length || nodes.some(function (n) { return n.act > 0.01 || n.born < 1; });
      if (!reduce || busy || drag) raf = requestAnimationFrame(frame); else last = 0;
    }
    function start() { if (!raf && !pane.hidden) { last = 0; raf = requestAnimationFrame(frame); } }
    function size() { var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; if (r.width < 10) return; W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); draw(); }
    if (window.ResizeObserver) new ResizeObserver(function () { size(); }).observe(stage);

    /* ----- the card: read, delete, or say what's wrong ----- */
    function showCard(n) {
      card.textContent = ""; card.hidden = !n; stage.classList.toggle("carded", !!n); if (!n) return;
      var links = edges.filter(function (e) { return e.a === n || e.b === n; }).sort(function (p, q) { return q.w - p.w; });
      card.appendChild(el("div", "ty", (BR_TYPE[n.type] || "Memory") + " · " + n.region));
      card.appendChild(el("div", "tx", n.text));
      card.appendChild(el("div", "meta", "Strength " + Math.round(n.s * 100) + "% · " + (n.age ? n.age + (n.age === 1 ? " day old" : " days old") : "new today") + " · " + links.length + " connection" + (links.length === 1 ? "" : "s") + (n.pending ? " · Atlas will reword this soon" : "")));
      if (links.length) { var ul = el("ul"); links.slice(0, 4).forEach(function (e) { var o = e.a === n ? e.b : e.a, li = el("li"); li.appendChild(el("b", null, o.text.length > 60 ? o.text.slice(0, 59) + "…" : o.text)); li.appendChild(document.createTextNode(" (" + e.why + ")")); ul.appendChild(li); }); card.appendChild(ul); }
      if (!pinned) return; // hover only reads; tapping pins the card and shows what the person can do
      var row = el("div", "av-row"), fix = btn("That's wrong", "plain"), del = btn("Delete", "danger"), close = btn("Close", "plain");
      var box = el("div", "av-bfix"), ta = el("textarea"), sendFix = btn("Ask Atlas to fix it"); box.hidden = true;
      ta.rows = 2; ta.maxLength = 400; ta.placeholder = "What's wrong with it? For example: she moved to Austin last year"; ta.setAttribute("aria-label", "What's wrong with this memory");
      box.appendChild(ta); box.appendChild(sendFix);
      fix.addEventListener("click", function () { box.hidden = !box.hidden; if (!box.hidden) ta.focus(); });
      sendFix.addEventListener("click", function () { if (ta.value.trim().length < 2) { ta.focus(); return; }
        act("/api/brain", { action: "correct", id: n.id, note: ta.value }, sendFix, "Atlas is rewriting…").then(function (v) { render(v); }).catch(showErr); });
      del.addEventListener("click", function () {
        if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "Sure?"; setTimeout(function () { delete del.dataset.sure; del.textContent = "Delete"; }, 3000); return; }
        act("/api/brain", { action: "delete", id: n.id }, del).then(function (v) { pinned = null; showCard(null); render(v); }).catch(showErr); });
      close.addEventListener("click", function () { pinned = null; showCard(null); start(); });
      row.appendChild(fix); row.appendChild(del); row.appendChild(close); card.appendChild(row); card.appendChild(box);
    }

    /* ----- input ----- */
    function pickAt(x, y) { var best = null, bd = 16; nodes.forEach(function (n) { var d = Math.hypot(n.px - x, n.py - y); if (d < bd && n.dep > 0.12) { bd = d; best = n; } }); return best; }
    function local(ev) { var r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    cv.addEventListener("pointerdown", function (ev) { pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY }; drag = { x: ev.clientX, y: ev.clientY, yaw: cam.yaw, pitch: cam.pitch, moved: false }; try { cv.setPointerCapture(ev.pointerId); } catch (x) {} start(); });
    cv.addEventListener("pointermove", function (ev) {
      var ids = Object.keys(pts);
      if (ids.length === 2 && pts[ev.pointerId]) { var a = pts[ids[0]], b = pts[ids[1]], d0 = Math.hypot(a.x - b.x, a.y - b.y); pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
        a = pts[ids[0]]; b = pts[ids[1]]; var d1 = Math.hypot(a.x - b.x, a.y - b.y); if (d0) cam.dist = Math.max(0.6, Math.min(2.6, cam.dist * d1 / d0)); drag = null; start(); return; }
      if (pts[ev.pointerId]) pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      if (drag) { var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y; if (Math.hypot(dx, dy) > 4) drag.moved = true;
        if (drag.moved) { cam.yaw = drag.yaw + dx * 0.008; cam.pitch = Math.max(-1.3, Math.min(1.3, drag.pitch + dy * 0.008)); hover = null; if (!pinned) showCard(null); start(); return; } }
      if (ev.pointerType === "mouse" && !pinned) { var p = local(ev), h = pickAt(p.x, p.y); if (h !== hover) { hover = h; showCard(h); start(); } }
    });
    function up(ev) {
      delete pts[ev.pointerId];
      if (drag && !drag.moved) { var p = local(ev), n = pickAt(p.x, p.y); hover = null;
        if (n) { pinned = n; showCard(n); recallShow([n.id]); } else if (pinned) { pinned = null; showCard(null); } }
      if (drag && drag.moved) cam.held = clock + 2;
      drag = null; start();
    }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", function (ev) { delete pts[ev.pointerId]; drag = null; });
    cv.addEventListener("pointerleave", function () { if (!drag && hover && !pinned) { hover = null; showCard(null); start(); } });
    cv.addEventListener("wheel", function (ev) { ev.preventDefault(); cam.dist = Math.max(0.6, Math.min(2.6, cam.dist * (ev.deltaY < 0 ? 1.1 : 0.91))); start(); }, { passive: false });

    // Live: a recall in a conversation lights the memories it used; growth or a change reloads; upkeep says what it's doing.
    A.on("brain", function (d) {
      d = d || {};
      if (d.note !== undefined) { working.hidden = !d.note; working.textContent = d.note ? d.note + "…" : ""; }
      if (pane.hidden) { if (d.v) data = null; return; }
      if (d.recall && d.recall.length) recallShow(d.recall);
      if (d.v && d.v !== shownV) load();
    });
    return { show: function () { if (!data) load(); else { size(); start(); } }, hide: function () { if (raf) cancelAnimationFrame(raf); raf = 0; } };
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
  var TABS = [["core", "Core"], ["mission", "Mission"], ["memory", "Memory"], ["board", "Board"], ["sandbox", "Sandbox"], ["copilot", "Copilot"], ["stack", "Stack"]];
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
    // The Sandbox tab (public/shared/sandbox.js): when you ask Atlas to pull something up, the server tells only your
    // device to open it (a "sandbox" {open} event), and this switches to the tab.
    if (window.AtlasSandbox) ctl.sandbox = window.AtlasSandbox(panes.sandbox, { onOpen: function () { go("sandbox"); } });
    else { btns.sandbox.hidden = true; }
    if (window.AtlasDesk) ctl.copilot = window.AtlasDesk(panes.copilot); else btns.copilot.hidden = true; // README 103
    if (window.AtlasStack) ctl.stack = window.AtlasStack(panes.stack); else btns.stack.hidden = true; // README 114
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
