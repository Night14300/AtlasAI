const http = require("http"), fs = require("fs");
const PORT = 3121, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body, headers) {
  return new Promise((res, rej) => {
    const raw = typeof body === "string";
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: Object.assign(raw ? {} : { "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ status: x.statusCode, body: t, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(raw ? body : JSON.stringify(body)); r.end();
  });
}
const lines = (f) => fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
let token = "", e0;
const inbound = (b, t) => req("POST", "/api/notify/in", b, { "X-Atlas-Token": t === undefined ? token : t });
const cmd = (b) => req("POST", "/api/notify", b);
const view = async () => (await req("GET", "/api/notify")).json;
const pings = async () => (await req("GET", "/api/pings")).json.pings;
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(120); } return null; }
// The panel only lists suggestions waiting for an answer, so check everything else in the full log.
// (Polling data/notify.json instead makes the server's save fail on Windows.)
const stored = async () => (await req("GET", "/api/notify?all=1")).json.history;
const entry = (match) => until(async () => (await stored()).find((e) => match.test(e.title + " " + e.text) && e.state !== "queued" && e.state !== "working"));
const pingFor = (match) => until(async () => (await pings()).find((p) => p.status === "open" && match.test(p.text)));
const answer = (p, choice) => req("POST", "/api/pings/" + p.id + "/answer", { choice });

