// CAD inside the real server with a fake model, the stand-in docker and stand-in openscad/xvfb-run scripts (the real
// OpenSCAD render is in code_sandbox_test.js / cad_real_test.js). Checks:
//  - missing critical measurements: Atlas gets questions, nothing is built or guessed
//  - with the measurements: a .scad whose dimensions are named mm variables (bare numbers are sent back)
//  - previews are rendered and checked by the model that can see images (gets the 3 images); problems are fixed
//  - an STL is exported; the chat message carries the previews and .scad/.stl downloads (PC and phone route)
// Run with: bash sandbox.sh cad_flow_run.sh
const http = require("http"), fs = require("fs"), path = require("path"), { spawn } = require("child_process");
const APP = path.join(__dirname, "atlas-control-center"), PORT = 3163, DATA = path.join(APP, "data"), WS = path.join(__dirname, "atlas-workspace"), BIN = path.join(__dirname, "fakebin-cad");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 700))); };
function req(method, p, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path: p, method, headers: { "Content-Type": "application/json" } }, (x) => { const ch = []; x.on("data", (c) => ch.push(c)); x.on("end", () => { const t = Buffer.concat(ch).toString(); let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ } res({ status: x.statusCode, json: j, body: t, headers: x.headers }); }); });
    r.on("error", rej); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
// stand-in openscad: writes a tiny PNG or an ASCII STL, and fails on a file containing BROKEN
fs.rmSync(BIN, { recursive: true, force: true }); fs.mkdirSync(BIN);
fs.writeFileSync(path.join(BIN, "xvfb-run"), "#!/bin/bash\nwhile [ \"$1\" != \"openscad\" ] && [ $# -gt 0 ]; do shift; done\nexec \"$@\"\n");
fs.writeFileSync(path.join(BIN, "openscad"), "#!/bin/bash\nout=''; last=''\nwhile [ $# -gt 0 ]; do case \"$1\" in -o) out=\"$2\"; shift;; *) last=\"$1\";; esac; shift; done\n" +
  "if grep -q BROKEN \"$last\"; then echo 'ERROR: Parser error in line 9' >&2; exit 1; fi\n" +
  "case \"$out\" in *.png) printf '\\x89PNG\\r\\n\\x1a\\nFAKEPNG' > \"$out\";; *.stl) { echo 'solid part'; for i in 1 2 3 4; do echo ' facet normal 0 0 1'; echo '  outer loop'; echo '   vertex 0 0 0'; echo '   vertex 1 0 0'; echo '   vertex 0 1 0'; echo '  endloop'; echo ' endfacet'; done; echo 'endsolid part'; } > \"$out\";; esac\n");
let visionCalls = [], scadForms = 0, clarifyCalls = 0, lastTool = "", formFromReview = 0, visionText = 0, plateVision = 0, blankFeedback = 0;
const REDECL_BODY = { parameters: [{ name: "arm_length", value: 80, meaning: "how far the arm sticks out" }, { name: "arm_width", value: 25, meaning: "arm width" }, { name: "thickness", value: 5, meaning: "plate thickness" }, { name: "brace_angle", value: 45, meaning: "brace angle in degrees" }],
  body: "arm_length = 60;\nthickness = 4; // the model's own copy\nunion() {\n  cube([arm_width, arm_length, thickness]);\n  cube([arm_width, thickness, arm_length]);\n  rotate([brace_angle, 0, 0]) cube([arm_width, thickness, arm_length / 2]);\n}" };
