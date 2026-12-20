// The Composio gateway offline, against the fake SDK: discovery, one read per service, tier rules, approvals, input checks,
// limits and the redacted call log. Run with: bash sandbox.sh gateway_run.sh
const fs = require("fs"), path = require("path"), os = require("os");
const APP = path.join(__dirname, "atlas-control-center");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-gw-"));
process.env.ATLAS_COMPOSIO_FAKE = path.join(__dirname, "fake_composio.js");
process.env.ATLAS_FAKE_LOG = path.join(dir, "fake.log");
process.env.ATLAS_FAKE_STATE = path.join(dir, "state.json");
const state = (o) => fs.writeFileSync(process.env.ATLAS_FAKE_STATE, JSON.stringify(o));
const execs = (slug) => (fs.existsSync(process.env.ATLAS_FAKE_LOG) ? fs.readFileSync(process.env.ATLAS_FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((x) => x.exec && (!slug || x.exec === slug));
const { DEFAULTS } = require(APP + "/settings.js");
const S = JSON.parse(JSON.stringify(DEFAULTS));
const tiers = require(APP + "/composio/tiers.js")({ settings: () => S.tiers, overridesFile: path.join(dir, "ov.json") });
let gw = null;
const usage = require(APP + "/composio/usage.js")({ countsFile: path.join(dir, "counts.json"), logFile: path.join(dir, "calls.jsonl"), settings: () => S.limits, scrub: (t) => gw.scrub(t) });
gw = require(APP + "/composio/gateway.js")({ apiKey: () => "ak_test_key_123456", settings: () => S.composio, tiers, tierSettings: () => S.tiers, usage, dataDir: dir });
const caps = require(APP + "/composio/capabilities.js")({ gateway: gw, settings: () => S.composio, mode: () => "composio" });
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const calls = () => fs.readFileSync(path.join(dir, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

(async () => {
  // ---- discovery: connecting a new service makes it appear on the next refresh, with no code or config change
  state({ connected: ["todoist"] });
  let s = await caps.refresh();
  ok("discovery lists what is connected", s.connected.map((c) => c.slug).join() === "todoist", JSON.stringify(s.connected));
  state({ connected: ["todoist", "gmail", "googlecalendar"] });
  s = await caps.refresh();
  ok("a newly connected service appears on the next refresh", ["gmail", "googlecalendar", "todoist"].every((t) => s.connected.some((c) => c.slug === t)), s.connected.map((c) => c.slug).join());
  ok("the prompt summary names every connected service, without schemas", /Connected: .*Gmail.*Google Calendar.*Todoist/.test(caps.promptBlock()) && !/properties|inputSchema/.test(caps.promptBlock()));
  state({ connected: ["todoist", "gmail", "googlecalendar"], expired: ["gmail"] });
  s = await caps.refresh();
  ok("an expired service is listed as needing reconnecting", s.reconnect.some((c) => c.slug === "gmail") && !s.connected.some((c) => c.slug === "gmail"), JSON.stringify(s.reconnect));
  state({ connected: ["todoist", "gmail", "googlecalendar"] });

  // ---- one read-only call per connected service (a green tool that needs no inputs)
  for (const tk of ["todoist", "googlecalendar", "gmail"]) {
    const l = await gw.listTools(tk), pick = l.ok && l.data.find((t) => t.tier.tier === "green");
    const r = pick ? await gw.execute(pick.slug, {}) : { ok: false, error: "no green tool" };
    ok("read-only call for " + tk + " (" + (pick && pick.slug) + ") runs at once", r.ok && r.tier === "green", r.error);
  }

  // ---- tier rules on sample slugs (the full rule set is in tiers_test.js)
  const T = (slug, args) => tiers.classify({ slug, toolkit: slug.split("_")[0].toLowerCase(), tags: null }, args).tier;
  ok("sample slugs: reads green, own changes yellow, sends/deletes red, unknown red",
    T("GMAIL_FETCH_EMAILS") === "green" && T("TODOIST_CREATE_TASK") === "yellow" && T("GMAIL_SEND_EMAIL") === "red" && T("TODOIST_DELETE_TASK") === "red" && T("SOMEAPP_FROBNICATE") === "red" && T("GOOGLECALENDAR_CREATE_EVENT", { attendees: ["a@b.c"] }) === "red");

  // ---- yellow runs; red never runs without the person's approval
  let r = await gw.execute("TODOIST_CREATE_TASK", { content: "secret groceries list" });
  ok("a yellow change runs at once and says it is yellow", r.ok && r.tier === "yellow");
  const before = execs("TODOIST_DELETE_TASK").length;
  r = await gw.execute("TODOIST_DELETE_TASK", { task_id: "t1" });
  ok("a red action does not run; it returns an approval", r.code === "needs_approval" && r.approval && r.approval.id && execs("TODOIST_DELETE_TASK").length === before, r.code);
  ok("the approval shows what it would affect", r.approval.target && r.approval.target.found && /Pay rent/.test(r.approval.target.summary), JSON.stringify(r.approval.target));
  const a1 = await gw.runApproved(r.approval.id);
  ok("the approved action runs once, exactly as stored", a1.ok && execs("TODOIST_DELETE_TASK").slice(-1)[0].args.task_id === "t1");
  ok("the same approval can't be used twice", (await gw.runApproved(r.approval.id)).code === "approval_used");
  r = await gw.execute("GMAIL_SEND_EMAIL", { recipient_email: "x@example.com", subject: "s", body: "b" });
  gw.cancelApproval(r.approval.id);
  ok("a declined approval can't be run later", (await gw.runApproved(r.approval.id)).code === "approval_used" && !execs("GMAIL_SEND_EMAIL").length);
  ok("an approval id nobody made is refused", (await gw.runApproved("deadbeefdeadbeef")).code === "no_approval");
  r = await gw.execute("TODOIST_DELETE_TASK", { task_id: "nope" });
  ok("a red action on an id that matches nothing is flagged", r.approval && r.approval.target && r.approval.target.found === false, JSON.stringify(r.approval && r.approval.target));
  gw.cancelApproval(r.approval.id);

  // ---- input checks, tier caps, plain errors
  r = await gw.execute("TODOIST_CREATE_TASK", { content: "x", due_datetime: "tomorrow" });
  ok("an input name the tool doesn't have is refused before anything runs", r.code === "bad_args" && /due_datetime/.test(r.error) && /due_string/.test(r.error), r.error);
  r = await gw.execute("TODOIST_CREATE_TASK", { content: "x" }, { maxTier: "green" });
  ok("maxTier green refuses a yellow change (for autonomous reads)", r.code === "tier_blocked");
  state({ connected: ["todoist", "gmail", "googlecalendar"], expired: ["gmail"] });
  r = await gw.execute("GMAIL_FETCH_EMAILS", {});
  ok("an expired sign-in comes back in plain words", r.code === "auth_expired" && /Reconnect/.test(r.error), r.error);
  state({ connected: ["todoist"] });
  r = await gw.execute("GMAIL_FETCH_EMAILS", {});
  ok("a service that isn't connected comes back in plain words", r.code === "no_connection", r.code + ": " + r.error);
  state({ connected: ["todoist", "gmail", "googlecalendar"] });

  // ---- limits
  const st0 = usage.stats();
  S.limits.dailyCalls = st0.total + 2;
  ok("calls under the daily limit go through", (await gw.execute("TODOIST_GET_ALL_TASKS", {})).ok && (await gw.execute("TODOIST_GET_ALL_TASKS", {})).ok);
  r = await gw.execute("TODOIST_GET_ALL_TASKS", {});
  ok("past the daily limit a call is refused before it is sent", r.code === "limit" && /daily limit/.test(r.error), r.code);
  S.limits.dailyCalls = 1000; S.limits.dailyAutoCalls = usage.stats().auto + 1;
  ok("one autonomous call fits", (await gw.execute("TODOIST_GET_ALL_TASKS", {}, { source: "heartbeat" })).ok);
  ok("the next autonomous call is refused at the autonomous limit", (await gw.execute("TODOIST_GET_ALL_TASKS", {}, { source: "heartbeat" })).code === "limit");
  ok("chat calls still work after the autonomous limit", (await gw.execute("TODOIST_GET_ALL_TASKS", {}, { source: "chat" })).ok);
  S.limits.dailyAutoCalls = 1000; S.limits.perTickCalls = 2;
  for (let i = 0; i < 2; i++) await gw.execute("TODOIST_GET_ALL_TASKS", {}, { source: "heartbeat", tickId: "tick1" });
  ok("a heartbeat tick stops at its own limit", (await gw.execute("TODOIST_GET_ALL_TASKS", {}, { source: "heartbeat", tickId: "tick1" })).code === "limit" && (await gw.execute("TODOIST_GET_ALL_TASKS", {}, { source: "heartbeat", tickId: "tick2" })).ok);
  S.limits.dailyCalls = usage.stats().total;
  const ap = await gw.execute("GMAIL_SEND_EMAIL", { recipient_email: "y@example.com", subject: "s", body: "b" });
  ok("an action the person approved still runs at the daily limit", (await gw.runApproved(ap.approval.id)).ok);
  S.limits.dailyCalls = 1000;

  // ---- calendar times reach the model in local time (2026-12-20: "02:30Z on the 23rd" was read as Wednesday, but it was the evening before in US time zones)
  {
    const inst = "2026-12-23T02:30:00Z", d = new Date(inst), pad = (n) => String(n).padStart(2, "0");
    const t = JSON.parse(caps.compact({ items: [{ summary: "Made-up movie night", start: { dateTime: inst, timeZone: "Africa/Abidjan" }, end: { dateTime: "2026-12-23T05:16:00+00:00" } }, { summary: "All-day thing", start: { date: "2026-12-20" } }] }, 4000));
    const s = t.items[0].start, wd = d.toLocaleDateString("en-US", { weekday: "long" });
    ok("a UTC calendar time is rewritten in local time with its offset", s.dateTime.slice(0, 16) === d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) && /[+-]\d\d:\d\d$/.test(s.dateTime) && new Date(s.dateTime).getTime() === d.getTime(), s);
    ok("the local weekday and clock time are spelled out, and the event's own zone is dropped", s.localTime.indexOf(wd) === 0 && /\d:\d\d [AP]M/.test(s.localTime) && s.timeZone === undefined && /local time/.test(s.localTime), s);
    ok("an end time with +00:00 is converted too, and all-day dates are left alone", new Date(t.items[0].end.dateTime).getTime() === new Date("2026-12-23T05:16:00Z").getTime() && t.items[1].start.date === "2026-12-20" && !t.items[1].start.localTime, t);
  }

  // ---- the call log
  const L = calls(), text = fs.readFileSync(path.join(dir, "calls.jsonl"), "utf8");
  ok("every run, search, approval and refusal is logged with tool, tier, outcome and time", ["run", "approval", "refused"].every((k) => L.some((x) => x.kind === k)) && L.filter((x) => x.kind === "run").every((x) => x.slug && x.tier && typeof x.ms === "number"));
  ok("the log keeps argument names, never their values", L.some((x) => x.slug === "TODOIST_CREATE_TASK" && x.args && x.args.indexOf("content") >= 0) && !/secret groceries|x@example\.com|y@example\.com/.test(text));
  ok("the API key never appears in the log", !/ak_test_key_123456/.test(text));
  ok("the log says who asked", L.some((x) => x.source === "heartbeat" && x.tick === "tick1") && L.some((x) => x.source === "approved"));

  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(1); });
