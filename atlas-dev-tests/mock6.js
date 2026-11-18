// Fake Ollama for real-restaurant call tests: decides what Atlas does after each thing the host says.
const fakeOllama = require("./mock_base");

function decide(host) {
  const d = (status, say, extra) => JSON.stringify(Object.assign({ say: say || "", status, time: "", held: false, note: "" }, extra || {}));
  if (/credit card|deposit/i.test(host)) return d("needs_quinn", "", { note: "a credit card deposit" });
  if (/confirmed|all set|booked,|noted/i.test(host) && !/fully booked/i.test(host)) return d("booked", "Thank you so much. Goodbye.");
  if (/can't hold/i.test(host) || /7:30/.test(host)) return d("alternative", "", { time: "7:30 PM" });
  if (/fully booked|nothing else/i.test(host)) return d("unavailable");
  if (/we have a table/i.test(host)) return d("continue", "Great, please book it under Quinn.");
  return d("continue", "Sure.");
}

fakeOllama({
  once(b, c) { return b.format && b.format.properties && b.format.properties.say ? decide(c.lastText) : "ok"; },
  stream(b, c) {
    if (c.last.role === "tool") return c.say("RESULT: " + c.lastText.replace(/\s+/g, " ").slice(0, 300));
    if (/TOOLGUESS/.test(c.u)) return c.call("book_restaurant", { restaurant: "Guess Grill", when: "Friday 7 PM", party_size: 2, phone: "+19515559999" });
    if (/TOOLTYPED/.test(c.u)) return c.call("book_restaurant", { restaurant: "Typed Cafe", when: "Friday 7 PM", party_size: 2, phone: "951-555-0166" });
    c.say("ok");
  }
});
