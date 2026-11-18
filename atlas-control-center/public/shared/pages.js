/* Shows pages Atlas built, inside chat messages. Each page runs in a locked box (sandboxed frame, no network),
   with Open, Save and Show code. Only textContent is used for anything that came from the model. */
(function () {
  "use strict";
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kb(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1) + " MB"; }

  function card(p) {
    var url = "/api/page/" + encodeURIComponent(p.id);
    var box = el("div", "pagecard");
    var head = el("div", "pc-head");
    head.appendChild(el("span", "pc-title", p.title || "Page"));
    head.appendChild(el("span", "pc-meta", kb(p.size || 0) + (p.model ? " · " + p.model : "")));
    box.appendChild(head);

    var frame = el("iframe", "pc-frame");
    frame.setAttribute("sandbox", "allow-scripts");           // no same-origin access, no forms, no popups, no top navigation
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("title", p.title || "Page");
    frame.loading = "lazy"; frame.src = url;
    box.appendChild(frame);

    var bar = el("div", "pc-bar");
    var open = el("a", "pc-btn", "Open"); open.href = url; open.target = "_blank"; open.rel = "noopener";
    var save = el("a", "pc-btn", "Save"); save.href = url + "?download=1"; save.setAttribute("download", "");
    var code = el("button", "pc-btn", "Show code"); code.type = "button";
    var src = el("pre", "pc-src"); src.hidden = true;
    var loaded = false;
    code.addEventListener("click", function () {
      src.hidden = !src.hidden; code.textContent = src.hidden ? "Show code" : "Hide code";
      if (!src.hidden && !loaded) {
        loaded = true; src.textContent = "Loading...";
        fetch(url + "?source=1", { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.json(); })
          .then(function (j) { src.textContent = j.html || ""; }).catch(function () { src.textContent = "Couldn't load the code."; loaded = false; });
      }
    });
    bar.appendChild(open); bar.appendChild(save); bar.appendChild(code);
    box.appendChild(bar); box.appendChild(src);
    return box;
  }
  window.AtlasPages = {
    render: function (pages, wrap) {
      (pages || []).forEach(function (p) { if (p && /^[0-9a-f]{16}$/.test(p.id)) wrap.appendChild(card(p)); });
    }
  };
})();
