/* Attachments for the composer: pick, paste or drop files, shrink photos, upload them, show them as small chips.
   Also draws the attachments inside chat messages. Uses only textContent for anything that came from a file name. */
(function () {
  "use strict";
  var MAX_FILES = 6, MAX_SIDE = 1568;
  var ACCEPT = "image/*,.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.html,.htm,.log,.js,.mjs,.ts,.tsx,.jsx,.py,.java,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.sh,.bat,.ps1,.sql,.yaml,.yml,.toml,.ini,.cfg,.css,.tex,.srt,.ics,.vcf";

  function human(n) { return n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
  function isImage(f) { return /^image\/(png|jpe?g|gif|webp)$/i.test(f.type || "") || /\.(png|jpe?g|gif|webp)$/i.test(f.name || ""); }

  // Photos straight off a phone are huge. Shrink them: faster to send, and the model doesn't need more detail.
  function shrink(file) {
    if (!isImage(file) || /gif$/i.test(file.type) || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var w = bmp.width, h = bmp.height, k = Math.min(1, MAX_SIDE / Math.max(w, h));
      if (k === 1 && file.size < 1500000) { if (bmp.close) bmp.close(); return file; }
      var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      return new Promise(function (res) {
        c.toBlob(function (b) { res(b ? new File([b], (file.name || "photo").replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" }) : file); }, "image/jpeg", 0.86);
      });
    }).catch(function () { return file; });
  }

  function upload(file) {
    return fetch("/api/upload", { method: "POST", headers: { "X-Filename": encodeURIComponent(file.name || "file"), "Content-Type": file.type || "application/octet-stream" }, body: file })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || ("Upload failed (" + r.status + ")"));
          return j.file;
        });
      });
  }

  function chipFor(it, onRemove) {
    var c = document.createElement("div"); c.className = "att" + (it.state === "err" ? " bad" : "");
    if (it.preview) { var im = document.createElement("img"); im.src = it.preview; im.alt = ""; c.appendChild(im); }
    else { var ic = document.createElement("span"); ic.className = "ico"; ic.textContent = (/\.([a-z0-9]{1,4})$/i.exec(it.name) || [0, "file"])[1].toUpperCase(); c.appendChild(ic); }
    var tx = document.createElement("div"); tx.className = "t";
    var n = document.createElement("div"); n.className = "n"; n.textContent = it.name; tx.appendChild(n);
    var s = document.createElement("div"); s.className = "s";
    s.textContent = it.state === "up" ? "Uploading..." : it.state === "err" ? it.msg : human(it.size);
    tx.appendChild(s); c.appendChild(tx);
    var x = document.createElement("button"); x.type = "button"; x.className = "x"; x.setAttribute("aria-label", "Remove " + it.name); x.textContent = "×";
    x.addEventListener("click", onRemove); c.appendChild(x);
    return c;
  }

  window.AtlasAttach = {
    ACCEPT: ACCEPT,
    upload: function (f) { return shrink(f).then(upload); }, // one file, without the composer (the Sandbox's own pictures)
    mount: function (o) {
      var items = [], seq = 0;
      o.input.accept = ACCEPT; o.input.multiple = true;
      function draw() {
        o.tray.innerHTML = ""; o.tray.hidden = !items.length;
        items.forEach(function (it) { o.tray.appendChild(chipFor(it, function () { remove(it); })); });
        if (o.onChange) o.onChange();
      }
      function remove(it) { items = items.filter(function (x) { return x !== it; }); if (it.preview) URL.revokeObjectURL(it.preview); draw(); }
      function add(list) {
        Array.prototype.slice.call(list || []).forEach(function (f) {
          if (items.length >= MAX_FILES) { if (o.onError) o.onError("You can attach up to " + MAX_FILES + " files to one message."); return; }
          var it = { key: ++seq, name: f.name || (isImage(f) ? "photo.jpg" : "file"), size: f.size, state: "up", preview: isImage(f) && !/gif/i.test(f.type) ? URL.createObjectURL(f) : null };
          items.push(it); draw();
          shrink(f).then(function (g) { it.size = g.size; return upload(g); })
            .then(function (pub) { it.state = "ok"; it.file = pub; it.name = pub.name; it.size = pub.size; draw(); })
            .catch(function (e) { it.state = "err"; it.msg = e.message; draw(); if (o.onError) o.onError(e.message); });
        });
      }
      o.button.addEventListener("click", function () { o.input.click(); });
      o.input.addEventListener("change", function () { add(o.input.files); o.input.value = ""; });
      return {
        add: add,
        ids: function () { return items.filter(function (x) { return x.state === "ok"; }).map(function (x) { return x.file.id; }); },
        busy: function () { return items.some(function (x) { return x.state === "up"; }); },
        count: function () { return items.length; },
        clear: function () { items.forEach(function (x) { if (x.preview) URL.revokeObjectURL(x.preview); }); items = []; draw(); },
        dropFailed: function () { items = items.filter(function (x) { return x.state !== "err"; }); draw(); }
      };
    },
    // Draws the attachments of one chat message into `box`.
    render: function (files, box) {
      if (!files || !files.length) return;
      var row = document.createElement("div"); row.className = "atts";
      files.forEach(function (f) {
        var a = document.createElement("a"); a.href = "/api/file/" + encodeURIComponent(f.id); a.target = "_blank"; a.rel = "noopener";
        if (f.kind === "image") {
          a.className = "att-img"; var im = document.createElement("img"); im.loading = "lazy"; im.alt = f.name; im.src = a.href; a.appendChild(im);
        } else { a.className = "att-file"; a.textContent = f.name; }
        row.appendChild(a);
      });
      box.appendChild(row);
    }
  };
})();
