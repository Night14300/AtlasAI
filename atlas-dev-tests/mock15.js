// Fake Ollama for the Mission Control, Memory map and Board tabs. Logs each one-shot call's kind to mock15.log.
const fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock15.log";
const log = (o) => fs.appendFileSync(LOG, JSON.stringify(o) + "\n");

fakeOllama({
  once(b, c) {
    const props = (b.format && b.format.properties && b.format.properties.items && b.format.properties.items.items && b.format.properties.items.items.properties) || {};
    if (props.important) { // board: judge emails
      const items = c.u.split(/\n\n/).map((block, i) => {
        const imp = /client\.example|bank\.example/.test(block), high = /bank\.example/.test(block);
        return { n: i + 1, important: imp, urgency: high ? "high" : "normal", why: imp ? (high ? "Payment due today" : "Client needs an answer") : "Newsletter" };
      });
      log({ kind: "judge", count: items.length });
      return JSON.stringify({ items });
    }
    if (props.category) { // memory map: sort
      const items = c.u.split("\n").map((l) => { const n = parseInt(l, 10); return { n, category: /sister|mom/i.test(l) ? "People" : /coffee|dark mode/i.test(l) ? "Preferences" : "Other" }; });
      log({ kind: "sort", count: items.length });
      return JSON.stringify({ items });
    }
    if (/You write email replies/.test(c.sys)) {
      const brief = (c.u.split("(what the reply must say)\n")[1] || "").trim();
      log({ kind: "draft", brief, sawEmail: /signed contract by Friday/.test(c.u) });
      return "Hi Dana,\n\nThanks for reaching out. " + brief.charAt(0).toUpperCase() + brief.slice(1) + ".\n\nBest,\nQuinn";
    }
    log({ kind: "other", sys: c.sys.slice(0, 80) });
    return "{}";
  },
  stream(b, c) {
    if (/WORK SESSION/.test(c.sys)) {
      log({ kind: "session", goal: (c.u.match(/WORK SESSION GOAL: ([^\n]*)/) || [])[1] || "" });
      if (c.last.role === "tool") return c.say("Wrapping up.");
      return c.call("session_done", { report: "Finished the task. Here is the full report with enough detail to pass the length check." });
    }
    c.say("ok");
  }
});
