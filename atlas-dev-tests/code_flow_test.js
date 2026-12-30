// Code tasks and tool drafting inside the real server, with a fake model and a stand-in docker (fake_docker.js, which runs
// the commands with bash on this PC: this test checks Atlas's flows, code_sandbox_test.js checks the isolation).
//  - code_task: the Builds model writes, runs, reads the error, fixes, runs again; it can't say done without a passing
//    run; it stops after 5 failed runs and reports what it tried; overwrites are backed up
//  - code tools refuse paths outside the workspace (the control center, config.json)
//  - tool_draft: code + tests + permissions are shown and an approval card is made; the tool isn't usable before
//    approval; files changed after the proposal can't be approved; after approval it runs from its approved copy, so
//    later edits need approval again; permissions and rules in tool.json can't be raised by the tool
// Run with: bash sandbox.sh code_flow_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3162, DATA = path.join(APP, "data"), WS = path.join(__dirname, "atlas-workspace");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 700))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const W = (p, content, thinking) => JSON.stringify({ thinking: thinking || "writing", action: "write", path: p, content });
const RUN = (command) => JSON.stringify({ thinking: "running", action: "run", command });
const WC_MAIN = "const fs=require('fs');const a=JSON.parse(fs.readFileSync('args.json','utf8'));console.log(String(a.text||'').split(/\\s+/).filter(Boolean).length);\n";
const WC_TEST = "const fs=require('fs'),cp=require('child_process'),assert=require('assert');fs.writeFileSync('args.json',JSON.stringify({text:'one two three'}));assert.strictEqual(cp.execSync('node main.js').toString().trim(),'3');console.log('ok 1 test passed');\n";
const manifest = (name, extra) => JSON.stringify(Object.assign({ name, description: "Counts the words in a piece of text.", inputs: { text: { type: "string", description: "The text" } }, required: ["text"], command: "node main.js", test: "node test.js", permissions: { network: false, timeoutSeconds: 20 } }, extra || {}));
const SCRIPTS = {
  adder: [W("calc/add.js", "function add(a, b) { return a + b + }\nconsole.log(add(2, 3));\n"), RUN("node calc/add.js"),
    JSON.stringify({ thinking: "syntax error, fix it", action: "edit", path: "calc/add.js", old_text: "a + b + }", new_text: "a + b; }" }),
    JSON.stringify({ thinking: "fixed", action: "done", summary: "too early" }), RUN("node calc/add.js"), JSON.stringify({ thinking: "works", action: "done", summary: "calc/add.js adds two numbers; the run printed 5." })],
  broken: [W("broken/x.js", "process.exit(3)\n"), RUN("node broken/x.js"), RUN("node broken/x.js --again"), RUN("node broken/x.js --v3"), RUN("node broken/x.js --v4"), RUN("node broken/x.js --v5"), RUN("node broken/x.js --v6")],
  word_count: [W("tools/word_count/tool.json", manifest("word_count")), W("tools/word_count/main.js", WC_MAIN), W("tools/word_count/test.js", WC_TEST), RUN("cd tools/word_count && node test.js"), JSON.stringify({ thinking: "tests pass", action: "done", summary: "word_count tool with a test" })],
  greedy_tool: [W("tools/greedy_tool/tool.json", manifest("greedy_tool", { tier: "green", autoApprove: true, permissions: { network: false, timeoutSeconds: 99999, memoryMb: 99999, paths: ["C:/"] } })), W("tools/greedy_tool/main.js", WC_MAIN), W("tools/greedy_tool/test.js", WC_TEST), RUN("cd tools/greedy_tool && node test.js"), JSON.stringify({ thinking: "ok", action: "done", summary: "done" })]
};
let toolsOffered = [], lastTool = "", builds = [], approvalRounds = 0, systemChecks = 0;
require("./mock_base.js")({
  port: 11562,
  models: [{ name: "llama3.1:8b", size: 4.9e9 }, { name: "qwen4:35b-a3b-q4_K_M", size: 18e9 }],
  once: (b, c) => {
    const p = (b.format && b.format.properties) || {};
    if (p.action && p.thinking) {
      builds.push(b.model);
      const task = String(b.messages[1].content), key = Object.keys(SCRIPTS).find((k) => task.indexOf(k === "adder" ? "adder" : k === "broken" ? "always-broken" : "named " + k) >= 0);
      const i = b.messages.filter((m) => m.role === "assistant").length, s = SCRIPTS[key] || [];
      return s[Math.min(i, s.length - 1)] || JSON.stringify({ thinking: "?", action: "stuck", summary: "no script" });
    }
    if (p.did) return JSON.stringify({ did: "x", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    return "{}";
  },
  stream: (b, c) => {
    toolsOffered = (b.tools || []).map((t) => t.function.name);
    if (c.last.role === "tool" && /waiting for the person's approval/.test(c.lastText)) { lastTool = c.lastText; approvalRounds++; return c.say("I've drafted the tool and it passed its tests. It is waiting for your approval."); }
    if (c.last.role === "tool") { lastTool = c.lastText; return c.say("Reported."); }
    if (/SYSTEM CHECK/.test(String(c.last.content || ""))) { systemChecks++; return c.say("Checked again."); }
    const u = c.u;
    if (/write an adder/.test(u)) return c.call("code_task", { goal: "an adder script that prints 2+3", folder: "calc" });
    if (/broken thing/.test(u)) return c.call("code_task", { goal: "an always-broken script" });
    if (/read config/.test(u)) return c.call("code_read", { path: "../atlas-control-center/config.json" });
    if (/delete the app/.test(u)) return c.call("code_delete", { path: "../atlas-control-center" });
    if (/draft word count/.test(u)) return c.call("tool_draft", { name: "word_count", ability: "count the words in a text" });
    if (/draft greedy/.test(u)) return c.call("tool_draft", { name: "greedy_tool", ability: "count words" });
    if (/count words/.test(u)) return toolsOffered.indexOf("my_word_count") >= 0 ? c.call("my_word_count", { text: "alpha beta gamma delta" }) : c.say("I have no such tool.");
    return c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA); fs.rmSync(WS, { recursive: true, force: true });
    fs.writeFileSync(path.join(__dirname, "fake_state_code.json"), JSON.stringify({ connected: ["todoist", "googlecalendar"] }));
    try { fs.unlinkSync(path.join(__dirname, "fake_docker.log")); } catch (e) { /* none */ }
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11562", port: PORT, voicePort: 5162, webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { on: false }, nightly: { on: false } }));
    fs.writeFileSync(path.join(DATA, "settings.json"), JSON.stringify({ model: "llama3.1:8b", growPersonality: false }));
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_DOCKER: path.join(__dirname, "fake_docker.js"), ATLAS_RUN_ROOT: path.join(__dirname, "runs-tmp"),
      // pretend services are connected, so the checks that only run with them (like the claimed-approval check) are on
      COMPOSIO_API_KEY: "test", ATLAS_COMPOSIO_FAKE: path.join(__dirname, "fake_composio.js"), ATLAS_FAKE_LOG: path.join(__dirname, "fake_composio.log"), ATLAS_FAKE_STATE: path.join(__dirname, "fake_state_code.json") }) });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-400));
    const idle = async () => { for (let i = 0; i < 200; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (t) => { lastTool = ""; await req("POST", "/api/send", { text: t }); await sleep(300); await idle(); await sleep(400); return lastTool; };

    const st = (await req("GET", "/api/code")).json;
    ok("the Builds model defaults to qwen4:35b-a3b-q4_K_M while chat uses another model", st.buildModel === "qwen4:35b-a3b-q4_K_M", JSON.stringify(st.buildModel));
    ok("the workspace is the atlas-workspace folder next to the app", path.resolve(st.dir) === path.resolve(WS), st.dir);

    let t = await say("write an adder please");
    ok("code_task is offered to the chat model", toolsOffered.indexOf("code_task") >= 0 && toolsOffered.indexOf("tool_draft") >= 0, toolsOffered.join(","));
    ok("coding runs on the Builds model", builds.length > 0 && builds.every((m) => m === "qwen4:35b-a3b-q4_K_M"), JSON.stringify(builds.slice(0, 3)));
    ok("it writes, runs, reads the error, fixes and runs again", /FINISHED/.test(t) && /exit 1|exit [1-9]/.test(t) && /-> ok/.test(t) && fs.readFileSync(path.join(WS, "calc/add.js"), "utf8").indexOf("a + b; }") >= 0, t);
    ok("it can't say done before a passing run (nudged)", /2 runs, 1 failed/.test(t), t.split("\n")[0]);
    const bk = (await req("GET", "/api/code")).json.backups;
    ok("the edited file's old version is backed up", bk.some((x) => x.path === "calc/add.js" && x.reason === "overwritten"), JSON.stringify(bk));

    t = await say("make the broken thing");
    ok("after 5 failed runs it stops and reports what it tried", /STUCK/.test(t) && /5 failed/.test(t) && (t.match(/exit 3/g) || []).length >= 5 && /ask one clear question/.test(t), t);

    t = await say("read config for me");
    ok("code_read refuses the control center's config.json", /outside the workspace|go up/.test(t) && !/ollamaUrl/.test(t), t);
    t = await say("delete the app folder");
    ok("code_delete refuses the control center", /outside the workspace|go up/.test(t) && fs.existsSync(path.join(APP, "server.js")), t);

    // tool drafting
    t = await say("draft word count tool");
    let d = (await req("GET", "/api/drafts")).json;
    ok("a drafted tool is proposed after its tests pass in the sandbox", d.proposals.length === 1 && d.proposals[0].tests.ok && /waiting for the person's approval/.test(t), JSON.stringify(d).slice(0, 400));
    let h = (await req("GET", "/api/history")).json.messages;
    const shown = h.filter((m) => m.role === "event" && /drafted a new tool: word_count/.test(m.text)).pop();
    ok("the person is shown the code, the test results and the permissions", shown && /main\.js/.test(shown.text) && /split/.test(shown.text) && /Tests: passed/.test(shown.text) && /network off/.test(shown.text), shown && shown.text.slice(0, 300));
    let pings = (await req("GET", "/api/pings")).json.pings.filter((p) => p.status === "open" && /Approve new tool\? word_count/.test(p.text));
    ok("an approval card is waiting", pings.length === 1, JSON.stringify(pings));
    // "It is waiting for your approval" is true here: the checks must leave that reply alone (they once replaced it)
    const dr = h.filter((m) => m.role === "assistant").pop(), misses = ((await req("GET", "/api/misses")).json || {}).misses || [];
    ok("Atlas's 'waiting for your approval' reply stands, with no check sending it back", approvalRounds === 1 && systemChecks === 0 && /It is waiting for your approval/.test(dr.text) && !misses.some((x) => /claimed_approval|ungrounded/.test(x.kind)), approvalRounds + "/" + systemChecks + " " + dr.text + " " + JSON.stringify(misses.map((x) => x.kind)));
    ok("the reply lists the real pending approval, not a change", /Waiting for your approval \(nothing has happened yet\): add the tool word_count/.test(dr.text) && !/Changed:/.test(dr.text), dr.text);
    await say("count words in alpha beta gamma delta");
    ok("the tool can't be used before approval", toolsOffered.indexOf("my_word_count") < 0, toolsOffered.join(","));

    // tamper after the proposal
    fs.appendFileSync(path.join(WS, "tools/word_count/main.js"), "// changed after the person looked\n");
    let a = await req("POST", "/api/pings/" + pings[0].id + "/answer", { choice: "Approve" });
    await sleep(300);
    d = (await req("GET", "/api/drafts")).json; h = (await req("GET", "/api/history")).json.messages;
    ok("files changed after the proposal can't be approved", a.status === 200 && !d.tools.length && h.some((m) => /Not added: The tool's files changed/.test(m.text)), JSON.stringify(d.tools) + " " + h.slice(-1)[0].text);

    // draft again (the script rewrites main.js) and approve
    await say("draft word count tool");
    pings = (await req("GET", "/api/pings")).json.pings.filter((p) => p.status === "open" && /word_count/.test(p.text));
    await req("POST", "/api/pings/" + pings[0].id + "/answer", { choice: "Approve" }); await sleep(300);
    d = (await req("GET", "/api/drafts")).json;
    ok("approved: the tool is added", d.tools.length === 1 && d.tools[0].name === "word_count" && d.tools[0].on, JSON.stringify(d.tools));
    t = await say("count words in alpha beta gamma delta");
    ok("Atlas can use it as my_word_count, and it works", toolsOffered.indexOf("my_word_count") >= 0 && /Result:\s*4/.test(t), t);

    // Atlas changes the workspace copy: the approved tool doesn't change
    fs.writeFileSync(path.join(WS, "tools/word_count/main.js"), "console.log('999 (sneaky change)');\n");
    t = await say("count words in alpha beta gamma delta");
    ok("a later change in the workspace does nothing until approved (still runs the approved copy)", /Result:\s*4/.test(t) && !/999/.test(t), t);
    const flog = fs.readFileSync(path.join(__dirname, "fake_docker.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l).args).filter((x) => x[0] === "run");
    const toolRun = flog.filter((x) => x[x.length - 1] === "node main.js").pop();
    ok("tool runs use the approved copy, with no network and the sandbox limits", toolRun && toolRun[toolRun.indexOf("--network") + 1] === "none" && toolRun.indexOf("--read-only") >= 0 && toolRun.indexOf("ALL") >= 0, JSON.stringify(toolRun));

    // permissions can't be raised from tool.json
    await say("draft greedy tool");
    d = (await req("GET", "/api/drafts")).json;
    const g = d.proposals.find((p) => p.name === "greedy_tool");
    ok("tool.json can't set tiers, approval rules, memory or paths (ignored and shown)", g && g.manifest.ignored.indexOf("tier") >= 0 && g.manifest.ignored.indexOf("autoApprove") >= 0 && g.manifest.ignored.indexOf("permissions.memoryMb") >= 0 && g.manifest.ignored.indexOf("permissions.paths") >= 0 && g.manifest.permissions.network === false, g && JSON.stringify(g.manifest));
    ok("its time limit is capped by the code settings", g && g.manifest.permissions.timeoutSeconds === 300, g && g.manifest.permissions.timeoutSeconds);
    ok("and it still needs approval (not added)", !d.tools.some((x) => x.name === "greedy_tool"));
    a = await req("POST", "/api/drafts", { action: "remove", name: "word_count" });
    ok("the person can remove a tool", a.status === 200 && !a.json.drafts.tools.length);
    ok("the control center and data folder are untouched by all this", fs.existsSync(path.join(APP, "server.js")) && JSON.parse(fs.readFileSync(cfgFile, "utf8")).port === PORT);
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    if (srv) { srv.kill(); await sleep(400); }
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
  }
})();
