/* The Sandbox tab (README 98, 121): a wall of thin-outlined boxes Atlas fills when you ask it to pull something up.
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
  var LABEL = { summary: "Summary", stat: "Stat", email: "Email", todo: "To-dos", event: "Calendar", memory: "Memory", chat: "Past chat", note: "Note", page: "Page", code: "Code", memo: "Note", list: "Checklist", table: "Table", link: "Link", image: "Picture" };
  var SRC = { mail: "MAIL", todos: "TODO", events: "CAL", memories: "BRAIN", chats: "CHATS", notes: "NOTES", pages: "PAGES", pictures: "PICTURES" };
  var OWN = { memo: 1, list: 1, table: 1, link: 1, image: 1 };
  function field(tag, label, ph, max) { var i = el(tag, "sbx-in"); i.setAttribute("aria-label", label); i.placeholder = ph || label; if (max) i.maxLength = max; if (tag === "input") i.type = "text"; return i; }
  function num(t) { var m = /^\s*[-+]?[$€£]?\s*-?[\d.,]+\s*[%€£]?\s*$/.test(String(t)) ? Number(String(t).replace(/[^\d.\-]/g, "")) : NaN; return String(t).trim() === "" ? null : m; }
  function totals(d) { // a column counts when every filled cell is a number; the sign in front is kept
    return d.columns.map(function (c, i) { var s = 0, n = 0, mark = ""; for (var k = 0; k < d.rows.length; k++) { var v = num(d.rows[k][i]); if (v === null) continue; if (isNaN(v)) return ""; s += v; n++; mark = mark || (/[$€£]/.exec(d.rows[k][i]) || [""])[0]; } return n ? (s < 0 ? "-" : "") + mark + Math.abs(s).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: Math.round(s * 100) % 100 ? 2 : 0 }) : ""; });
  }
  /* the form for a box of your own: used for a new one and to change one. done(title, data) */
  function ownForm(kind, x, done, cancel) {
    var d = (x && x.data) || {}, f = el("form", "sbx-form sbx-edit"), title = field("input", kind === "link" ? "Name (optional)" : "Title", "", 120), main, total; title.value = x ? x.title : "";
    if (kind === "link") { main = field("input", "Web address", "https://...", 1000); main.value = d.url || ""; main.inputMode = "url"; f.appendChild(main); f.appendChild(title); }
    else {
      f.appendChild(title);
      if (kind !== "image") { main = field("textarea", kind === "list" ? "One thing per line" : kind === "table" ? "One row per line, cells split by |" : "Write your note", kind === "table" ? "Item | Cost\nDesk | $120" : "", 8000); main.rows = 6; main.value = kind === "list" ? (d.items || []).map(function (t) { return t.text; }).join("\n") : kind === "table" ? (d.columns ? [d.columns.join(" | ")].concat(d.rows.map(function (r) { return r.join(" | "); })).join("\n") : "") : d.text || ""; f.appendChild(main); }
      else { main = field("input", "What it shows (optional)", "", 200); main.value = d.caption || ""; f.appendChild(main); }
      if (kind === "table") { var lb = el("label", "sbx-check"); total = el("input"); total.type = "checkbox"; total.checked = !!d.total; lb.appendChild(total); lb.appendChild(document.createTextNode("Add up the numbers")); f.appendChild(lb); }
    }
    var row = el("div", "sbx-bar2"), ok = btn(x ? "Save" : "Add"); ok.type = "submit"; row.appendChild(ok); row.appendChild(btn("Cancel", "plain", cancel)); f.appendChild(row);
    f.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); cancel(); } if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); f.requestSubmit(); } });
    f.addEventListener("submit", function (e) {
      e.preventDefault(); var v = main.value, data, lines = v.split("\n").map(function (t) { return t.trim(); }).filter(Boolean); if (kind !== "image" && !v.trim()) { main.focus(); return; }
      if (kind === "memo") data = { text: v }; else if (kind === "link") data = { url: v.trim() }; else if (kind === "image") data = { caption: v };
      else if (kind === "list") { var left = (d.items || []).slice(); data = { items: lines.map(function (t) { var i = left.findIndex(function (y) { return y.text === t; }); return i < 0 ? { text: t } : left.splice(i, 1)[0]; }) }; }
      else { var rows = lines.map(function (l) { return l.split(/\t|\|/).map(function (c) { return c.trim(); }); }); data = { columns: rows[0], rows: rows.slice(1), total: total.checked }; if (rows.length < 2) { main.focus(); return; } }
      ok.disabled = true; Promise.resolve(done(title.value, data)).then(function (r) { if (!r) ok.disabled = false; });
    });
    f.first = kind === "link" || x ? main : title; return f;
  }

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
      if (ctx.act) { var eb = el("div", "sbx-bar2"); if (d.sent) eb.appendChild(el("span", "sbx-meta", "You replied")); else eb.appendChild(btn("Reply", "plain", function () { ctx.reply(x, b, eb); })); eb.appendChild(btn("Add to calendar", "plain", function () { ctx.event(b, eb, x); })); b.appendChild(eb); }
    } else if (x.kind === "todo") {
      var ul2 = el("ul", "sbx-list");
      (d.items || []).forEach(function (it) { var li = el("li", it.done ? "done" : it.overdue ? "late" : ""); if (ctx.act && it.id) { var ck = el("button", "sbx-chk"); ck.type = "button"; ck.setAttribute("role", "checkbox"); ck.setAttribute("aria-checked", it.done ? "true" : "false"); ck.setAttribute("aria-label", (it.done ? "Done: " : "Mark done in Todoist: ") + it.content); ck.disabled = !!it.done; ck.addEventListener("click", function () { ck.disabled = true; li.classList.add("wait"); ctx.act({ action: "todoDone", box: x.id, item: it.id }).then(function (v) { if (!v) { ck.disabled = false; li.classList.remove("wait"); } }); }); li.appendChild(ck); } else li.appendChild(el("i", "sbx-chk")); li.appendChild(el("span", null, it.content)); if (it.due) li.appendChild(el("em", null, it.overdue ? "LATE · " + it.due : it.due)); ul2.appendChild(li); });
      b.appendChild(ul2);
      if (ctx.act) { var af = el("form", "sbx-line"), ai = field("input", "Add a to-do to Todoist", "Add a to-do", 300), ab = btn("Add", "plain"); ab.type = "submit"; af.appendChild(ai); af.appendChild(ab); af.addEventListener("submit", function (e) { e.preventDefault(); if (ai.value.trim().length < 2) { ai.focus(); return; } ab.disabled = true; ctx.act({ action: "todoAdd", text: ai.value }).then(function (v) { ab.disabled = false; if (v) { ai.value = ""; ctx.say("Added to Todoist. Refresh the board to see it here."); } }); }); b.appendChild(af); }
    } else if (x.kind === "event") {
      var ul3 = el("ul", "sbx-list ev");
      (d.items || []).forEach(function (e) { var li = el("li"); li.appendChild(el("em", null, when(e.start))); li.appendChild(el("span", null, e.summary)); if (e.location) li.appendChild(el("small", null, e.location)); ul3.appendChild(li); });
      b.appendChild(ul3);
      if (ctx.act) { var vb = el("div", "sbx-bar2"); vb.appendChild(btn("New event", "plain", function () { ctx.event(b, vb); })); b.appendChild(vb); }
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
    } else if (x.kind === "memo") {
      b.appendChild(el("p", "sbx-text open", d.text));
    } else if (x.kind === "list") {
      var ul5 = el("ul", "sbx-list");
      (d.items || []).forEach(function (it) { var li = el("li", it.done ? "done" : ""), ck = el("button", "sbx-chk"); ck.type = "button"; ck.setAttribute("role", "checkbox"); ck.setAttribute("aria-checked", it.done ? "true" : "false"); ck.setAttribute("aria-label", it.text); ck.addEventListener("click", function () { if (ctx.act) ctx.act({ action: "tick", box: x.id, item: it.id, done: !it.done }); }); li.appendChild(ck); li.appendChild(el("span", null, it.text)); ul5.appendChild(li); });
      b.appendChild(ul5);
    } else if (x.kind === "table") {
      var tw = el("div", "sbx-tablewrap"), tb = el("table", "sbx-table"), hd = el("tr"), bd = el("tbody"); (d.columns || []).forEach(function (c) { var th = el("th", null, c); th.scope = "col"; hd.appendChild(th); }); var th0 = el("thead"); th0.appendChild(hd); tb.appendChild(th0);
      (d.rows || []).forEach(function (r) { var tr = el("tr"); r.forEach(function (c) { var n = num(c); tr.appendChild(el("td", n !== null && !isNaN(n) ? "n" : "", c)); }); bd.appendChild(tr); }); tb.appendChild(bd);
      if (d.total) { var tf = el("tfoot"), tr2 = el("tr"), any = false; totals(d).forEach(function (t, i) { any = any || !!t; tr2.appendChild(el("td", t ? "n" : "", t || (i === 0 ? "Total" : ""))); }); if (any) { tf.appendChild(tr2); tb.appendChild(tf); } }
      tw.appendChild(tb); b.appendChild(tw);
    } else if (x.kind === "link") {
      if (/^https?:\/\//i.test(d.url || "")) { var la = el("a", "sbx-link", d.url); la.href = d.url; la.target = "_blank"; la.rel = "noopener noreferrer"; b.appendChild(la); }
      if (d.text) b.appendChild(el("p", "sbx-text open", d.text));
    } else if (x.kind === "image") {
      var purl = (ctx.picBase || "/api/sandbox/picture/") + encodeURIComponent(d.pic), pb = el("button", "sbx-pic"), im = el("img"); pb.type = "button"; im.alt = d.caption || x.title; im.loading = "lazy"; im.src = purl; im.addEventListener("error", function () { pb.textContent = "This picture can't be shown."; pb.disabled = true; }); pb.setAttribute("aria-label", "Enlarge: " + (d.caption || x.title)); pb.appendChild(im); pb.addEventListener("click", function () { ctx.picture(x, purl); }); b.appendChild(pb);
      if (d.caption) b.appendChild(el("p", "sbx-cap", d.caption));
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
    if (x.kind === "list") { var dn = (d.items || []).filter(function (t) { return t.done; }).length; return el("span", "sbx-pill" + (dn && dn === d.items.length ? " ok" : ""), dn + "/" + (d.items || []).length); }
    if (x.kind === "todo") { var open = (d.items || []).filter(function (t) { return !t.done; }), late = open.filter(function (t) { return t.overdue; }).length; return el("span", "sbx-pill" + (late ? " bad" : ""), open.length + (late ? " · " + late + " LATE" : "")); }
    if (x.kind === "event" || x.kind === "memory") return el("span", "sbx-pill", String((d.items || []).length));
    if (x.kind === "page" && d.status === "building") return el("span", "sbx-pill live", "BUILDING");
    return null;
  }
  function boxEl(x, i, ctx) {
    var a = el("article", "sbx-box k-" + x.kind + (x.kind === "code" && x.data && x.data.status === "running" ? " live" : "") + (x.pin ? " pinned" : "") + (x.fold ? " folded" : "") + (x.h && !x.fold ? " sized" : "")); a.dataset.id = x.id; if (x.w) a.dataset.w = x.w; if (x.h && !x.fold) a.style.height = x.h + "px";
    var h = el("header", "sbx-head");
    if (ctx.arrange) { var g = el("button", "sbx-grip"); g.type = "button"; g.setAttribute("aria-label", "Move this box: drag, or use the arrow keys"); g.title = "Drag to move"; ctx.arrange.grip(g, a, x); h.appendChild(g); }
    h.appendChild(el("span", "sbx-n", pad(i + 1)));
    var named = OWN[x.kind] && x.kind !== "image" && x.title && x.title.toLowerCase() !== LABEL[x.kind].toLowerCase(); // your own title says more than "Note"
    var kd = el("span", "sbx-kind" + (named ? " own" : ""), named ? x.title : LABEL[x.kind] || x.kind); if (named) kd.title = x.title; h.appendChild(kd);
    var tt = x.kind === "chat" ? (x.data && x.data.day) || "" : x.title || "", same = { todo: "to-dos", event: "calendar", memory: "memories", code: "run", memo: "note", list: "checklist", table: "table", image: "picture", link: "link" };
    if (x.kind !== "summary" && x.kind !== "stat" && x.kind !== "email" && !named && tt && tt.toLowerCase() !== same[x.kind]) h.appendChild(el("span", "sbx-title", tt));
    var right = el("span", "sbx-right");
    var p = statusPill(x); if (p) right.appendChild(p);
    right.appendChild(el("span", "sbx-age", ago(x.at)));
    if (ctx.menu) { if (x.pin) right.appendChild(btn("", "x pin", function () { ctx.act({ action: "layout", box: x.id, pin: false }); }, "Unpin this box")); var mb = btn("⋯", "x", function () { ctx.menu(x, a, mb); }, "More for this box"); mb.setAttribute("aria-haspopup", "true"); right.appendChild(mb); }
    if (x.source) a.title = "From " + x.source;
    if (ctx.remove) right.appendChild(btn("×", "x", function () { ctx.remove(x); }, "Remove this box"));
    h.appendChild(right); a.appendChild(h);
    if (!x.fold) a.appendChild(boxBody(x, ctx));
    if (ctx.arrange && !x.fold) { var z = el("button", "sbx-size"); z.type = "button"; z.setAttribute("aria-label", "Resize this box: drag, or use the arrow keys"); z.title = "Drag to resize"; ctx.arrange.size(z, a, x); a.appendChild(z); }
    return a;
  }

  /* the wall: only boxes that changed are rebuilt, so a page frame doesn't reload while others arrive */
  function Wall(host, ctx) {
    var known = {};
    return function (boxes) {
      var seen = {};
      boxes.forEach(function (x, i) {
        seen[x.id] = 1;
        var k = known[x.id], sig = String(x.v), busy = k && k.el.querySelector(".sbx-edit[data-edit]"); // never while you are writing in it
        if (k && k.sig === sig) { var nn = k.el.querySelector(".sbx-n"); if (nn) nn.textContent = pad(i + 1); }
        else if (!busy) { var e = boxEl(x, i, ctx); if (k && k.el.parentNode === host) host.replaceChild(e, k.el); known[x.id] = k = { el: e, sig: sig }; if (!k.el.parentNode) e.classList.add("new"); }
        if (host.children[i] !== k.el) host.insertBefore(k.el, host.children[i] || null);
      });
      if (ctx.fit) ctx.fit();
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
    var fresh = btn("New", "plain", function () { var t = window.prompt("Name the new board", ""); if (t && t.trim()) send({ action: "create", title: t }); }, "New board");
    tools.appendChild(fresh); tools.appendChild(refresh); tools.appendChild(ren); tools.appendChild(del);
    // your own boxes: a form opens under the bar; a picture also by dropping or pasting it
    var bar = el("div", "sbx-add"), slot = el("div", "sbx-slot"), fileIn = el("input"), undoB = btn("Undo", "plain", function () { send({ action: "undo", id: cur }, undoB); }); fileIn.type = "file"; fileIn.accept = "image/*"; fileIn.multiple = true; fileIn.hidden = true;
    bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Add your own"); bar.appendChild(el("span", "sbx-metaline", "ADD"));
    [["memo", "Note"], ["list", "Checklist"], ["table", "Table"], ["link", "Link"]].forEach(function (k) { bar.appendChild(btn(k[1], "plain", function () { compose(k[0]); }, "Add a " + k[1].toLowerCase())); });
    bar.appendChild(btn("Picture", "plain", function () { fileIn.click(); }, "Add a picture")); undoB.classList.add("sbx-undo"); bar.appendChild(undoB); bar.appendChild(fileIn);
    fileIn.addEventListener("change", function () { addPics(fileIn.files); fileIn.value = ""; });
    function compose(kind) {
      if (slot.dataset.kind === kind) { closeSlot(); return; } slot.textContent = ""; slot.dataset.kind = kind;
      var f = ownForm(kind, null, function (t, data) { return withBoard(t).then(function () { return send({ action: "add", id: cur, kind: kind, title: t, data: data }); }).then(function (v) { if (v) closeSlot(); return v; }); }, closeSlot); slot.appendChild(f); f.first.focus();
    }
    function closeSlot() { slot.textContent = ""; delete slot.dataset.kind; }
    function withBoard() { return cur && board ? Promise.resolve() : send({ action: "create", title: "My board" }); }
    function addPics(l) {
      l = Array.prototype.filter.call(l || [], function (f) { return /^image\//.test(f.type); }).slice(0, 8); if (!l.length || !window.AtlasAttach) return; say("Adding " + (l.length === 1 ? "the picture" : l.length + " pictures") + "...");
      l.reduce(function (p, f) { return p.then(function () { return window.AtlasAttach.upload(f); }).then(function (m) { return send({ action: "add", id: cur, kind: "image", file: m.id }); }); }, withBoard()).then(function () { say(""); }, function (e) { say(""); showErr(e); });
    }
    var titleRow = el("div", "sbx-titlerow"); titleRow.appendChild(name); titleRow.appendChild(meta);
    top.appendChild(titleRow); top.appendChild(pick); top.appendChild(tools); top.appendChild(form); top.appendChild(bar);
    pane.addEventListener("dragover", function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0) { e.preventDefault(); wallEl.classList.add("drop"); } });
    pane.addEventListener("dragleave", function (e) { if (!pane.contains(e.relatedTarget)) wallEl.classList.remove("drop"); });
    pane.addEventListener("drop", function (e) { wallEl.classList.remove("drop"); if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); addPics(e.dataTransfer.files); } });
    document.addEventListener("paste", function (e) { if (pane.hidden || !e.clipboardData || !e.clipboardData.files.length || (document.activeElement && !pane.contains(document.activeElement) && document.activeElement !== document.body)) return; e.preventDefault(); addPics(e.clipboardData.files); });
    var status = el("div", "sbx-status"), err = el("p", "sbx-err"), empty = el("div", "sbx-empty"), wallEl = el("div", "sbx-wall");
    var note = el("p", "sbx-note"); note.setAttribute("role", "status"); err.setAttribute("role", "alert");
    pane.appendChild(top); pane.appendChild(slot); pane.appendChild(status); pane.appendChild(err); pane.appendChild(note); pane.appendChild(empty); pane.appendChild(wallEl);
    var noteT = 0; function say(t) { clearTimeout(noteT); note.textContent = t || ""; if (t) noteT = setTimeout(function () { note.textContent = ""; }, 7000); }
    var big = el("div", "sbx-enlarged"); big.hidden = true; pane.appendChild(big);
    var ctx = {
      pageBase: opts.pageBase, picBase: opts.picBase, say: say,
      act: function (body) { body.id = cur; return send(body).then(function (v) { if (v && v.said) say(v.said); return v; }); },
      picture: function (x, url) { enlarge(x, LABEL.image, function () { var im = el("img", "sbx-bigpic"); im.src = url; im.alt = (x.data && x.data.caption) || x.title; return im; }); },
      // forms inside a box: data-edit keeps the box as it is while you write
      panel: function (body, hide) { var f = el("form", "sbx-form sbx-edit"); f.dataset.edit = "1"; hide.hidden = true; f.close = function () { f.remove(); hide.hidden = false; if (last) render(last); }; f.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); f.close(); } }); body.appendChild(f); return f; },
      reply: function (x, body, hide) {
        var f = ctx.panel(body, hide), w = field("textarea", "What do you want to say?", "A few words are enough, Atlas writes the reply", 1500), go2 = btn("Write it"), t = field("textarea", "The reply, as it will be sent", "", 10000), to = el("p", "sbx-meta", ""), row = el("div", "sbx-bar2"), sendB = btn("Send"); w.rows = 2; t.rows = 8; go2.type = "submit"; t.hidden = sendB.hidden = to.hidden = true;
        row.appendChild(go2); row.appendChild(sendB); row.appendChild(btn("Cancel", "plain", f.close)); [w, to, t, row].forEach(function (e) { f.appendChild(e); }); w.focus();
        f.addEventListener("submit", function (e) { e.preventDefault(); if (w.value.trim().length < 2) { w.focus(); return; } go2.disabled = true; go2.textContent = "Writing..."; ctx.act({ action: "replyDraft", box: x.id, brief: w.value }).then(function (v) { go2.disabled = false; go2.textContent = "Write it again"; if (!v || !v.draft) return; go2.classList.add("plain"); t.value = v.draft.draft; to.textContent = "To " + v.draft.to + " · " + v.draft.subject; t.hidden = sendB.hidden = to.hidden = false; t.focus(); }); });
        sendB.addEventListener("click", function () { if (t.value.trim().length < 2) { t.focus(); return; } sendB.disabled = true; ctx.act({ action: "replySend", box: x.id, body: t.value }).then(function (v) { sendB.disabled = false; if (v) f.close(); }); });
      },
      event: function (body, hide, x) {
        var f = ctx.panel(body, hide), t = field("input", "What", "", 160), d = field("input", "Day"), h = field("input", "Time (empty: all day)"), m = el("select", "sbx-in"), p = field("input", "Where (optional)", "", 160), two = el("div", "sbx-two"), row = el("div", "sbx-bar2"), ok = btn("Add to calendar"), hint = el("p", "sbx-meta", ""); d.type = "date"; h.type = "time"; d.required = true; ok.type = "submit"; m.setAttribute("aria-label", "How long");
        [[30, "30 min"], [60, "1 hour"], [90, "1.5 hours"], [120, "2 hours"], [240, "4 hours"]].forEach(function (k) { var o = el("option", null, k[1]); o.value = k[0]; if (k[0] === 60) o.selected = true; m.appendChild(o); });
        two.appendChild(d); two.appendChild(h); two.appendChild(m); row.appendChild(ok); row.appendChild(btn("Cancel", "plain", f.close)); [t, two, p, hint, row].forEach(function (e) { f.appendChild(e); }); t.value = x ? x.data.subject || "" : ""; t.focus();
        if (x) { var was = t.value; hint.textContent = "Atlas is reading the date from the email..."; ctx.act({ action: "eventGuess", box: x.id }).then(function (v) { var g = v && v.guess; hint.textContent = g && g.date ? "Filled in by Atlas from the email. Check it before you add it." : "Atlas found no date in it. Pick the day yourself."; if (!g) return; if (t.value === was && g.title) t.value = g.title; if (!d.value) d.value = g.date; if (!h.value) h.value = g.time; if (!p.value) p.value = g.place; }); }
        f.addEventListener("submit", function (e) { e.preventDefault(); if (!t.value.trim()) { t.focus(); return; } ok.disabled = true; ctx.act({ action: "eventAdd", title: t.value, start: d.value + (h.value ? " " + h.value : ""), minutes: Number(m.value), place: p.value }).then(function (v) { ok.disabled = false; if (v) f.close(); }); });
      },
      menu: function (x, a, b) {
        var old = a.querySelector(".sbx-menu"); if (old) { old.close(); return; } var all = pane.querySelectorAll(".sbx-menu"); Array.prototype.forEach.call(all, function (o) { o.close(); });
        var m = el("div", "sbx-menu"), lay = function (p) { return function () { m.close(); ctx.act(Object.assign({ action: "layout", box: x.id }, p)); }; }, n = Math.max(1, Math.round(a.offsetWidth / step())), i = board.boxes.indexOf(x), out = function (e) { if (!m.contains(e.target) && e.target !== b) m.close(); };
        m.setAttribute("role", "group"); m.setAttribute("aria-label", "Box options"); m.close = function () { m.remove(); document.removeEventListener("pointerdown", out, true); b.setAttribute("aria-expanded", "false"); };
        var add = function (t, fn) { m.appendChild(btn(t, "plain", fn)); };
        if (OWN[x.kind]) add("Edit", function () { m.close(); var body = a.querySelector(".sbx-body"); if (!body) return; Array.prototype.forEach.call(body.children, function (c) { c.hidden = true; }); var f = ownForm(x.kind, x, function (t, data) { return ctx.act({ action: "edit", box: x.id, title: t, data: data }).then(function (v) { if (v) { f.remove(); render(v); } return v; }); }, function () { f.remove(); Array.prototype.forEach.call(body.children, function (c) { c.hidden = false; }); if (last) render(last); }); f.dataset.edit = "1"; body.appendChild(f); f.first.focus(); });
        add(x.pin ? "Unpin" : "Pin to the top", lay({ pin: !x.pin })); add(x.fold ? "Open up" : "Collapse", lay({ fold: !x.fold }));
        if (!x.fold) { if (columns() > 1) { if (n < columns()) add("Wider", lay({ w: n + 1 })); if (n > 1) add("Narrower", lay({ w: n - 1 })); } add("Taller", lay({ h: a.offsetHeight + 120 })); add("Shorter", lay({ h: Math.max(120, a.offsetHeight - 120) })); if (x.w || x.h) add("Normal size", lay({ w: 0, h: 0 })); }
        if (i > 0) add("Move up", function () { m.close(); ctx.act({ action: "move", box: x.id, before: board.boxes[i - 1].id }); }); if (i < board.boxes.length - 1) add("Move down", function () { m.close(); ctx.act({ action: "move", box: x.id, after: board.boxes[i + 1].id }); });
        a.appendChild(m); b.setAttribute("aria-expanded", "true"); document.addEventListener("pointerdown", out, true); m.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); m.close(); b.focus(); } }); m.firstChild.focus();
      },
      fit: function () { var n = columns(); Array.prototype.forEach.call(wallEl.children, function (a) { a.style.gridColumn = a.dataset.w ? "span " + Math.min(n, Number(a.dataset.w)) : ""; }); },
      arrange: {
        grip: function (g, a, x) {
          g.addEventListener("keydown", function (e) { var k = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]; if (!k || !board) return; e.preventDefault(); var i = board.boxes.findIndex(function (y) { return y.id === x.id; }), o = board.boxes[i + k]; if (!o) return; ctx.act(Object.assign({ action: "move", box: x.id }, k < 0 ? { before: o.id } : { after: o.id })).then(function () { var n = wallEl.querySelector('[data-id="' + x.id + '"] .sbx-grip'); if (n) n.focus(); }); });
          g.addEventListener("pointerdown", function (e) {
            if (e.button) return; e.preventDefault(); g.focus(); var sx = e.clientX, sy = e.clientY, on = false, hit = null, after = false, sc = scroller(), st0 = sc.scrollTop, py = sy, px = sx, tick = 0; try { g.setPointerCapture(e.pointerId); } catch (x2) { /* gone already */ }
            function clear() { if (hit) hit.classList.remove("before", "after"); hit = null; }
            function step2() { // near an edge the list scrolls along
              var r = sc.getBoundingClientRect(), d = py < r.top + 60 ? -14 : py > r.bottom - 60 ? 14 : 0; if (d) sc.scrollTop += d; place(); tick = requestAnimationFrame(step2);
            }
            function place() {
              a.style.transform = "translate(" + (px - sx) + "px," + (py - sy + sc.scrollTop - st0) + "px)"; clear(); a.style.pointerEvents = "none"; var o = document.elementFromPoint(px, py); a.style.pointerEvents = ""; o = o && o.closest(".sbx-box"); if (!o || o === a || !wallEl.contains(o)) return;
              var r = o.getBoundingClientRect(); after = columns() > 1 && r.width < wallEl.clientWidth * 0.9 ? px > r.left + r.width / 2 : py > r.top + r.height / 2; hit = o; o.classList.add(after ? "after" : "before");
            }
            function mv(ev) { px = ev.clientX; py = ev.clientY; if (!on && Math.abs(px - sx) + Math.abs(py - sy) < 6) return; if (!on) { on = true; a.classList.add("drag"); step2(); } }
            function end(ev) { cancelAnimationFrame(tick); g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", end); g.removeEventListener("pointercancel", end); a.classList.remove("drag"); a.style.transform = ""; var to = hit && hit.dataset.id, af = after; clear(); if (on && to && ev.type === "pointerup") ctx.act(Object.assign({ action: "move", box: x.id }, af ? { after: to } : { before: to })); }
            g.addEventListener("pointermove", mv); g.addEventListener("pointerup", end); g.addEventListener("pointercancel", end);
          });
        },
        size: function (z, a, x) {
          z.addEventListener("keydown", function (e) { var n = Math.max(1, Math.round(a.offsetWidth / step())), p = { ArrowRight: { w: Math.min(columns(), n + 1) }, ArrowLeft: { w: Math.max(1, n - 1) }, ArrowDown: { h: a.offsetHeight + 40 }, ArrowUp: { h: a.offsetHeight - 40 } }[e.key]; if (!p) return; e.preventDefault(); ctx.act(Object.assign({ action: "layout", box: x.id }, p)).then(function () { var b = wallEl.querySelector('[data-id="' + x.id + '"] .sbx-size'); if (b) b.focus(); }); });
          z.addEventListener("pointerdown", function (e) {
            if (e.button) return; e.preventDefault(); var sx = e.clientX, sy = e.clientY, w0 = a.offsetWidth, h0 = a.offsetHeight, w = 0, h = 0; try { z.setPointerCapture(e.pointerId); } catch (x2) { /* gone already */ } a.classList.add("sizing");
            function mv(ev) { var dx = ev.clientX - sx, dy = ev.clientY - sy; if (Math.abs(dx) > 12 || w) { w = Math.max(1, Math.min(columns(), Math.round((w0 + dx) / step()))); a.style.gridColumn = "span " + w; } if (Math.abs(dy) > 8 || h) { h = Math.max(120, Math.round((h0 + dy) / 20) * 20); a.classList.add("sized"); a.style.height = h + "px"; } }
            function end(ev) { z.removeEventListener("pointermove", mv); z.removeEventListener("pointerup", end); z.removeEventListener("pointercancel", end); a.classList.remove("sizing"); if (ev.type !== "pointerup" || (!w && !h)) { if (!x.h) { a.classList.remove("sized"); a.style.height = ""; } ctx.fit(); return; } var p = { action: "layout", box: x.id }; if (w && columns() > 1) p.w = w; if (h) p.h = h; ctx.act(p); }
            z.addEventListener("pointermove", mv); z.addEventListener("pointerup", end); z.addEventListener("pointercancel", end);
          });
        }
      },
      remove: function (x) { send({ action: "removeBox", id: cur, box: x.id }); },
      enlarge: function (x, url) { enlarge(x, "Page", function () {
        var fr = el("iframe", "sbx-frame"); fr.setAttribute("sandbox", "allow-scripts"); fr.setAttribute("referrerpolicy", "no-referrer"); fr.setAttribute("title", x.title || "Page"); fr.src = url; return fr; }); }
    };
    function enlarge(x, label, make) {
      var back = document.activeElement; big.textContent = ""; var h = el("div", "sbx-head"), c = btn("Close", "plain", function () { big.hidden = true; big.textContent = ""; if (back && back.focus) back.focus(); }); h.appendChild(el("span", "sbx-kind", label)); h.appendChild(el("span", "sbx-title", x.title)); var r = el("span", "sbx-right"); r.appendChild(c); h.appendChild(r); big.appendChild(h);
      big.appendChild(make()); big.hidden = false; c.focus(); big.onkeydown = function (e) { if (e.key === "Escape") { e.stopPropagation(); c.click(); } };
    }
    function columns() { return Math.max(1, getComputedStyle(wallEl).gridTemplateColumns.split(" ").filter(function (t) { return parseFloat(t) > 0; }).length); }
    function step() { return (wallEl.clientWidth + 4) / columns(); }
    function scroller() { var e = pane; while (e && e !== document.body) { var o = getComputedStyle(e).overflowY; if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight + 2) return e; e = e.parentElement; } return document.scrollingElement || document.documentElement; }
    if (window.ResizeObserver) new ResizeObserver(function () { ctx.fit(); }).observe(wallEl);
    var wall = Wall(wallEl, ctx);
    function showErr(e) { err.textContent = e ? e.message : ""; if (e) setTimeout(function () { if (err.textContent === e.message) err.textContent = ""; }, 8000); }
    function send(body, b) { if (b) b.disabled = true; showErr(null); return api("/api/sandbox", { body: body }).then(function (v) { if (b) b.disabled = false; if (v && v.board && (body.action === "pull" || body.action === "open" || body.action === "create")) cur = v.board.id; if (v && v.boards) render(v); return v; }, function (e) { if (b) b.disabled = false; showErr(e); throw e; }).catch(function () {}); }
    form.addEventListener("submit", function (e) { e.preventDefault(); var t = q.value.trim(); if (t.length < 2) { q.focus(); return; } go.disabled = true; send({ action: "pull", topic: t }).then(function () { go.disabled = false; q.value = ""; }); });
    pick.addEventListener("change", function () { if (pick.value) { cur = pick.value; send({ action: "open", id: cur }); } });
    function load() { return api("/api/sandbox" + (cur ? "?id=" + encodeURIComponent(cur) : "")).then(render).catch(showErr); }
    var last = null;
    function render(v) {
      if (!v) return; last = v;
      list = v.boards || []; if (!cur) cur = v.current || (list[0] && list[0].id) || "";
      if (v.board && v.board.id === cur) board = v.board; else if (cur && !list.some(function (b) { return b.id === cur; })) { cur = list[0] ? list[0].id : ""; board = null; }
      if (cur && (!board || board.id !== cur)) { load(); }
      pick.textContent = "";
      if (!list.length) { var o0 = el("option", null, "No boards yet"); o0.value = ""; pick.appendChild(o0); }
      list.forEach(function (b) { var op = el("option", null, b.title + "  ·  " + b.count); op.value = b.id; if (b.id === cur) op.selected = true; pick.appendChild(op); });
      pick.disabled = !list.length; refresh.disabled = ren.disabled = del.disabled = !board; undoB.disabled = !board || !board.undo || !!board.pulling; bar.hidden = v.on === false; wallEl.classList.toggle("arranged", !!(board && board.arranged));
      if (!v.on) { empty.textContent = "The Sandbox is switched off in settings (sandbox.on)."; }
      if (!board) {
        name.textContent = "Sandbox"; meta.textContent = ""; status.textContent = ""; wall([]);
        empty.textContent = v.on === false ? empty.textContent : "Ask Atlas to pull something up, like \"pull up everything on my college applications\", or type a topic above. Atlas gathers email, to-dos, calendar, memories, past chats, notes and pages about it into boxes here. Code runs show up here too. Or start your own board with the buttons above.";
        empty.hidden = false; return;
      }
      empty.hidden = !!board.boxes.length; empty.textContent = board.boxes.length ? "" : "This board is empty. Add a note, checklist, table, link or picture above, or ask Atlas to put something on it.";
      name.textContent = board.title;
      meta.textContent = board.boxes.length + " BOX" + (board.boxes.length === 1 ? "" : "ES") + " · UPDATED " + (ago(board.updated) === "now" ? "JUST NOW" : ago(board.updated).toUpperCase() + (ago(board.updated).length < 4 ? " AGO" : ""));
      var p = board.pulling;
      status.textContent = ""; status.hidden = !p;
      if (p) {
        status.appendChild(el("i", "sbx-dot"));
        status.appendChild(el("span", "sbx-step", p.step === "thinking" ? "ATLAS IS READING WHAT IT FOUND" : p.step === "pictures" ? "LOOKING THROUGH YOUR PICTURES" : "GATHERING"));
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
