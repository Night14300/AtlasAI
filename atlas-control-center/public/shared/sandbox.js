/* The Sandbox tab (README 98): a wall of thin-outlined boxes Atlas fills when you ask it to pull something up.
   AtlasSandbox(pane) builds the tab inside pane and returns { show, hide, open(id) }. Everything comes from /api/sandbox and
   the "sandbox" live event. Every bit of text from a box is put on the page with textContent, never as HTML. Pages built by
   Atlas run in the same locked frame as in chat (sandbox="allow-scripts", no network, served with the pages CSP). */
(function () {
  "use strict";
  var A = window.AtlasClient;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn, label) { var b = el("button", "sbx-btn" + (cls ? " " + cls : ""), text); b.type = "button"; if (label) b.setAttribute("aria-label", label); if (fn) b.addEventListener("click", fn); return b; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ago(ts) {
    if (!ts) return "";
    var s = Math.round((Date.now() - ts) / 1000);
    if (s < 60) return "now"; if (s < 3600) return Math.round(s / 60) + "m"; if (s < 86400) return Math.round(s / 3600) + "h";
    return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" }).toUpperCase();
  }
  function when(v) { // a calendar or due value, short
    if (!v) return ""; var d = new Date(String(v).length <= 10 ? v + "T00:00:00" : v); if (isNaN(d)) return String(v);
    var day = d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
    return String(v).length <= 10 ? day : day + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function kb(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
  var LABEL = { summary: "Summary", stat: "Stat", email: "Email", todo: "To-dos", event: "Calendar", memory: "Memory", chat: "Past chat", note: "Note", page: "Page", code: "Code" };
  var SRC = { mail: "MAIL", todos: "TODO", events: "CAL", memories: "BRAIN", chats: "CHATS", notes: "NOTES", pages: "PAGES" };

  /* one box: header (index, kind, source, age, remove) + a body made for its kind */
  function boxBody(x, ctx) {
    var d = x.data || {}, b = el("div", "sbx-body");
    if (x.kind === "summary") {
      b.appendChild(el("p", "sbx-about", d.about || ""));
      [["Next", d.next], ["Missing", d.missing]].forEach(function (g) {
        if (!g[1] || !g[1].length) return;
        var s = el("div", "sbx-sec"); s.appendChild(el("h5", null, g[0]));
        var ul = el("ul"); g[1].forEach(function (t) { ul.appendChild(el("li", null, t)); }); s.appendChild(ul); b.appendChild(s);
      });
      var src = d.sources || {}, row = el("div", "sbx-srcs");
      Object.keys(src).forEach(function (k) { var c = src[k] || {}; row.appendChild(el("span", "sbx-src" + (c.error ? " bad" : ""), (SRC[k] || k.toUpperCase()) + " " + (c.error ? "ERR" : c.found != null ? c.found : "-"))); });
      if (row.firstChild) b.appendChild(row);
    } else if (x.kind === "stat") {
      b.appendChild(el("div", "sbx-big", d.value)); b.appendChild(el("div", "sbx-lbl", d.label));
    } else if (x.kind === "email") {
      var f = el("div", "sbx-from"); f.appendChild(el("b", null, d.from || d.fromEmail || "Unknown")); if (d.date) f.appendChild(el("span", null, when(new Date(d.date).toISOString()))); b.appendChild(f);
      b.appendChild(el("div", "sbx-subj", d.subject));
      var t = el("p", "sbx-text", d.text); t.addEventListener("click", function () { t.classList.toggle("open"); }); b.appendChild(t);
    } else if (x.kind === "todo") {
      var ul2 = el("ul", "sbx-list");
      (d.items || []).forEach(function (it) { var li = el("li", it.overdue ? "late" : ""); li.appendChild(el("i", "sbx-chk")); li.appendChild(el("span", null, it.content)); if (it.due) li.appendChild(el("em", null, it.overdue ? "LATE · " + it.due : it.due)); ul2.appendChild(li); });
      b.appendChild(ul2);
    } else if (x.kind === "event") {
      var ul3 = el("ul", "sbx-list ev");
      (d.items || []).forEach(function (e) { var li = el("li"); li.appendChild(el("em", null, when(e.start))); li.appendChild(el("span", null, e.summary)); if (e.location) li.appendChild(el("small", null, e.location)); ul3.appendChild(li); });
      b.appendChild(ul3);
    } else if (x.kind === "memory") {
      var ul4 = el("ul", "sbx-list mem");
      (d.items || []).forEach(function (m) { var li = el("li"); var bar = el("i", "sbx-bar"); bar.style.setProperty("--s", String(Math.round((m.s || 0) * 100)) + "%"); bar.title = "Strength " + Math.round((m.s || 0) * 100) + "%"; li.appendChild(bar); li.appendChild(el("span", null, m.text)); ul4.appendChild(li); });
      b.appendChild(ul4);
    } else if (x.kind === "chat") {
      var log = el("div", "sbx-chat");
      (d.lines || []).forEach(function (l) { var p = el("p", l.role); p.appendChild(el("b", null, l.role === "user" ? "YOU" : l.role === "assistant" ? "ATLAS" : "NOTE")); p.appendChild(document.createTextNode(" " + l.text)); log.appendChild(p); });
      b.appendChild(log);
    } else if (x.kind === "note") {
      b.appendChild(el("p", "sbx-text open", d.text));
    } else if (x.kind === "page") {
      if (d.status === "building") { var w = el("div", "sbx-wait"); w.appendChild(el("i", "sbx-dot")); w.appendChild(el("span", null, "Atlas is building this page...")); b.appendChild(w); }
      else if (d.status === "failed" || !d.id) b.appendChild(el("p", "sbx-err", "The page couldn't be built" + (d.error ? ": " + d.error : ".")));
      else {
        var url = (ctx.pageBase || "/api/page/") + encodeURIComponent(d.id);
        var fr = el("iframe", "sbx-frame"); fr.setAttribute("sandbox", "allow-scripts"); fr.setAttribute("referrerpolicy", "no-referrer"); fr.setAttribute("title", x.title || "Page"); fr.loading = "lazy"; fr.src = url;
        b.appendChild(fr);
        var bar2 = el("div", "sbx-bar2"); var op = el("a", "sbx-btn", "Open"); op.href = url; op.target = "_blank"; op.rel = "noopener"; bar2.appendChild(op);
        var big = btn("Enlarge", "plain", function () { ctx.enlarge(x, url); }); bar2.appendChild(big);
        bar2.appendChild(el("span", "sbx-meta", kb(d.size || 0) + (d.built ? " · made for this board" : "")));
        b.appendChild(bar2);
      }
    } else if (x.kind === "code") {
      if (d.goal) b.appendChild(el("p", "sbx-goal", d.goal));
      if (d.command) b.appendChild(el("pre", "sbx-cmd", "$ " + d.command));
      if (d.steps && d.steps.length) { var sl = el("ol", "sbx-steps"); d.steps.forEach(function (s) { var li = el("li", s.ok === false ? "bad" : s.ok ? "ok" : ""); li.appendChild(el("b", null, s.action)); li.appendChild(document.createTextNode(" " + (s.detail || ""))); sl.appendChild(li); }); b.appendChild(sl); }
      var out = (d.stdout || "") + (d.stderr ? (d.stdout ? "\n" : "") + d.stderr : "");
      if (out) { var pre = el("pre", "sbx-out" + (d.stderr && d.status === "fail" ? " bad" : ""), out); b.appendChild(pre); }
      if (d.summary) b.appendChild(el("p", "sbx-text open", d.summary));
    }
    return b;
  }
  function statusPill(x) {
    var d = x.data || {};
    if (x.kind === "code") return el("span", "sbx-pill " + (d.status === "pass" ? "ok" : d.status === "fail" ? "bad" : d.status === "running" ? "live" : ""), d.status === "pass" ? "PASS" + (d.exitCode != null ? " · 0" : "") : d.status === "fail" ? "FAIL" + (d.exitCode != null ? " · " + d.exitCode : "") : d.status === "running" ? "RUNNING" : "STOPPED");
    if (x.kind === "todo") { var late = (d.items || []).filter(function (t) { return t.overdue; }).length; return el("span", "sbx-pill" + (late ? " bad" : ""), (d.items || []).length + (late ? " · " + late + " LATE" : "")); }
    if (x.kind === "event" || x.kind === "memory") return el("span", "sbx-pill", String((d.items || []).length));
    if (x.kind === "page" && d.status === "building") return el("span", "sbx-pill live", "BUILDING");
    return null;
  }
  function boxEl(x, i, ctx) {
    var a = el("article", "sbx-box k-" + x.kind + (x.kind === "code" && x.data && x.data.status === "running" ? " live" : "")); a.dataset.id = x.id;
    var h = el("header", "sbx-head");
    h.appendChild(el("span", "sbx-n", pad(i + 1)));
    h.appendChild(el("span", "sbx-kind", LABEL[x.kind] || x.kind));
    var tt = x.kind === "chat" ? (x.data && x.data.day) || "" : x.title || "", same = { todo: "to-dos", event: "calendar", memory: "memories", code: "run" };
    if (x.kind !== "summary" && x.kind !== "stat" && x.kind !== "email" && tt && tt.toLowerCase() !== same[x.kind]) h.appendChild(el("span", "sbx-title", tt));
    var right = el("span", "sbx-right");
    var p = statusPill(x); if (p) right.appendChild(p);
    right.appendChild(el("span", "sbx-age", ago(x.at)));
    if (x.source) a.title = "From " + x.source;
    if (ctx.remove) right.appendChild(btn("×", "x", function () { ctx.remove(x); }, "Remove this box"));
    h.appendChild(right); a.appendChild(h);
    a.appendChild(boxBody(x, ctx));
    return a;
  }

  /* the wall: only boxes that changed are rebuilt, so a page frame doesn't reload while others arrive */
  function Wall(host, ctx) {
    var known = {};
    return function (boxes) {
      var seen = {};
      boxes.forEach(function (x, i) {
        seen[x.id] = 1;
        var k = known[x.id], sig = x.v + ":" + i;
        if (!k || k.sig !== sig) { var e = boxEl(x, i, ctx); if (k && k.el.parentNode === host) host.replaceChild(e, k.el); known[x.id] = k = { el: e, sig: sig }; if (!k.el.parentNode) e.classList.add("new"); }
        if (host.children[i] !== k.el) host.insertBefore(k.el, host.children[i] || null);
      });
      Object.keys(known).forEach(function (id) { if (!seen[id]) { if (known[id].el.parentNode) known[id].el.parentNode.removeChild(known[id].el); delete known[id]; } });
    };
  }

  function Sandbox(pane, opts) {
    opts = opts || {};
    var api = opts.api || function (p, o) { return A.api(p, o); };
    var cur = "", list = [], board = null, timer = 0;
    pane.classList.add("sbx");
    var top = el("div", "sbx-top"), pick = el("select", "sbx-pick"), name = el("h2", "sbx-name", "Sandbox"), meta = el("div", "sbx-metaline");
    pick.setAttribute("aria-label", "Boards");
    var form = el("form", "sbx-ask"), q = el("input"); q.type = "text"; q.placeholder = "Pull up... (like: my college applications)"; q.maxLength = 300; q.setAttribute("aria-label", "Pull up a topic");
    var go = btn("Pull up"); go.type = "submit"; form.appendChild(q); form.appendChild(go);
    var tools = el("div", "sbx-tools");
    var refresh = btn("Refresh", "plain", function () { if (cur) send({ action: "refresh", id: cur }, refresh); });
    var ren = btn("Rename", "plain", function () { if (!board) return; var t = window.prompt("Name this board", board.title); if (t && t.trim()) send({ action: "rename", id: cur, title: t }); });
    var del = btn("Delete", "plain danger", function () { if (!board) return; if (del.dataset.sure) { delete del.dataset.sure; del.textContent = "Delete"; send({ action: "delete", id: cur }).then(function () { cur = ""; board = null; load(); }); } else { del.dataset.sure = "1"; del.textContent = "Sure?"; setTimeout(function () { delete del.dataset.sure; del.textContent = "Delete"; }, 3000); } });
    tools.appendChild(refresh); tools.appendChild(ren); tools.appendChild(del);
    var titleRow = el("div", "sbx-titlerow"); titleRow.appendChild(name); titleRow.appendChild(meta);
    top.appendChild(titleRow); top.appendChild(pick); top.appendChild(tools); top.appendChild(form);
    var status = el("div", "sbx-status"), err = el("p", "sbx-err"), empty = el("div", "sbx-empty"), wallEl = el("div", "sbx-wall");
    pane.appendChild(top); pane.appendChild(status); pane.appendChild(err); pane.appendChild(empty); pane.appendChild(wallEl);
    var big = el("div", "sbx-enlarged"); big.hidden = true; pane.appendChild(big);
    var ctx = {
      pageBase: opts.pageBase,
      remove: function (x) { send({ action: "removeBox", id: cur, box: x.id }); },
      enlarge: function (x, url) {
        big.textContent = ""; var h = el("div", "sbx-head"); h.appendChild(el("span", "sbx-kind", "Page")); h.appendChild(el("span", "sbx-title", x.title));
        var r = el("span", "sbx-right"); r.appendChild(btn("Close", "plain", function () { big.hidden = true; big.textContent = ""; })); h.appendChild(r); big.appendChild(h);
        var fr = el("iframe", "sbx-frame"); fr.setAttribute("sandbox", "allow-scripts"); fr.setAttribute("referrerpolicy", "no-referrer"); fr.setAttribute("title", x.title || "Page"); fr.src = url; big.appendChild(fr); big.hidden = false;
      }
    };
    var wall = Wall(wallEl, ctx);
    function showErr(e) { err.textContent = e ? e.message : ""; if (e) setTimeout(function () { if (err.textContent === e.message) err.textContent = ""; }, 8000); }
    function send(body, b) { if (b) b.disabled = true; showErr(null); return api("/api/sandbox", { body: body }).then(function (v) { if (b) b.disabled = false; if (v && v.board && (body.action === "pull" || body.action === "open")) cur = v.board.id; render(v); return v; }, function (e) { if (b) b.disabled = false; showErr(e); throw e; }).catch(function () {}); }
    form.addEventListener("submit", function (e) { e.preventDefault(); var t = q.value.trim(); if (t.length < 2) { q.focus(); return; } go.disabled = true; send({ action: "pull", topic: t }).then(function () { go.disabled = false; q.value = ""; }); });
    pick.addEventListener("change", function () { if (pick.value) { cur = pick.value; send({ action: "open", id: cur }); } });
    function load() { return api("/api/sandbox" + (cur ? "?id=" + encodeURIComponent(cur) : "")).then(render).catch(showErr); }
    function render(v) {
      if (!v) return;
      list = v.boards || []; if (!cur) cur = v.current || (list[0] && list[0].id) || "";
      if (v.board && v.board.id === cur) board = v.board; else if (cur && !list.some(function (b) { return b.id === cur; })) { cur = list[0] ? list[0].id : ""; board = null; }
      if (cur && (!board || board.id !== cur)) { load(); }
      pick.textContent = "";
      if (!list.length) { var o0 = el("option", null, "No boards yet"); o0.value = ""; pick.appendChild(o0); }
      list.forEach(function (b) { var op = el("option", null, b.title + "  ·  " + b.count); op.value = b.id; if (b.id === cur) op.selected = true; pick.appendChild(op); });
      pick.disabled = !list.length; refresh.disabled = ren.disabled = del.disabled = !board;
      if (!v.on) { empty.textContent = "The Sandbox is switched off in settings (sandbox.on)."; }
      if (!board) {
        name.textContent = "Sandbox"; meta.textContent = ""; status.textContent = ""; wall([]);
        empty.textContent = v.on === false ? empty.textContent : "Ask Atlas to pull something up, like \"pull up everything on my college applications\", or type a topic above. Atlas gathers email, to-dos, calendar, memories, past chats, notes and pages about it into boxes here. Code runs show up here too.";
        empty.hidden = false; return;
      }
      empty.hidden = !!board.boxes.length; empty.textContent = board.boxes.length ? "" : "This board is empty.";
      name.textContent = board.title;
      meta.textContent = board.boxes.length + " BOX" + (board.boxes.length === 1 ? "" : "ES") + " · UPDATED " + (ago(board.updated) === "now" ? "JUST NOW" : ago(board.updated).toUpperCase() + (ago(board.updated).length < 4 ? " AGO" : ""));
      var p = board.pulling;
      status.textContent = ""; status.hidden = !p;
      if (p) {
        status.appendChild(el("i", "sbx-dot"));
        status.appendChild(el("span", "sbx-step", p.step === "thinking" ? "ATLAS IS READING WHAT IT FOUND" : "GATHERING"));
        Object.keys(p.sources || {}).forEach(function (k) { var s = p.sources[k]; status.appendChild(el("span", "sbx-src " + s, (SRC[k] || k.toUpperCase()) + (s === "done" ? " ✓" : s === "failed" ? " ×" : s === "none" ? " -" : " …"))); });
      }
      refresh.disabled = !!p;
      wall(board.boxes);
    }
    // live: a "sandbox" event says which board changed; the open one is fetched again (a few times a second at most)
    A.on("sandbox", function (e) {
      if (!e) return;
      if (e.error && e.board === cur && !pane.hidden) showErr(new Error(e.error));
      if (e.open) { cur = e.open; board = null; if (opts.onOpen) opts.onOpen(e.open); if (!pane.hidden) load(); return; }
      if (pane.hidden) return;
      if (e.list || (e.board && e.board === cur)) { clearTimeout(timer); timer = setTimeout(load, 150); }
    });
    return {
      show: function () { load(); },
      hide: function () { big.hidden = true; big.textContent = ""; },
      open: function (id) { cur = id; board = null; load(); },
      render: render
    };
  }
  window.AtlasSandbox = Sandbox;
})();
