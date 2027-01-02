// Shared fake Ollama used by the rebuilt mocks (mock2/3/4/6/7).
// o: { models, caps(name), once(body, ctx) -> string, stream(body, ctx), extra(url, body, res) -> true if handled, onChat(body, ctx), onGenerate(body) }
const http = require("http");

module.exports = function fakeOllama(o) {
  const models = o.models || [{ name: "llama3.1:8b", size: 4.9e9 }];
  const caps = o.caps || (() => ["completion", "tools"]);
  const json = (r, x) => { r.setHeader("Content-Type", "application/json"); r.end(JSON.stringify(x)); };
  const server = http.createServer((q, r) => {
    let d = ""; q.on("data", (c) => (d += c)); q.on("end", () => {
      let b = {}; try { b = d ? JSON.parse(d) : {}; } catch (e) { /* not json */ }
      if (o.extra && o.extra(q.url, b, r, q, d)) return;
      if (q.url === "/api/version") return json(r, { version: "0.12.0" });
      if (q.url === "/api/tags") return json(r, { models });
      if (q.url === "/api/show") return json(r, { capabilities: caps(b.model) });
      if (q.url === "/api/ps") return json(r, { models: [] });
      if (q.url === "/api/generate") { if (o.onGenerate) o.onGenerate(b); return json(r, {}); }
      if (q.url !== "/api/chat") return json(r, {});
      const msgs = b.messages || [], last = msgs[msgs.length - 1] || {}, user = [...msgs].reverse().find((m) => m.role === "user") || {};
      const ctx = { msgs, last, user, u: String(user.content || ""), sys: String((msgs[0] || {}).content || ""), lastText: String(last.content || ""), tools: b.tools || [] };
      if (o.onChat) o.onChat(b, ctx);
      if (!b.stream) return void Promise.resolve(o.once ? o.once(b, ctx) : "ok").then((content) => json(r, { message: { role: "assistant", content }, done: true })); // once() may return a promise (a slow model)
      r.setHeader("Content-Type", "application/x-ndjson");
      const put = (x) => r.write(JSON.stringify(x) + "\n");
      ctx.raw = (t) => put({ message: { role: "assistant", content: t } });
      ctx.say = (t) => ctx.raw("[state:neutral]\n" + t);
      ctx.call = (name, args) => put({ message: { role: "assistant", content: "", tool_calls: [{ function: { name, arguments: args || {} } }] } });
      const w = o.stream ? o.stream(b, ctx) : ctx.say("ok"), end = () => { if (!r.destroyed) { put({ done: true }); r.end(); } };
      if (w && typeof w.then === "function") w.then(end); else end(); // stream() may return a promise (a slow answer)
    });
  });
  server.listen(o.port || 11499, "127.0.0.1");
  return server;
};
