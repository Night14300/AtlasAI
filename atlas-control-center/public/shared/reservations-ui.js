/* Shows Atlas's phone calls as small cards. Tap a card to read the whole call. */
(function () {
  "use strict";
  var A = window.AtlasClient;
  var LABEL = { awaiting_approval: "Needs your OK", looking_up: "Finding number", calling: "On the call", awaiting_you: "Waiting for you", confirming: "Calling back", booked: "Booked", cancelled: "Released", failed: "No table" };
  var LIVE = { looking_up: 1, calling: 1, confirming: 1 };
  window.AtlasReservations = {
    mount: function (el) {
      var open = {};
      function visible(r) { return LIVE[r.status] || r.status === "awaiting_you" || r.status === "awaiting_approval" || Date.now() - r.updated < 30 * 60 * 1000; }
      function render() {
        el.innerHTML = "";
        A.reservations.filter(visible).slice(-2).reverse().forEach(function (r) {
          var card = document.createElement("div"); card.className = "res"; card.dataset.status = r.status;
          card.tabIndex = 0; card.setAttribute("role", "button"); card.setAttribute("aria-expanded", open[r.id] ? "true" : "false");
          var head = document.createElement("div"); head.className = "res-head";
          var t = document.createElement("div"); t.className = "res-title";
          t.textContent = r.restaurant + " \u00b7 " + r.partySize + " \u00b7 " + r.requested;
          var chip = document.createElement("span"); chip.className = "res-chip"; chip.textContent = LABEL[r.status] || r.status;
          head.appendChild(t); head.appendChild(chip); card.appendChild(head);
          var meta = document.createElement("div"); meta.className = "res-meta";
          meta.textContent = (r.simulated ? "Practice call" : "Real call") + (r.phone ? " \u00b7 " + r.phone : "") + (r.notes ? " \u00b7 Notes: " + r.notes : "");
          card.appendChild(meta);
          var lines = open[r.id] ? r.transcript : r.transcript.slice(-1);
          if (lines.length) {
            var box = document.createElement("div"); box.className = "res-lines" + (open[r.id] ? " all" : "");
            lines.forEach(function (l) {
              var p = document.createElement("div"); p.className = "res-line " + l.who;
              var w = document.createElement("b"); w.textContent = l.who === "atlas" ? "Atlas" : "Host";
              p.appendChild(w); p.appendChild(document.createTextNode(" " + l.text)); box.appendChild(p);
            });
            card.appendChild(box);
          }
          function toggle() { open[r.id] = !open[r.id]; render(); }
          card.addEventListener("click", toggle);
          card.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
          el.appendChild(card);
        });
      }
      ["reservation", "reservations"].forEach(function (e) { A.on(e, render); });
      setInterval(render, 60000);
    }
  };
})();
