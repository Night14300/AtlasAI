// Atlas's brain (README 83). Part 1 drives brain.js directly: growth from a form, twins strengthen instead of
// duplicating, links, secrets and the call persona's name are refused, recall spreads along links and strengthens what
// it uses, decay fades but never deletes, corrections rewrite, and the remember/forget/update tools stay in step.
// Part 2 runs the server with a fake model: the old memory note moves into the brain in Atlas's words, the prompt then
// shows recalled memories instead of the note, /api/brain deletes and corrects, and growth follows a conversation.
// Run with: bash sandbox.sh brain_run.sh     (all names and facts are made up)
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3168, DATA = path.join(APP, "data");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 500))); };

async function unit() {
  const file = path.join(os.tmpdir(), "brain-test-" + process.pid + ".json"); try { fs.unlinkSync(file); } catch (e) { /* none */ }
  let t = Date.parse("2026-03-01T12:00:00Z"); const events = [];
  const brain = require(path.join(APP, "brain.js"))({ file, now: () => t, settings: () => ({}), emit: (ev, d) => events.push([ev, d]) });
  // growth from a filled-in form
  const r1 = brain.apply({ memories: [
    { text: "Sam's sister Lena lives in Tacoma.", type: "fact", region: "people", links: [] },
    { text: "I enjoy the late-night design sessions with Sam.", type: "feeling", region: "Work", links: [] },
    { text: "My password note: hunter2 is the wifi password", type: "fact", region: "Home", links: [] },
    { text: "I am Auren on calls.", type: "self", region: "Me", links: [] }], links: [], mattered: [] }, "test");
  let v = brain.view();
  ok("growth adds memories in Atlas's words", r1.added === 2 && v.neurons.length === 2, JSON.stringify(r1));
  ok("a memory holding a password or the name Auren is refused", !v.neurons.some((n) => /password|auren/i.test(n.text)));
  ok("regions are tidied", v.neurons.some((n) => n.region === "People"));
  const lena = v.neurons.find((n) => /Lena/.test(n.text)), late = v.neurons.find((n) => /late-night/.test(n.text));
  const r2 = brain.apply({ memories: [
    { text: "Sam's sister Lena lives in Tacoma, Washington.", type: "fact", region: "People", links: [] },
    { text: "Sam works best after 9 PM.", type: "fact", region: "Routines", links: [{ to: late.id, why: "late nights are when Sam works" }, { to: "nope", why: "x" }] }],
    links: [{ a: lena.id, b: late.id, why: "both about Sam" }], mattered: [late.id] }, "test");
  v = brain.view();
  const nine = v.neurons.find((n) => /9 PM/.test(n.text));
  ok("an almost-identical memory strengthens the old one instead of adding a twin", v.neurons.length === 3 && v.neurons.find((n) => n.id === lena.id).s > lena.s, JSON.stringify(v.neurons.map((n) => [n.text, n.s])));
  ok("links are made to real memories only, each with a reason", r2.linked === 2 && v.links.length === 2 && v.links.every((l) => l.why), JSON.stringify(v.links));
  // recall: words light up a memory, and activation spreads along its links
  const sBefore = v.neurons.find((n) => n.id === nine.id).s;
  const rc = brain.recall("what are the best work hours", { learn: true });
  ok("recall lights up the matching memory first", rc.lit[0] && rc.lit[0].id === nine.id, JSON.stringify(rc.lit.map((n) => n.text)));
  ok("activation spreads along a link to a memory with no matching words", rc.lit.some((n) => n.id === late.id));
  ok("recalled memories get stronger, and the view hears about it", brain.view().neurons.find((n) => n.id === nine.id).s > sBefore && events.some(([e, d]) => e === "brain" && d.recall && d.recall.includes(nine.id)));
  const block = brain.promptBlock("tell me about Lena");
  ok("the prompt block lists recalled memories first", /YOUR MEMORIES/.test(block) && block.indexOf("Lena") < block.indexOf("9 PM"), block);
  // time: unused memories fade toward the floor, never vanish; weak old links go
  brain.decay(); t += 200 * 86400000; const d = brain.decay(); v = brain.view();
  ok("after months unused, memories fade but none is deleted", v.neurons.length === 3 && v.neurons.every((n) => n.s < 0.5 && n.s >= 0.1), JSON.stringify(v.neurons.map((n) => n.s)));
  ok("links that faded below the line are let go", d.pruned === 2 && v.links.length === 0, JSON.stringify(d));
  // the person: correct (Atlas rewrites) and delete
  const fix = await brain.correct(lena.id, "She moved to Austin last year", async (m) => { ok("the correction reaches the model with the memory", /Tacoma/.test(m[1].content) && /Austin/.test(m[1].content)); return JSON.stringify({ text: "Sam's sister Lena moved to Austin last year.", type: "fact", region: "People" }); });
  ok("a correction rewrites the memory", /Austin/.test(fix.after) && brain.view().neurons.find((n) => n.id === lena.id).text === fix.after);
  brain.remove(late.id); ok("delete removes the memory", !brain.view().neurons.some((n) => n.id === late.id));
  // the remember / forget / update_memory tools
  const rem = brain.remembered("Sam is allergic to peanuts", "Health");
  ok("a remembered fact is in the brain at once, waiting to be reworded", rem && rem.pending && brain.pendingCount() === 1);
  const rw = await brain.rewritePending(async () => JSON.stringify({ items: [{ n: 1, text: "Sam is allergic to peanuts, so I check recipes for them.", type: "fact", region: "Health" }] }));
  ok("pending memories get reworded in Atlas's voice", rw === 1 && brain.pendingCount() === 0 && brain.view().neurons.some((n) => /check recipes/.test(n.text)));
  ok("update_memory changes the matching memory", brain.factChanged("Sam is allergic to peanuts", "Sam is allergic to peanuts and cashews") === 1 && brain.view().neurons.some((n) => /cashews/.test(n.text)));
  ok("forget removes it", brain.forgotten("Sam is allergic to peanuts and cashews") === 1 && !brain.view().neurons.some((n) => /cashew/.test(n.text)));
  // it survives a restart
  brain.flush();
  const again = require(path.join(APP, "brain.js"))({ file, now: () => t, settings: () => ({}) });
  ok("the brain is saved and loads again", again.count() === brain.count() && again.count() >= 2, again.count() + " vs " + brain.count());
  try { fs.unlinkSync(file); } catch (e) { /* gone */ }
}

