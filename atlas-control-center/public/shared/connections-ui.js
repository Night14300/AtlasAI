/* Atlas Connections panel, shared by the control center and the phone app.
   Shows every outside service Atlas reaches through Composio with its status, Connect / Reconnect buttons that open
   Composio's sign-in page, and a search to browse and connect new services. While a sign-in is in progress it checks
   again every few seconds and shows the result as soon as it is done. */
(function () {
  "use strict";
  var A = window.AtlasClient;
  var STATE = {
    active: { text: "Connected", cls: "ok" }, expired: { text: "Expired", cls: "bad" }, failed: { text: "Failed", cls: "bad" },
    "waiting for sign-in": { text: "Waiting for sign-in", cls: "wait" }, paused: { text: "Paused", cls: "wait" }, unknown: { text: "Unknown", cls: "wait" }
  };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // o: { list, status, search, searchBtn, results } elements, isOpen(): whether the panel is showing, btnClass: button style
  function mount(o) {
    var waiting = null, pollTimer = 0, pollUntil = 0, last = null;

    function render(s) {
      last = s; o.list.textContent = "";
      if (!s.configured) { o.status.textContent = "Composio isn't set up yet. Add composioApiKey to config.json on the PC and restart Atlas."; return; }
      if (!s.internet) { o.status.textContent = "The internet is down, so connections can't be checked right now."; }
      else if (s.error) { o.status.textContent = "Couldn't check connections: " + s.error; }
      else if (!waiting) o.status.textContent = s.refreshedAt ? "Checked " + new Date(s.refreshedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "." : "Checking...";
      // while a sign-in is in progress, the "sign in and come back" message and its link stay put
      var svc = s.services || [];
      if (!svc.length && s.refreshedAt) o.list.appendChild(el("p", "connNote", "Nothing is connected yet. Search below to add a service."));
      svc.forEach(function (c) {
        var st = STATE[c.state] || STATE.unknown, row = el("div", "connRow");
        var info = el("div", "connInfo");
        info.appendChild(el("strong", null, c.name));
        if (c.about) info.appendChild(el("small", null, c.about));
        if (c.mode === "legacy" && c.state === "active") info.appendChild(el("small", "connLegacy", "Atlas still uses its built-in connection for this until the switch-over."));
        if (c.state === "expired" || c.state === "failed") info.appendChild(el("small", "connLegacy", "Atlas can't use it until you reconnect."));
        row.appendChild(info);
        var right = el("div", "connRight");
        right.appendChild(el("span", "connPill " + st.cls, waiting === c.slug ? "Signing in..." : st.text));
        if (c.state !== "active") right.appendChild(connectBtn(c.slug, c.state === "waiting for sign-in" ? "Finish sign-in" : "Reconnect"));
        row.appendChild(right);
        o.list.appendChild(row);
      });
      if (waiting && svc.some(function (c) { return c.slug === waiting && c.state === "active"; })) { o.status.textContent = nameOf(waiting) + " is connected. Atlas can use it now."; waiting = null; stopPoll(); }
      if (o.results.childNodes.length) markResults();
    }
    function nameOf(slug) { var c = last && (last.services || []).filter(function (x) { return x.slug === slug; })[0]; return c ? c.name : slug; }

    function connectBtn(slug, label) {
      var b = el("button", (o.btnClass || "btn plain") + " connBtn", label); b.type = "button";
      b.addEventListener("click", function () { connect(slug, b); });
      return b;
    }
    // The sign-in page opens in a new tab. The tab is opened during the tap (so it isn't blocked as a pop-up), then sent to the link.
    function connect(slug, btn) {
      var w = null; try { w = window.open("", "_blank"); } catch (e) { w = null; }
      btn.disabled = true; o.status.textContent = "Getting a sign-in link for " + nameOf(slug) + "...";
      A.api("/api/composio/connect", { body: { toolkit: slug } }).then(function (r) {
        btn.disabled = false; waiting = slug;
        if (w && !w.closed) { try { w.opener = null; w.location.href = r.url; } catch (e) { w = null; } }
        o.status.textContent = "";
        o.status.appendChild(document.createTextNode("Sign in on the page that opened, then come back here. "));
        var a = el("a", null, w ? "Open the sign-in page again" : "Open the sign-in page"); a.href = r.url; a.target = "_blank"; a.rel = "noopener";
        o.status.appendChild(a);
        startPoll();
      }).catch(function (e) { btn.disabled = false; if (w) { try { w.close(); } catch (x) { /* ignore */ } } o.status.textContent = e.message; });
    }
    function startPoll() { stopPoll(); pollUntil = Date.now() + 5 * 60000; tick(); }
    function stopPoll() { clearTimeout(pollTimer); pollTimer = 0; }
    function tick() {
      load(true).then(function () { if (waiting && Date.now() < pollUntil) pollTimer = setTimeout(tick, 5000); else if (waiting) { o.status.textContent = "Still waiting for the " + nameOf(waiting) + " sign-in. Press Reconnect to try again."; waiting = null; } });
    }

    function load(refresh) {
      return A.api("/api/composio/status" + (refresh ? "?refresh=1" : "")).then(render).catch(function (e) { o.status.textContent = "Couldn't reach Atlas: " + e.message; });
    }

    // Browse: every service Composio offers, or those matching the search words.
    function markResults() {
      var have = {}; ((last && last.services) || []).forEach(function (c) { have[c.slug] = c.state; });
      Array.prototype.forEach.call(o.results.querySelectorAll("[data-slug]"), function (row) {
        var s = row.getAttribute("data-slug"), b = row.querySelector("button"), tag = row.querySelector(".connPill");
        if (have[s] === "active") { if (b) b.hidden = true; if (tag) { tag.hidden = false; tag.textContent = "Connected"; } }
      });
    }
    function search() {
      var q = (o.search.value || "").trim();
      o.results.textContent = ""; o.results.appendChild(el("p", "connNote", "Searching..."));
      A.api("/api/composio/browse" + (q ? "?q=" + encodeURIComponent(q) : "")).then(function (r) {
        o.results.textContent = "";
        var items = r.items || [];
        if (!items.length) { o.results.appendChild(el("p", "connNote", "No service matched \"" + q + "\".")); return; }
        items.forEach(function (t) {
          var row = el("div", "connRow"); row.setAttribute("data-slug", t.slug);
          var info = el("div", "connInfo"); info.appendChild(el("strong", null, t.name)); info.appendChild(el("small", null, t.noAuth ? "No sign-in needed." : ""));
          row.appendChild(info);
          var right = el("div", "connRight"), tag = el("span", "connPill ok", "Connected"); tag.hidden = true;
          right.appendChild(tag); if (!t.noAuth) right.appendChild(connectBtn(t.slug, "Connect"));
          row.appendChild(right); o.results.appendChild(row);
        });
        markResults();
      }).catch(function (e) { o.results.textContent = ""; o.results.appendChild(el("p", "connNote", e.message)); });
    }
    o.searchBtn.addEventListener("click", search);
    o.search.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); search(); } });
    A.on("connections", function () { if (o.isOpen()) load(false); });

    return { open: function () { o.results.textContent = ""; return load(true); }, refresh: function () { return load(true); }, close: stopPoll };
  }
  window.AtlasConnections = { mount: mount };
})();
