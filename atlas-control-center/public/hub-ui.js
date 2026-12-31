/* Atlas Hub in the control center's Connections tab (README 87): switch each service between Composio and Atlas's own
   connector, paste a token or key (sent once to the PC, encrypted there, never shown again), sign in with Google, and see
   which key exchange each connection used. The phone never gets this panel: the server only answers it on the PC. */
(function () {
  "use strict";
  var A = window.AtlasClient;
  var STATE = { active: ["Signed in", "ok"], expired: ["Expired", "bad"], "not connected": ["Not signed in", ""] };
  var TIER = { green: "reads", yellow: "changes your own data", red: "needs your approval" };
  var PASTE = { todoist_token: "Todoist API token (Todoist: Settings > Integrations > Developer)", google_maps_key: "Google Maps API key (Routes API)", github_token: "GitHub fine-grained token (GitHub: Settings > Developer settings > Personal access tokens)" };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(label, fn) { var b = el("button", "ghost", label); b.type = "button"; b.addEventListener("click", function () { fn(b); }); return b; }

  function mount(box) {
    var status = el("p", "note"); status.setAttribute("role", "status");
    var backup = el("div", "connRow hubRow hubBackup"), list = el("div", "connList"), google = el("div", "stack"), pq = el("p", "note");
    box.textContent = "";
    box.appendChild(el("h2", null, "Atlas Hub"));
    box.appendChild(el("p", "note", "Atlas's own connections, without Composio and without its call limit. Switch one service at a time; the other stays on Composio until you switch it too. Sign-ins are encrypted on this PC (Windows DPAPI) and never leave it except to the service itself."));
    box.appendChild(status); box.appendChild(backup); box.appendChild(list); box.appendChild(google); box.appendChild(pq);

    function post(path, body, msg) {
      status.textContent = msg || "Saving...";
      return A.api(path, { body: body }).then(function (v) { status.textContent = "Saved."; if (v && v.services) render(v); return v; })
        .catch(function (e) { status.textContent = e.message; throw e; });
    }
    function secretRow(name, label) {
      var row = el("div", "row"), inp = el("input");
      inp.type = "password"; inp.autocomplete = "off"; inp.placeholder = label; inp.setAttribute("aria-label", label); inp.maxLength = 220;
      row.appendChild(inp);
      row.appendChild(btn("Save", function () { var v = inp.value.trim(); if (!v) return; post("/api/hub/secret", { name: name, value: v }).then(function () { inp.value = ""; }, function () {}); }));
      return row;
    }
    function render(v) {
      list.textContent = ""; google.textContent = ""; backup.textContent = "";
      var bInfo = el("div", "connInfo"), bRight = el("div", "connRight");
      bInfo.appendChild(el("strong", null, "Composio backup"));
      bInfo.appendChild(el("small", null, v.backup ? "On: every service runs through Composio, with Composio's call limit. Turn it off to put each service back on its own choice below." : "Off. If Atlas Hub has trouble, turn this on to send every service through Composio at once. Each service's own choice is kept for when you turn it off."));
      bRight.appendChild(el("span", "connPill " + (v.backup ? "bad" : "ok"), v.backup ? "All on Composio" : "Off"));
      bRight.appendChild(btn(v.backup ? "Back to my choices" : "Switch all to Composio", function () { post("/api/hub/backup", { on: !v.backup }, "Switching..."); }));
      backup.appendChild(bInfo); backup.appendChild(bRight);
      v.services.forEach(function (s) {
        var row = el("div", "connRow hubRow"), info = el("div", "connInfo"), right = el("div", "connRight");
        info.appendChild(el("strong", null, s.name));
        info.appendChild(el("small", null, s.about));
        info.appendChild(el("small", "connLegacy", s.hubOnly ? "Only through Atlas Hub. Before signing in, switch on the Google Docs API in your Google Cloud project (README section 103)." : v.backup ? "Runs through Composio for now (backup switch). Its own choice: " + (s.own === "hub" ? "Atlas Hub." : "Composio.") : s.mode === "hub" ? "Runs through Atlas Hub." : "Runs through Composio. Switch when it is signed in here."));
        var det = el("details"), sum = el("summary", null, "What Atlas can do (" + s.actions.length + ")");
        det.appendChild(sum);
        s.actions.forEach(function (a) { det.appendChild(el("small", null, a.name + ": " + (TIER[a.tier] || a.tier))); });
        info.appendChild(det);
        if ((s.auth === "token" || s.auth === "key") && s.secret && s.state !== "active") info.appendChild(secretRow(s.secret, PASTE[s.secret] || s.name + " token"));
        if (s.auth === "spotify") { // README 94: a Spotify developer app's client ID (PKCE, no secret)
          info.appendChild(el("small", null, (v.spotifyClient ? "Client ID saved. " : "First make an app at developer.spotify.com (Dashboard > Create app, Web API) with this Redirect URI: ") + v.spotifyRedirect + (v.spotifyClient ? "" : " Then paste its Client ID here:")));
          if (s.state !== "active") info.appendChild(secretRow("spotify_client_id", v.spotifyClient ? "Paste a new Spotify client ID to replace it" : "Spotify client ID (32 letters and numbers)"));
        }
        var st = STATE[s.state] || [s.state, ""];
        right.appendChild(el("span", "connPill " + st[1], st[0]));
        if ((s.auth === "google" || (s.auth === "spotify" && v.spotifyClient)) && s.state !== "active") right.appendChild(btn(s.auth === "spotify" ? "Sign in with Spotify" : "Sign in with Google", function (b) {
          var w = null; try { w = window.open("", "_blank"); } catch (e) { w = null; }
          b.disabled = true;
          A.api("/api/hub/connect", { body: { toolkit: s.toolkit } }).then(function (r) {
            b.disabled = false;
            if (w && !w.closed) { try { w.opener = null; w.location.href = r.url; } catch (e) { w = null; } }
            if (!w) window.location.assign(r.url);
            status.textContent = "Finish signing in on " + (s.auth === "spotify" ? "Spotify" : "Google") + "'s page, then press Check again here.";
          }).catch(function (e) { b.disabled = false; if (w) try { w.close(); } catch (x) { /* ignore */ } status.textContent = e.message; });
        }));
        if (s.state !== "not connected") right.appendChild(btn("Sign out", function () { if (window.confirm("Sign " + s.name + " out of Atlas Hub? Atlas forgets its sign-in" + (s.auth === "google" ? " and asks Google to cancel it." : s.auth === "spotify" ? ". To cancel it at Spotify too, remove the app at spotify.com/account/apps." : "."))) post("/api/hub/disconnect", { toolkit: s.toolkit }, "Signing out..."); }));
        var sw = btn(s.own === "hub" ? "Use Composio" : "Use Atlas Hub", function () { post("/api/hub/mode", { toolkit: s.toolkit, mode: s.own === "hub" ? "composio" : "hub" }, "Switching..."); });
        sw.disabled = !!v.backup; if (v.backup) sw.title = "Turn the Composio backup off first."; if (!s.hubOnly) right.appendChild(sw);
        row.appendChild(info); row.appendChild(right); list.appendChild(row);
      });
      google.appendChild(el("p", "note", v.googleClient ? "Google client: saved. (Gmail and Calendar sign in with it. To replace it, paste new values.)" : "Gmail, Calendar and Maps need a Google Cloud project first (README section 87). Paste its OAuth client ID and secret here:"));
      google.appendChild(secretRow("google_client_id", "Google OAuth client ID (ends in .apps.googleusercontent.com)"));
      google.appendChild(secretRow("google_client_secret", "Google OAuth client secret"));
      var hosts = Object.keys(v.pq || {});
      pq.textContent = (v.requirePQ ? "Post-quantum required. " : "") + (hosts.length ? "Key exchange of the latest connections: " + hosts.map(function (h) { return h + " " + (v.pq[h] === v.pqGroup ? "post-quantum (" + v.pqGroup + ")" : v.pq[h]); }).join("; ") + "." : "No Hub connections made yet since Atlas started.");
    }
    function load() { return A.api("/api/hub").then(function (v) { status.textContent = ""; render(v); }).catch(function (e) { status.textContent = e.message; }); }
    return { load: load };
  }
  window.AtlasHubUI = { mount: mount };
})();