const PLATE_BODY = { parameters: [{ name: "plate_w", value: 60, meaning: "plate width" }, { name: "plate_h", value: 40, meaning: "plate height" }, { name: "plate_t", value: 3, meaning: "plate thickness" }], body: "cube([plate_w, plate_h, plate_t]);" };
const BAD_BODY = { parameters: [{ name: "phone_width", value: 75, meaning: "phone width" }, { name: "wall", value: 3, meaning: "wall thickness" }], body: "cube([81, 40, 12]);\ntranslate([3, 5, 3]) cube([75, 30, 20]);" };
const GOOD_BODY = { parameters: [{ name: "phone_width", value: 75, meaning: "phone width" }, { name: "wall", value: 3, meaning: "wall thickness" }, { name: "depth", value: 40, meaning: "base depth" }, { name: "height", value: 12, meaning: "base height" }], body: "difference() {\n  cube([phone_width + 2 * wall, depth, height]);\n  translate([wall, wall, wall]) cube([phone_width, depth / 2, height]);\n}" };
const SLOT_BODY = { parameters: GOOD_BODY.parameters.concat([{ name: "slot_angle", value: 15, meaning: "lean angle in degrees" }]), body: GOOD_BODY.body + "\nrotate([slot_angle, 0, 0]) cube([phone_width, wall, height * 2]);" };
require("./mock_base.js")({
  port: 11563,
  models: [{ name: "llama3.1:8b", size: 4.9e9 }, { name: "qwen4:35b-a3b-q4_K_M", size: 18e9 }],
  caps: (n) => (/qwen4/.test(n) ? ["completion", "tools", "vision"] : ["completion", "tools"]),
  once: (b) => {
    const p = (b.format && b.format.properties) || {};
    const lastC = String((b.messages[b.messages.length - 1] || {}).content || ""), firstU = String((b.messages[1] || {}).content || "");
    // the later designs: a bracket (the model sets a size again in the body; the vision model answers in free text) and a
    // mounting plate (the first previews come out blank)
    if (p.matches && p.problems && /^The review:/.test(lastC)) { formFromReview++; return JSON.stringify({ part_visible: true, how_it_works: "The shelf rests on the arm; two screws hold it to the wall.", matches: true, problems: [] }); }
    if (p.matches && p.problems && /shelf bracket/.test(lastC)) { visionText++; return "The part looks right: a solid L bracket. The shelf rests on the arm and the screw holes fix it to the wall. It would work."; }
    if (p.matches && p.problems && /mounting plate/.test(lastC)) { plateVision++; return JSON.stringify(plateVision === 1 ? { part_visible: false, how_it_works: "", matches: false, problems: [] } : { part_visible: true, how_it_works: "A flat plate screwed to the wall.", matches: true, problems: [] }); }
    if (p.body && p.parameters && /shelf bracket/.test(firstU)) return JSON.stringify(REDECL_BODY);
    if (p.body && p.parameters && /mounting plate/.test(firstU)) { if (/previews are blank/.test(lastC)) blankFeedback++; return JSON.stringify(PLATE_BODY); }
    if (p.critical_missing) { clarifyCalls++; return JSON.stringify(/Measurements they gave/.test(b.messages[1].content) ? { critical_missing: [], assumptions: [{ name: "wall", value_mm: 3, why: "sturdy" }] } : { critical_missing: [{ name: "phone_width", question: "How wide is your phone, in mm?" }], assumptions: [] }); }
    if (p.body && p.parameters) { scadForms++; const n = b.messages.filter((m) => m.role === "assistant").length; return JSON.stringify(n === 0 ? BAD_BODY : n === 1 ? GOOD_BODY : SLOT_BODY); }
    if (p.matches && p.problems) { const last = b.messages[b.messages.length - 1]; visionCalls.push({ model: b.model, images: (last.images || []).length, png: (last.images || []).every((x) => Buffer.from(x, "base64").slice(1, 4).toString() === "PNG") }); return JSON.stringify(visionCalls.length === 1 ? { matches: false, problems: ["There is no lean angle for the phone to rest against"] } : { matches: true, problems: [] }); }
    if (p.did) return JSON.stringify({ did: "x", learned: "", went_wrong: "", next_time: "x", mood: "calm", opinions: [], new_questions: [], answered_questions: [] });
    return "{}";
  },
  stream: (b, c) => {
    if (c.last.role === "tool") { lastTool = c.lastText; return c.say(/missing/.test(c.lastText) ? "How wide is your phone, in mm?" : "Here is your phone stand."); }
    if (/design a phone stand/.test(c.u)) return c.call("cad_design", { name: "phone_stand", description: "a desk stand that holds my phone upright at a slight angle" });
    if (/shelf bracket/.test(c.u)) return c.call("cad_design", { name: "bracket", description: "a shelf bracket that holds a small shelf on the wall", use_assumptions: true });
    if (/mounting plate/.test(c.u)) return c.call("cad_design", { name: "plate", description: "a flat mounting plate", measurements: "60 by 40 mm, 3 mm thick" });
    if (/75 mm/.test(c.u)) return c.call("cad_design", { name: "phone_stand", description: "a desk stand that holds my phone upright at a slight angle", measurements: "phone width 75 mm" });
    return c.say("Hello.");
  }
});

