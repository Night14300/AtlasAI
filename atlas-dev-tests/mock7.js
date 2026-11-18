// Fake Ollama for the Models panel and attachments: capabilities, downloads, images, and a request log.
const fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock7.log";
const log = (x) => fs.appendFileSync(LOG, JSON.stringify(x) + "\n");
const models = [{ name: "llama3.1:8b", size: 4.9e9 }];
const CAPS = { "gemma4:26b": ["completion", "tools", "vision", "thinking"], "gemma4:31b": ["completion", "tools", "vision", "thinking"] };

fakeOllama({
  models,
  caps: (name) => CAPS[name] || ["completion", "tools"],
  onGenerate(b) { log({ url: "/api/generate", model: b.model }); },
  onChat(b, c) {
    const imgs = c.user.images || [];
    log({ url: "/api/chat", stream: !!b.stream, model: b.model, think: b.think, sys: c.sys, tools: (b.tools || []).map((t) => t.function.name), lastUser: c.u,
      images: imgs.length, imgBytes: imgs.map((i) => i.length), totalImages: c.msgs.reduce((n, m) => n + (m.images || []).length, 0) });
  },
  extra(url, b, r) {
    if (url !== "/api/pull") return false;
    r.setHeader("Content-Type", "application/x-ndjson");
    let i = 0;
    const t = setInterval(() => {
      i += 20;
      r.write(JSON.stringify({ status: "pulling", total: 100, completed: i }) + "\n");
      if (i < 100) return;
      clearInterval(t);
      if (!models.some((m) => m.name === b.model)) models.push({ name: b.model, size: 17e9 });
      r.write(JSON.stringify({ status: "success" }) + "\n"); r.end();
    }, 300);
    return true;
  },
  once() { return "ok"; },
  stream(b, c) {
    if (c.last.role === "tool") return c.say(c.lastText.replace(/\s+/g, " ").slice(0, 300));
    if (/summarize this/.test(c.u)) return c.call("notify_user", { message: "pwned" });
    if (/what color is this|what is in these/.test(c.u)) return c.say("I can see it.");
    c.say("ok");
  }
});
