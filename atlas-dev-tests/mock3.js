// Fake Ollama plus a fake search engine and fake websites, for the web tools.
// The sites answer on 127.0.0.1, .2 and .3 so the restaurant lookup sees three different hosts.
const http = require("http"), fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock3.log", PORT = 4555;

const PAGES = {
  "/a": "<title>Panera Bread Juniper Flats</title><p>Call (951) 555-0142.</p><p>100 Main St, Juniper Flats, CA 90000</p><p>Mon-Fri 7am - 9pm</p>",
  "/b": "<title>Panera listing</title><p>Phone: 951-555-0142</p><p>100 Main St, Juniper Flats, CA 90000</p>",
  "/c": "<title>Panera company</title><p>Customer care 800-555-0199. Old number (951) 555-0177.</p>",
  "/pizza": "<title>Best pizza</title><script>hidden()</script><p>Tony's has the best pizza in town.</p>"
};
const row = (url, title, snippet) => '<div class="result"><a class="result__a" href="' + url + '">' + title + '</a><a class="result__snippet">' + snippet + "</a></div>";
function results(q) {
  if (/panera|restaurant/i.test(q)) return row("http://127.0.0.1:" + PORT + "/a", "Panera Bread Juniper Flats", "Official page") + row("http://127.0.0.2:" + PORT + "/b", "Panera listing", "Directory") + row("http://127.0.0.3:" + PORT + "/c", "Panera company", "Corporate");
  return row("http://127.0.0.1:" + PORT + "/pizza", "Best pizza", "Tony's has the best pizza in town.");
}
const site = http.createServer((q, r) => {
  let d = ""; q.on("data", (c) => (d += c)); q.on("end", () => {
    r.setHeader("Content-Type", "text/html; charset=utf-8");
    if (q.url.indexOf("/html") === 0) return r.end("<html><body>" + results(new URLSearchParams(d).get("q") || "") + "</body></html>");
    if (PAGES[q.url]) return r.end("<html><head>" + PAGES[q.url].replace(/<p>[\s\S]*/, "") + "</head><body>" + PAGES[q.url] + "</body></html>");
    r.statusCode = 404; r.end("not found");
  });
});
site.on("error", () => {});
site.listen(PORT, "127.0.0.1");
["127.0.0.2", "127.0.0.3"].forEach((h) => { const s = http.createServer((q, r) => site.emit("request", q, r)); s.on("error", () => {}); s.listen(PORT, h); });

let n = 0;
fakeOllama({
  onChat(b) { fs.appendFileSync(LOG, JSON.stringify((b.tools || []).map((t) => t.function.name)) + "\n"); },
  stream(b, c) {
    if (/^loop/.test(c.u)) return (b.tools || []).length ? c.call("web_search", { query: "loop " + ++n }) : c.say("I stopped searching.");
    if (c.last.role === "tool") return c.say("From the web: " + c.lastText.replace(/\s+/g, " ").slice(0, 300));
    if (/search pizza/.test(c.u)) return c.call("web_search", { query: "best pizza" });
    if (/readit/.test(c.u)) return c.call("read_page", { url: "http://127.0.0.1:" + PORT + "/pizza" });
    if (/textjson/.test(c.u)) return c.raw(JSON.stringify({ name: "web_search", arguments: { query: "best pizza" } }));
    if (/findit/.test(c.u)) return c.call("find_restaurant", { name: "Panera Bread", city: "Juniper Flats, CA" });
    c.say("Hello.");
  }
});
