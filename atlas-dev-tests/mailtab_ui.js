// Email tab in the dashboard, driven in a real browser. Run with: bash sandbox.sh mailtab_ui_run.sh  (SHOTS=<folder> keeps screenshots)
const { chromium } = require("playwright"), http = require("http"), path = require("path");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), SHOTS = process.env.SHOTS || ".";
function rq(m, p, b) { return new Promise((res) => { const r = http.request({ host: "127.0.0.1", port: 3121, path: p, method: m, headers: { "Content-Type": "application/json" } }, (x) => { const c = []; x.on("data", (d) => c.push(d)); x.on("end", () => res(Buffer.concat(c).toString())); }); if (b) r.write(JSON.stringify(b)); r.end(); }); }
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
(async () => {
  const u = new URL(JSON.parse(await rq("POST", "/api/google/connect", {})).url);
  await new Promise((res) => http.get("http://127.0.0.1:4999/challenge?c=" + encodeURIComponent(u.searchParams.get("code_challenge")), (x) => { x.resume(); x.on("end", res); }));
  await rq("GET", "/google/callback?code=goodcode&state=" + u.searchParams.get("state"));

  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1300, height: 860 } }), errs = [];
  pg.on("pageerror", (e) => errs.push(e.message));
  await pg.goto("http://127.0.0.1:3121/"); await sleep(1500);
  await pg.click("#emailBtn");
  ok("the Email tab opens", await pg.isVisible("#emailPanel") && (await pg.textContent("#mtScan")) === "Find marketing senders");
  await pg.click("#mtScan");
  await pg.waitForSelector(".mtRow", { timeout: 30000 });
  ok("the senders appear as a checklist, one row per company", (await pg.$$(".mtRow")).length === 6);
  const nytRow = await pg.textContent('.mtRow[data-key="newyorktimes.com,nytimes.com"]');
  ok("the New York Times is one row with its addresses and total", /The New York Times/.test(nytRow) && /3 addresses at newyorktimes\.com, nytimes\.com/.test(nytRow) && /450/.test(nytRow) && /Also as: NYT Cooking/.test(nytRow), nytRow);
  ok("the status says what was found", /Found 6 senders in 1,200 emails/.test(await pg.textContent("#mtStatus")), await pg.textContent("#mtStatus"));
  ok("Archive selected waits for a tick", await pg.isDisabled("#mtCount"));
  await pg.click('.mtRow[data-key="shop.example"]');
  await pg.click('.mtRow[data-key="kayak.example"]');
  ok("ticking shows how many are picked", /2 ticked/.test(await pg.textContent("#mtPicked")) && !(await pg.isDisabled("#mtCount")));
  await pg.screenshot({ path: path.join(SHOTS, "mailtab_list.png") });
  await pg.click("#mtCount");
  await pg.waitForSelector("#mtConfirm:not([hidden])");
  ok("it asks to approve the exact number", /Archive 300 inbox emails from 2 senders\? They stay in All Mail\./.test(await pg.textContent("#mtConfirmText")), await pg.textContent("#mtConfirmText"));
  await pg.screenshot({ path: path.join(SHOTS, "mailtab_confirm.png") });
  await pg.click("#mtYes");
  await pg.waitForFunction(() => /Archived 300/.test(document.getElementById("mtStatus").textContent));
  ok("after approving, the archived senders leave the list", (await pg.$$(".mtRow")).length === 4 && (await pg.isHidden("#mtConfirm")));
  await pg.screenshot({ path: path.join(SHOTS, "mailtab_done.png") });
  await pg.setViewportSize({ width: 390, height: 800 }); await sleep(300);
  ok("no sideways scrolling on a narrow window", await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await pg.screenshot({ path: path.join(SHOTS, "mailtab_narrow.png") });

  // The phone app: Settings > Email clean-up.
  const ph = await b.newPage({ viewport: { width: 390, height: 800 } });
  ph.on("pageerror", (e) => errs.push("phone: " + e.message));
  await ph.goto("http://127.0.0.1:3121/m/"); await sleep(1500);
  await ph.click("#gear"); await sleep(400);
  await ph.click("#mtOpen");
  await ph.waitForSelector("#mailtidy:not([hidden]) .mtRow");
  ok("phone: the sheet opens with the senders still listed", (await ph.$$(".mtRow")).length === 4 && /Search again/.test(await ph.textContent("#mtScan")));
  await ph.click("#mtScan");
  await ph.waitForFunction(() => document.querySelectorAll(".mtRow").length === 6 && /Found 6 senders/.test(document.getElementById("mtStatus").textContent), null, { timeout: 30000 });
  ok("phone: searching again lists every sender", true);
  ok("phone: the bottom bar waits for a tick", await ph.isHidden("#mtBar"));
  await ph.click('.mtRow[data-key="state.edu"]');
  ok("phone: ticking shows the archive button", await ph.isVisible("#mtCount") && /Archive 1 sender/.test(await ph.textContent("#mtCount")));
  await ph.click("#mtCount");
  await ph.waitForSelector("#mtYes:not([hidden])");
  ok("phone: it asks to approve the exact number", /Archive 150 inbox emails from State College\? They stay in All Mail\./.test(await ph.textContent("#mtConfirmText")), await ph.textContent("#mtConfirmText"));
  const box = await ph.$eval("#mtYes", (e) => e.getBoundingClientRect().bottom);
  ok("phone: the Archive button is on screen", box <= 800, box);
  await ph.screenshot({ path: path.join(SHOTS, "mailtab_phone_confirm.png") });
  const before = (await rq("GET", "/api/mailtidy")).length;
  await ph.click("#mtYes");
  await ph.waitForFunction(() => /Archived 150 emails from State College/.test(document.getElementById("mtStatus").textContent));
  ok("phone: after approving, the sender leaves the list and the bar closes", (await ph.$$(".mtRow")).length === 5 && await ph.isHidden("#mtBar"));
  await ph.screenshot({ path: path.join(SHOTS, "mailtab_phone_done.png") });
  ok("phone: no sideways scrolling", await ph.evaluate(() => document.getElementById("mailtidy").scrollWidth <= window.innerWidth + 1));
  ok("no page errors", !errs.length, errs.join(" / ") + (before ? "" : ""));
  await b.close();
  console.log(bad ? bad + " failed" : "all passed");
})().catch((e) => { console.log("FAIL crashed: " + e.message); process.exit(0); });
