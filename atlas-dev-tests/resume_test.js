const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  let n = 0; p.on("request", r => { if (r.url().includes("/api/events")) n++; });
  const links = []; 
  await p.goto("http://localhost:3114/");
  await p.waitForFunction(() => window.AtlasClient && window.AtlasClient.link === true, null, { timeout: 8000 });
  await p.evaluate(() => { window.AtlasClient.on("link", v => (window.__l = (window.__l || []).concat([String(v)]))); });
  const base = n; console.log("event streams opened so far:", base);
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await p.waitForTimeout(500); console.log("fresh resume -> extra connects:", n - base, "(expect 0)");
  await p.evaluate(() => { const r = Date.now; Date.now = () => r() + 60000; document.dispatchEvent(new Event("visibilitychange")); });
  await p.waitForTimeout(1200);
  console.log("stale resume -> extra connects:", n - base, "(expect 1)");
  console.log("link sequence:", await p.evaluate(() => window.__l), "final link:", await p.evaluate(() => window.AtlasClient.link));
  await b.close();
})();