(async () => {
  let r = await req("POST", "/api/google/connect", {}); const u = new URL(r.json.url);
  await new Promise((res) => http.get("http://127.0.0.1:4999/challenge?c=" + encodeURIComponent(u.searchParams.get("code_challenge")), (x) => { x.resume(); x.on("end", res); }));
  await req("GET", "/google/callback?code=goodcode&state=" + u.searchParams.get("state"));

  r = await inbound({ app: "Messages", title: "Sam", text: "hi" }, "");
  ok("no token is refused", r.status === 401, r.status);
  let v = await view(); ok("starts off with no token", !v.on && !v.hasToken, JSON.stringify(v));
  ok("the phone is told the address", v.endpoint === "https://atlas-test.ts.net/api/notify/in", v.endpoint);
  r = await cmd({ action: "token" }); token = r.json.token;
  ok("creating a token turns it on and shows it once", r.json.on && /^[0-9a-f]{48}$/.test(token) && !(await view()).token);
  await sleep(400); ok("the token is not stored in plain text", !fs.readFileSync("atlas-control-center/data/notify.json", "utf8").includes(token));
  r = await inbound({ app: "Messages", title: "Sam", text: "hi" }, "wrong"); ok("a wrong token is refused", r.status === 401);
  r = await req("GET", "/api/history", null, { "X-Atlas-Token": token, Host: "atlas-test.ts.net", "X-Forwarded-For": "100.64.0.9" }); ok("the token opens nothing else", r.status === 401, r.status);

  r = await inbound({ app: "Instagram", title: "Friend", text: "nice photo" }); ok("any forwarded app is read", r.json.status === "queued", r.body);
  e0 = await entry(/nice photo/); ok("a newly seen app is sorted without being added first", e0 && e0.app === "Instagram" && e0.outcome === "ignore", JSON.stringify(e0));
  for (const [app, title, text, label] of [["Chase Bank", "Balance", "Your balance is low", "banking app"], ["Messages", "Bank", "Your verification code is 123456", "login code"], ["Messages", "G", "482910 is your Google code", "code number"]]) {
    r = await inbound({ app, title, text }); ok(label + " is blocked", r.json.status === "blocked", r.body);
  }
  v = await view();
  ok("blocked content is not kept or sent to the model", !/verification code|482910|low/.test(JSON.stringify(v.log)) && !/verification code|482910|balance/i.test(fs.readFileSync("mock12.log", "utf8")));
  r = await inbound({ app: "Atlas", title: "Atlas", text: "Add to Todoist?" }); ok("Atlas ignores its own notifications", r.json.status === "own notification" && !(await view()).log.some((e) => e.app === "Atlas"), r.body);

  r = await inbound({ app: "Messages", title: "Shop", text: "Big sale today" }); ok("a listed app is queued", r.json.status === "queued", r.body);
  let e = await entry(/Big sale/); ok("a promotion is ignored, with no ping", e && e.outcome === "ignore" && !(await pings()).some((p) => /sale/i.test(p.text)), JSON.stringify(e));
  r = await inbound({ app: "Messages", title: "Shop", text: "Big sale today" }); ok("a repeat is dropped", r.json.status === "duplicate", r.body);
  const waited = (q) => req("POST", "/api/notify/in?wait=8&app=Messages&" + q, "", { "X-Atlas-Token": token });
  r = await waited("title=Shop&text=spam%20limited%20offer"); ok("spam tells the phone to clear it", r.json.decision === "CLEAR", r.body);
  e = await entry(/spam limited offer/); ok("cleared spam is logged, with no ping", e && e.outcome === "clear" && e.action === "cleared" && !(await pings()).some((x) => /limited offer/.test(x.text + (x.detail || ""))), JSON.stringify(e));
  r = await waited("title=Shop&text=spam%20limited%20offer"); ok("a repeat of cleared spam is cleared too", r.json.status === "duplicate" && r.json.decision === "CLEAR", r.body);
  r = await waited("title=News&text=plain%20headline"); ok("an ordinary notification stays", r.json.decision === "KEEP", r.body);
  r = await req("POST", "/api/notify/in?wait=2&app=Chase%20Bank&title=x&text=spam", "", { "X-Atlas-Token": token }); ok("a blocked app is never cleared", r.json.status === "blocked" && r.json.decision === "KEEP", r.body);
  await cmd({ action: "settings", autoClear: false }); r = await waited("title=Shop&text=spam%20second%20offer"); e = await entry(/spam second offer/);
  ok("with clearing off, spam stays", r.json.decision === "KEEP" && e.outcome === "ignore", r.body); ok("changing clearing leaves the manager on", (await view()).on);
  await cmd({ action: "settings", autoClear: true });
  const m = lines("mock12.log").filter((x) => /Big sale|spam|headline/.test(x.user))[0];
  ok("the model gets no tools", m && !m.tools && !m.stream, JSON.stringify(m && m.tools));
  ok("the model is told the text is untrusted", /untrusted/.test(m.sys) && /<notification>/.test(m.user));

  r = await req("POST", "/api/notify/in", '{"app":"Messages","title":"Sam "the man"","text":"Are you free for "dinner"\nFriday?"}', { "X-Atlas-Token": token, "Content-Type": "application/json" });
  ok("broken JSON with quotes still works", r.json.status === "queued", r.body);
  e = await entry(/dinner/); ok("a person asking is noted", e && e.outcome === "ask" && !e.pingId, JSON.stringify(e));
  ok("a note sends no Got it ping", !(await pings()).some((x) => /Got it/.test(x.options.join()) || /dinner|Sam/.test(x.text + (x.detail || ""))));
  ok("a note stays out of the chat", !(await req("GET", "/api/history")).json.messages.some((x) => /Sam|dinner/.test(x.text)));
  ok("ignored, cleared and noted ones are not listed", !(await view()).log.length, JSON.stringify((await view()).log));
  let p;

  r = await req("POST", "/api/notify/in?app=Messages&title=Mom&text=please%20buy%20milk", "", { "X-Atlas-Token": token }); ok("URL parameters work", r.json.status === "queued", r.body);
  p = await pingFor(/Add to Todoist/); ok("a task becomes a suggestion", p && /Buy milk/.test(p.text) && p.options.join() === "Add,Dismiss", JSON.stringify(p));
  ok("the suggestion is marked for the phone only", p && p.fromNotify === true, JSON.stringify(p));
  v = await view(); ok("the waiting suggestion is listed", v.log.length === 1 && v.log[0].outcome === "todo" && v.log[0].proposal.title === "Buy milk", JSON.stringify(v.log));
  ok("nothing is added before approval", !lines("todo_mock.log").some((x) => x.m === "POST"));
  await answer(p, "Add"); await sleep(200);
  ok("an answered suggestion leaves the list", !(await view()).log.length);
  const t = await until(() => lines("todo_mock.log").find((x) => x.m === "POST" && x.p === "/api/v1/tasks")); ok("Add creates the to-do", t && t.b.content === "Buy milk" && t.b.due_string === "tomorrow 5pm", JSON.stringify(t));

  const posted = (title) => until(() => lines("todo_mock.log").filter((x) => x.m === "POST" && x.p === "/api/v1/tasks" && x.b.content === title).slice(-1)[0]);
  await inbound({ app: "Messages", title: "Home", text: "no date task" }); p = await pingFor(/Call plumber/);
  ok("a task with no date is offered for today at 7 PM", p && /due today at 7 PM/.test(p.text), p && p.text); await answer(p, "Add");
  let tk = await posted("Call plumber"); ok("a task with no date is due today at 7pm", tk && tk.b.due_string === "today at 7pm", JSON.stringify(tk));
  await inbound({ app: "Messages", title: "Pharmacy", text: "asap task" }); p = await pingFor(/Order medicine/);
  ok("a vague date is treated as no date", p && /due today at 7 PM/.test(p.text) && !/as soon/.test(p.text), p && p.text); await answer(p, "Add");
  tk = await posted("Order medicine"); ok("the vague task is added for today at 7pm", tk && tk.b.due_string === "today at 7pm", JSON.stringify(tk));
  await inbound({ app: "Messages", title: "Home", text: "odd date task" }); p = await pingFor(/Odd task/); await answer(p, "Add");
  tk = await until(async () => { const l = lines("todo_mock.log").filter((x) => x.m === "POST" && x.b && x.b.content === "Odd task"); return l.length >= 2 ? l : null; });
  ok("a date Todoist rejects falls back to today at 7pm", tk && tk[0].b.due_string === "xyz day" && tk[1].b.due_string === "today at 7pm", JSON.stringify(tk && tk.map((x) => x.b.due_string)));
  ok("the fallback is reported", await until(async () => (await req("GET", "/api/history")).json.messages.some((x) => /Odd task/.test(x.text) && /could not read/.test(x.text))));

  await inbound({ app: "Messages", title: "Clinic", text: "Your dentist visit is tomorrow at 3" });
  p = await pingFor(/Add to your calendar/); ok("an appointment becomes a suggestion", p && /Dentist/.test(p.text), JSON.stringify(p));
  ok("no event is created before approval", !lines("mock_google.log").some((x) => x.cal === "POST"));
  await answer(p, "Dismiss"); await sleep(300); ok("Dismiss creates nothing", !lines("mock_google.log").some((x) => x.cal === "POST"));
  await inbound({ app: "Messages", title: "Clinic", text: "Second dentist visit tomorrow" });
  p = await pingFor(/Add to your calendar/); await answer(p, "Add");
  const c = await until(() => lines("mock_google.log").find((x) => x.cal === "POST")); ok("Add creates the event with no guests", c && c.body.summary === "Dentist" && !c.body.attendees && c.query.sendUpdates === "none", JSON.stringify(c));

  await inbound({ app: "Messages", title: "x", text: "garbage reply" }); e = await entry(/garbage reply/); ok("an unreadable decision is logged, not acted on", e && e.outcome === "failed", JSON.stringify(e));
  await inbound({ app: "Messages", title: "x", text: "unknown action" }); e = await entry(/unknown action/); ok("an action outside the list is refused", e && e.outcome === "failed", JSON.stringify(e));

  r = await req("POST", "/api/send", { text: "activate rest mode" }); await until(async () => (await req("GET", "/api/state")).json.resting);
  const before = lines("mock12.log").length; await inbound({ app: "Messages", title: "Night", text: "late promo" }); await sleep(6000);
  ok("it waits while Atlas rests", lines("mock12.log").length === before && (await req("GET", "/api/state")).json.resting && (await stored()).some((x) => x.state === "queued"), JSON.stringify((await stored()).slice(0, 1)));
  r = await req("POST", "/api/notify/in?wait=1&app=Messages&title=Night&text=late%20spam", "", { "X-Atlas-Token": token }); ok("too slow means the notification stays", r.json.decision === "PENDING", r.body);
  await req("POST", "/api/send", { text: "hello" }); e = await entry(/late promo/); ok("it is sorted after Atlas wakes", e && e.outcome === "ignore", JSON.stringify(e));

  // Six suggestions were pinged above. Notes no longer use up the hourly limit of 8.
  await inbound({ app: "Messages", title: "A", text: "are you free for lunch one" }); await entry(/lunch one/);
  await inbound({ app: "Messages", title: "A", text: "please buy milk one" }); const p1 = await pingFor(/Buy milk/);
  await inbound({ app: "Messages", title: "B", text: "please buy milk two" }); await sleep(1500);
  await inbound({ app: "Messages", title: "C", text: "please buy milk three" });
  const held = await until(async () => (await stored()).find((y) => y.state === "ready" && /milk three/.test(y.text)), 6000);
  ok("pings stop at the hourly limit and wait", !!held, JSON.stringify((await stored()).slice(0, 3)));
  v = await view(); ok("a waiting one is listed even before its ping", v.log.some((x) => x.id === held.id), JSON.stringify(v.log));
  r = await cmd({ action: "answer", id: held.id, choice: "Dismiss" });
  ok("Dismiss in the panel removes it and adds nothing", r.status === 200 && !r.json.log.some((x) => x.id === held.id) && (await stored()).find((x) => x.id === held.id).action === "dismissed", r.body);
  const pe = (await stored()).find((x) => x.pingId === p1.id), before2 = lines("todo_mock.log").filter((x) => x.m === "POST").length;
  r = await cmd({ action: "answer", id: pe.id, choice: "Add" });
  ok("Add in the panel adds the to-do", r.status === 200 && lines("todo_mock.log").filter((x) => x.m === "POST").length > before2, r.body);
  ok("Add in the panel closes the phone ping", (await pings()).find((x) => x.id === p1.id).status !== "open");
  r = await cmd({ action: "answer", id: pe.id, choice: "Add" }); ok("a second answer is refused", r.status === 400, r.body);
  await cmd({ action: "settings", on: false }); r = await inbound({ app: "Messages", title: "Off", text: "are you free for off" }); ok("the off switch stops new ones", r.json.status === "off", r.body);
  r = await req("POST", "/api/notify", { action: "test" }); ok("the test button works while off", r.json.result === "queued", r.body);
  console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
})().catch((e) => { console.log("ERROR", e); process.exit(1); });
