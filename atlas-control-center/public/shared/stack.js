/* The Stack tab (README 114): what Atlas is made of and how it hangs together, as a live map. You and your devices at the top,
   the server with what lives inside it in the middle, and everything he uses on branches below. Shared by the control center
   and the phone app. The server (stack.js) decides what each part says; this file only draws it. Lines are measured from the
   boxes on the page, so they stay right at any width. */
(function () {
  "use strict";
  var A = window.AtlasClient, NS = "http://www.w3.org/2000/svg";
  var WORD = { ok: "Ready", busy: "Working now", off: "Off or not set up", bad: "Problem", wait: "Checking" };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  window.AtlasStack = function (pane) {
    var data = null, sig = "", picked = null, timer = 0, soon = 0, boxes = {}, info = {}, up = {}, lines = [];
    var head = el("div", "stk-head"), err = el("p", "av-err"), map = el("div", "stk"), card = el("div", "stk-card");
    head.appendChild(el("h3", "av-h", "How Atlas is connected"));
    var legend = el("div", "stk-legend");
    [["ok", "Ready"], ["busy", "Working"], ["off", "Off"], ["bad", "Problem"]].forEach(function (x) { var s = el("span"); var i = el("i", "stk-dot"); i.dataset.s = x[0]; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); legend.appendChild(s); });
    var cl = el("span", "stk-cloudkey", "Cloud service"); legend.appendChild(cl);
    head.appendChild(legend);
    card.hidden = true; card.setAttribute("role", "region"); card.setAttribute("aria-label", "About this part");
    pane.appendChild(head); pane.appendChild(err); pane.appendChild(map); pane.appendChild(card);

    /* ---- boxes ---- */
    function box(n, parent, cls) {
      var b = el("button", "stk-n" + (cls ? " " + cls : "")); b.type = "button"; b.dataset.id = n.id;
      var t = el("span", "stk-t"); t.appendChild(el("i", "stk-dot")); t.appendChild(el("b", null, n.name)); b.appendChild(t); b.appendChild(el("small"));
      b.addEventListener("click", function () { pick(picked === n.id ? null : n.id); });
      boxes[n.id] = b; if (parent) up[n.id] = parent;
      return b;
    }
    function fill(n) {
      var b = boxes[n.id]; info[n.id] = n; b.dataset.s = n.state; b.dataset.where = n.where;
      b.querySelector(".stk-dot").dataset.s = n.state; b.querySelector("small").textContent = n.note;
      b.setAttribute("aria-label", n.name + ": " + n.note + " (" + WORD[n.state] + (n.where === "cloud" ? ", cloud service" : "") + ")");
    }
    function all(v) { var o = v.you.concat(v.ways, [v.core], v.inside); v.branches.forEach(function (b) { o.push(b); o = o.concat(b.leaves); }); return o; }
    function build(v) {
      boxes = {}; info = {}; up = {}; map.textContent = "";
      var svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "stk-lines"); svg.setAttribute("aria-hidden", "true"); map.appendChild(svg);
      var you = el("div", "stk-you"); you.setAttribute("role", "group"); you.setAttribute("aria-label", "Where you talk to him");
      v.you.forEach(function (n) { you.appendChild(box(n, n.via || "server")); });
      v.ways.forEach(function (n) { you.appendChild(box(n, "server", "stk-way")); });
      map.appendChild(you);
      var core = el("div", "stk-core"); core.appendChild(box(v.core, null, "stk-main"));
      var ins = el("div", "stk-in"); ins.setAttribute("role", "group"); ins.setAttribute("aria-label", "Inside Atlas");
      v.inside.forEach(function (n) { ins.appendChild(box(n, "server")); }); core.appendChild(ins); map.appendChild(core);
      var list = el("div", "stk-branches");
      v.branches.forEach(function (b) {
        var row = el("div", "stk-branch"), lv = el("div", "stk-leaves"); row.setAttribute("role", "group"); row.setAttribute("aria-label", b.name);
        row.appendChild(box(b, "server", "stk-gate"));
        b.leaves.forEach(function (n) { lv.appendChild(box(n, b.id)); }); row.appendChild(lv); list.appendChild(row);
      });
      map.appendChild(list);
    }
    function render(v) {
      data = v; err.textContent = "";
      var s = all(v).map(function (n) { return n.id + "|" + n.name + "|" + (n.via || ""); }).join(",");
      if (s !== sig) { var had = document.activeElement && map.contains(document.activeElement) ? document.activeElement.dataset.id : null; sig = s; build(v); if (had && boxes[had]) boxes[had].focus(); }
      all(v).forEach(fill);
      if (picked && !boxes[picked]) picked = null;
      draw(); mark(); about();
    }

    /* ---- lines ---- */
    function rect(id, m) { var r = boxes[id].getBoundingClientRect(); return { l: r.left - m.left, r: r.right - m.left, t: r.top - m.top, b: r.bottom - m.top, x: (r.left + r.right) / 2 - m.left, y: (r.top + r.bottom) / 2 - m.top }; }
    function isBusy(id) { return info[id].state === "busy" || Object.keys(up).some(function (k) { return up[k] === id && id !== "server" && info[k].state === "busy"; }); }
    function draw() {
      var svg = map.querySelector(".stk-lines"); if (!svg || !data || pane.hidden) return;
      var m = map.getBoundingClientRect(); if (!m.width) return;
      svg.setAttribute("width", m.width); svg.setAttribute("height", m.height); svg.textContent = ""; lines = [];
      var cr = map.querySelector(".stk-core").getBoundingClientRect(), C = { t: cr.top - m.top, b: cr.bottom - m.top, l: cr.left - m.left };
      function line(id, d) {
        var g = document.createElementNS(NS, "g"); g.dataset.id = id; g.dataset.s = info[id].state; if (isBusy(id)) g.dataset.live = "1";
        ["stk-l", "stk-f"].forEach(function (c) { var p = document.createElementNS(NS, "path"); p.setAttribute("class", c); p.setAttribute("d", d); g.appendChild(p); });
        svg.appendChild(g); lines.push(g);
      }
      data.you.concat(data.ways).forEach(function (n) { var a = rect(n.id, m); line(n.id, "M" + a.x + " " + a.b + "V" + (n.via ? rect(n.via, m).t : C.t)); });
      var tx = C.l + 9; // the trunk runs down the left edge
      data.branches.forEach(function (b) {
        var g = rect(b.id, m); line(b.id, "M" + tx + " " + C.b + "V" + (g.y - 6) + "Q" + tx + " " + g.y + " " + (tx + 6) + " " + g.y + "H" + g.l);
        b.leaves.forEach(function (n) { // from the gate to a rail, along the free strip above the leaf's row, then down into the leaf
          var a = rect(n.id, m), rail = (g.r + rect(b.leaves[0].id, m).l) / 2, y = a.t - 7;
          line(n.id, "M" + g.r + " " + g.y + "H" + rail + "V" + y + "H" + a.x + "V" + a.t);
        });
      });
    }

    /* ---- picking a part: its lines stay lit, the rest steps back ---- */
    function near(id) { // the part, its way to the server, and what hangs on it
      var o = {}, x = id; while (x) { o[x] = 1; x = up[x]; }
      if (id !== "server") Object.keys(up).forEach(function (k) { if (up[k] === id) o[k] = 1; }); else Object.keys(boxes).forEach(function (k) { o[k] = 1; });
      return o;
    }
    function mark() {
      var o = picked ? near(picked) : null; map.classList.toggle("picked", !!o);
      Object.keys(boxes).forEach(function (k) { boxes[k].classList.toggle("on", !!(o && o[k])); boxes[k].setAttribute("aria-pressed", k === picked ? "true" : "false"); });
      lines.forEach(function (g) { var y = !!(o && o[g.dataset.id]); g.classList.toggle("on", y); if (y) g.parentNode.appendChild(g); }); // lit lines lie on top
    }
    function about() {
      var n = picked && info[picked]; card.hidden = !n; if (!n) return;
      var key = JSON.stringify([n.id, n.state, n.note, n.about, sig]); if (card.dataset.key === key) return; // leave a card being read alone
      card.dataset.key = key; card.textContent = "";
      var h = el("div", "stk-ch"), d = el("i", "stk-dot"); d.dataset.s = n.state; h.appendChild(d); h.appendChild(el("b", null, n.name));
      h.appendChild(el("span", null, n.note + " · " + (n.where === "cloud" ? "cloud service" : "on this PC")));
      var x = el("button", "av-btn plain", "Close"); x.type = "button"; x.addEventListener("click", function () { var b = boxes[picked]; pick(null); if (b) b.focus(); }); h.appendChild(x);
      card.appendChild(h); card.appendChild(el("p", null, n.about));
      var to = []; if (up[n.id]) to.push(up[n.id]); Object.keys(up).forEach(function (k) { if (up[k] === n.id) to.push(k); });
      if (to.length) {
        var r = el("div", "stk-to"); r.appendChild(el("span", null, "Connected to"));
        to.forEach(function (k) { var b = el("button", "stk-link", info[k].name); b.type = "button"; b.addEventListener("click", function () { pick(k); boxes[k].focus({ preventScroll: true }); boxes[k].scrollIntoView({ block: "center" }); }); r.appendChild(b); });
        card.appendChild(r);
      }
    }
    function pick(id) { picked = id; mark(); about(); }
    pane.addEventListener("keydown", function (e) { if (e.key === "Escape" && picked) { var b = boxes[picked]; e.stopPropagation(); pick(null); if (b) b.focus(); } });

    /* ---- staying up to date, only while the tab is open ---- */
    function load() { return A.api("/api/stack").then(render).catch(function (e) { err.textContent = "The map can't be updated right now: " + e.message; }); }
    function nudge() { if (pane.hidden || soon) return; soon = setTimeout(function () { soon = 0; if (!pane.hidden) load(); }, 500); }
    ["start", "done", "failed", "state", "power", "heartbeat", "session", "tasks", "desk", "connections", "ping", "pingupdate", "devices", "journal", "brain"].forEach(function (ev) { A.on(ev, nudge); });
    if (window.ResizeObserver) new ResizeObserver(function () { draw(); mark(); }).observe(map);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { draw(); mark(); });
    return {
      show: function () { clearInterval(timer); timer = setInterval(function () { if (!document.hidden) load(); }, 10000); load(); },
      hide: function () { clearInterval(timer); timer = 0; }
    };
  };
})();
