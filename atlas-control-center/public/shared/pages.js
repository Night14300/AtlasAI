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
  // CAD parts (msg.cad): preview images, the named dimensions, and downloads of the .scad and .stl from the workspace.
  function fileUrl(p, dl) { return "/api/code/file?path=" + encodeURIComponent(p) + (dl ? "&download=1" : ""); }
  function cadCard(c) {
    var box = el("div", "pagecard cadcard");
    var head = el("div", "pc-head");
    head.appendChild(el("span", "pc-title", c.name || "Part"));
    head.appendChild(el("span", "pc-meta", (c.matches ? "checked" : "check found issues") + (c.rounds ? " · " + c.rounds + " round(s)" : "")));
    box.appendChild(head);
    var row = el("div", "cad-views");
    (c.previews || []).forEach(function (p) {
      var a = el("a", "cad-view"); a.href = fileUrl(p); a.target = "_blank"; a.rel = "noopener";
      var img = el("img"); img.loading = "lazy"; img.alt = "Preview of " + (c.name || "the part"); img.src = fileUrl(p); a.appendChild(img); row.appendChild(a);
    });
    if (row.firstChild) box.appendChild(row);
    if (c.parameters && c.parameters.length) {
      var t = el("div", "cad-params");
      c.parameters.slice(0, 24).forEach(function (p) { t.appendChild(el("div", "cad-param", p.name + " = " + p.value + " mm" + (p.meaning ? " (" + p.meaning + ")" : ""))); });
      box.appendChild(t);
    }
    if (c.problems && c.problems.length) box.appendChild(el("div", "pc-meta", "Still visible: " + c.problems.join("; ")));
    var bar = el("div", "pc-bar");
    if (c.scad) { var s = el("a", "pc-btn", "Download .scad"); s.href = fileUrl(c.scad, true); s.setAttribute("download", ""); bar.appendChild(s); }
    if (c.stl) { var st = el("a", "pc-btn", "Download .stl"); st.href = fileUrl(c.stl, true); st.setAttribute("download", ""); bar.appendChild(st); }
    box.appendChild(bar);
    return box;
  }
  window.AtlasCad = {
    render: function (list, wrap) { (list || []).forEach(function (c) { if (c && c.scad && /^cad\//.test(c.scad)) wrap.appendChild(cadCard(c)); }); }
  };
  window.AtlasPages = {
    render: function (pages, wrap) {
      (pages || []).forEach(function (p) { if (p && /^[0-9a-f]{16}$/.test(p.id)) wrap.appendChild(card(p)); });
    }
  };
})();
