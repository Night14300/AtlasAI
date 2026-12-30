const { chromium } = require("playwright");
const R = "/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/";
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  p.on("pageerror", e => errs.push(e.message));
  await p.goto("http://localhost:3120/"); await p.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true);
  await p.click("#modelsBtn"); await p.waitForTimeout(1200);
  console.log("installed rows:", await p.locator("#mpList .mrow").count(), "| recommended rows:", await p.locator("#mpRec .mrow").count());
  console.log("first row:", (await p.textContent("#mpList .mrow")).replace(/\s+/g, " "));
  await p.click("#mpRec .mrow:has-text('gemma4:26b') button"); await p.waitForTimeout(900);
  console.log("progress shown:", await p.isVisible("#mpBar"), "|", await p.textContent("#mpStatus"));
  await p.waitForFunction(() => /is installed/.test(document.getElementById("mpStatus").textContent), null, { timeout: 12000 });
  console.log("after:", await p.textContent("#mpStatus"));
  await p.click("#mpList .mrow:has-text('gemma4:26b') button:has-text('Use for chat')"); await p.waitForTimeout(800);
  console.log("chat badge on gemma:", /Chat/.test(await p.textContent("#mpList .mrow:has-text('gemma4:26b')")), "| calls badge on llama:", /Calls/.test(await p.textContent("#mpList .mrow:has-text('llama3.1')")));
  console.log("header select:", await p.inputValue("#model"), "|", await p.textContent("#model option:checked"));
  await p.screenshot({ path: R + "ui_models.png" });
  await p.click("#modelsBtn"); await p.waitForTimeout(300);
  await p.setInputFiles("#fileIn", [R + "t.png", R + "t.pdf"]);
  await p.waitForFunction(() => document.querySelectorAll("#tray .att").length === 2 && !/Uploading/.test(document.getElementById("tray").textContent), null, { timeout: 8000 });
  console.log("chips:", (await p.textContent("#tray")).replace(/\s+/g, " "));
  await p.fill("#msg", "what is in these?"); await p.screenshot({ path: R + "ui_tray.png" });
  await p.click("#send"); await p.waitForFunction(() => /I can see it/.test(document.getElementById("log").textContent), null, { timeout: 8000 });
  console.log("tray cleared after send:", await p.isHidden("#tray"));
  console.log("bubble image shown:", await p.locator("#log .msg.user .att-img img").count(), "| file chip:", await p.locator("#log .msg.user .att-file").allTextContents());
  const loaded = await p.evaluate(() => { const i = document.querySelector("#log .att-img img"); return i && i.complete && i.naturalWidth; }); console.log("image actually loads:", loaded);
  await p.screenshot({ path: R + "ui_chat.png" });
  // refused file shows its reason
  await p.setInputFiles("#fileIn", [R + "prog.exe"]); await p.waitForTimeout(1200);
  console.log("bad file chip:", (await p.textContent("#tray")).replace(/\s+/g, " ").slice(0, 120));
  await p.click("#tray .x"); console.log("removed:", await p.isHidden("#tray"));
  // paste-free drop simulation: attach via the page API path
  await p.reload(); await p.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true); await p.waitForTimeout(800);
  console.log("history keeps attachments after reload:", await p.locator("#log .msg.user .att-img img").count());
  // phone app
  const m = await (await b.newContext({ viewport: { width: 400, height: 800 } })).newPage(); m.on("pageerror", e => errs.push("m:" + e.message));
  await m.goto("http://localhost:3120/m/"); await m.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 10000 });
  await m.setInputFiles("#fileIn", [R + "t.txt"]);
  await m.waitForFunction(() => document.querySelectorAll("#tray .att").length === 1 && !/Uploading/.test(document.getElementById("tray").textContent), null, { timeout: 8000 });
  await m.fill("#msg", "summarize"); await m.click("#send"); await m.waitForTimeout(2500);
  console.log("phone bubble:", (await m.textContent("#log")).replace(/\s+/g, " ").slice(-170));
  await m.screenshot({ path: R + "ui_phone.png" });
  console.log("page errors:", errs.length ? errs.join("; ") : "none");
  await b.close();
})().catch(e => { console.log("UI ERROR", e.message.split("\n")[0]); process.exit(1); });
