// Smart glasses through Visor: the OpenAI-compatible address (/v1/models, /v1/chat/completions) with the real server and a
// fake model. Key handling, Visor-shaped requests, spoken mode, speech clean-up, photos, busy and slow answers, streaming.
// Run: bash sandbox.sh glasses_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3142;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };
function req(method, p, body, headers) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: Object.assign({ "Content-Type": "application/json" }, headers || {}) }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t, type: x.headers["content-type"] || "" }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
// Exactly what Visor sends: its own system prompt, an earlier exchange, the question, and its own tools.
const visorBody = (question, extra) => Object.assign({
  model: "atlas", max_tokens: 400,
  messages: [{ role: "system", content: "You are the wearer's assistant on Meta glasses. Visor memory: [1] likes tea." },
    { role: "user", content: "earlier question" }, { role: "assistant", content: "earlier answer" },
    { role: "user", content: question }],
  tools: [{ type: "function", function: { name: "remember", description: "Keep a fact", parameters: { type: "object", properties: { fact: { type: "string" } } } } },
    { type: "function", function: { name: "end_conversation", description: "End", parameters: { type: "object", properties: {} } } }]
}, extra || {});

const seen = []; let slowMs = 0;
const JPEG = Buffer.from("ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffd9", "hex");
require("./mock_base.js")({
  port: 11542, models: [{ name: "gemma4:26b", size: 1.6e10 }], caps: () => ["completion", "tools", "vision"],
  extra: (url, b, r) => {
    if (url !== "/api/chat" || !b.stream || !slowMs) return false;
    const wait = slowMs; slowMs = 0;
    setTimeout(() => { r.setHeader("Content-Type", "application/x-ndjson"); r.write(JSON.stringify({ message: { role: "assistant", content: "[state:neutral]\nThe slow answer is ready." } }) + "\n"); r.write(JSON.stringify({ done: true }) + "\n"); r.end(); }, wait);
    return true;
  },
  once: () => "ok",
  stream: (b, c) => {
    const user = [...b.messages].reverse().find((m) => m.role === "user") || {};
    seen.push({ sys: c.sys, u: c.u, images: (user.images || []).length, tools: (b.tools || []).map((t) => t.function.name), n: b.messages.length });
    if (/markdown please/.test(c.u)) return c.say("## Today\n- **Dentist** at 3\n- Call [Sam](https://example.com/sam)\n[whisper] That's all.");
    c.say("You have two events tomorrow.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(path.join(APP, "data"), { recursive: true, force: true }); fs.mkdirSync(path.join(APP, "data"));
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11542", model: "gemma4:26b", port: PORT, voicePort: 5142, webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { on: false }, glasses: { answerSeconds: 3 } }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", COMPOSIO_API_KEY: "" }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 40 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-300));

    // ---- the key
    ok("without a key the address refuses (401, OpenAI-style error)", (await req("GET", "/v1/models")).status === 401 && /Wrong key/.test((await req("GET", "/v1/models", null, { Authorization: "Bearer x" })).json.error.message));
    const g0 = (await req("GET", "/api/glasses")).json;
    ok("the setup view has no key yet, the model name and an address field", g0.hasKey === false && g0.model === "atlas" && "address" in g0, JSON.stringify(g0));
    const k1 = (await req("POST", "/api/glasses", { action: "key" })).json.key;
    ok("making a key shows it once", /^atlas-[0-9a-f]{48}$/.test(k1 || "") && !(await req("GET", "/api/glasses")).json.key && (await req("GET", "/api/glasses")).json.hasKey === true);
    ok("only its hash is stored", !fs.readFileSync(path.join(APP, "data", "glasses.json"), "utf8").includes(k1));
    const auth = { Authorization: "Bearer " + k1 };
    const m = await req("GET", "/v1/models", null, auth);
    ok("/v1/models lists the atlas model (what Visor's model picker reads)", m.status === 200 && m.json.object === "list" && m.json.data[0].id === "atlas", m.body);
    ok("from another device the key opens nothing else", (await req("GET", "/api/history", null, Object.assign({ Host: "atlas.example" }, auth))).status === 401 && (await req("POST", "/api/glasses", { action: "key" }, Object.assign({ Host: "atlas.example" }, auth))).status === 401);

    // ---- a Visor request
    const t0 = Date.now(), a = await req("POST", "/v1/chat/completions", visorBody("What's on my calendar tomorrow?"), auth);
    ok("a question gets a Chat Completions answer", a.status === 200 && a.json.object === "chat.completion" && a.json.choices[0].message.role === "assistant" && a.json.choices[0].finish_reason === "stop", a.body);
    ok("with Atlas's reply as the content", a.json.choices[0].message.content === "You have two events tomorrow.", a.json.choices[0].message.content);
    ok("and no tool calls back to Visor", !a.json.choices[0].message.tool_calls);
    const s1 = seen[seen.length - 1];
    ok("Atlas answered in spoken mode with its own persona and tools", /talking to you out loud/.test(s1.sys) && !/Visor memory/.test(s1.sys) && s1.tools.indexOf("end_conversation") < 0 && s1.tools.length > 0, JSON.stringify({ tools: s1.tools.slice(0, 5) }));
    ok("Visor's earlier turns are not added (Atlas keeps its own history)", !seen.some((x) => /earlier question/.test(x.u)) && s1.u === "What's on my calendar tomorrow?");
    const h = (await req("GET", "/api/history")).json.messages;
    ok("the exchange is in Atlas's chat, marked as from the glasses", h.some((x) => x.role === "user" && x.via === "glasses" && /calendar tomorrow/.test(x.text)) && h.some((x) => x.role === "assistant" && /two events/.test(x.text)));
    ok("it answered well inside the glasses' time", Date.now() - t0 < 3000, Date.now() - t0);

    // ---- speech clean-up
    const md = await req("POST", "/v1/chat/completions", visorBody("markdown please"), auth);
    const said = md.json.choices[0].message.content;
    ok("markdown, links and voice tags are removed for speaking", !/[#*\[\]]|https?:/.test(said) && /Dentist at 3/.test(said) && /Call Sam/.test(said) && /That's all\./.test(said), JSON.stringify(said));

    // ---- a photo from the glasses
    await req("POST", "/v1/chat/completions", visorBody("", { messages: [{ role: "user", content: [{ type: "text", text: "What is this?" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + JPEG.toString("base64") } }] }] }), auth);
    ok("a photo from the glasses reaches the model with the question", seen[seen.length - 1].images === 1 && /What is this?/.test(seen[seen.length - 1].u), JSON.stringify({ images: seen[seen.length - 1].images, u: seen[seen.length - 1].u }));
    const audio = await req("POST", "/v1/chat/completions", { model: "atlas", messages: [{ role: "user", content: [{ type: "input_audio", input_audio: { data: "AAAA", format: "wav" } }] }] }, auth);
    ok("a recording without words gets a spoken explanation, not an error", audio.status === 200 && /audio input/.test(audio.json.choices[0].message.content));

    // ---- slow answers and busy
    slowMs = 6000; const n0 = seen.length;
    const slow = req("POST", "/v1/chat/completions", visorBody("Plan my whole week"), auth);
    await sleep(800);
    const busy = await req("POST", "/v1/chat/completions", visorBody("And the weather?"), auth);
    ok("a second question while Atlas is answering is told to wait", /still answering something else/.test(busy.json.choices[0].message.content), busy.body);
    const sl = await slow;
    ok("past answerSeconds the glasses hear that the answer goes to the phone", /still working on that\. I'll send the answer to your phone/.test(sl.json.choices[0].message.content), sl.body);
    await sleep(6500);
    ok("the slow answer still lands in the chat", (await req("GET", "/api/history")).json.messages.some((x) => /slow answer is ready/.test(x.text)) && seen.length === n0);

    // ---- streaming, key rotation, lockout
    const st = await req("POST", "/v1/chat/completions", visorBody("Stream it", { stream: true }), auth);
    ok("stream: true gets server-sent chunks ending with [DONE]", /text\/event-stream/.test(st.type) && /"delta":\{"role":"assistant","content":"You have two events tomorrow\."/.test(st.body) && /data: \[DONE\]/.test(st.body), st.body.slice(0, 300));
    const k2 = (await req("POST", "/api/glasses", { action: "key" })).json.key;
    ok("a new key replaces the old one", (await req("GET", "/v1/models", null, auth)).status === 401 && (await req("GET", "/v1/models", null, { Authorization: "Bearer " + k2 })).status === 200);
    for (let i = 0; i < 10; i++) await req("GET", "/v1/models", null, { Authorization: "Bearer wrong" + i });
    ok("ten wrong keys lock the address for a few minutes", (await req("GET", "/v1/models", null, { Authorization: "Bearer " + k2 })).status === 429);
    const act = (await req("GET", "/api/activity?n=40")).json.entries;
    ok("key changes are in the activity log, without the key", act.some((e) => e.kind === "glasses" && /new glasses key/.test(e.text)) && !JSON.stringify(act).includes(k2));
    ok("no server errors", !/TypeError|ReferenceError|SyntaxError|Unhandled/.test(out), out.slice(-800));
  } catch (e) { ok("crashed", false, e.stack); }
  try { srv && srv.kill(); } catch (e) { /* gone */ }
  fs.writeFileSync(cfgFile, cfgBak); fs.rmSync(setFile, { force: true });
  console.log(bad ? bad + " failed" : "all passed");
  process.exit(bad ? 1 : 0);
})();
