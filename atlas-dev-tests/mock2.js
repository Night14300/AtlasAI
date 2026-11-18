// Fake Ollama for notifications, voice and practice reservations (it also plays the simulated restaurant).
const fakeOllama = require("./mock_base");

function host(sys, last) {
  if (/cancelling the held table/.test(sys)) return "No problem, the table is released.";
  if (/still available\. Confirm the reservation/.test(sys)) return "You're all set, confirmed. We look forward to seeing you.";
  if (/given to someone else/.test(sys)) return "Sorry, that table has gone to someone else.";
  if (/completely booked/.test(sys)) return "Sorry, we're fully booked that whole day.";
  if (/\bhold\b/i.test(last)) return /never hold tables/.test(sys) ? "Sorry, we can't hold tables over the phone." : "Sure, I can hold it for 15 minutes.";
  const alt = /you have (\d{1,2}:\d{2} [AP]M) and/.exec(sys);
  if (alt) return "We're full then, but how about " + alt[1] + " instead?";
  return "Yes, that time is available.";
}
function classify(u) {
  const lines = u.split("\n").filter((l) => /^Host: /.test(l)), s = (lines.pop() || "").slice(6);
  const time = (/\b\d{1,2}(?::\d{2})?\s*[AP]M\b/i.exec(s) || [""])[0];
  const held = /hold it/i.test(s) && !/can't/i.test(s);
  let outcome = "other";
  if (/confirmed|all set/i.test(s)) outcome = "confirmed";
  else if (/fully booked|gone to someone/i.test(s)) outcome = "unavailable";
  else if (/how about|instead/i.test(s)) outcome = "alternative";
  else if (/available|hold/i.test(s)) outcome = "available";
  return JSON.stringify({ outcome, time, held });
}

fakeOllama({
  once(b, c) {
    if (/You classify one phone reply/.test(c.sys)) return classify(c.u);
    if (/You are the host answering/.test(c.sys)) return host(c.sys, c.lastText);
    if (/phoning a restaurant/.test(c.sys)) return "Thanks, could you hold it briefly?";
    return "ok";
  },
  stream(b, c) {
    if (c.last.role === "tool") return c.say("Done. " + c.lastText.replace(/\s+/g, " ").slice(0, 200));
    if (/remind8 me/.test(c.u)) return c.call("remind_me", { message: "Call the bank", at: "8:30 PM" });
    if (/remind me/.test(c.u)) return c.call("remind_me", { message: "Stretch", minutes: 0.05 });
    if (/notify me/.test(c.u)) return c.call("notify_user", { message: "Dinner is ready" });
    if (/question for me/.test(c.u)) return c.call("ask_user", { question: "Pizza tonight?", options: ["Yes", "No"] });
    if (/book Nobu/.test(c.u)) return c.call("book_restaurant", { restaurant: "Nobu", when: "Friday 7:30 PM", party_size: 2 });
    c.say("Hello there. This is a second sentence.");
  }
});
