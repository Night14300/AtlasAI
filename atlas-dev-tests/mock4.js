// Fake Ollama for phone calls and Talk mode. Logs whether the model was told it is being heard out loud.
const fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock4.log";

fakeOllama({
  onChat(b, c) { fs.appendFileSync(LOG, JSON.stringify({ stream: !!b.stream, model: b.model, spoken: /talking to you out loud/.test(c.sys), onCall: /live phone call/.test(c.sys), user: c.u.slice(0, 80) }) + "\n"); },
  once(b, c) { return /goodbye/i.test(c.u) ? "Goodbye Quinn." : "I hear you clearly, Quinn, and this answer is long enough to talk over it."; },
  stream(b, c) { c.say("Sure, I heard you. That sounds good to me."); }
});
