"use strict";
// Serves ONLY the test page's files (site/) on this PC, read-only, for the glasses web app test. Made-up data only.
// Run: node serve.js   (http://127.0.0.1:3011/glasses-test/)
// Shared publicly (with Quinn's OK) through the existing Tailscale Funnel port:
//   tailscale funnel --bg --https=8443 --set-path=/glasses-test http://127.0.0.1:3011/glasses-test
// and switched off again with:
//   tailscale funnel --https=8443 --set-path=/glasses-test off
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "site"), PREFIX = "/glasses-test", PORT = Number(process.env.PORT) || 3011;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".json": "application/json", ".png": "image/png" };

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  console.log(new Date().toTimeString().slice(0, 8), req.method, u.pathname, (req.headers["user-agent"] || "").slice(0, 90));
  if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
  let p = u.pathname;
  if (p === PREFIX) { res.writeHead(301, { Location: PREFIX + "/" + u.search }); return res.end(); }
  if (!p.startsWith(PREFIX + "/")) { res.writeHead(404); return res.end("Not here"); }
  p = decodeURIComponent(p.slice(PREFIX.length + 1)) || process.env.ROOT_PAGE || "index.html"; // ROOT_PAGE=storage.html for the G1 storage test
  const file = path.resolve(ROOT, p);
  if (!file.startsWith(ROOT + path.sep) || !TYPES[path.extname(file)]) { res.writeHead(404); return res.end("Not here"); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end("Not here"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)], "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(req.method === "HEAD" ? undefined : buf);
  });
}).listen(PORT, "127.0.0.1", () => console.log("glasses web app test on http://127.0.0.1:" + PORT + PREFIX + "/"));