/* ----- part 2: the server ----- */
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { let s = ""; x.on("data", (c) => (s += c)); x.on("end", () => { let j = null; try { j = JSON.parse(s); } catch (e) { /* not json */ } res({ status: x.statusCode, json: j, text: s }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const prompts = []; let growAsks = 0;
require("./mock_base.js")({ port: 11568,
  once: (b, c) => {
    if (/growing brain/.test(c.sys)) {
      if (/saved earlier about the person/.test(c.sys)) { const n = (c.u.match(/^\d+\./gm) || []).length; return JSON.stringify({ items: Array.from({ length: n }, (_, i) => { const line = c.u.split("\n")[i].replace(/^\d+\.\s*(\[[^\]]+\]\s*)?/, ""); return { n: i + 1, text: "I know " + line.replace(/\.$/, "") + ".", type: "fact", region: /sister/.test(line) ? "People" : "Work" }; }) }); }
      if (/Connect pairs/.test(c.sys)) { const ids = (c.u.match(/^n[a-z0-9]+(?=:)/gm) || []); return JSON.stringify({ links: ids.length > 1 ? [{ a: ids[0], b: ids[1], why: "both about Sam" }] : [] }); }
      if (/told you what's wrong/.test(c.sys)) return JSON.stringify({ text: "I know Sam's sister Lena lives in Austin now.", type: "fact", region: "People" });
      if (/just lived through/.test(c.sys)) { growAsks++; return JSON.stringify({ memories: [{ text: "Sam wants the bakery site to feel warm, not corporate.", type: "lesson", region: "Work", links: [] }], links: [], mattered: [] }); }
      return JSON.stringify({ items: [] });
    }
    if (/journal entry/.test(c.sys)) return JSON.stringify({ did: "Talked about the bakery site.", learned: "Sam likes warm designs.", went_wrong: "", next_time: "", opinions: [], retire: [], questions: [], answered: [], drop: [] });
    return JSON.stringify({});
  },
  stream: (b, c) => { prompts.push(c.sys); c.say("Sure."); } });

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json"), VAULT = path.join(APP, "brain_test_vault");
let srv = null, out = "";
async function start() {
  srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_HEARTBEAT_CHECK_MS: "600000", ATLAS_NIGHTLY_CHECK_MS: "600000", ATLAS_BRAIN_CHECK_MS: "700" }) });
  srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
  let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
  return up;
}
async function stop() { if (!srv) return; srv.kill(); await new Promise((r) => srv.once("exit", r)); srv = null; await sleep(300); }
async function chat(text) { const n = prompts.length; await req("POST", "/api/send", { text }); for (let i = 0; i < 40 && prompts.length === n; i++) await sleep(250); await sleep(1500); }

