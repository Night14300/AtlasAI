/* Past days: the nightly fresh chat's status, the day summaries and the archived full transcripts (read-only).
   AtlasDays.mount({ host: element, btnClass: "btn plain" }) -> { load() }. Used by the control center (Journal tab) and
   the phone (Settings, Past days). Every bit of text is set with textContent. */
(function () {
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function when(ts) { if (!ts) return "never"; return new Date(ts).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function dayName(key) { var p = key.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }); }
  window.AtlasDays = {
    mount: function (o) {
      var A = window.AtlasClient, host = o.host, bc = o.btnClass || "ghost";
      host.textContent = "";
      var status = el("p", "note", "Loading..."), row = el("div", "row"), runBtn = el("button", bc, "Summarize and clear now"), msg = el("span", "note");
      runBtn.type = "button"; msg.setAttribute("role", "status"); row.appendChild(runBtn); row.appendChild(msg);
      var list = el("div", "stack daysList");
      host.appendChild(status); host.appendChild(row); host.appendChild(list);
      function renderStatus(n) {
        if (!n) return;
        status.textContent = (n.on ? "Every night at " + n.time + " Atlas summarizes the chat, archives it in full and starts a fresh one. " : "The nightly fresh chat is off. ") +
          "Last done: " + when(n.lastOkAt) + "." + (n.running ? " Running now..." : "") + (n.lastError ? " Last try failed (the chat was kept): " + n.lastError + "." : "") +
          (n.nextTryAt && n.nextTryAt > Date.now() ? " Next try: " + when(n.nextTryAt) + "." : "");
      }
      function renderDay(d) {
        var box = el("div", "group stack dayItem"), h = el("strong", "", dayName(d.key)), meta = el("span", "note", " · " + d.messages + " message(s)");
        var top = el("div"); top.appendChild(h); top.appendChild(meta); box.appendChild(top);
        box.appendChild(el("p", "note", d.summary || "(No summary: the chat was cleared by hand that day.)"));
        var btn = el("button", bc, "Show transcript"), tr = el("div", "stack dayTranscript"); btn.type = "button"; tr.hidden = true;
        btn.addEventListener("click", function () {
          if (!tr.hidden) { tr.hidden = true; btn.textContent = "Show transcript"; return; }
          btn.textContent = "Loading..."; tr.textContent = "";
          A.api("/api/days/" + d.key).then(function (v) {
            (v.messages || []).forEach(function (m) {
              if (!m.text) return;
              var p = el("p", "note dayMsg"), who = el("strong", "", (m.role === "user" ? "You" : m.role === "assistant" ? "Atlas" : "Note") + " (" + new Date(m.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "): ");
              p.appendChild(who); p.appendChild(document.createTextNode(String(m.text).replace(/\[state:[a-z_]+\]\s*/gi, ""))); tr.appendChild(p);
            });
            if (v.unfinished && v.unfinished.length) tr.appendChild(el("p", "note", "Still open that day: " + v.unfinished.join("; ")));
            tr.hidden = false; btn.textContent = "Hide transcript";
          }).catch(function (e) { btn.textContent = "Show transcript"; msg.textContent = e.message; });
        });
        box.appendChild(btn); box.appendChild(tr);
        return box;
      }
      function load() {
        return A.api("/api/days").then(function (v) {
          renderStatus(v.nightly); list.textContent = "";
          (v.days || []).forEach(function (d) { list.appendChild(renderDay(d)); });
          if (!list.firstChild) list.appendChild(el("p", "note", "No past days yet. The first one appears after the first nightly clear."));
        }).catch(function () { status.textContent = "Couldn't load past days."; });
      }
      runBtn.addEventListener("click", function () {
        if (!window.confirm("Summarize today's chat, archive it and start a fresh chat now? Open questions and approvals carry over.")) return;
        runBtn.disabled = true; msg.textContent = "Summarizing...";
        A.api("/api/nightly", { body: { action: "run" } }).then(function (r) { msg.textContent = r.ok ? "Done. The chat is fresh." : "Not cleared: " + r.result; renderStatus(r.nightly); load(); })
          .catch(function (e) { msg.textContent = e.message; }).then(function () { runBtn.disabled = false; });
      });
      if (A.on) { A.on("nightly", function (n) { renderStatus(n); }); A.on("cleared", function () { load(); }); }
      return { load: load };
    }
  };
})();
