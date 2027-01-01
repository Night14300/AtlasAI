/* The Copilot tab (README 103): switch, look, ask for a job, the steps with their state, stop, undo, and the phone app.
   Text from screens and pages is only ever put on the page with textContent. */
(function () {
  "use strict";
  var A = window.AtlasClient;
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function btn(x, c, f) { var b = el("button", c, x); b.type = "button"; b.addEventListener("click", function () { f(b); }); return b; }
  var STATE = { waiting: "Waiting for your OK", running: "Working", done: "Done", failed: "Didn't finish", stopped: "Stopped", declined: "Not started", ended: "Not started" };
  window.AtlasDesk = function (pane) {
    var root = el("div", "dk"), v = null, shown = false, busy = "", err = "", looked = null, wins = null, editing = null, draft = "", where = "pc", pick = "", timer = 0; pane.appendChild(root);
    function post(what, body, label) { busy = label || ""; err = ""; draw(); return A.api("/api/desk/" + what, { body: body || {} }).then(function (r) { busy = ""; r.watch = r.watch || {}; if (r.look) looked = r.look; if (r.windows) wins = r.windows; v = r; draw(); return r; }, function (e) { busy = ""; err = e.message; draw(); load(); return null; }); }
    function load() { return A.api("/api/desk").then(function (r) { r.watch = r.watch || {}; v = r; draw(); }, function (e) { err = e.message; draw(); }); }
    function answer(id, choice) { A.api("/api/pings/" + id + "/answer", { body: { choice: choice } }).then(load, function (e) { err = e.message; draw(); }); }
    function steps(j, on) {
      var ol = el("ol"); j.steps.forEach(function (s, i) {
        var li = el("li", on || j.status !== "waiting" ? s.state : ""), d = el("div"); li.appendChild(d);
        if (editing && editing.id === j.id) {
          d.appendChild(el("span", "dm", s.say.split(/[:"]/)[0]));
          [["url", "Address"], ["target", "What"], ["find", "Words now"], ["text", "Text"]].forEach(function (f) { if (editing.steps[i][f[0]] == null || editing.steps[i][f[0]] === "{findings}") return; var t = el(f[0] === "text" || f[0] === "find" ? "textarea" : "input"); t.value = editing.steps[i][f[0]]; t.setAttribute("aria-label", "Step " + (i + 1) + ", " + f[1]); t.addEventListener("input", function () { editing.steps[i][f[0]] = t.value; }); d.appendChild(t); });
          if (editing.steps.length > 1) d.appendChild(btn("Remove this step", "pl", function () { editing.steps.splice(i, 1); j.steps = j.steps.filter(function (x, k) { return k !== i; }); draw(); }));
        } else { d.appendChild(document.createTextNode(s.say)); if (s.note) d.appendChild(el("small", null, s.note)); }
        ol.appendChild(li);
      }); return ol;
    }
    function job(j) {
      var on = j.status === "running", b = el("div", "jb" + (on || j.status === "waiting" ? " on" : "")); b.appendChild(el("b", null, (j.idea ? "Suggestion: " : "") + j.goal)); b.appendChild(el("p", "dm", STATE[j.status] + (j.place ? ". In " + j.place : "") + "." + (j.note ? " " + j.note : ""))); b.appendChild(steps(j, on)); if (j.result) b.appendChild(el("p", j.status === "failed" ? "er" : "dm", j.result));
      var r = el("div", "rw");
      if (on) r.appendChild(btn("Stop", "st", function () { post("stop"); }));
      if (j.status === "waiting" && j.ping) {
        if (editing && editing.id === j.id) { r.appendChild(btn("Save changes", "", function () { var e = editing; editing = null; post("edit", { id: e.id, steps: e.steps }, "Checking the steps..."); })); r.appendChild(btn("Cancel", "pl", function () { editing = null; load(); })); }
        else { r.appendChild(btn("Approve", "", function (x) { x.disabled = true; answer(j.ping, "Approve"); })); r.appendChild(btn("Change the steps", "pl", function () { editing = { id: j.id, steps: j.steps.map(function (s) { var o = {}; ["do", "target", "text", "find", "url", "pages", "minutes", "add"].forEach(function (k) { if (s[k] != null) o[k] = s[k]; }); return o; }) }; draw(); })); r.appendChild(btn(j.idea ? "Deny" : "Not now", "pl", function () { answer(j.ping, j.idea ? "Deny" : "Not now"); })); }
      }
      if (j.canUndo) r.appendChild(btn("Undo", "pl", function () { post("undo", { id: j.id }, "Undoing..."); }));
      if (r.firstChild) b.appendChild(r); return b;
    }
    function draw() {
      if (!shown) return; var a = document.activeElement, keep = a && root.contains(a) && a.id; root.textContent = ""; if (!v) { root.appendChild(el("p", "dm", err || "Loading...")); return; }
      var top = el("section"), r = el("div", "rw"); top.appendChild(el("p", null, "Atlas can look at your screen, list what he would do, and do it with his own pointer once you say yes.")); 
      if (v.local) r.appendChild(btn(v.on ? "Switch off" : "Switch the Copilot on", v.on ? "pl" : "", function () { post("switch", { on: !v.on }, v.on ? "" : "Starting..."); })); else if (!v.on) r.appendChild(el("p", "dm", "It's off. Switch it on in this tab on the PC."));
      var run = v.jobs.filter(function (j) { return j.status === "running"; })[0], S = el("span", "dm", !v.on ? "" : v.looking ? "Looking at " + v.looking + " now." : run ? "Working." : v.planning ? "Working out the steps." : v.why || (v.watch.on ? "On." : "On. He only looks when you ask.")); S.setAttribute("role", "status"); r.appendChild(S); top.appendChild(r); if (err) top.appendChild(el("p", "er", err)); if (busy) top.appendChild(el("p", "dm", busy)); root.appendChild(top);
      if (v.on) {
        var wt = el("section", "jb" + (v.watch.on ? " on" : "")), wr = el("div", "rw"), wd = el("div", "wt"); wd.appendChild(el("b", null, v.watch.on ? "Atlas is watching" : "Atlas isn't watching")); wd.appendChild(el("p", "dm", v.watch.on ? v.watch.note || "The window in front." : "He looks only when you ask.")); wr.appendChild(wd); if (v.watch.on || v.local) wr.appendChild(btn(v.watch.on ? "Stop" : "Start", v.watch.on ? "st" : "", function () { post("watch", { on: !v.watch.on }); })); wt.appendChild(wr); root.appendChild(wt);
        var ask = el("section"), t = el("textarea"); t.id = "dkTask"; t.placeholder = "What should Atlas do? For example: find three quiet keyboards under $100 and put them in a new document"; t.setAttribute("aria-label", "What should Atlas do?"); t.value = draft; t.addEventListener("input", function () { draft = t.value; }); ask.appendChild(t);
        var q = el("div", "rw"), sel = el("select"); sel.setAttribute("aria-label", "Where"); [["", "The window in front"]].concat((wins || []).filter(function (w) { return !w.off; }).map(function (w) { return [String(w.h), w.title]; }), v.phone.online ? [["phone", "My phone"]] : []).forEach(function (o) { var x = el("option", null, o[1]); x.value = o[0]; sel.appendChild(x); }); sel.value = pick; if (sel.selectedIndex < 0) sel.value = pick = "";
        sel.addEventListener("focus", function () { if (!wins) A.api("/api/desk/windows", { body: {} }).then(function (x) { wins = x.windows; draw(); setTimeout(function () { wins = null; }, 20000); }, function () { wins = []; }); }); sel.id = "dkWhere"; sel.addEventListener("change", function () { pick = sel.value; });
        function at() { return pick === "phone" ? { where: "phone" } : pick ? { h: Number(pick) } : {}; }
        q.appendChild(btn("Make a plan", "", function () { if (!draft.trim()) { err = "Say what to do first."; return draw(); } post("plan", Object.assign({ task: draft }, at()), "Working out the steps...").then(function (x) { if (x) { draft = ""; draw(); } }); })); q.appendChild(btn("Look at my screen", "pl", function () { post("look", Object.assign({ question: draft }, at()), "Looking..."); })); q.appendChild(sel);
        [].forEach.call(q.querySelectorAll("button"), function (x) { x.disabled = !!busy || !!run || v.planning; }); ask.appendChild(q);
        ask.appendChild(el("p", "dm", (v.keys.mic ? "Microphone key: " + v.micKey + ". " : "") + (v.keys.ask ? "Ask from anywhere: " + v.askKey + ". " : "") + (v.keys.stop ? "Stop key: " + v.stopKey + ". " : "The stop key " + v.stopKey + " isn't available (another program may use it), so use the Stop button. ") + (v.keys.look ? "Look key: " + v.lookKey + ". " : "") + (v.docs ? "" : "To edit Google documents, connect Google Docs in Connections."))); root.appendChild(ask);
        if (looked) { var L = el("section"); L.appendChild(el("h3", null, "What Atlas sees in " + looked.place)); L.appendChild(el("div", "lk", looked.text)); root.appendChild(L); }
      }
      var open = v.jobs.filter(function (j) { return j.status === "running" || j.status === "waiting"; }), old = v.jobs.filter(function (j) { return open.indexOf(j) < 0; });
      if (open.length) { var o1 = el("section"); open.forEach(function (j) { o1.appendChild(job(j)); }); root.appendChild(o1); }
      if (old.length) { var o2 = el("section"); o2.appendChild(el("h3", null, "Earlier")); o2.appendChild(job(old[0])); old.slice(1).forEach(function (j) { var d = el("details"); d.appendChild(el("summary", null, j.goal + " (" + STATE[j.status].toLowerCase() + ")")); d.appendChild(job(j)); o2.appendChild(d); }); root.appendChild(o2); }
      if (v.on) {
        var b = el("section"); b.appendChild(el("h3", null, "Atlas's browser")); b.appendChild(el("p", "dm", "A Chrome window of his own, with its own sign-ins. Sign in there yourself for sites he should use; he never types passwords.")); if (v.local) b.appendChild(btn("Open his browser", "pl", function () { post("browser", {}, "Opening..."); })); root.appendChild(b);
        var p = el("section"); p.appendChild(el("h3", null, "Your phone")); p.appendChild(el("p", "dm", v.phone.paired ? v.phone.name + " is paired and " + (v.phone.online ? "connected." : "not connected right now. Open Atlas Copilot on it and switch it on.") : v.app ? "Get the Atlas Copilot app, open it, and type the code it shows into this tab on the PC." : "The phone app isn't built yet."));
        var pr = el("div", "rw"); if (v.app) { var l = btn(v.local ? "Save the app file" : "Get the app", "pl", function () { location.href = "/api/desk/atlas-copilot.apk"; }); pr.appendChild(l); }
        if (v.local && !v.phone.paired) { var c = el("input", "cd"); c.id = "dkCode"; c.inputMode = "numeric"; c.maxLength = 7; c.placeholder = "Code"; c.setAttribute("aria-label", "The code on the phone"); pr.appendChild(c); pr.appendChild(btn("Pair", "", function () { post("pair", { code: c.value }); })); } if (v.local && v.phone.paired) pr.appendChild(btn("Unpair", "pl", function () { post("unpair"); })); p.appendChild(pr); root.appendChild(p);
      }
      if (keep) { var k = document.getElementById(keep); if (k) { k.focus(); if (k.setSelectionRange && k.value) try { k.setSelectionRange(k.value.length, k.value.length); } catch (e) { /* a list */ } } }
    }
    A.on("desk", function () { if (!shown || busy || editing) return; clearTimeout(timer); timer = setTimeout(function () { var a = document.activeElement; if (a && a.id === "dkCode" && a.value) return; load(); }, 120); });
    return { show: function () { shown = true; draw(); load(); }, hide: function () { shown = false; } };
  };
})();
