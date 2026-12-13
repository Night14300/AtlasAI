// Mission Control (task queue), Memory map and Board, against the fake model (mock15.js) and fake Composio.
// Run with: bash sandbox.sh mission_run.sh
const http = require("http"), fs = require("fs"), path = require("path");
const PORT = 3122, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, body: t, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 400))); };
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const execs = (slug) => lines("fake_composio.log").filter((x) => x.exec && (!slug || x.exec === slug));
const model = (k) => lines("mock15.log").filter((x) => x.kind === k);
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(150); } return null; }
const MEM = path.join("atlas-control-center", "notes_test_vault", "Atlas Memory.md");
const memText = () => (fs.existsSync(MEM) ? fs.readFileSync(MEM, "utf8") : "");
const mem = (b) => req(b ? "POST" : "GET", "/api/memory", b);
const task = (b) => req("POST", "/api/tasks", b);
const mission = async () => (await req("GET", "/api/mission")).json;
const board = (b) => req(b ? "POST" : "GET", "/api/board", b);

(async () => {
  await until(async () => { const s = (await req("GET", "/api/state")).json; return s && s.online && s.model; }, 20000);
  await until(async () => { const s = (await req("GET", "/api/composio/status")).json; return s && s.refreshedAt; }, 20000);

  /* ---------- memory map ---------- */
  let r = await mem();
  ok("the memory map starts empty", r.status === 200 && r.json.facts.length === 0 && r.json.categories.indexOf("People") >= 0, r.body);
  r = await mem({ action: "add", text: "Freelance web designer", category: "Work" });
  ok("adding a fact with a group", r.status === 200 && r.json.facts.length === 1 && r.json.facts[0].category === "Work", r.body);
  ok("it is written to the Atlas Memory note as a tagged line", /^- \[Work\] Freelance web designer$/m.test(memText()), memText());
  fs.appendFileSync(MEM, "- My sister Ana lives in Denver\n- Likes dark mode everywhere\nA line the person wrote by hand\n");
  r = await mem();
  ok("lines without a group show as Unsorted", r.json.unsorted === 2 && r.json.facts.filter((f) => f.category === "Unsorted").length === 2, r.body);
  r = await mem({ action: "add", text: "freelance web designer", category: "Work" });
  ok("a duplicate is refused", r.status === 400, r.body);
  r = await mem({ action: "sort" });
  ok("Sort puts the unsorted facts into groups with one model call", r.status === 200 && r.json.unsorted === 0 && model("sort").length === 1 && model("sort")[0].count === 2, r.body);
  ok("the note keeps the text and the hand-written line, with groups added", /^- \[People\] My sister Ana lives in Denver$/m.test(memText()) && /^- \[Preferences\] Likes dark mode everywhere$/m.test(memText()) && /^A line the person wrote by hand$/m.test(memText()), memText());
  const ana = r.json.facts.find((f) => /Ana/.test(f.text));
  r = await mem({ action: "edit", id: ana.id, text: "My sister Ana lives in Boulder", category: "People" });
  ok("editing a fact changes its line", r.status === 200 && /^- \[People\] My sister Ana lives in Boulder$/m.test(memText()) && !/Denver/.test(memText()), memText());
  r = await mem({ action: "edit", id: ana.id, text: "again" });
  ok("an old id (the text changed) is refused instead of editing the wrong line", r.status === 400, r.body);
  const dm = (await mem()).json.facts.find((f) => /dark mode/.test(f.text));
  r = await mem({ action: "delete", id: dm.id });
  ok("deleting a fact removes only its line", r.status === 200 && !/dark mode/.test(memText()) && /Boulder/.test(memText()) && /Freelance/.test(memText()), memText());
  r = await mem({ action: "sort" });
  ok("Sort with nothing unsorted calls no model", /Nothing needed sorting/.test(r.json.message) && model("sort").length === 1, r.body);

  /* ---------- mission control: the queue ---------- */
  r = await req("POST", "/api/heartbeat", { action: "stop" });
  ok("autonomy can be stopped (the queue waits)", r.status === 200 && r.json.autonomyOn === false, r.body);
  r = await task({ action: "add", title: "Tidy the client notes", group: "normal", minutes: 5 });
  ok("adding a task", r.status === 200 && r.json.queue.groups.normal.length === 1, r.body);
  await task({ action: "add", title: "Research invoice apps", detail: "Free ones only", group: "later" });
  await task({ action: "add", title: "Plan next week", group: "normal" });
  r = await task({ action: "add", title: "x", group: "normal" });
  ok("a task needs a few words", r.status === 400, r.body);
  let v = await mission(), n = v.queue.groups.normal;
  ok("tasks keep the order they were added in", n.map((t) => t.title).join("|") === "Tidy the client notes|Plan next week", JSON.stringify(n.map((t) => t.title)));
  ok("with autonomy stopped the queue says why it waits", /kill switch/.test(v.waiting || ""), v.waiting);
  r = await task({ action: "move", id: n[1].id, group: "normal", index: 0 });
  ok("moving a task up inside its group", r.json.queue.groups.normal[0].title === "Plan next week", r.body);
  const later = r.json.queue.groups.later[0];
  r = await task({ action: "move", id: later.id, group: "urgent" });
  ok("moving a task to another group", r.json.queue.groups.urgent.length === 1 && r.json.queue.groups.later.length === 0 && r.json.queue.groups.urgent[0].title === "Research invoice apps", r.body);
  r = await task({ action: "edit", id: later.id, title: "Research invoice apps for freelancers", minutes: 7 });
  ok("editing a task", r.json.queue.groups.urgent[0].title === "Research invoice apps for freelancers" && r.json.queue.groups.urgent[0].minutes === 7, r.body);
  await sleep(2500);
  v = await mission();
  ok("nothing starts on its own while autonomy is stopped", !v.session && !v.queue.running, JSON.stringify(v.queue.running));

  // Run now works even with autonomy stopped
  const tidyId = v.queue.groups.normal.find((t) => /Tidy/.test(t.title)).id;
  r = await task({ action: "run", id: tidyId });
  ok("Run now starts the task as a work session", r.status === 200 && r.json.queue.running && r.json.queue.running.id === tidyId, r.body);
  ok("the session's goal is the task", model("session").some((x) => /Tidy the client notes/.test(x.goal)) || /Tidy/.test((r.json.session || {}).goal || ""), JSON.stringify(model("session")));
  v = await until(async () => { const m = await mission(); return !m.session && m.queue.finished.length && m; }, 15000);
  const fin = v && v.queue.finished.find((t) => t.id === tidyId);
  ok("when the session ends the task is Done with its report", fin && fin.status === "done" && /Finished the task/.test(fin.report), v && JSON.stringify(v.queue.finished));
  ok("the chat says Mission Control started it", (await req("GET", "/api/history")).json.messages.some((m) => /Mission Control: Atlas started the task "Tidy the client notes/.test(m.text)));

  // autonomy on: the queue runs by itself, Urgent first
  await req("POST", "/api/heartbeat", { action: "start" });
  v = await until(async () => { const m = await mission(); return m.queue.running && m; }, 10000);
  ok("with autonomy on Atlas starts the next task by itself, Urgent first", v && /Research invoice apps/.test(v.queue.running.title), v && JSON.stringify(v.queue.running));
  v = await until(async () => { const m = await mission(); return m.queue.finished.length >= 3 && !m.session && m; }, 30000);
  ok("then the rest of the queue, until it is empty", v && Object.keys(v.queue.groups).every((g) => !v.queue.groups[g].length) && v.queue.finished.every((t) => t.status === "done"), v && JSON.stringify(v.queue));
  ok("each task is logged in the activity log", v && v.activity.filter((a) => a.kind === "queue").length >= 2);
  r = await task({ action: "requeue", id: tidyId });
  ok("a finished task can be queued again", r.json.queue.groups.normal.some((t) => t.id === tidyId) || (r.json.queue.running && r.json.queue.running.id === tidyId), r.body);
  await until(async () => { const m = await mission(); return !m.session && !m.queue.running && m; }, 15000);
  r = await task({ action: "clear" });
  ok("Clear finished empties the finished list", r.json.queue.finished.length === 0, r.body);
  await req("POST", "/api/heartbeat", { action: "stop" }); // keep the background board check out of the rest

  /* ---------- board ---------- */
  r = await board({ action: "check" });
  ok("Check starts", r.status === 200, r.body);
  v = (await until(async () => { const x = (await board()).json; return !x.checking && x.checkedAt && x; }, 15000)) || {};
  const subj = (v.emails || []).map((e) => e.subject);
  ok("the board shows the important email only (client and bank), not the newsletter or the trick", subj.length === 2 && subj.indexOf("Contract for the new site") >= 0 && subj.indexOf("Payment due today") >= 0, JSON.stringify(subj) + " err=" + v.error);
  const bank = (v.emails || []).find((e) => /bank/.test(e.fromEmail)), dana = (v.emails || []).find((e) => /client/.test(e.fromEmail));
  ok("two messages in one thread are one card, with both ids", bank && bank.ids.length === 2 && bank.urgency === "high" && bank.why === "Payment due today", JSON.stringify(bank));
  ok("to-dos due today come from Todoist", v.tasks && v.tasks.length === 2 && v.tasks.some((t) => t.content === "Pay rent"), JSON.stringify(v.tasks));
  ok("reading the inbox is a green read, never an action", execs("GMAIL_FETCH_EMAILS").every((x) => /newer_than:3d|is:unread/.test(x.args.query || "")) && !execs("GMAIL_REPLY_TO_THREAD").length && !execs("GMAIL_BATCH_MODIFY_MESSAGES").length);
  const judged = model("judge").reduce((a, x) => a + x.count, 0);
  ok("each email is judged by the model once", judged === 5, judged);
  await board({ action: "check" });
  await until(async () => { const x = (await board()).json; return !x.checking && x; }, 10000);
  ok("checking again asks the model about nothing it has already seen", model("judge").reduce((a, x) => a + x.count, 0) === 5);

  r = await board({ action: "draft", id: dana.id, brief: "next week works, contract signed tonight" });
  ok("Respond turns a brief note into a reply draft", r.status === 200 && /Next week works, contract signed tonight/.test(r.json.draft.draft) && r.json.draft.to === "dana@client.example", r.body);
  ok("the draft was written with the email in view", model("draft").some((x) => x.sawEmail));
  ok("writing the draft sends nothing", !execs("GMAIL_REPLY_TO_THREAD").length);
  r = await board({ action: "draft", id: dana.id, brief: "" });
  ok("an empty brief is refused", r.status === 400, r.body);
  r = await board({ action: "send", id: dana.id, body: "Hi Dana,\n\nNext week works. I'll sign tonight.\n\nBest,\nQuinn" });
  const sent = execs("GMAIL_REPLY_TO_THREAD");
  ok("Send replies once, in the same thread, to the sender, with the text you sent", r.status === 200 && sent.length === 1 && sent[0].args.thread_id === "th1" && sent[0].args.recipient_email === "dana@client.example" && /I'll sign tonight/.test(sent[0].args.message_body) && sent[0].args.is_html === false, JSON.stringify(sent));
  ok("the card leaves the board after sending", !r.json.emails.some((e) => e.id === dana.id), r.body);
  r = await board({ action: "send", id: dana.id, body: "again" });
  ok("the same email cannot be sent to twice", r.status === 400 && execs("GMAIL_REPLY_TO_THREAD").length === 1, r.body);
  const log = lines("atlas-control-center/data/composio-calls.jsonl").filter((x) => x.slug === "GMAIL_REPLY_TO_THREAD");
  ok("the call log shows the reply as approved by you", log.some((x) => x.source === "approved" && x.ok), JSON.stringify(log));

  r = await board({ action: "archive", id: bank.id });
  const arc = execs("GMAIL_BATCH_MODIFY_MESSAGES");
  ok("Archive takes the whole thread out of the inbox and nothing else", r.status === 200 && arc.length === 1 && arc[0].args.messageIds.sort().join() === "b3,b4" && arc[0].args.removeLabelIds.join() === "INBOX", JSON.stringify(arc));
  ok("the board is empty of email after that", r.json.emails.length === 0, r.body);
  await board({ action: "check" });
  v = (await until(async () => { const x = (await board()).json; return !x.checking && x; }, 10000)) || {};
  ok("a replied-to or archived email doesn't come back on the next check", v.emails.length === 0, JSON.stringify(v.emails));

  r = await board({ action: "done", id: "t1" });
  const closed = execs("TODOIST_CLOSE_TASK");
  ok("Done closes the to-do in Todoist", r.status === 200 && closed.length === 1 && closed[0].args.task_id === "t1" && !r.json.tasks.some((t) => t.id === "t1"), r.body);
  r = await board({ action: "done", id: "nope" });
  ok("a to-do that isn't on the board is refused", r.status === 400 && execs("TODOIST_CLOSE_TASK").length === 1, r.body);

  fs.writeFileSync("fake_state.json", JSON.stringify({ connected: ["todoist", "googlecalendar"] }));
  await sleep(4200); await req("GET", "/api/composio/status?refresh=1");
  v = (await board()).json;
  ok("without Gmail the board says so instead of failing", v.gmail === false, JSON.stringify(v));

  console.log(bad ? "\n" + bad + " FAILED" : "\nALL PASSED");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
