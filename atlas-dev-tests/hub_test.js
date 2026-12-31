// Atlas Hub offline, phase by phase (HUB_PLAN.md section 8), against fake_hub.js (made-up Todoist, Gmail, Calendar, Maps and
// Google sign-in) and fake_composio.js. The REAL gateway, tiers, approvals, limits and DPAPI store run.
// Run with: bash sandbox.sh hub_run.sh        (LIVE_PQ=1 also checks the real post-quantum handshake with Google and Todoist)
const fs = require("fs"), path = require("path"), os = require("os");
const APP = path.join(__dirname, "atlas-control-center");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-hub-"));
process.env.ATLAS_HUB_SECRETS_DIR = path.join(dir, "secrets");
process.env.ATLAS_COMPOSIO_FAKE = path.join(__dirname, "fake_composio.js");
process.env.ATLAS_FAKE_LOG = path.join(dir, "composio.log");
process.env.ATLAS_FAKE_STATE = path.join(dir, "composio-state.json");
fs.writeFileSync(process.env.ATLAS_FAKE_STATE, JSON.stringify({ connected: ["todoist", "gmail", "googlecalendar", "google_maps"] }));
const FAKE = require("./fake_hub.js");
const { DEFAULTS } = require(APP + "/settings.js");
const S = JSON.parse(JSON.stringify(DEFAULTS));
const ovFile = path.join(dir, "ov.json");
const tiers = require(APP + "/composio/tiers.js")({ settings: () => S.tiers, overridesFile: ovFile });
let gw = null, changes = 0;
const usage = require(APP + "/composio/usage.js")({ countsFile: path.join(dir, "counts.json"), logFile: path.join(dir, "calls.jsonl"), settings: () => S.limits, scrub: (t) => gw.scrub(t) });
const told = []; // sign-out notices (README 90)
const hub = require(APP + "/hub")({ dataDir: dir, settings: () => S.hub, port: () => 3199, onChange: () => { changes++; if (gw) gw.clearCache(); }, onSignedOut: (tk, name, auth) => told.push(tk + ":" + auth) });
gw = require(APP + "/composio/gateway.js")({ apiKey: () => "ak_test_key_123456", settings: () => S.composio, tiers, tierSettings: () => S.tiers, usage, dataDir: dir, hub });
const feeds = require(APP + "/composio/feeds.js")({ gateway: gw, connected: () => true });

let bad = 0, phase = "";
const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + phase + "] " + n + (c || x === undefined ? "" : " | " + String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400))); };
const fakeLog = () => FAKE.state().log;
const fakeHits = (re, method) => fakeLog().filter((l) => re.test(l.host + l.path) && (!method || l.method === method)).length;
const composioExecs = () => (fs.existsSync(process.env.ATLAS_FAKE_LOG) ? fs.readFileSync(process.env.ATLAS_FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const TOK = FAKE.TODOIST_TOKEN, KEY = FAKE.MAPS_KEY, CID = "123456789-fakeclient.apps.googleusercontent.com", CSECRET = "GOCSPX-fake-secret-123";
const allFiles = (d) => { let out = []; try { fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const p = path.join(d, e.name); out = out.concat(e.isDirectory() ? allFiles(p) : [p]); }); } catch (e) { /* none */ } return out; };
const leaks = (secret) => allFiles(dir).filter((f) => fs.readFileSync(f, "latin1").indexOf(secret) >= 0).map((f) => path.relative(dir, f));
async function signIn(tk, code) {
  const r = await gw.connect(tk); if (!r.ok) return r;
  const u = new URL(r.data.url);
  return { url: u, done: await hub.finishGoogle({ code, state: u.searchParams.get("state") }).then((t) => t, (e) => e) };
}

