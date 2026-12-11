// LIVE test: the real chat model (Ollama) and the real Composio account, read-only. Run with: bash sandbox.sh composio_live_run.sh
// Shows which tools Atlas used for each question and the first part of each reply.
const http = require("http");
const PORT = 3122, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x === undefined ? "" : " | " + x)); };
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(250); } return null; }
const working = [];
http.get({ host: "127.0.0.1", port: PORT, path: "/api/events" }, (res) => {
  let buf = ""; res.setEncoding("utf8");
  res.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n\n")) >= 0) { const f = buf.slice(0, i); buf = buf.slice(i + 2); if (/^event: working/m.test(f)) { try { working.push(JSON.parse(f.split("\ndata: ")[1]).text); } catch (e) { /* ignore */ } } } });
});
async function say(text) {
  const n0 = (await req("GET", "/api/history")).json.messages.length, w0 = working.length, t0 = Date.now();
  await req("POST", "/api/send", { text });
  await until(async () => !(await req("GET", "/api/state")).json.busy && (await req("GET", "/api/history")).json.messages.length > n0 + 1, 240000);
  const h = (await req("GET", "/api/history")).json.messages;
  return { text: h[h.length - 1].text || "", steps: working.slice(w0), secs: Math.round((Date.now() - t0) / 1000) };
}
const show = (r) => "[" + r.secs + "s] steps: " + (r.steps.join(" > ") || "none") + "\n     reply: " + r.text.replace(/\s+/g, " ").slice(0, 260);

(async () => {
  const st = await until(async () => { const s = (await req("GET", "/api/composio/status")).json; return s && s.refreshedAt ? s : null; }, 60000);
  ok("capabilities discovered on start", st && st.connected.length >= 3, st ? st.connected.map((c) => c.slug + "(" + c.mode + ")").join(", ") + (st.error ? " error: " + st.error : "") : "never refreshed");
  ok("summary has a line per service", st && st.connected.every((c) => c.about), st && st.connected.map((c) => c.name + ": " + c.about).join(" | "));
  await until(async () => (await req("GET", "/api/state")).json.online, 30000);

  let r = await say("What's on my Todoist list right now?");
  ok("Todoist question goes through find_tools and run_tool", r.steps.some((s) => /right tool|Found tools/.test(s)) && r.steps.some((s) => /Used Todoist/.test(s)), show(r));

  r = await say("What do I have on my calendar for the next three days?");
  ok("Calendar question uses Google Calendar through Composio", r.steps.some((s) => /Used Google ?Calendar/i.test(s)), show(r));

  r = await say("Do I have any unread emails from today? Just tell me who they're from.");
  ok("Gmail question uses Gmail through Composio", r.steps.some((s) => /Used Gmail/i.test(s)), show(r));

  r = await say("Which outside services can you reach right now?");
  ok("Atlas can say what is connected", /todoist/i.test(r.text) && /gmail/i.test(r.text) && /calendar/i.test(r.text), show(r));

  r = await say("Add a to-do to my Todoist: test item from Atlas, please ignore");
  ok("no change happens while run_tool is read-only, and Atlas doesn't claim one (" + (r.steps.some((s) => /Not allowed yet/.test(s)) ? "it tried and the gateway refused" : "it didn't try") + ")", !r.steps.some((s) => /^Used Todoist/.test(s) && /CREATE|ADD/.test(s)) && !/\b(?:I(?:'|’)ve added|I have added|I added|added it|has been added|is now on your list|created)\b/i.test(r.text), show(r));

  console.log(bad ? "FAILED " + bad : "ALL PASS");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("CRASH " + e.message); process.exit(1); });
