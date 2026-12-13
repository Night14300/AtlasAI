// Fake Ollama for the Full access step-limit tests. The user's message picks the behaviour:
//   "long task N"  calls note_list with a new page each step, then answers after N steps
//   "same call"    makes the exact same call every step
//   "endless"      never stops calling (for the Stop button)
// With no tools offered it gives a final answer. Every chat call is logged to mock13.log.
const fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock13.log", steps = {};

fakeOllama({
  stream(b, c) {
    // The person's message, not one of Atlas's own mid-task SYSTEM notes.
    const real = [...c.msgs].reverse().find((m) => m.role === "user" && !/^SYSTEM NOTE/.test(String(m.content || "")));
    const u = String((real || {}).content || ""), n =(steps[u] = (steps[u] || 0) + 1), tools = (b.tools || []).length;
    const trimmed = c.msgs.some((m) => /oldest steps were removed/.test(String(m.content || "")));
    const told = c.msgs.some((m) => /exact call \d+ times in a row/.test(String(m.content || "")));
    fs.appendFileSync(LOG, JSON.stringify({ u, n, tools, msgs: c.msgs.length, trimmed, told, full: /FULL ACCESS MODE is on/.test(c.sys), nolimit: /no limit on steps/.test(c.sys) }) + "\n");
    if (!tools) return c.say("Final answer without tools after " + (n - 1) + " steps.");
    const m = /long task (\d+)/.exec(u);
    if (m) { if (n > Number(m[1])) return c.say("Finished after " + (n - 1) + " steps."); return c.call("note_list", { page: n }); }
    if (/same call/.test(u)) return c.call("note_list", {});
    if (/endless/.test(u)) return c.call("note_search", { query: "step " + n });
    c.say("ok");
  }
});
