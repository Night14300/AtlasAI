"use strict";
// Atlas's own Chrome window (README 103), with its own profile and sign-ins, driven over a private pipe (no open port, so no other
// program can use it). He can only reach public web pages: this PC, the home network and the tailnet are blocked in the browser itself,
// because Atlas's own Approve buttons live there. Clicks and typing go straight to the page; the real mouse is never used.
const fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const { privateHost, MONEY, parse } = require("./windows"), P = require("./pixels");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PRIVATE = ["localhost", "*.localhost", "127.*", "0.0.0.0", "10.*", "192.168.*", "169.254.*", "172.1?.*", "172.2?.*", "172.3?.*", "100.*", "\\[*", "*.ts.net", "*.local", "*.lan", "*.home.arpa", "*.internal"];

// Runs in the page, in a world of its own that the page's scripts can't see. Finds what can be clicked or typed in.
const FIND = `(() => {
  const out = [], els = [], txt = (s) => String(s || "").replace(/\\s+/g, " ").trim().slice(0, 140);
  const roots = [document]; for (const f of document.querySelectorAll("iframe")) { try { if (f.contentDocument && f.contentDocument.body) roots.push(f.contentDocument); } catch (e) {} }
  let password = false;
  const nameOf = (e) => { const by = (e.getAttribute("aria-labelledby") || "").split(/\\s+/).map((i) => i && e.ownerDocument.getElementById(i)).filter(Boolean).map((x) => x.innerText).join(" ");
    const im = e.querySelector && e.querySelector("img[alt],svg title"); return txt(e.getAttribute("aria-label") || by || (e.labels && e.labels[0] && e.labels[0].innerText) || (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) ? (/^(submit|button|reset)$/.test(e.type) ? e.value : "") || e.placeholder || e.name : e.innerText) || e.title || (im && (im.alt || im.textContent)) || ""); };
  for (const root of roots) {
    let ox = 0, oy = 0; if (root !== document && root.defaultView && root.defaultView.frameElement) { const r = root.defaultView.frameElement.getBoundingClientRect(); ox = r.x; oy = r.y; }
    for (const e of root.querySelectorAll('a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=menuitem],[role=tab],[role=checkbox],[role=radio],[role=option],[role=switch],[role=textbox],[role=combobox],[contenteditable=""],[contenteditable=true]')) {
      const s = root.defaultView.getComputedStyle(e), r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || s.display === "none" || e.disabled || e.type === "hidden") continue;
      const secret = e.type === "password" || /cc-|one-time-code|password/.test(e.autocomplete || "") || /card.?num|cvv|cvc|security.?code|routing|account.?num|\\bssn\\b/i.test([e.name, e.id, nameOf(e)].join(" ")); if (e.type === "password") password = true;
      const edit = /^(TEXTAREA)$/.test(e.tagName) || (e.tagName === "INPUT" && !/^(submit|button|reset|checkbox|radio|file|image|range|color)$/.test(e.type)) || e.isContentEditable || /textbox/.test(e.getAttribute("role") || "");
      const type = edit ? "field" : e.tagName === "A" || e.getAttribute("role") === "link" ? "link" : e.type === "checkbox" || e.getAttribute("role") === "checkbox" ? "checkbox" : e.type === "file" ? "file" : e.tagName === "SELECT" ? "list" : "button";
      const name = nameOf(e); if (!name && !edit) continue;
      els.push(e); out.push({ i: out.length, type, name, secret, form: !!e.form, search: e.type === "search" || /search|\\bq\\b/i.test([e.name, e.id, e.getAttribute("role"), name].join(" ")), value: edit && !secret ? txt(e.value === undefined ? e.innerText : e.value) : undefined, inView: r.bottom > 0 && r.top < innerHeight });
      if (out.length >= 400) break;
    }
  }
  globalThis.__els = els; return { items: out, password, title: document.title, url: location.href };
})()`;
const POINT = (x, y, label) => `(() => { let h = document.getElementById("__atlas_pointer"); if (!h) { h = document.createElement("div"); h.id = "__atlas_pointer"; h.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transition:transform .55s cubic-bezier(.4,0,.2,1);transform:translate(" + innerWidth / 2 + "px," + innerHeight / 2 + "px)"; const s = h.attachShadow({ mode: "closed" }); s.innerHTML = '<svg width="24" height="34" viewBox="0 0 45 64" style="display:block;filter:drop-shadow(0 1px 2px #0008)"><path d="M3 3v51l13-12 9 20 9-4-9-19 17-1z" fill="#ff781e" stroke="#fff" stroke-width="3"/></svg><span style="position:absolute;left:22px;top:28px;background:#18140fEE;color:#ff9646;font:600 13px Segoe UI,sans-serif;padding:3px 8px;white-space:nowrap;max-width:320px;overflow:hidden;text-overflow:ellipsis"></span>'; h.__s = s.querySelector("span"); document.documentElement.appendChild(h); h.offsetWidth; } h.__s.textContent = ${JSON.stringify(label)}; h.__s.style.display = ${JSON.stringify(label)} ? "" : "none"; h.style.transform = "translate(${x}px,${y}px)"; })()`;

