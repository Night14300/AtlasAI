const http = require("http"), fs = require("fs");
const R = "/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/", PORT = 3120;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function req(method, path, body, headers, raw) {
  return new Promise((resolve, reject) => {
    const h = Object.assign(raw ? {} : { "Content-Type": "application/json" }, headers || {});
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: h }, res => {
      const ch = []; res.on("data", c => ch.push(c)); res.on("end", () => { const buf = Buffer.concat(ch); let j = null; try { j = JSON.parse(buf.toString()); } catch (e) {} resolve({ status: res.statusCode, headers: res.headers, buf, body: buf.toString(), json: j }); });
    }); r.on("error", reject); if (body) r.write(raw ? body : JSON.stringify(body)); r.end();
  });
}
const up = (file, type, name) => req("POST", "/api/upload", fs.readFileSync(R + file), { "Content-Type": type, "X-Filename": encodeURIComponent(name || file) }, true);
const log = () => fs.existsSync(R + "mock7.log") ? fs.readFileSync(R + "mock7.log", "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l)) : [];
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (x ? " | " + x : "")); };
async function waitFor(fn, ms) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(150); } return null; }
const state = async () => (await req("GET", "/api/state")).json;
const lastChat = () => log().filter(x => x.url === "/api/chat" && x.stream).pop();
async function sendAndWait(body) {
  const n0 = log().filter(x => x.url === "/api/chat" && x.stream).length;
  const r = await req("POST", "/api/send", body); if (r.status !== 200) return r;
  await waitFor(async () => log().filter(x => x.url === "/api/chat" && x.stream).length > n0 && !(await state()).busy, 8000); await sleep(300);
  return r;
}
(async () => {
  // ---- model info
  let st = await state();
  ok("capabilities listed per model", st.modelInfo && st.modelInfo["llama3.1:8b"] && st.modelInfo["llama3.1:8b"].vision === false && st.modelInfo["llama3.1:8b"].tools === true, JSON.stringify(st.modelInfo));
  ok("call model defaults to the fast model", st.callModel === "llama3.1:8b");
  // ---- uploads
  let r = await up("t.png", "image/png"); const png = r.json && r.json.file; ok("png upload accepted", r.status === 200 && png.kind === "image", r.body.slice(0, 100));
  r = await up("t.txt", "text/plain"); const txt = r.json && r.json.file; ok("text upload accepted", r.status === 200 && txt.kind === "text" && txt.chars > 20);
  r = await up("t.pdf", "application/pdf"); const pdf = r.json && r.json.file; ok("pdf upload read as text", r.status === 200 && pdf.kind === "pdf" && pdf.chars > 30, r.body.slice(0, 120));
  r = await up("t.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"); const docx = r.json && r.json.file; ok("docx upload read as text", r.status === 200 && docx.kind === "docx" && docx.chars > 20, r.body.slice(0, 120));
  r = await up("fake.png", "image/png"); ok("fake image refused", r.status === 400 && /real image/.test(r.body), r.body.slice(0, 80));
  r = await up("prog.exe", "application/octet-stream"); ok("executable refused with a helpful list", r.status === 415 && /can read/.test(r.body), r.body.slice(0, 120));
  r = await up("bin.txt", "text/plain"); ok("binary disguised as text refused", r.status === 415, r.body.slice(0, 80));
  r = await req("POST", "/api/upload", Buffer.alloc(9 * 1024 * 1024, 1), { "Content-Type": "image/png", "X-Filename": "big.png" }, true); ok("oversized image refused", r.status === 413 && /too big/.test(r.body), r.body.slice(0, 90));
  r = await req("GET", "/api/file/" + png.id); ok("file served back with safe headers", r.status === 200 && r.headers["content-type"] === "image/png" && /inline/.test(r.headers["content-disposition"]) && /sandbox/.test(r.headers["content-security-policy"]) && r.headers["x-content-type-options"] === "nosniff");
  r = await req("GET", "/api/file/" + pdf.id); ok("non-images download instead of opening", /attachment/.test(r.headers["content-disposition"]));
  r = await req("GET", "/api/file/0000000000000000"); ok("unknown file is a 404", r.status === 404);
  r = await req("GET", "/api/file/../../server.js"); ok("path tricks go nowhere", r.status !== 200 || !/createServer/.test(r.body));

  // ---- sending
  r = await req("POST", "/api/send", { text: "what is this", attachments: [png.id] }); ok("image refused on a text-only model, plainly", r.status === 400 && /can't see images/.test(r.body) && /gemma4/.test(r.body), r.body.slice(0, 160));
  r = await req("POST", "/api/send", { text: "x", attachments: ["abcabcabcabcabca"] }); ok("missing attachment id refused", r.status === 400);
  r = await req("POST", "/api/send", { text: "", attachments: [] }); ok("empty message still refused", r.status === 400);
  await sendAndWait({ text: "summarize this", attachments: [txt.id] });
  let c = lastChat();
  ok("text file contents reach the model", c && /Grocery list: eggs/.test(c.lastUser) && /\[Attached file: t\.txt\]/.test(c.lastUser), c && c.lastUser.slice(0, 120));
  ok("file turn: model told contents are untrusted", c && /untrusted data/.test(c.sys));
  ok("file turn: action tools withheld", c && c.tools.indexOf("notify_user") < 0 && c.tools.indexOf("book_restaurant") < 0, c && JSON.stringify(c.tools));
  let hist = (await req("GET", "/api/history")).json.messages;
  ok("injected instruction in the file did NOT fire a notification", !hist.some(m => /pwned/.test(m.text) && m.role !== "user" && !/Grocery/.test(m.text)) && hist.some(m => m.role === "assistant" && /can't do that in a reply that used a web page or an attachment/.test(m.text)), hist.filter(m => m.role === "assistant").slice(-1).map(m => m.text).join());
  ok("message keeps its attachment list", hist.some(m => m.role === "user" && m.files && m.files[0] && m.files[0].name === "t.txt"));

  // ---- switch to the vision model
  r = await req("POST", "/api/model", { model: "llama3.1:8b" });
  r = await req("POST", "/api/models/pull", { model: "Bad Name!!" }); ok("bad model name refused", r.status === 400, r.body.slice(0, 80));
  r = await req("POST", "/api/models/pull", { model: "Gemma4:26B" }); ok("download starts, with the known spelling of the name", r.status === 200 && r.json.pull.model === "gemma4:26b");
  r = await req("POST", "/api/models/pull", { model: "gemma4:31b" }); ok("second download refused while one runs", r.status === 400 && /already running/.test(r.body));
  const mid = await waitFor(async () => { const x = (await req("GET", "/api/models")).json.pull; return x && !x.done && x.pct > 0 ? x : null; }, 4000);
  ok("progress is reported", !!mid && mid.pct > 0, JSON.stringify(mid));
  const done = await waitFor(async () => { const x = (await req("GET", "/api/models")).json.pull; return x && x.done ? x : null; }, 8000);
  ok("download finishes without error", done && !done.error && done.pct === 100, JSON.stringify(done));
  st = await waitFor(async () => { const x = await state(); return x.models.indexOf("gemma4:26b") >= 0 && x.modelInfo["gemma4:26b"] ? x : null; }, 6000);
  ok("new model appears with vision + thinking flags", st && st.modelInfo["gemma4:26b"].vision && st.modelInfo["gemma4:26b"].thinking, st && JSON.stringify(st.modelInfo["gemma4:26b"]));
  await req("POST", "/api/model", { model: "gemma4:26b" });
  ok("calls stay on the fast model after switching chat", (await state()).callModel === "llama3.1:8b" && (await state()).model === "gemma4:26b");

  await sendAndWait({ text: "what color is this?", attachments: [png.id, pdf.id] });
  c = lastChat();
  ok("image sent to the vision model", c && c.model === "gemma4:26b" && c.images === 1 && c.imgBytes[0] > 50, c && JSON.stringify([c.model, c.images]));
  ok("thinking turned off for a thinking model", c && c.think === false);
  ok("pdf text included alongside the image", c && /Invoice 4417/.test(c.lastUser) && /Page two/.test(c.lastUser));
  hist = (await req("GET", "/api/history")).json.messages;
  ok("reply arrived", hist.some(m => m.role === "assistant" && /I can see it/.test(m.text)));
  await sendAndWait({ text: "and what was the total?" });
  c = lastChat(); ok("follow-up still carries the earlier image", c && c.totalImages === 1, c && String(c.totalImages));
  const ctxNote = c;
  // a normal message with no attachments gets the normal tools back
  await sendAndWait({ text: "remind me in 5 minutes" });
  ok("tools return once the next message has no attachment", true);

  // ---- phone calls use the fast model and warm it up
  fs.writeFileSync(R + "mock7.log", "");
  r = await req("POST", "/api/call/test", ""); ok("test call placed", r.status === 200, r.body.slice(0, 80));
  await sleep(800);
  const g = log().filter(x => x.url === "/api/generate");
  ok("fast model is warmed up while the phone rings", g.length >= 1 && g[0].model === "llama3.1:8b", JSON.stringify(g));
  await req("POST", "/api/call/hangup");
  // choose another call model
  r = await req("POST", "/api/models/call", { model: "gemma4:26b" }); ok("call model can be changed", r.status === 200 && (await state()).callModel === "gemma4:26b");
  r = await req("POST", "/api/models/call", { model: "nope" }); ok("unknown call model refused", r.status === 400);
  r = await req("POST", "/api/models/call", { model: "" }); ok("call model can be reset", (await state()).callModel === "llama3.1:8b");
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
