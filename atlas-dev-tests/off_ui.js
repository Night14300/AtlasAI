const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ args: ["--host-resolver-rules=MAP phone.test 127.0.0.1"] }); const ctx = await b.newContext({ viewport: { width: 400, height: 800 } });
  await ctx.addInitScript(() => {
    let sub = null; const calls = [];
    window.__calls = calls;
    const reg = { pushManager: { getSubscription: () => Promise.resolve(sub),
      subscribe: () => { calls.push("subscribe"); sub = { options: { applicationServerKey: null }, unsubscribe: () => { calls.push("unsubscribe"); sub = null; return Promise.resolve(true); }, toJSON: () => ({ endpoint: "https://x.example/p", keys: { p256dh: "a", auth: "b" } }) }; return Promise.resolve(sub); } } };
    const sw = { register: () => Promise.resolve(reg), ready: Promise.resolve(reg), addEventListener() {} };
    Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
    window.PushManager = function () {};
    window.Notification = { permission: "granted", requestPermission: () => Promise.resolve("granted") };
  });
  const apis = []; ctx.on("request", r => { if (r.url().includes("/api/push")) apis.push(r.method() + " " + new URL(r.url()).pathname); });
  const O = { headers: { Origin: "http://localhost:3115", "Content-Type": "application/json" } };
  const nc = await (await ctx.request.post("http://localhost:3115/api/pair/new", O)).json();
  const p = await ctx.newPage();
  await p.goto("http://phone.test:3115/m/"); await p.waitForTimeout(800);
  const st0 = await p.evaluate((code) => fetch("/api/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name: "Test phone" }) }).then(r => r.status), nc.code);
  console.log("paired:", st0);
  await p.reload(); await p.waitForTimeout(1500);
  await p.click("#gear"); await p.waitForTimeout(500);
  const st = async (l) => console.log(l, "| note:", await p.textContent("#notifNote"), "| main:", await p.textContent("#notifBtn"), "| offVisible:", await p.isVisible("#notifOff"));
  await st("granted, not subscribed");
  await p.click("#notifBtn"); await p.waitForTimeout(800); await st("after Turn on");
  await p.click("#notifOff"); await p.waitForTimeout(800); await st("after Turn off");
  console.log("browser calls:", await p.evaluate(() => window.__calls.join(",")));
  console.log("api calls:", apis.join(" ; "));
  await b.close();
})();
