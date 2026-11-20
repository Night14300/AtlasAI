// Mass archive in Full access mode. Run with: bash sandbox.sh bulk_run.sh
const http = require("http"), fs = require("fs");
const PORT = 3121, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ status: x.statusCode, body: t, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const batches = () => lines("mock_google.log").filter((x) => x.batch);
const singles = () => lines("mock_google.log").filter((x) => x.modify);
const pings = async () => (await req("GET", "/api/pings")).json.pings;
const history = async () => (await req("GET", "/api/history")).json.messages;
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(120); } return null; }
async function say(text) {
  const n0 = (await history()).length;
  await req("POST", "/api/send", { text });
  await until(async () => !(await req("GET", "/api/state")).json.busy && (await history()).length > n0 + 1, 15000);
  const h = await history(); return h[h.length - 1].text;
}

(async () => {
  let r = await req("POST", "/api/google/connect", {}); const u = new URL(r.json.url);
  await new Promise((res) => http.get("http://127.0.0.1:4999/challenge?c=" + encodeURIComponent(u.searchParams.get("code_challenge")), (x) => { x.resume(); x.on("end", res); }));
  await req("GET", "/google/callback?code=goodcode&state=" + u.searchParams.get("state"));
  ok("Google is connected with permission to change email", (await req("GET", "/api/google/status")).json.gmailModify);

  let reply = await say("archive my promotions");
  ok("mass archive is not offered outside full access", !lines("mock14.log").some((x) => x.tools.indexOf("email_archive_all") >= 0) && /can't archive by search/.test(reply), reply);
  ok("a reply that archived nothing says so", /\(No email was archived or changed in this reply\.\)$/.test(reply), reply);
  ok("outside full access Atlas is told about the 20-email limit", lines("mock14.log").some((x) => x.u === "archive my promotions" && x.limitPrompt));
  reply = await say("clean up my newsletters");
  ok("a made-up clean-up with no tool is exposed", /tidy now\.\s+\(No email was archived or changed in this reply\.\)$/.test(reply), reply);
  reply = await say("archive ten and claim all my promotions");
  ok("archiving 10 and claiming all shows the real count", /archived all of your promotions\.\s+\(Email changes in this reply: archived 10 emails\.\)$/.test(reply) && singles().length === 10, reply);
  reply = await say("clean up my notes");
  ok("a clean-up that is not about email gets no email line", reply === "Your notes look tidy.", reply);
  const before = singles().length;

  await req("POST", "/api/fullaccess", { on: true });
  reply = await say("archive all my promotions");
  const L = lines("mock14.log").filter((x) => x.u === "archive all my promotions");
  ok("full access offers mass archive and explains it", L.some((x) => x.tools.indexOf("email_archive_all") >= 0 && x.bulkPrompt));
  let p = (await pings()).find((x) => x.status === "open" && /Archive 1,200/.test(x.text));
  ok("Atlas asks to approve the exact number", p && p.options.join() === "Archive,Cancel" && /store promotions/.test(p.text) && /All Mail/.test(p.text), JSON.stringify(p));
  ok("the approval shows the search and examples", p && /in:inbox category:promotions/.test(p.detail) && /Sale number 0/.test(p.detail) && /1,192 more/.test(p.detail), p && p.detail);
  ok("the search only looks in the inbox, through every page", lines("mock_google.log").filter((x) => x.search === "in:inbox category:promotions").map((x) => x.page).join() === "0,500,1000");
  ok("the model is told nothing is archived yet", /NOTHING has been archived yet/.test(reply), reply);
  ok("the reply says it is waiting for approval", /\(Email changes in this reply: asked you to approve archiving 1,200 emails; nothing moves until you tap Archive\.\)$/.test(reply), reply);
  ok("nothing is archived before approval", !batches().length && singles().length === before);
  ok("the approval is not marked as a phone-notification suggestion", p && !p.fromNotify);

  await req("POST", "/api/pings/" + p.id + "/answer", { choice: "Cancel" }); await sleep(400);
  ok("Cancel archives nothing", !batches().length);

  await say("archive all my promotions");
  p = (await pings()).find((x) => x.status === "open" && /Archive 1,200/.test(x.text));
  await req("POST", "/api/pings/" + p.id + "/answer", { choice: "Archive" });
  const b = await until(() => batches().length >= 2 && batches());
  ok("Archive moves all 1,200 out of the inbox in batches of 1,000", b && b.map((x) => x.batch).join() === "1000,200" && new Set([].concat(...b.map((x) => x.ids))).size === 1200, b && b.map((x) => x.batch).join());
  ok("only the INBOX label is removed and nothing is deleted", b && b.every((x) => x.remove.join() === "INBOX" && !x.add));
  ok("the chat says what was archived", await until(async () => (await history()).some((m) => /Archived 1,200 emails \(in:inbox category:promotions\)/.test(m.text))));
  ok("the id list is dropped once answered", !fs.readFileSync("atlas-control-center/data/pings.json", "utf8").includes("bulk00500"));
  r = await req("POST", "/api/pings/" + p.id + "/answer", { choice: "Archive" }); await sleep(300);
  ok("a second Archive tap does nothing", r.status === 409 && batches().length === 2, r.status);

  reply = await say("count my promotions");
  ok("it refuses when the person did not ask to archive", /didn't ask to archive/.test(reply) && !(await pings()).some((x) => x.status === "open" && /Archive/.test(x.text)), reply);
  reply = await say("archive nothing please");
  ok("no matches means no approval", /No inbox emails match/.test(reply) && !(await pings()).some((x) => x.status === "open" && /Archive/.test(x.text)), reply);

  // The real failure: the model said "tap Archive" without ever calling the tool, for a list of senders.
  reply = await say("archive all emails from those senders");
  const n = lines("mock14.log").filter((x) => x.u === "archive all emails from those senders" || /^SYSTEM CHECK/.test(x.u));
  ok("a made-up approval is caught and the model is told to use email_archive_all", n.some((x) => /^SYSTEM CHECK/.test(x.u) && /email_archive_all now/.test(x.lastText)), JSON.stringify(n.map((x) => x.lastText.slice(0, 80))));
  ok("several senders go in one bracketed inbox search", lines("mock_google.log").some((x) => x.search === "in:inbox (from:(razer.com OR kayak.com))"));
  p = (await pings()).find((x) => x.status === "open" && /razer\.com OR kayak\.com/.test(x.text));
  ok("the person really gets an approval for those senders", p && p.options.join() === "Archive,Cancel", JSON.stringify(await pings()));
  ok("the reply no longer pretends", !/prepared the request/.test(reply) && /asked you to approve archiving/.test(reply), reply);
  if (p) { await req("POST", "/api/pings/" + p.id + "/answer", { choice: "Cancel" }); await sleep(300); }
  reply = await say("archive all emails from those senders but never really");
  ok("if the model still won't call the tool, Atlas says no approval is waiting", /there's no approval waiting/.test(reply), reply);

  reply = await say("archive forty promotions");
  const s = await until(() => singles().length >= before + 40 && singles());
  ok("full access archives 40 ids at once", s && s.length === before + 40 && /Archived 40 emails/.test(reply), reply);

  await req("POST", "/api/fullaccess", { on: false });
  console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
})().catch((e) => { console.log("ERROR", e); process.exit(1); });