function chromePath() {
  return [process.env.ATLAS_DESK_CHROME, path.join(process.env.ProgramFiles || "", "Google/Chrome/Application/chrome.exe"), path.join(process.env["ProgramFiles(x86)"] || "", "Google/Chrome/Application/chrome.exe"), path.join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"), path.join(process.env["ProgramFiles(x86)"] || "", "Microsoft/Edge/Application/msedge.exe")].find((f) => f && fs.existsSync(f)) || "";
}
// Why an address is off limits, or "".
function badUrl(u) { const x = parse(u); if (!x || !/^https?:$/.test(x.protocol)) return "only http and https pages can be opened"; if (x.username || x.password) return "that address carries a sign-in"; if (!TEST_OK(x) && privateHost(x.hostname)) return "addresses on this PC or the home network are off limits"; if (MONEY.test(x.hostname.replace(/[.-]/g, " "))) return "banks, payments and money pages are off limits"; return ""; }
const TEST_OK = (x) => !!process.env.ATLAS_DESK_TEST_HOST && process.env.ATLAS_DESK_TEST_HOST.split(",").includes(x.host); // tests only
// The same addresses once more, where Chrome looks addresses up: that also stops WebSockets, which the block on requests never sees.
const RESOLVE = () => { const test = (process.env.ATLAS_DESK_TEST_HOST || "").split(",").map((x) => x.replace(/:\d+$/, "")).filter(Boolean); return PRIVATE.map((h) => h.replace("\\[", "[")).filter((h) => !test.some((t) => new RegExp("^" + h.replace(/[.[\]]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$").test(t))).map((h) => "MAP " + h + " ~NOTFOUND").join(","); };

module.exports = function createChrome(o) {
  // o.profile: the folder of his own profile; o.log(text)
  let proc = null, w = null, r = null, buf = [], n = 0, session = "", target = "", world = 0, dialogs = []; const wait = new Map(), sessions = new Map();
  function gone() { proc = null; feed = null; w = r = null; session = target = ""; world = 0; sessions.clear(); for (const x of wait.values()) x.no(new Error("Atlas's browser window was closed.")); wait.clear(); }
  function send(method, params, sid) {
    if (!w) return Promise.reject(new Error("Atlas's browser window was closed."));
    return new Promise((yes, no) => { const id = ++n, t = setTimeout(() => { wait.delete(id); no(new Error("The browser didn't answer.")); }, 30000); wait.set(id, { yes: (v) => { clearTimeout(t); yes(v); }, no: (e) => { clearTimeout(t); no(e); } }); w.write(JSON.stringify(Object.assign({ id, method, params: params || {} }, sid ? { sessionId: sid } : {})) + "\0"); });
  }
  const page = (m, p) => send(m, p, session);
  async function attached(sid, info) { // a new page: block private addresses before it may load anything
    if ([...sessions.values()].includes(info.targetId)) return void send("Runtime.runIfWaitingForDebugger", {}, sid).catch(() => {}); sessions.set(sid, info.targetId);
    try {
      // Sent in this order without waiting in between: a paused page only answers some of these once it runs. The block comes first.
      const block = send("Fetch.enable", { patterns: PRIVATE.flatMap((h) => ["http://", "https://", "ws://", "wss://"].flatMap((s) => [{ urlPattern: s + h + "/*" }, { urlPattern: s + h + ":*" }])) }, sid);
      const rest = [send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sid), send("Page.enable", {}, sid)].map((x) => x.catch(() => {}));
      // An ordinary worker has no block of its own: its requests go through the page's. Every other kind stays paused when it can't be blocked.
      if (info.type === "worker") await block.catch((e) => { if (!/wasn't found/.test(e.message)) throw e; }); else await block;
      await send("Runtime.runIfWaitingForDebugger", {}, sid); await Promise.all(rest);
      if (info.type === "page") { session = sid; target = info.targetId; world = 0; }
    } catch (e) { /* closed already */ }
  }
  function onMsg(m) {
    if (m.id) { const x = wait.get(m.id); if (x) { wait.delete(m.id); m.error ? x.no(new Error(m.error.message)) : x.yes(m.result); } return; }
    if (m.method === "Target.attachedToTarget") { const t = m.params.targetInfo; if (t.type === "page" || t.type === "iframe" || /worker/.test(t.type)) attached(m.params.sessionId, t); else send("Runtime.runIfWaitingForDebugger", {}, m.params.sessionId).catch(() => {}); }
    else if (m.method === "Page.screencastFrame") fed(m);
    else if (m.method === "Target.detachedFromTarget") { sessions.delete(m.params.sessionId); if (m.params.sessionId === session) { const last = [...sessions.keys()].pop(); session = last || ""; target = last ? sessions.get(last) : ""; world = 0; } }
    else if (m.method === "Fetch.requestPaused") { let u = null; try { u = new URL(m.params.request.url); } catch (e) { /* bad */ } const fine = u && TEST_OK(u); send(fine ? "Fetch.continueRequest" : "Fetch.failRequest", fine ? { requestId: m.params.requestId } : { requestId: m.params.requestId, errorReason: "AddressUnreachable" }, m.sessionId).catch(() => {}); }
    else if (m.method === "Page.javascriptDialogOpening") { dialogs.push(String(m.params.message).slice(0, 200)); send("Page.handleJavaScriptDialog", { accept: m.params.type === "alert" }, m.sessionId).catch(() => {}); } // questions are answered with No
    else if (m.method === "Page.frameNavigated" && m.sessionId === session && !m.params.frame.parentId) world = 0;
  }
  let opening = null;
  function open() {
    if (proc && session) return Promise.resolve(); if (opening) return opening;
    return (opening = (async () => {
      const exe = chromePath(); if (!exe) throw new Error("Chrome isn't installed on this PC."); fs.mkdirSync(o.profile, { recursive: true });
      const args = ["--remote-debugging-pipe", "--user-data-dir=" + o.profile, "--no-first-run", "--no-default-browser-check", "--disable-features=Translate", "--window-size=1280,860", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--host-resolver-rules=" + RESOLVE()];
      if (process.env.ATLAS_DESK_HEADLESS) args.push("--headless=new"); args.push("about:blank");
      proc = spawn(exe, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: false }); const me = proc; w = proc.stdio[3]; r = proc.stdio[4]; buf = [];
      w.on("error", () => {}); proc.on("exit", () => { if (proc === me) gone(); }); proc.on("error", () => { if (proc === me) gone(); });
      let rest = ""; r.setEncoding("utf8"); r.on("data", (d) => { rest += d; let i; while ((i = rest.indexOf("\0")) >= 0) { const t = rest.slice(0, i); rest = rest.slice(i + 1); try { onMsg(JSON.parse(t)); } catch (e) { /* half a line */ } } }); r.on("error", () => {});
      await send("Target.setDiscoverTargets", { discover: true }); await send("Browser.setDownloadBehavior", { behavior: "deny" });
      await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
      for (let i = 0; i < 80 && !session; i++) await sleep(100);
      if (!session) { const t = (await send("Target.getTargets")).targetInfos.find((x) => x.type === "page"); if (t) await send("Target.attachToTarget", { targetId: t.targetId, flatten: true }); for (let i = 0; i < 40 && !session; i++) await sleep(100); }
      if (!session) throw new Error("Atlas's browser window didn't open.");
    })().catch((e) => { close(); throw e; }).finally(() => { opening = null; }));
  }
  async function js(code) { // in his own world inside the page
    for (let i = 0; ; i++) {
      try {
        if (!world) { const f = (await page("Page.getFrameTree")).frameTree.frame.id; world = (await page("Page.createIsolatedWorld", { frameId: f, worldName: "atlas" })).executionContextId; }
        const x = await page("Runtime.evaluate", { expression: code, contextId: world, returnByValue: true, awaitPromise: true }); if (x.exceptionDetails) throw new Error("page: " + ((x.exceptionDetails.exception || {}).description || x.exceptionDetails.text).slice(0, 200)); return x.result.value;
      } catch (e) { if (i > 1 || /^page:/.test(e.message)) throw e; world = 0; await sleep(300); }
    }
  }
  async function settle(ms) { // until the page is loaded and quiet
    await sleep(350); for (let i = 0; i < (ms || 12000) / 250; i++) { try { if (await js("document.readyState") === "complete") break; } catch (e) { /* moving */ } await sleep(250); } await sleep(500);
  }
  async function check() { const u = await js("location.href"); if (u === "about:blank" || /^chrome-error:/.test(u)) return u; const bad = badUrl(u); if (bad) { await page("Page.navigate", { url: "about:blank" }); throw new Error("The page moved to an address that is off limits (" + bad + ")."); } return u; }
  async function go(url) {
    const bad = badUrl(url); if (bad) throw new Error("Not opened: " + bad + "."); await open(); const x = await page("Page.navigate", { url: parse(url).href }); world = 0;
    if (x.errorText && !/ERR_ABORTED/.test(x.errorText)) throw new Error("The page didn't load (" + x.errorText.replace("net::", "") + ")."); await settle(); const u = await check(); if (/^chrome-error:/.test(u)) throw new Error("The page didn't load."); return { url: u, title: await js("document.title") };
  }
  const items = async () => { await open(); await check(); return js(FIND); };
  async function spot(i, label) { // bring it into view and move the pointer there
    const b = await js(`(async () => { const e = globalThis.__els && globalThis.__els[${Number(i)}]; if (!e || !e.isConnected) return null; e.scrollIntoView({ block: "center", behavior: "instant" }); await new Promise((r) => setTimeout(r, 250)); const r = e.getBoundingClientRect(); let ox = 0, oy = 0; const f = e.ownerDocument.defaultView.frameElement; if (f) { const q = f.getBoundingClientRect(); ox = q.x; oy = q.y; } return { x: ox + r.x + Math.min(r.width / 2, 300), y: oy + r.y + r.height / 2 }; })()`);
    if (!b) throw new Error("That item is gone from the page."); await js(POINT(Math.round(b.x), Math.round(b.y), label || "")); await sleep(620); return b;
  }
  const mouse = async (b) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await page("Input.dispatchMouseEvent", Object.assign({ type, x: b.x, y: b.y }, type === "mouseMoved" ? {} : { button: "left", clickCount: 1 })); };
  async function click(i, label) { const from = await js("location.href+document.body.innerText.length"), tab = target, b = await spot(i, label); await mouse(b); await settle(6000); const url = await check(); if (/^chrome-error:/.test(url)) throw new Error("That led to a page that didn't load or is off limits."); let now = ""; try { now = await js("location.href+document.body.innerText.length"); } catch (e) { /* moving */ } return { url, changed: now !== from || target !== tab }; }
  async function type(i, text, label) {
    const b = await spot(i, label); await mouse(b); await sleep(150);
    const fine = await js(`(() => { const e = globalThis.__els[${Number(i)}]; e.focus(); const a = e.ownerDocument.activeElement; if (a !== e && !e.contains(a)) return false; if (e.type === "password") return false; if (e.select) e.select(); else { const s = e.ownerDocument.getSelection(); s.selectAllChildren(e); s.collapseToEnd(); } return true; })()`);
    if (!fine) throw new Error("The field didn't take the text."); await page("Input.insertText", { text }); await sleep(250);
    const got = await js(`(() => { const e = globalThis.__els[${Number(i)}]; return e.value === undefined ? e.innerText : e.value; })()`), norm = (s) => String(s).replace(/\s+/g, " ").trim(); if (!norm(got).includes(norm(text).slice(0, 2000))) throw new Error("The text didn't stay in the field.");
  }
  async function enter() { for (const type of ["keyDown", "keyUp"]) await page("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined }); await settle(8000); return { url: await check() }; }
  const focused = () => js(`(() => { const e = document.activeElement; return e ? { search: e.type === "search" || /search|\\bq\\b/i.test([e.name, e.id, e.getAttribute("role"), e.placeholder, e.getAttribute("aria-label")].join(" ")), secret: e.type === "password" } : {}; })()`);
  const text = async (max) => { await check(); return js(`(() => { const m = document.querySelector("article,main,[role=main]"), t = m && m.innerText.trim().length > 400 ? m.innerText : document.body.innerText; return t.replace(/[ \\t]+/g, " ").replace(/\\n\\s*\\n+/g, "\\n").trim().slice(0, ${Number(max) || 9000}); })()`); };
  const scroll = async () => { await js("scrollBy({top:innerHeight*0.8,behavior:'smooth'})"); await sleep(500); };
  // Only real results: on the search sites he knows, the result titles; elsewhere, no menus, footers or side columns (DuckDuckGo's menu
  // links to its own browser, and he once took that for a result).
  const links = () => js(`(() => { const seen = new Set(), out = [], ddg = /(^|\\.)duckduckgo\\.com$/.test(location.hostname), wiki = /\\.wikipedia\\.org$/.test(location.hostname); for (const a of document.querySelectorAll(ddg ? "a[data-testid=result-title-a],a.result__a" : wiki ? ".mw-search-result-heading a" : "a[href]")) { if (!/^https?:/.test(a.href) || /duckduckgo\\.com\\/y\\.js/.test(a.href) || (!ddg && !wiki && a.closest("nav,header,footer,aside,[role=navigation],[role=menu],[role=banner],[role=contentinfo]"))) continue; const u = new URL(a.href); const real = u.searchParams.get("uddg") || u.searchParams.get("url") || a.href; let h; try { h = new URL(real).hostname; } catch (e) { continue; } const t = (a.innerText || "").replace(/\\s+/g, " ").trim(); if ((!wiki && (h === location.hostname || h.endsWith("." + location.hostname.split(".").slice(-2).join(".")))) || t.length < (wiki ? 2 : 12) || seen.has(real.split("#")[0])) continue; seen.add(real.split("#")[0]); out.push({ url: real, host: h, title: t.slice(0, 160) }); if (out.length >= 25) break; } return out; })()`);
  // The page wants proof that a person is there. That is for the person to give, never for Atlas.
  const human = () => js(`/bots use DuckDuckGo too|complete the following challenge|(?:confirm|verify|prove)[^.]{0,40}\\bhuman\\b|unusual traffic|(?:are|you're) not a robot/i.test(document.body.innerText.slice(0, 20000))`);
  // The live feed (README 110, 113). Chrome sends every new picture of the page by itself. Asking it for a picture of only a part makes the
  // visible window show just that part for a moment: it flashed about ten times a second. So: whole pictures only, and cut here.
  let feed = null, tapped = 0;
  const picture = async () => Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64");
  async function active(on) { // many games pause when their window isn't the active one
    await page("Emulation.setFocusEmulationEnabled", { enabled: !!on }).catch(() => {}); if (feed) { const s = feed.sid; feed = null; await send("Page.stopScreencast", {}, s).catch(() => {}); }
    if (on) { feed = { sid: session, at: 0, png: null, f: null }; await page("Page.startScreencast", { format: "png", maxWidth: 1280, maxHeight: 1280, everyNthFrame: 1 }).catch(() => { feed = null; }); for (let i = 0; i < 40 && feed && !feed.png; i++) await sleep(25); }
  }
  function fed(m) { send("Page.screencastFrameAck", { sessionId: m.params.sessionId }, m.sessionId).catch(() => {}); if (feed && m.sessionId === feed.sid) { feed.png = m.params.data; feed.f = null; feed.at = Date.now(); } }
  // A part of the page as plain colours. Nothing new since the last key for a while: perhaps the feed stands still, so he looks for himself once.
  async function frame(box, width) {
    if (!feed || feed.sid !== session || !feed.png || (feed.at < tapped && Date.now() - tapped > 250)) { const now = Date.now(), d = P.decode(await picture()); if (!feed || feed.sid !== session) return P.cut(d, box, width); if (feed.at <= now) { feed.f = d; feed.png = feed.png || "-"; feed.at = now; } }
    if (!feed.f) feed.f = P.decode(Buffer.from(feed.png, "base64")); return P.cut(feed.f, box, width);
  }
  async function arrow(k) { const key = { up: ["ArrowUp", 38], down: ["ArrowDown", 40], left: ["ArrowLeft", 37], right: ["ArrowRight", 39] }[k]; if (!key) throw new Error("That key isn't on the list."); tapped = Date.now(); for (const type of ["rawKeyDown", "keyUp"]) await page("Input.dispatchKeyEvent", { type, key: key[0], code: key[0], windowsVirtualKeyCode: key[1] }); }
  async function shot() { await check(); return (await page("Page.captureScreenshot", { format: "jpeg", quality: 70 })).data; }
  const unpoint = () => js(`(() => { const h = document.getElementById("__atlas_pointer"); if (h) h.remove(); })()`).catch(() => {});
  function close() { const p = proc; if (!p) return; send("Browser.close").catch(() => {}); setTimeout(() => { try { p.kill(); } catch (e) { /* gone */ } }, 2500).unref(); gone(); }
  const front = async () => { await open(); await page("Page.bringToFront"); };
  return { picture, frame, arrow, active, open, go, items, click, type, enter, focused, text, scroll, links, human, shot, unpoint, close, front, settle, isOpen: () => !!(proc && session), pid: () => proc && proc.pid, url: async () => (proc && session ? check() : ""), dialogs: () => dialogs.splice(0) };
};
Object.assign(module.exports, { badUrl, chromePath });
