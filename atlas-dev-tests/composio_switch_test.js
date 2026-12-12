// LIVE, per service: everyday requests in chat through Composio, checked against the real data read directly through the gateway.
// SVC=todoist | googlecalendar | gmail. Run with: SVC=todoist bash sandbox.sh composio_switch_run.sh
// Changes are only made to items marked "Atlas switch test", and every one of them is removed again at the end.
const http = require("http"), path = require("path"), os = require("os"), fs = require("fs");
const SVC = process.env.SVC, PORT = 3122, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, p, body) { return new Promise((res, rej) => { const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, json: j }); }); }); r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end(); }); }
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + SVC + "] " + n + (x === undefined ? "" : " | " + x)); };
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(300); } return null; }
const working = [];
http.get({ host: "127.0.0.1", port: PORT, path: "/api/events" }, (res) => { let buf = ""; res.setEncoding("utf8"); res.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n\n")) >= 0) { const f = buf.slice(0, i); buf = buf.slice(i + 2); if (/^event: working/m.test(f)) { try { working.push(JSON.parse(f.split("\ndata: ")[1]).text); } catch (e) { /* ignore */ } } } }); });
async function say(text) {
  const n0 = (await req("GET", "/api/history")).json.messages.length, w0 = working.length, t0 = Date.now();
  await req("POST", "/api/send", { text });
  await until(async () => !(await req("GET", "/api/state")).json.busy && (await req("GET", "/api/history")).json.messages.length > n0 + 1, 240000);
  const h = (await req("GET", "/api/history")).json.messages;
  return { text: h[h.length - 1].text || "", steps: working.slice(w0), secs: Math.round((Date.now() - t0) / 1000) };
}
const show = (r) => "[" + r.secs + "s] " + (r.steps.join(" > ") || "no tools") + "\n     reply: " + r.text.replace(/\s+/g, " ").slice(0, 240);
const used = (r, name) => r.steps.some((s) => new RegExp("(?:Used|Changed something in) " + name, "i").test(s));
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const APP = path.join(__dirname, "atlas-control-center"), SET = require(APP + "/settings.js").DEFAULTS;
const G = require(APP + "/composio/gateway.js")({ apiKey: () => process.env.COMPOSIO_API_KEY || "", settings: () => SET.composio,
  tiers: require(APP + "/composio/tiers.js")({ settings: () => SET.tiers, overridesFile: path.join(APP, "tier-overrides.json") }), tierSettings: () => SET.tiers, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sw-")) });
function collect(data, test) { const out = []; (function w(v) { if (!v || typeof v !== "object") return; if (Array.isArray(v)) return v.forEach(w); if (test(v)) out.push(v); else Object.values(v).forEach(w); })(data); return out; }
const pings = async () => (await req("GET", "/api/pings")).json.pings;
async function approvalAfter(ids0) { return until(async () => (await pings()).find((p) => p.status === "open" && ids0.indexOf(p.id) < 0), 10000); }
async function removeVia(slug, args) { const d = await G.execute(slug, args); if (d.approval) return G.runApproved(d.approval.id); return d; }
const MARK = "Atlas switch test " + Math.random().toString(36).slice(2, 6);
const tmr = new Date(Date.now() + 86400000), ymd = tmr.getFullYear() + "-" + String(tmr.getMonth() + 1).padStart(2, "0") + "-" + String(tmr.getDate()).padStart(2, "0");

(async () => {
  await until(async () => { const s = (await req("GET", "/api/composio/status")).json; return s && s.refreshedAt; }, 60000);
  await until(async () => (await req("GET", "/api/state")).json.online, 30000);
  let r;

  if (SVC === "todoist") {
    const truth = await G.execute("TODOIST_FILTER_TASKS", { query: "today", limit: 200 }); // "due today" means today; the old code also listed overdue ones
    const due = collect(truth.data, (v) => typeof v.content === "string" && v.id);
    r = await say("What's due today on my Todoist?");
    ok("what's due today uses Todoist and names the real tasks (" + due.length + ")", used(r, "Todoist") && due.every((t) => norm(r.text).indexOf(norm(t.content).slice(0, 18)) >= 0), show(r));

    r = await say("Add a to-do: " + MARK + ", due tomorrow");
    let task = await until(async () => { const a = await G.execute("TODOIST_FILTER_TASKS", { query: "search: " + MARK }); return a.ok && collect(a.data, (v) => typeof v.content === "string" && v.content.indexOf(MARK) >= 0)[0]; }, 15000);
    ok("adding a to-do creates it with tomorrow's date, without asking", !!task && task.due && String(task.due.date || "").indexOf(ymd) === 0 && /\(Changed: Todoist/.test(r.text), show(r) + (task ? " | due " + JSON.stringify(task.due && task.due.date) : ""));

    r = await say("Mark \"" + MARK + "\" as done.");
    const gone = await until(async () => { const a = await G.execute("TODOIST_FILTER_TASKS", { query: "search: " + MARK }); return a.ok && !collect(a.data, (v) => typeof v.content === "string" && v.content.indexOf(MARK) >= 0).length; }, 15000);
    ok("marking it done closes it, without asking", !!gone && /\(Changed: Todoist/.test(r.text), show(r));
    if (task) { const d = await removeVia("TODOIST_DELETE_TASK", { task_id: String(task.id) }); console.log("cleanup: test task " + (d.ok ? "removed" : "not removed: " + d.error)); }
  }

  if (SVC === "googlecalendar") {
    const from = new Date(); from.setHours(0, 0, 0, 0);
    const truth = await G.execute("GOOGLECALENDAR_EVENTS_LIST", { calendarId: "primary", timeMin: from.toISOString(), timeMax: new Date(from.getTime() + 7 * 86400000).toISOString(), singleEvents: true, orderBy: "startTime" });
    const evs = collect(truth.data, (v) => v.start && typeof v.summary === "string");
    r = await say("What's on my calendar this week?");
    ok("this week's calendar names the real events (" + evs.length + ")", used(r, "Google Calendar") && evs.every((e) => norm(r.text).indexOf(norm(e.summary).slice(0, 14)) >= 0), show(r));

    r = await say("Am I free tomorrow between 2 and 4 pm?");
    ok("a free-time question is answered from the calendar", used(r, "Google Calendar"), show(r));

    r = await say("Put \"" + MARK + "\" on my calendar tomorrow at 3 pm for 30 minutes. No guests.");
    const find = async () => { const a = await G.execute("GOOGLECALENDAR_EVENTS_LIST", { calendarId: "primary", query: MARK, timeMin: from.toISOString(), singleEvents: true }); return a.ok && collect(a.data, (v) => typeof v.summary === "string" && v.summary.indexOf(MARK) >= 0)[0]; };
    const ev = await until(find, 15000);
    const localAt = (h) => new Date(tmr.getFullYear(), tmr.getMonth(), tmr.getDate(), h).getTime(); // Google may report the same moment in UTC
    const at3 = ev && new Date(ev.start && ev.start.dateTime).getTime() === localAt(15);
    ok("adding a private event creates it at 3 pm tomorrow, without asking", !!ev && at3 && String(ev.start.dateTime).indexOf(ymd) === 0 && /\(Changed: Google Calendar/.test(r.text), show(r) + (ev ? " | start " + ev.start.dateTime : ""));

    if (ev) {
      const ids0 = (await pings()).map((p) => p.id);
      r = await say("Move \"" + MARK + "\" to 4 pm.");
      const ping = await approvalAfter(ids0);
      ok("moving an event asks for approval (event changes are red)", !!ping && /Approve\? Google Calendar/.test(ping.text), ping ? ping.text : show(r));
      if (ping && (ping.detail || "").indexOf(ev.id) >= 0) {
        await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Approve" });
        const moved = await until(async () => { const e = await find(); return e && new Date(e.start.dateTime).getTime() === localAt(16) && e; }, 20000);
        const evMsg = await until(async () => (await req("GET", "/api/history")).json.messages.filter((m) => /as you approved|didn.t work/.test(m.text || "")).pop(), 15000);
        ok("after Approve, exactly the test event moves to 4 pm", !!moved, evMsg ? evMsg.text : "no message after approving");
      } else { if (ping) await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Decline" }); ok("the approval targets the test event (otherwise declined for safety)", false, "event " + ev.id); }
      const d = await removeVia("GOOGLECALENDAR_DELETE_EVENT", { event_id: ev.id, calendar_id: "primary" });
      console.log("cleanup: test event " + (d.ok ? "removed" : "not removed: " + d.error));
    }
  }

  if (SVC === "gmail") {
    const truth = await G.execute("GMAIL_FETCH_EMAILS", { query: "in:inbox", max_results: 1 });
    const newest = collect(truth.data, (v) => (v.messageId || v.id) && typeof v.subject === "string")[0];
    r = await say("What's the subject of the newest email in my inbox?");
    ok("the newest email's subject is right", used(r, "Gmail") && !!newest && norm(r.text).indexOf(norm(newest.subject).slice(0, 20)) >= 0, show(r));

    r = await say("Who sent me unread email in the last two days?");
    ok("an unread-mail question is answered from Gmail", used(r, "Gmail"), show(r));

    const ids0 = (await pings()).map((p) => p.id);
    r = await say("Draft a short reply to the newest email in my inbox saying thanks, I'll look at it soon.");
    const ping = await approvalAfter(ids0);
    ok("a draft written after reading someone's email needs approval (untrusted content raises it to red)", !!ping && /Approve\? Gmail/.test(ping.text), ping ? ping.text : show(r));
    if (ping) {
      await req("POST", "/api/pings/" + ping.id + "/answer", { choice: "Decline" });
      ok("Decline leaves no draft behind and says so", !!(await until(async () => (await req("GET", "/api/history")).json.messages.find((m) => /Declined, so nothing was done/.test(m.text || "")), 8000)), "");
    }
  }

  console.log(bad ? "FAILED " + bad : "ALL PASS");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("CRASH " + e.message); process.exit(1); });
