// Fake Ollama for the notification manager and restart tests. /watchdog-health can be switched to fail.
const fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock12.log";
let healthy = true;
const tomorrow = () => { const d = new Date(Date.now() + 86400000); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const blank = { reason: "test", message: "", title: "", due: "", start: "", minutes: 0 };
const reply = (o) => JSON.stringify(Object.assign({}, blank, o));

fakeOllama({
  extra(url, b, r) {
    if (url === "/watchdog-health") { r.statusCode = healthy ? 200 : 500; r.end("x"); return true; }
    if (url === "/watchdog-fail") { healthy = false; r.end("ok"); return true; }
    if (url === "/watchdog-ok") { healthy = true; r.end("ok"); return true; }
    return false;
  },
  onChat(b, c) { if (/You sort one phone notification/.test(c.sys)) fs.appendFileSync(LOG, JSON.stringify({ tools: b.tools || null, stream: !!b.stream, sys: c.sys, user: c.u }) + "\n"); },
  once(b, c) {
    const t = c.u;
    if (/garbage reply/.test(t)) return "this is not json";
    if (/unknown action/.test(t)) return reply({ action: "email" });
    if (/old appointment/.test(t)) return reply({ action: "calendar", title: "Old", start: "2001-01-01 09:00", minutes: 30 });
    if (/spam|limited offer/i.test(t)) return reply({ action: "clear", reason: "Marketing" });
    if (/dentist/i.test(t)) return reply({ action: "calendar", title: "Dentist", start: tomorrow() + " 15:00", minutes: 45 });
    if (/no date task/i.test(t)) return reply({ action: "todo", title: "Call plumber" });
    if (/asap task/i.test(t)) return reply({ action: "todo", title: "Order medicine", due: "as soon as possible" });
    if (/odd date task/i.test(t)) return reply({ action: "todo", title: "Odd task", due: "xyz day" });
    if (/dry cleaning/i.test(t)) return reply({ action: "todo", title: "Pick up dry cleaning", due: "tomorrow 5pm" });
    if (/buy milk/i.test(t)) return reply({ action: "todo", title: "Buy milk", due: "tomorrow 5pm" });
    if (/free for|call me/i.test(t)) return reply({ action: "ask", message: "Sam wants to know if you are free." });
    return reply({ action: "ignore", reason: "Promotion" });
  },
  stream(b, c) { c.say("ok"); }
});
