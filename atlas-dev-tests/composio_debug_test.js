// One fresh conversation per request, to see what the model does with change requests. Run: bash sandbox.sh composio_debug_run.sh
const http = require("http"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body) { return new Promise((res, rej) => { const r = http.request({ host: "127.0.0.1", port: 3122, path, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ json: j }); }); }); r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end(); }); }
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(300); } return null; }
(async () => {
  await until(async () => { const s = (await req("GET", "/api/composio/status")).json; return s && s.refreshedAt; }, 60000);
  await until(async () => (await req("GET", "/api/state")).json.online, 30000);
  for (const q of (process.env.QS || "").split("|").filter(Boolean)) {
    await req("POST", "/api/clear", {});
    const n0 = (await req("GET", "/api/history")).json.messages.length;
    await req("POST", "/api/send", { text: q });
    await until(async () => !(await req("GET", "/api/state")).json.busy && (await req("GET", "/api/history")).json.messages.length > n0 + 1, 240000);
    const h = (await req("GET", "/api/history")).json.messages;
    console.log("Q: " + q + "\nA: " + (h[h.length - 1].text || "").replace(/\s+/g, " ").slice(0, 300) + "\n");
  }
  process.exit(0);
})();