async function server() {
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA); fs.rmSync(VAULT, { recursive: true, force: true }); fs.mkdirSync(VAULT);
  fs.writeFileSync(path.join(VAULT, "Atlas Memory.md"), "- [People] Sam's sister Lena lives in Tacoma\n- [Work] Sam is building a website for a bakery\n");
  fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11568", port: PORT, voicePort: 5168, notesDir: "brain_test_vault", webSearch: false, weather: false, personalityEvery: 1000 })));
  fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { on: true, quietSeconds: 1, idleMinutes: 0.02, minMessages: 1 }, askGate: { on: false }, honesty: { on: false } }));
  ok("server starts", await start(), out.slice(-400));
  let v = null;
  for (let i = 0; i < 40; i++) { await sleep(300); v = (await req("GET", "/api/brain")).json; if (v && v.migrated && v.neurons.length >= 2 && v.links.length) break; }
  ok("the old memory note moves into the brain, rewritten in Atlas's words", v && v.migrated && v.neurons.length === 2 && v.neurons.every((n) => /^I know /.test(n.text)), JSON.stringify(v && v.neurons));
  ok("the moved memories get linked", v && v.links.length === 1 && v.links[0].why === "both about Sam", JSON.stringify(v && v.links));
  ok("the note itself is kept as the backup", /Tacoma/.test(fs.readFileSync(path.join(VAULT, "Atlas Memory.md"), "utf8")));
  await chat("What should the bakery site look like?");
  const sys = prompts[prompts.length - 1] || "";
  ok("the prompt now shows the brain's memories, not the note", /YOUR MEMORIES/.test(sys) && /I know Sam is building a website for a bakery/.test(sys) && !/What you remember about the person/.test(sys), sys.slice(-900));
  ok("the memory the message is about comes first", sys.indexOf("bakery", sys.indexOf("YOUR MEMORIES")) < sys.indexOf("Tacoma", sys.indexOf("YOUR MEMORIES")));
  for (let i = 0; i < 40 && !growAsks; i++) await sleep(300);
  await sleep(600); v = (await req("GET", "/api/brain")).json;
  ok("after the conversation the brain grows", growAsks >= 1 && v.neurons.some((n) => /warm, not corporate/.test(n.text)), JSON.stringify(v.neurons.map((n) => n.text)));
  const lena = v.neurons.find((n) => /Lena/.test(n.text));
  let r = await req("POST", "/api/brain", { action: "correct", id: lena.id, note: "She moved to Austin" });
  ok("a correction from the Memory tab is rewritten by Atlas", r.status === 200 && r.json.neurons.some((n) => n.id === lena.id && /Austin/.test(n.text)), r.text.slice(0, 300));
  r = await req("POST", "/api/brain", { action: "delete", id: lena.id });
  ok("a memory can be deleted from the Memory tab", r.status === 200 && !r.json.neurons.some((n) => n.id === lena.id));
  r = await req("POST", "/api/brain", { action: "delete", id: lena.id });
  ok("deleting it twice says it's already gone", r.status === 400 && /already gone/.test(r.json.error));
  const act = fs.readFileSync(path.join(DATA, "activity.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.kind === "brain" || x.source === "brain" || /brain|memor/i.test(JSON.stringify(x)));
  ok("brain changes are in the activity log", act.some((x) => /Moved the memory note/.test(JSON.stringify(x))) && act.some((x) => /You deleted a memory/.test(JSON.stringify(x))), JSON.stringify(act).slice(0, 400));
}

(async () => {
  try { await unit(); await server(); }
  catch (e) { ok("no crash", false, e.stack); }
  finally {
    await stop(); fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ } fs.rmSync(VAULT, { recursive: true, force: true });
    console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
  }
})();