const cfgFile = path.join(APP, "config.json"), cfgBak = fs.readFileSync(cfgFile, "utf8"), setFile = path.join(APP, "atlas-settings.json");
let srv = null, out = "";
(async () => {
  try {
    fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA); fs.rmSync(WS, { recursive: true, force: true });
    fs.writeFileSync(cfgFile, JSON.stringify(Object.assign(JSON.parse(cfgBak), { ollamaUrl: "http://127.0.0.1:11563", port: PORT, voicePort: 5163, webSearch: false, personalityEvery: 1000 })));
    fs.writeFileSync(setFile, JSON.stringify({ heartbeat: { on: false }, journal: { on: false }, nightly: { on: false }, askGate: { on: false } }));
    fs.writeFileSync(path.join(DATA, "settings.json"), JSON.stringify({ model: "llama3.1:8b", growPersonality: false }));
    const env = Object.assign({}, process.env, { ATLAS_NET: "up", ATLAS_VOICE_FAKE: "1", ATLAS_DOCKER: path.join(__dirname, "fake_docker.js"), ATLAS_RUN_ROOT: path.join(__dirname, "runs-tmp") });
    const pk = Object.keys(env).find((k) => /^path$/i.test(k)); env[pk] = BIN + path.delimiter + env[pk];
    srv = spawn(process.execPath, ["server.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env });
    srv.stdout.on("data", (d) => (out += d)); srv.stderr.on("data", (d) => (out += d));
    let up = false; for (let i = 0; i < 50 && !up; i++) { await sleep(400); try { const s = (await req("GET", "/api/state")).json; up = !!(s && s.online && s.model); } catch (e) { /* not up */ } }
    ok("server is up", up, out.slice(-400));
    const idle = async () => { for (let i = 0; i < 200; i++) { await sleep(150); const s = (await req("GET", "/api/state")).json; if (!s.busy) return; } };
    const say = async (t) => { lastTool = ""; await req("POST", "/api/send", { text: t }); await sleep(300); await idle(); await sleep(400); return lastTool; };

    let t = await say("design a phone stand for my desk");
    ok("missing critical measurements come back as questions", /How wide is your phone/.test(t) && /don't guess/.test(t), t);
    ok("nothing is built or guessed yet", scadForms === 0 && !fs.existsSync(path.join(WS, "cad")), String(scadForms));
    let h = (await req("GET", "/api/history")).json.messages;
    ok("Atlas asks the person", /How wide is your phone/.test(h[h.length - 1].text), h[h.length - 1].text);

    t = await say("it is 75 mm wide");
    const scad = fs.readFileSync(path.join(WS, "cad/phone_stand/phone_stand.scad"), "utf8");
    ok("a parametric .scad with named mm variables", /^phone_width = 75; \/\/ mm, phone width$/m.test(scad) && /^wall = 3; \/\/ mm/m.test(scad) && /cube\(\[phone_width \+ 2 \* wall/.test(scad), scad.slice(0, 500));
    ok("bare numbers for sizes are sent back to be named", scadForms >= 2 && !/cube\(\[81, 40, 12\]\)/.test(scad), String(scadForms));
    ok("previews are rendered (3 views)", ["iso", "front", "top"].every((v) => fs.existsSync(path.join(WS, "cad/phone_stand/phone_stand_" + v + ".png"))));
    ok("checked by the model that can see images, with the 3 previews", visionCalls.length >= 1 && visionCalls.every((v) => v.model === "qwen4:35b-a3b-q4_K_M" && v.images === 3 && v.png), JSON.stringify(visionCalls));
    ok("a problem it sees is fixed and checked again", visionCalls.length === 2 && /slot_angle/.test(scad), JSON.stringify(visionCalls) + " " + /slot_angle/.test(scad));
    ok("an STL is exported", fs.statSync(path.join(WS, "cad/phone_stand/phone_stand.stl")).size > 84 && /CAD done/.test(t), t.slice(0, 300));
    h = (await req("GET", "/api/history")).json.messages;
    const m = h.filter((x) => x.role === "assistant").pop();
    ok("the reply carries previews and downloads", m.cad && m.cad[0].scad === "cad/phone_stand/phone_stand.scad" && m.cad[0].stl === "cad/phone_stand/phone_stand.stl" && m.cad[0].previews.length === 3 && m.cad[0].matches, JSON.stringify(m.cad));
    let f = await req("GET", "/api/code/file?path=" + encodeURIComponent(m.cad[0].scad) + "&download=1");
    ok(".scad downloads", f.status === 200 && /attachment/.test(f.headers["content-disposition"]) && /phone_width = 75/.test(f.body), f.status + " " + f.headers["content-disposition"]);
    f = await req("GET", "/api/code/file?path=" + encodeURIComponent(m.cad[0].stl) + "&download=1");
    ok(".stl downloads", f.status === 200 && /attachment; filename="phone_stand.stl"/.test(f.headers["content-disposition"]) && /solid part/.test(f.body), f.status);
    f = await req("GET", "/api/code/file?path=" + encodeURIComponent(m.cad[0].previews[0]));
    ok("previews are served as images", f.status === 200 && f.headers["content-type"] === "image/png", f.headers["content-type"]);
    f = await req("GET", "/api/code/file?path=" + encodeURIComponent("../atlas-control-center/config.json"));
    ok("the file route can't serve anything outside the workspace", f.status === 404 && !/ollamaUrl/.test(f.body), f.body);
    // Atlas can't skip the measurement questions on its own: use_assumptions only counts when the person said to pick sizes
    t = await say("make me a shelf bracket");
    ok("Atlas setting use_assumptions by itself still gets the questions", /missing/.test(t) && !fs.existsSync(path.join(WS, "cad/bracket")), t.slice(0, 200));
    t = await say("just guess the sizes for the shelf bracket");
    ok("when the person says to guess, it designs", /CAD done/.test(t) && fs.existsSync(path.join(WS, "cad/bracket/bracket.scad")), t.slice(0, 300));
    const br = fs.existsSync(path.join(WS, "cad/bracket/bracket.scad")) ? fs.readFileSync(path.join(WS, "cad/bracket/bracket.scad"), "utf8") : "";
    ok("sizes set again in the body are taken out, so the values at the top really count", (br.match(/^\s*arm_length\s*=/gm) || []).length === 1 && (br.match(/^\s*thickness\s*=/gm) || []).length === 1 && /^arm_length = 80;/m.test(br), br.slice(0, 700));
    ok("angles are labelled in degrees, sizes in mm", /^brace_angle = 45; \/\/ degrees/m.test(br) && /^arm_width = 25; \/\/ mm/m.test(br), br.slice(0, 500));
    ok("a free-text review from the vision model is turned into the form, not lost", visionText >= 1 && formFromReview >= 1 && /how it works: The shelf rests/.test(t), visionText + "/" + formFromReview + " " + t.slice(0, 400));
    t = await say("design a mounting plate");
    ok("blank previews are caught and sent back to be rebuilt", blankFeedback === 1 && plateVision === 2 && /previews came out blank/.test(t) && /CAD done/.test(t), blankFeedback + "/" + plateVision + " " + t.slice(0, 400));
    const pc = fs.readFileSync(path.join(APP, "public/shared/pages.js"), "utf8"), ph = fs.readFileSync(path.join(APP, "public/m/app.js"), "utf8"), cc = fs.readFileSync(path.join(APP, "public/cc.js"), "utf8");
    ok("PC and phone chats both render CAD cards", /AtlasCad/.test(pc) && /AtlasCad\.render/.test(ph) && /AtlasCad\.render/.test(cc));
  } catch (e) { ok("no crash", false, e.stack); }
  finally {
    if (srv) { srv.kill(); await sleep(400); }
    fs.writeFileSync(cfgFile, cfgBak); try { fs.unlinkSync(setFile); } catch (e) { /* none */ }
    console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
  }
})();
