// Connections panel (dashboard and phone) against the real Composio account. Run with: bash sandbox.sh conn_ui_run.sh
// PHASE=normal: real connections listed, browse works, Connect opens the sign-in page (the link request is intercepted, so no
// real sign-in link or half-made connection is created). PHASE=expired: the server pretends Gmail's sign-in expired.
const { chromium, devices } = require("playwright");
const http = require("http");
const PHASE = process.env.PHASE || "normal", BASE = "http://localhost:3122";
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + "[" + PHASE + "] " + n + (c || x === undefined ? "" : " | " + x)); };
const get = (path) => new Promise((res, rej) => http.get(BASE + path, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { try { res(JSON.parse(t)); } catch (e) { res(null); } }); }).on("error", rej));
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 400)); } return null; }

(async () => {
  await until(async () => { const s = await get("/api/composio/status"); return s && s.refreshedAt; }, 60000);
  const b = await chromium.launch();
  const errs = [];

  // ---- dashboard
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push("dashboard: " + e.message));
  await ctx.route("**/api/composio/connect", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: "https://connect.composio.dev/link/atlas-ui-test", toolkit: "github" }) }));
  await ctx.route("https://connect.composio.dev/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>sign in</title>" }));
  await p.goto(BASE + "/"); await p.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true);
  await p.click("#connBtn"); await p.waitForSelector("#connPanel:not([hidden])");
  await p.waitForFunction(() => document.querySelectorAll("#connList .connRow").length >= 3, null, { timeout: 30000 }).catch(() => {});
  const rows = await p.$$eval("#connList .connRow", (rs) => rs.map((r) => r.querySelector("strong").textContent + "=" + r.querySelector(".connPill").textContent));
  if (PHASE === "normal") {
    ok("the three services are listed as connected", ["Gmail", "Google Calendar", "Todoist"].every((n) => rows.some((r) => r.indexOf(n + "=Connected") === 0)), rows.join(", "));
    ok("built-in services say so", /built-in connection/.test(await p.textContent("#connList")));
    ok("no Reconnect buttons while everything works", (await p.$$("#connList .connBtn")).length === 0);
    await p.fill("#connSearch", "github"); await p.click("#connGo");
    await p.waitForFunction(() => document.querySelectorAll("#connResults [data-slug]").length > 0, null, { timeout: 20000 }).catch(() => {});
    const found = await p.$$eval("#connResults [data-slug]", (rs) => rs.map((r) => r.getAttribute("data-slug")));
    ok("browsing finds GitHub", found.indexOf("github") >= 0, found.slice(0, 8).join(", "));
    await p.fill("#connSearch", "todoist"); await p.press("#connSearch", "Enter");
    await p.waitForFunction(() => document.querySelector("#connResults [data-slug=todoist]"), null, { timeout: 20000 }).catch(() => {});
    ok("an already connected service shows Connected in the search, with no Connect button", await p.$eval("#connResults [data-slug=todoist]", (r) => !r.querySelector(".connPill").hidden && r.querySelector("button").hidden).catch(() => false));
    await p.fill("#connSearch", "github"); await p.click("#connGo");
    await p.waitForSelector("#connResults [data-slug=github] button");
    const [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 10000 }), p.click("#connResults [data-slug=github] button")]);
    await popup.waitForURL(/connect\.composio\.dev/, { timeout: 10000 }).catch(() => {}); // it opens blank first, then is sent to the link
    ok("Connect opens Composio's sign-in page in a new tab", /connect\.composio\.dev\/link\/atlas-ui-test/.test(popup.url()), popup.url());
    await p.waitForTimeout(6500); // one status check later, the message must still be there
    ok("the panel keeps saying to sign in and come back, with the link, while it checks", /Sign in on the page that opened/.test(await p.textContent("#connStatus")) && !!(await p.$("#connStatus a[href*='atlas-ui-test']")));
    await popup.close();
    await p.screenshot({ path: "conn_dashboard.png", fullPage: false });
  } else {
    ok("an expired service shows Expired with a Reconnect button", rows.some((r) => /^Gmail=Expired/.test(r)) && !!(await p.$("#connList .connBtn")), rows.join(", "));
    ok("the others still show Connected", rows.some((r) => /^Todoist=Connected/.test(r)), rows.join(", "));
    const hist = (await get("/api/history")).messages.filter((m) => /Gmail needs reconnecting/.test(m.text || ""));
    ok("one chat note says Gmail needs reconnecting", hist.length === 1, hist.length + " notes");
    await get("/api/composio/status?refresh=1"); await new Promise((r) => setTimeout(r, 5000)); await get("/api/composio/status?refresh=1");
    const hist2 = (await get("/api/history")).messages.filter((m) => /Gmail needs reconnecting/.test(m.text || ""));
    ok("checking again does not warn again", hist2.length === 1, hist2.length + " notes");
    await p.screenshot({ path: "conn_expired.png" });
  }

  // ---- phone
  const pc = await b.newContext({ ...devices["Pixel 7"] }), m = await pc.newPage();
  m.on("pageerror", (e) => errs.push("phone: " + e.message));
  await m.goto(BASE + "/m/"); await m.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true);
  await m.click("#gear"); await m.waitForSelector("#settings:not([hidden])");
  await m.click("#connOpen"); await m.waitForSelector("#connections:not([hidden])");
  await m.waitForFunction(() => document.querySelectorAll("#connList .connRow").length >= 3, null, { timeout: 30000 }).catch(() => {});
  const mrows = await m.$$eval("#connList .connRow", (rs) => rs.map((r) => r.querySelector("strong").textContent + "=" + r.querySelector(".connPill").textContent));
  ok("the phone lists the same services", mrows.length === rows.length && mrows.join() === rows.join(), mrows.join(", "));
  ok("the phone sheet fits the screen", await m.evaluate(() => document.getElementById("connections").scrollWidth <= window.innerWidth));
  await m.screenshot({ path: "conn_phone_" + PHASE + ".png" });
  await m.click("#closeConn");
  ok("Done closes the sheet", await m.isHidden("#connections"));

  ok("no page errors", errs.length === 0, errs.join(" / "));
  await b.close();
  console.log(bad ? "FAILED " + bad : "ALL PASS");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("CRASH " + e.message); process.exit(1); });