(async () => {
  const srv = await FAKE.start(0);
  process.env.ATLAS_HUB_FAKE = "http://127.0.0.1:" + srv.address().port;

  /* ================= Phase A: the connector framework ================= */
  phase = "A";
  let v = hub.view();
  ok("seven services (Google Docs since README 103), all on Composio until switched, except Docs, which only the Hub has", v.services.length === 7 && v.services.every((s) => s.mode === (s.toolkit === "googledocs" ? "hub" : "composio")), v.services.map((s) => s.toolkit + ":" + s.mode));
  ok("with everything on Composio, Todoist still runs through Composio", (await gw.execute("TODOIST_FILTER_TASKS", { query: "today" })).ok && composioExecs().some((e) => e.exec === "TODOIST_FILTER_TASKS") && fakeHits(/todoist/) === 0);
  let threw = null; try { await hub.setSecret("todoist_token", "not a token!"); } catch (e) { threw = e.message; }
  ok("a pasted value that doesn't look like a token is refused", !!threw && !hub.secrets.has("todoist_token"), threw);
  await hub.setSecret("todoist_token", TOK);
  const f = path.join(process.env.ATLAS_HUB_SECRETS_DIR, "todoist_token.dpapi");
  ok("the token is stored encrypted with DPAPI, outside the app folder", fs.existsSync(f) && fs.readFileSync(f, "utf8").indexOf(TOK) < 0 && fs.readFileSync(f, "utf8").length > 100 && path.relative(APP, f).startsWith(".."));
  const fresh = require(APP + "/hub/secrets.js")();
  ok("a fresh secret store decrypts it again (same Windows user)", (await fresh.get("todoist_token")) === TOK);
  fs.writeFileSync(path.join(process.env.ATLAS_HUB_SECRETS_DIR, "tampered.dpapi"), "AQAAANCMnd8BFdERjHoAwE/Cl+sBAAAAtampered");
  threw = null; try { await fresh.get("tampered"); } catch (e) { threw = e.message; }
  ok("a tampered secret file fails to decrypt, with a plain error that shows nothing of it", !!threw && !/tampered|AQAAA/.test(threw), threw);
  ok("no secret value appears in what the Connections page gets", JSON.stringify(hub.view()).indexOf(TOK) < 0);

  hub.setMode("todoist", "hub");
  ok("switching tells Atlas (caches cleared, connections refreshed)", changes > 0 && hub.mode("todoist") === "hub");
  const sc = await gw.getToolSchema("TODOIST_FILTER_TASKS");
  ok("a switched service's tools are described by the Hub", sc.ok && sc.data.hub && sc.data.declaredTier === "green" && sc.data.required.indexOf("query") >= 0, sc);
  const conns = await gw.listConnections();
  ok("connections: Todoist comes from the Hub, the others still from Composio", conns.ok && conns.data.filter((c) => c.toolkit === "todoist").length === 1 && conns.data.find((c) => c.toolkit === "todoist").hub && conns.data.some((c) => c.toolkit === "gmail" && !c.hub), conns.data);
  // The Composio backup switch (README 91)
  hub.setBackup(true);
  const execs0 = composioExecs().filter((e) => e.exec === "TODOIST_FILTER_TASKS").length, hits0 = fakeHits(/todoist/);
  ok("backup on: Todoist runs through Composio, the Hub isn't called", (await gw.execute("TODOIST_FILTER_TASKS", { query: "today" })).ok && composioExecs().filter((e) => e.exec === "TODOIST_FILTER_TASKS").length === execs0 + 1 && fakeHits(/todoist/) === hits0);
  let bv = hub.view();
  ok("backup on: every service with a Composio version shows Composio, and Todoist's own choice (Hub) is kept", bv.backup === true && bv.services.every((x) => x.mode === (x.toolkit === "googledocs" ? "hub" : "composio")) && bv.services.find((x) => x.toolkit === "todoist").own === "hub" && !hub.handles("TODOIST_FILTER_TASKS"));
  const bHub = require(APP + "/hub")({ dataDir: dir, settings: () => S.hub, port: () => 3199 });
  ok("backup on: survives a restart", bHub.backup() === true && bHub.mode("todoist") === "composio");
  hub.setBackup(false);
  ok("backup off: Todoist is back on the Hub, the others on their own choice", hub.mode("todoist") === "hub" && hub.mode("gmail") === "composio" && hub.handles("TODOIST_FILTER_TASKS") && hub.view().backup === false);
  ok("backup off: the next Todoist call goes to the Hub again", (await gw.execute("TODOIST_FILTER_TASKS", { query: "today" })).ok && fakeHits(/todoist/) > hits0);
  const searches0 = composioExecs().filter((e) => e.search).length;
  let sr = await gw.searchTools("list today's to-dos", { toolkits: ["todoist"] });
  ok("find_tools for a Hub service searches locally, with no Composio call", sr.ok && sr.data.tools[0] && /TODOIST_(FILTER|GET_ALL)_TASKS/.test(sr.data.tools[0].slug) && composioExecs().filter((e) => e.search).length === searches0, sr.data && sr.data.tools.map((t) => t.slug));
  sr = await gw.searchTools("delete a task", { toolkits: ["todoist", "gmail"] });
  ok("a mixed search merges Hub tools with Composio's", sr.ok && sr.data.tools.some((t) => t.slug === "TODOIST_DELETE_TASK") && composioExecs().filter((e) => e.search).length === searches0 + 1, sr.data && sr.data.tools.map((t) => t.slug));
  let r = await gw.execute("TODOIST_CREATE_TASK", { content: "x", colour: "red" });
  ok("inputs a Hub tool doesn't have are refused before anything runs", !r.ok && r.code === "bad_args" && /colour/.test(r.error));
  const del0 = fakeHits(/tasks\/6Xq3$/, "DELETE");
  r = await gw.execute("TODOIST_DELETE_TASK", { task_id: "6Xq3" });
  ok("a RED Hub action does not run: it becomes an approval, with what it affects looked up", r.code === "needs_approval" && r.tier === "red" && fakeHits(/tasks\/6Xq3$/, "DELETE") === del0 && r.approval.target && r.approval.target.found && /robotics/i.test(r.approval.target.summary), r);
  r.approval.args.task_id = "6Xq1"; // something holding the returned object tries to change what runs
  let ran = await gw.runApproved(r.approval.id);
  ok("the approved action runs once, exactly as stored (changing the returned object changes nothing)", ran.ok && FAKE.state().tasks.every((t) => t.id !== "6Xq3") && FAKE.state().tasks.some((t) => t.id === "6Xq1"), ran);
  ran = await gw.runApproved(r.approval.id);
  ok("the same approval can't be used twice", !ran.ok && ran.code === "approval_used");
  ok("an unknown approval id runs nothing", (await gw.runApproved("deadbeefdeadbeef")).code === "no_approval");
  r = await gw.execute("TODOIST_CREATE_TASK", { content: "y" }, { maxTier: "green" });
  ok("loops limited to reading (maxTier green) can't make changes on the Hub either", !r.ok && r.code === "tier_blocked");
  fs.writeFileSync(ovFile, JSON.stringify({ overrides: { TODOIST_DELETE_TASK: "green", GMAIL_SEND_EMAIL: "green" } }));
  await new Promise((x) => setTimeout(x, 3100)); // the overrides file is re-read every 3 seconds
  r = await gw.execute("TODOIST_DELETE_TASK", { task_id: "6Xq2" });
  ok("tier-overrides.json can't lower a Hub action the connector marks RED", r.code === "needs_approval" && r.tier === "red", r);
  gw.cancelApproval(r.approval.id);
  ok("...and find_tools shows it as red too", gw.tierOf("TODOIST_DELETE_TASK", "todoist").tier === "red");
  fs.writeFileSync(ovFile, JSON.stringify({ overrides: {} }));
  await new Promise((x) => setTimeout(x, 3100));
  S.limits.dailyCalls = 0; S.limits.dailyAutoCalls = 0;
  const reads = []; for (let i = 0; i < 4; i++) reads.push(await gw.execute("TODOIST_FILTER_TASKS", { query: "today" }, { source: "heartbeat" }));
  ok("Composio's daily limits don't apply to the Hub: 4 calls pass with the Composio limit at 0", reads.every((x) => x.ok), reads.map((x) => x.error));
  r = await gw.execute("GMAIL_FETCH_EMAILS", { query: "x" });
  ok("...while a service still on Composio is held to it", !r.ok && r.code === "limit");
  S.limits.hubDailyCalls = usage.stats().hub;
  r = await gw.execute("TODOIST_FILTER_TASKS", { query: "today" });
  ok("the Hub's own runaway guard (hubDailyCalls) still stops a runaway day", !r.ok && r.code === "limit" && /hubDailyCalls/.test(r.error), r.error);
  S.limits.dailyCalls = 400; S.limits.dailyAutoCalls = 150; S.limits.hubDailyCalls = 5000;
  const lines = fs.readFileSync(path.join(dir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  ok("the call log marks Hub calls, with argument names only", lines.some((l) => l.via === "hub" && Array.isArray(l.args)) && fs.readFileSync(path.join(dir, "calls.jsonl"), "utf8").indexOf("robotics") < 0);

  /* ================= Phase B: Todoist ================= */
  phase = "B";
  r = await gw.execute("TODOIST_FILTER_TASKS", { query: "today | overdue" });
  ok("reads today's and overdue tasks in the same shape as before ({tasks: [...]})", r.ok && r.tier === "green" && Array.isArray(r.data.tasks) && r.data.tasks.some((t) => /water bill/.test(t.content)), r.data);
  r = await gw.execute("TODOIST_FILTER_TASKS", { query: "water bill" });
  ok("plain words, which Todoist refuses as a filter, are searched as \"search: ...\" instead", r.ok && r.data.tasks.length === 1 && /water bill/.test(r.data.tasks[0].content), r);
  r = await gw.execute("TODOIST_CREATE_TASK", { content: "Buy poster board", due_string: "tomorrow", priority: 2 });
  ok("adds a task at once (yellow: done, then told)", r.ok && r.tier === "yellow" && FAKE.state().tasks.some((t) => t.content === "Buy poster board" && t.priority === 2), r);
  const newId = r.data.id;
  r = await gw.execute("TODOIST_UPDATE_TASK", { task_id: newId, due_string: "friday" });
  ok("updates a task", r.ok && r.tier === "yellow" && FAKE.state().tasks.find((t) => t.id === newId).due.string === "friday");
  r = await gw.execute("TODOIST_CLOSE_TASK", { task_id: newId });
  ok("completes a task", r.ok && FAKE.state().tasks.find((t) => t.id === newId).checked === true);
  r = await gw.execute("TODOIST_GET_TASK", { task_id: "nope99" });
  ok("a task id that doesn't exist is a plain error", !r.ok && /found nothing/.test(r.error), r);
  const rowsT = await feeds.read(S.feeds.morning.find((x) => x.slug === "TODOIST_FILTER_TASKS"), new Date(), "morning");
  ok("the morning summary's to-do feed works on the Hub unchanged", !rowsT.error && rowsT.count >= 1 && /water bill/i.test(rowsT.lines.join(" ")), rowsT);
  await hub.secrets.set("todoist_token", "ffffffffffffffffffffffffffffffffffffffff");
  r = await gw.execute("TODOIST_FILTER_TASKS", { query: "today" });
  ok("a refused token is reported as expired, and Connections shows it", !r.ok && r.code === "auth_expired" && hub.view().services.find((s) => s.toolkit === "todoist").state === "expired" && hub.connections().find((c) => c.toolkit === "todoist").state === "expired");
  await hub.setSecret("todoist_token", TOK);
  ok("pasting a good token again makes it active", hub.view().services.find((s) => s.toolkit === "todoist").state === "active" && (await gw.execute("TODOIST_FILTER_TASKS", { query: "today" })).ok);

  /* ================= Phase C: Gmail ================= */
  phase = "C";
  hub.setMode("gmail", "hub");
  r = await gw.execute("GMAIL_FETCH_EMAILS", { query: "in:inbox" });
  ok("before signing in, Gmail on the Hub says it isn't connected", !r.ok && r.code === "no_connection", r);
  r = await gw.connect("gmail");
  ok("Google sign-in needs the client ID first", !r.ok && /client ID/.test(r.error), r);
  await hub.setSecret("google_client_id", CID); await hub.setSecret("google_client_secret", CSECRET);
  let si = await signIn("gmail", "code-gmail");
  const q = si.url.searchParams;
  ok("the sign-in link uses PKCE (S256), a random state, offline access and only the Gmail scope", q.get("code_challenge_method") === "S256" && q.get("code_challenge").length >= 43 && q.get("state").length >= 30 && q.get("access_type") === "offline" && q.get("scope") === FAKE.SCOPES.gmail && q.get("redirect_uri") === "http://127.0.0.1:3199/api/hub/oauth/google", si.url.toString());
  ok("finishing the sign-in connects Gmail", si.done === "gmail" && hub.view().services.find((s) => s.toolkit === "gmail").state === "active", si.done);
  ok("the refresh token is stored encrypted, never in plain text anywhere in Atlas's data", hub.secrets.has("google_gmail_refresh") && !leaks("rt-gmail").length && !leaks(TOK).length && !leaks(CSECRET).length, leaks("rt-gmail").concat(leaks(TOK)));
  threw = null; try { await hub.finishGoogle({ code: "code-gmail", state: si.url.searchParams.get("state") }); } catch (e) { threw = e.message; }
  ok("a sign-in answer can't be used twice (state is one-time)", !!threw && /old|wasn't made/.test(threw), threw);
  threw = null; try { await hub.finishGoogle({ code: "code-gmail", state: "made-up-state" }); } catch (e) { threw = e.message; }
  ok("a sign-in answer Atlas didn't start is refused", !!threw, threw);
  FAKE.state().codeScope = "https://www.googleapis.com/auth/gmail.readonly";
  si = await signIn("gmail", "code-gmail");
  ok("a sign-in where Google granted less than asked is refused, with what is missing", si.done instanceof Error && /gmail\.modify/.test(si.done.message), si.done && si.done.message);
  FAKE.state().codeScope = null;

  r = await gw.execute("GMAIL_FETCH_EMAILS", { query: "in:inbox is:unread", max_results: 10 });
  const shipped = r.ok && r.data.messages.find((m) => /shipped/.test(m.subject)), poster = r.ok && r.data.messages.find((m) => /Poster/.test(m.subject));
  ok("reads unread mail in the same shape as before (sender, subject, messageText, preview, timestamp)", r.ok && r.data.messages.length === 2 && poster && poster.sender.indexOf("Jordan Vale") === 0 && /Thursday/.test(poster.messageText) && poster.preview.body && Number(poster.messageTimestamp) > 0 && poster.attachmentList[0].filename === "poster.pdf", r.data);
  ok("hidden text in HTML email (display:none, zero-size, hidden) never reaches Atlas", shipped && /has shipped/.test(shipped.messageText) && !/thief|evil|delete all|password/i.test(shipped.messageText), shipped && shipped.messageText);
  ok("invisible characters are removed from email text", shipped && /anytime/.test(shipped.messageText), shipped && shipped.messageText);
  r = await gw.execute("GMAIL_FETCH_EMAILS", { query: "in:inbox", include_payload: false, max_results: 50 });
  ok("include_payload false gives just sender and subject (the fast Email clean-up scan)", r.ok && r.data.messages.length === 3 && r.data.messages.every((m) => m.messageText === undefined && m.subject));
  const rowsM = await feeds.read(S.feeds.morning.find((x) => x.slug === "GMAIL_FETCH_EMAILS"), new Date(), "morning");
  ok("the morning summary's mail feed works on the Hub unchanged", !rowsM.error && rowsM.count === 2, rowsM);
  // make a task from an email, as Atlas does in chat: after reading mail, changes need approval (untrustedRaisesYellow)
  r = await gw.execute("TODOIST_CREATE_TASK", { content: "Send Jordan the poster draft", due_string: "thursday" }, { untrusted: true });
  ok("making a task from an email waits for approval (email is other people's content)", r.code === "needs_approval" && !FAKE.state().tasks.some((t) => /poster draft/.test(t.content)), r);
  ran = await gw.runApproved(r.approval.id);
  ok("approved, the task is made", ran.ok && FAKE.state().tasks.some((t) => t.content === "Send Jordan the poster draft"));
  const sent0 = FAKE.state().sent.length;
  const mail = { recipient_email: "me@example.com", subject: "Atlas Hub test", body: "This is a test from Atlas Hub.\nSecond line." };
  r = await gw.execute("GMAIL_SEND_EMAIL", mail);
  ok("sending email needs approval; nothing is sent yet", r.code === "needs_approval" && r.tier === "red" && FAKE.state().sent.length === sent0);
  ok("the approval holds the recipient, subject and the whole body", r.approval.args.recipient_email === mail.recipient_email && r.approval.args.subject === mail.subject && r.approval.args.body === mail.body);
  ran = await gw.runApproved(r.approval.id);
  const raw = FAKE.state().sent[sent0] && FAKE.state().sent[sent0].raw;
  const bodyB64 = raw && raw.split("\r\n\r\n")[1];
  ok("approved, exactly that email is sent", ran.ok && /^To: me@example\.com\r\n/m.test(raw) && /\r\nSubject: Atlas Hub test\r\n/.test(raw) && Buffer.from(bodyB64.replace(/\r\n/g, ""), "base64").toString("utf8") === mail.body.replace(/\n/g, "\r\n"), raw);
  const ap0 = fs.readFileSync(path.join(dir, "composio-approvals.json"), "utf8").length;
  r = await gw.execute("GMAIL_SEND_EMAIL", { recipient_email: "me@example.com", subject: "Hi\r\nBcc: thief@evil.example", body: "x" });
  ok("a subject with a hidden extra header is refused before any approval is made", !r.ok && r.code === "bad_args" && !r.approval, r);
  r = await gw.execute("GMAIL_SEND_EMAIL", { recipient_email: "me@example.com, thief@evil.example>\r\nBcc: x@y.z", subject: "Hi", body: "x" });
  ok("a recipient with a hidden extra header is refused too", !r.ok && r.code === "bad_args", r);
  r = await gw.execute("GMAIL_SEND_EMAIL", { recipient_email: "me@example.com", subject: "Long", body: "z".repeat(4001) });
  ok("a body too long to show whole on the approval card is refused", !r.ok && r.code === "bad_args" && /4000/.test(r.error));
  ok("...and none of those made an approval", fs.readFileSync(path.join(dir, "composio-approvals.json"), "utf8").length === ap0);
  r = await gw.execute("GMAIL_REPLY_TO_THREAD", { thread_id: "18c1a0000000aa01", recipient_email: "jordan@club.example", message_body: "Sure, I'll send it Wednesday.", is_html: false, include_signature: false, timezone: "America/Los_Angeles" });
  ok("a reply needs approval", r.code === "needs_approval");
  ran = await gw.runApproved(r.approval.id);
  const rep = FAKE.state().sent[FAKE.state().sent.length - 1];
  ok("approved, the reply goes into the thread with the right headers", ran.ok && rep.threadId === "18c1a0000000aa01" && /In-Reply-To: <abc124@club\.example>/.test(rep.raw) && /Subject: Re: Poster for the science fair/.test(rep.raw) && !/Re: Re:/.test(rep.raw), rep && rep.raw);
  r = await gw.execute("GMAIL_CREATE_EMAIL_DRAFT", { recipient_email: "jordan@club.example", subject: "Draft", body: "Draft text" });
  ok("a draft is saved at once (yellow) and nothing is sent", r.ok && r.tier === "yellow" && FAKE.state().drafts.length === 1 && FAKE.state().sent.length === sent0 + 2);
  r = await gw.execute("GMAIL_BATCH_MODIFY_MESSAGES", { messageIds: ["18c1a0000000aa02"], removeLabelIds: ["INBOX"] }, { forceApproval: true });
  ran = r.code === "needs_approval" ? await gw.runApproved(r.approval.id) : r;
  ok("archiving (the board's Archive tap: an approval run by the tap) removes INBOX", ran.ok && FAKE.state().messages.find((m) => m.id === "18c1a0000000aa02").labelIds.indexOf("INBOX") < 0);
  r = await gw.execute("GMAIL_BATCH_MODIFY_MESSAGES", { messageIds: ["18c1a0000000aa01"], addLabelIds: ["TRASH"] });
  ok("moving mail to the trash is RED", r.code === "needs_approval"); if (r.approval) gw.cancelApproval(r.approval.id);
  FAKE.state().accessGood = {}; // Google cancelled the access token early
  r = await gw.execute("GMAIL_LIST_MESSAGES", { q: "in:inbox" });
  ok("a cancelled access token is replaced with a fresh one, without asking you", r.ok && r.data.messages.length >= 1, r);
  delete FAKE.state().refreshGood["rt-gmail"]; FAKE.state().accessGood = {};
  r = await gw.execute("GMAIL_LIST_MESSAGES", { q: "in:inbox" });
  ok("a revoked Google sign-in is reported as expired and Connections shows Reconnect", !r.ok && r.code === "auth_expired" && hub.view().services.find((s) => s.toolkit === "gmail").state === "expired", r);
  const gTold = () => told.filter((x) => /gmail/.test(x));
  ok("you're told once that Google signed Atlas out of Gmail", gTold().join() === "gmail:google", told);
  await gw.execute("GMAIL_LIST_MESSAGES", { q: "in:inbox" }); await gw.execute("GMAIL_FETCH_EMAILS", {});
  ok("...and not again on every later try", gTold().length === 1, told);
  const hub2 = require(APP + "/hub")({ dataDir: dir, settings: () => S.hub, port: () => 3199, onSignedOut: (tk) => told.push("again:" + tk) });
  ok("...and not again after Atlas restarts", (await hub2.run("GMAIL_LIST_MESSAGES", { q: "in:inbox" })).code === "auth_expired" && gTold().length === 1, told);
  si = await signIn("gmail", "code-gmail"); FAKE.state().refreshGood["rt-gmail"] = true;
  ok("signing in again fixes it", si.done === "gmail" && (await gw.execute("GMAIL_LIST_MESSAGES", { q: "in:inbox" })).ok);
  ok("once it works again, the notice is reset for next time", !(JSON.parse(fs.readFileSync(path.join(dir, "hub.json"), "utf8")).told || {}).gmail);

  /* ================= Phase D: Calendar and Maps ================= */
  phase = "D";
  hub.setMode("googlecalendar", "hub"); hub.setMode("google_maps", "hub");
  si = await signIn("googlecalendar", "code-cal");
  ok("Calendar signs in on its own, with only the calendar scopes", si.done === "googlecalendar" && si.url.searchParams.get("scope") === FAKE.SCOPES.cal && hub.secrets.has("google_googlecalendar_refresh"), si.done);
  const feedCal = S.feeds.morning.find((x) => x.slug === "GOOGLECALENDAR_EVENTS_LIST");
  const rowsC = await feeds.read(feedCal, new Date(), "morning");
  ok("the morning summary's calendar feed works on the Hub unchanged", !rowsC.error && /Dentist/.test(rowsC.lines.join(" ")), rowsC);
  r = await gw.execute("GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS", { timeMin: new Date(Date.now() - 864e5).toISOString(), timeMax: new Date(Date.now() + 3 * 864e5).toISOString() });
  ok("reads every calendar, in time order, with each event's calendar", r.ok && r.data.items.some((e) => e.summary === "Robotics practice" && e.calendarSummary === "Robotics club") && r.data.items.length === 3, r.data);
  r = await gw.execute("GOOGLECALENDAR_CREATE_EVENT", { summary: "Work on poster", start_datetime: new Date(Date.now() + 2 * 864e5).toISOString(), calendar_id: "primary" });
  const made = FAKE.state().events.primary.find((e) => e.summary === "Work on poster");
  ok("adds your own event at once (yellow), one hour long, nobody emailed", r.ok && r.tier === "yellow" && made && made.sendUpdates === "none" && new Date(made.end.dateTime) - new Date(made.start.dateTime) === 3600000, made);
  const pcZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  ok("a new event with a UTC or offset time still gets this PC's zone name (not the calendar's own zone)", made && made.start.timeZone === pcZone && made.end.timeZone === pcZone, made);
  ok("calendar reads ask Google to answer in this PC's zone", fakeLog().filter((l) => /calendar\/v3\/calendars\/[^/]+\/events\?/.test(l.host + l.path) && l.method === "GET").every((l) => l.path.indexOf("timeZone=" + encodeURIComponent(pcZone)) >= 0) && fakeHits(/calendar\/v3\/calendars\/[^/]+\/events\?/, "GET") > 0, fakeLog().filter((l) => /events\?/.test(l.path)).map((l) => l.path));
  r = await gw.execute("GOOGLECALENDAR_CREATE_EVENT", { summary: "Day off", start_date: "2026-12-24" });
  ok("an all-day event ends the next day", r.ok && FAKE.state().events.primary.find((e) => e.summary === "Day off").end.date === "2026-12-25");
  r = await gw.execute("GOOGLECALENDAR_CREATE_EVENT", { summary: "Poster meeting", start_datetime: new Date(Date.now() + 864e5).toISOString(), attendees: ["jordan@club.example"] });
  ok("an event that invites people needs approval", r.code === "needs_approval" && /other people/.test(r.tierReason), r); if (r.approval) gw.cancelApproval(r.approval.id);
  r = await gw.execute("GOOGLECALENDAR_PATCH_EVENT", { event_id: "ev101", start_time: new Date(Date.now() + 864e5 + 3600e3).toISOString() });
  ok("changing an event needs approval, and the card shows which event", r.code === "needs_approval" && r.approval.target && r.approval.target.found && /Study group/.test(r.approval.target.summary), r);
  ran = await gw.runApproved(r.approval.id);
  ok("approved, the event moves and its guests are told", ran.ok && FAKE.state().events.primary.find((e) => e.id === "ev101").lastSendUpdates === "all");
  r = await gw.execute("GOOGLECALENDAR_DELETE_EVENT", { event_id: "ev100" });
  ok("deleting an event needs approval and doesn't happen before it", r.code === "needs_approval" && FAKE.state().events.primary.some((e) => e.id === "ev100")); if (r.approval) gw.cancelApproval(r.approval.id);
  r = await gw.execute("GOOGLECALENDAR_PATCH_EVENT", { event_id: "ev101", start_time: "next tuesday-ish" });
  ok("a bad time is refused before any approval is made", !r.ok && r.code === "bad_args" && !r.approval, r);
  r = await gw.execute("GOOGLE_MAPS_GET_ROUTE", { origin_address: "47.6,-122.3", destination_address: "12 Example Street", travel_mode: "DRIVE", routing_preference: "TRAFFIC_AWARE", field_mask: "routes.duration,routes.distanceMeters" }, { maxTier: "green", source: "leaveby" });
  ok("before the key is pasted, Maps says it isn't connected", !r.ok && r.code === "no_connection", r);
  await hub.setSecret("google_maps_key", KEY);
  r = await gw.execute("GOOGLE_MAPS_GET_ROUTE", { origin_address: "47.6,-122.3", destination_address: "12 Example Street", travel_mode: "DRIVE", routing_preference: "TRAFFIC_AWARE", field_mask: "routes.duration,routes.distanceMeters" }, { maxTier: "green", source: "leaveby" });
  ok("leave-by's drive time works on the Hub, in the same shape as before", r.ok && r.data.response_data.routes[0].duration === "1500s", r);
  ok("the Maps key goes in a header, never in an address", fakeLog().filter((l) => /routes/.test(l.host)).every((l) => l.hasKey && l.path.indexOf(KEY) < 0));
  await hub.secrets.set("google_maps_key", "AIzaWrongWrongWrongWrongWrong0000");
  r = await gw.execute("GOOGLE_MAPS_GET_ROUTE", { origin_address: "a place", destination_address: "another place" });
  ok("a wrong Maps key is a plain error", !r.ok && /isn't allowed/.test(r.error), r);
  await hub.setSecret("google_maps_key", KEY);

  /* ================= GitHub (added after Phase E, on Quinn's request) ================= */
  phase = "GitHub";
  const GH = FAKE.GITHUB_TOKEN, RA = { owner: "made-up-user", repo: "robot-arm" };
  threw = null; try { await hub.setSecret("github_token", "ghp_short"); } catch (e) { threw = e.message; }
  ok("a value that isn't a GitHub token is refused", !!threw);
  await hub.setSecret("github_token", GH); hub.setMode("github", "hub");
  r = await gw.execute("GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER", {});
  ok("lists your repositories (green)", r.ok && r.tier === "green" && r.data.repositories[0].full_name === "made-up-user/robot-arm", r);
  r = await gw.execute("GITHUB_LIST_REPOSITORY_ISSUES", RA);
  ok("lists issues, marking pull requests", r.ok && r.data.issues.length === 2 && r.data.issues[1].is_pull_request === true);
  r = await gw.execute("GITHUB_GET_REPOSITORY_CONTENT", Object.assign({ path: "src/arm.py" }, RA));
  ok("reads a file's text", r.ok && r.data.text === "print('hello arm')\n", r);
  r = await gw.execute("GITHUB_GET_REPOSITORY_CONTENT", RA);
  ok("lists the top folder", r.ok && r.data.type === "dir" && r.data.entries.length === 2);
  for (const bad of [{ path: "../../../user" }, { path: "src/../../x" }, { owner: "made-up-user/../x" }, { repo: ".." }]) {
    r = await gw.execute("GITHUB_GET_REPOSITORY_CONTENT", Object.assign({}, RA, bad));
    ok("a path trick is refused: " + JSON.stringify(bad), !r.ok && r.code === "bad_args", r);
  }
  const issues0 = FAKE.state().gh.issues.length;
  r = await gw.execute("GITHUB_CREATE_AN_ISSUE", Object.assign({ title: "Gripper idea", body: "Use two servos." }, RA));
  ok("opening an issue needs approval (people can see it); nothing happens before", r.code === "needs_approval" && r.tier === "red" && /Atlas Hub/.test(r.tierReason) && FAKE.state().gh.issues.length === issues0, r);
  ran = await gw.runApproved(r.approval.id);
  ok("approved, exactly that issue is opened", ran.ok && FAKE.state().gh.issues.length === issues0 + 1 && FAKE.state().gh.issues[issues0].title === "Gripper idea");
  r = await gw.execute("GITHUB_CREATE_AN_ISSUE_COMMENT", Object.assign({ issue_number: 1, body: "Thanks!" }, RA));
  ok("commenting needs approval", r.code === "needs_approval"); if (r.approval) gw.cancelApproval(r.approval.id);
  r = await gw.execute("GITHUB_UPDATE_AN_ISSUE", Object.assign({ issue_number: 1, state: "closed" }, RA));
  ok("closing an issue needs approval, and the card shows which issue", r.code === "needs_approval" && r.approval.target && r.approval.target.found && /Servo jitters/.test(r.approval.target.summary), r);
  gw.cancelApproval(r.approval.id);
  ok("...and declined, it stays open", FAKE.state().gh.issues[0].state === "open");
  r = await gw.execute("GITHUB_CREATE_AN_ISSUE_COMMENT", Object.assign({ issue_number: 1, body: "x".repeat(4001) }, RA));
  ok("a comment too long to show whole on the approval card is refused before asking", !r.ok && r.code === "bad_args" && !r.approval);
  ok("there is no tool that changes code (files, commits, branches, merges)", hub.listTools("github").every((t) => !/FILE|COMMIT_|BRANCH|MERGE|PUSH|CONTENTS?_(CREATE|UPDATE)|CREATE_OR_UPDATE/.test(t.slug) || t.tier === "green"), hub.listTools("github").map((t) => t.slug));
  r = await gw.execute("GITHUB_GET_A_REPOSITORY", { owner: "someone-else", repo: "secret" });
  ok("a repository the token can't see is a plain error", !r.ok && /found nothing/.test(r.error), r);
  await hub.secrets.set("github_token", "github_pat_11WRONGWRONGWRONG_0000000000000000000000000000000000000000000000000000000000");
  r = await gw.execute("GITHUB_GET_THE_AUTHENTICATED_USER", {});
  ok("a refused token shows as expired", !r.ok && r.code === "auth_expired" && hub.view().services.find((s) => s.toolkit === "github").state === "expired");
  ok("...and you're told once that GitHub refused the token", told.filter((x) => x === "github:token").length === 1, told);
  await hub.setSecret("github_token", GH);
  ok("pasting a new token resets the notice", !(JSON.parse(fs.readFileSync(path.join(dir, "hub.json"), "utf8")).told || {}).github);

  /* ================= Phase E: attacks on our own code ================= */
  phase = "E";
  r = await gw.execute("TODOIST_GET_TASK", { task_id: "../projects" });
  ok("a task id that tries to reach another address is refused", !r.ok && r.code === "bad_args");
  r = await gw.execute("GOOGLECALENDAR_EVENTS_LIST", { calendarId: "primary/../../users/me/calendarList" });
  ok("a calendar id that tries to reach another address is refused", !r.ok && r.code === "bad_args", r);
  r = await gw.execute("GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", { message_id: "../../settings/forwardingAddresses" });
  ok("a message id that tries to reach Gmail settings is refused", !r.ok && r.code === "bad_args");
  r = await gw.execute("GMAIL_SEND_EMAIL", mail, { untrusted: false, maxTier: "red" });
  ok("even with every limit open, sending still waits for approval", r.code === "needs_approval"); if (r.approval) gw.cancelApproval(r.approval.id);
  ran = await gw.runApproved(r.approval.id);
  ok("a declined approval can't be run afterwards", !ran.ok && ran.code === "approval_used");
  hub.setMode("gmail", "composio");
  r = await gw.execute("GMAIL_SEND_EMAIL", mail);
  ok("switching back to Composio keeps sending RED", r.code === "needs_approval" && r.tier === "red"); if (r.approval) gw.cancelApproval(r.approval.id);
  hub.setMode("gmail", "hub");
  ok("no token, key, client secret or refresh token appears anywhere in Atlas's data or logs", [TOK, KEY, CSECRET, FAKE.GITHUB_TOKEN, "rt-gmail", "rt-cal"].every((s) => !leaks(s).length), [TOK, KEY, CSECRET, FAKE.GITHUB_TOKEN, "rt-gmail", "rt-cal"].map((s) => leaks(s)));
  const pq = hub.pq();
  ok("every Hub connection's key exchange is recorded (fake mode reports \"fake\")", Object.keys(pq).length >= 5 && Object.values(pq).every((g) => g === "fake"), pq);
  await hub.disconnect("googlecalendar");
  ok("signing out revokes at Google and forgets the token here", !hub.secrets.has("google_googlecalendar_refresh") && fakeHits(/oauth2.*\/revoke/) === 1 && hub.view().services.find((s) => s.toolkit === "googlecalendar").state === "not connected");

  if (process.env.LIVE_PQ) {
    phase = "PQ live";
    delete process.env.ATLAS_HUB_FAKE;
    const net = require(APP + "/hub/net.js")({ settings: () => ({ requirePQ: true }) });
    // GitHub's API doesn't do post-quantum yet (2026-12-16): with requirePQ it must FAIL, and without it, it uses classic X25519.
    try { await net.request("GET", "https://api.github.com/"); ok("api.github.com is refused when post-quantum is required (it can't do it yet)", false, net.pq()); }
    catch (e) { ok("api.github.com is refused when post-quantum is required (it can't do it yet), before anything is sent", /post-quantum/.test(e.message), e.message); }
    const net2 = require(APP + "/hub/net.js")({ settings: () => ({ requirePQ: false }) });
    try { await net2.request("GET", "https://api.github.com/"); ok("...and without the requirement it connects, and Connections can show which exchange it used", !!net2.pq()["api.github.com"], net2.pq()); console.log("     api.github.com used: " + net2.pq()["api.github.com"]); } catch (e) { ok("api.github.com without the requirement", false, e.message); }
    for (const u of ["https://www.googleapis.com/discovery/v1/apis?name=gmail", "https://gmail.googleapis.com/gmail/v1/users/me/profile", "https://api.todoist.com/api/v1/tasks", "https://routes.googleapis.com/", "https://oauth2.googleapis.com/token"]) {
      const host = new URL(u).hostname;
      try { const x = await net.request("GET", u); ok(host + " agreed to post-quantum " + net.PQ_GROUP + " with ONLY that offered (answered " + x.status + ")", net.pq()[host] === net.PQ_GROUP, net.pq()); }
      catch (e) { ok(host + " post-quantum handshake", false, e.message); }
    }
  } else console.log("SKIP [PQ live] the real handshake with Google and Todoist (run with LIVE_PQ=1)");

  srv.close();
  console.log(bad ? bad + " FAILED" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("CRASH " + (e && e.stack)); process.exit(1); });
