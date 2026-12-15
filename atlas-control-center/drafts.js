"use strict";
/*
  Tools Atlas drafts for itself. When Atlas lacks an ability that code could give it, it drafts a tool in the workspace
  (tools/<name>/: tool.json, the code and its tests), runs the tests in the sandbox, and proposes it. The person sees the
  code, the test results and the permissions, and the tool is added only after they approve.

  - Approval is tied to a fingerprint (sha256) of every file in the tool's folder. On Approve the files are checked
    again; if anything changed since the proposal, nothing is added. The approved files are copied to storeDir
    (data/drafted-tools), outside the workspace, and the tool always runs from that copy. Editing the workspace
    copy changes nothing until a new version is proposed and approved.
  - Permissions are only these: network (off unless approved) and a time limit (capped by the code settings). Anything
    else in tool.json (tiers, approval rules, memory, paths, "trusted"...) is ignored. Tools run in the same container as
    any code: no host files, no API keys, no access to Atlas's settings, rules or the control center.
  - Only the person can approve, decline, switch off or remove a tool (control center or the approval card).

  tool.json: { "name", "description", "inputs": { name: { "type", "description" } }, "required": [...],
               "command": "python3 main.py" | "node main.js", "test": "python3 -m pytest -q" | "node test.js",
               "permissions": { "network": false, "timeoutSeconds": 30 } }
  The tool gets its inputs in args.json (in its own folder) and prints its result.
*/
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const NAME = /^[a-z][a-z0-9_]{2,30}$/;
const CMD = /^(python3?|node) [A-Za-z0-9_./-]+(\s+[A-Za-z0-9_./=-]+)*$/;
const TEST = /^(python3? -m pytest( -q)?( [A-Za-z0-9_./-]+)?|node [A-Za-z0-9_./-]+)$/;

module.exports = function createDrafts(o) {
  const log = (t) => { try { o.log && o.log(t); } catch (e) { /* ignore */ } };
  const S = () => Object.assign({ maxTimeoutSeconds: 300 }, (o.settings && o.settings()) || {});
  fs.mkdirSync(o.storeDir, { recursive: true });
  let st = { tools: {}, proposals: [] };
  try { st = Object.assign(st, JSON.parse(fs.readFileSync(o.file, "utf8"))); } catch (e) { /* new */ }
  const save = () => { fs.writeFileSync(o.file + ".tmp", JSON.stringify(st, null, 1)); fs.renameSync(o.file + ".tmp", o.file); try { o.emit && o.emit(view()); } catch (e) { /* */ } };
  const folderOf = (name) => "tools/" + name;

  function readFolder(name) {
    const base = folderOf(name), list = o.ws.list(base, 3).filter((x) => !x.dir);
    if (list.some((x) => x.link)) throw new Error("The tool folder contains a link; tools can't contain links.");
    if (!list.length) throw new Error("There is no tools/" + name + " folder in the workspace.");
    if (list.length > 25) throw new Error("A tool may have at most 25 files.");
    const files = list.map((x) => { const r = o.ws.read(x.path, 400000); if (r.binary) throw new Error(x.path + " is binary; tools are text files only."); return { path: x.path.slice(base.length + 1), text: r.text }; });
    if (files.reduce((n, f) => n + f.text.length, 0) > 300000) throw new Error("The tool is over 300 KB.");
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    const hash = crypto.createHash("sha256"); files.forEach((f) => { hash.update(f.path + "\0" + f.text + "\0"); });
    return { files, hash: hash.digest("hex") };
  }
  // The manifest, cleaned: only known fields, permissions clamped. Unknown fields are reported, never honored.
  function manifestOf(name, files) {
    const f = files.find((x) => x.path === "tool.json"); if (!f) throw new Error("tools/" + name + "/tool.json is missing.");
    let m; try { m = JSON.parse(f.text); } catch (e) { throw new Error("tool.json isn't valid JSON: " + e.message); }
    const ignored = Object.keys(m).filter((k) => ["name", "description", "inputs", "required", "command", "test", "permissions"].indexOf(k) < 0);
    const perms = m.permissions && typeof m.permissions === "object" ? m.permissions : {};
    Object.keys(perms).filter((k) => k !== "network" && k !== "timeoutSeconds").forEach((k) => ignored.push("permissions." + k));
    if (m.name !== name) throw new Error("tool.json name must be \"" + name + "\".");
    const desc = String(m.description || "").trim(); if (desc.length < 10) throw new Error("tool.json needs a description (what the tool does and when to use it).");
    const command = String(m.command || "").trim(); if (!CMD.test(command)) throw new Error("tool.json command must be like \"python3 main.py\" or \"node main.js\".");
    const test = String(m.test || "").trim(); if (!TEST.test(test)) throw new Error("tool.json test must be like \"python3 -m pytest -q\" or \"node test.js\".");
    const inputs = {}; Object.keys(m.inputs || {}).slice(0, 12).forEach((k) => { if (!/^[a-z][a-z0-9_]{0,30}$/.test(k)) return; const v = m.inputs[k] || {}; inputs[k] = { type: ["string", "number", "integer", "boolean"].indexOf(v.type) >= 0 ? v.type : "string", description: String(v.description || "").slice(0, 300) }; });
    const required = (Array.isArray(m.required) ? m.required : []).filter((k) => inputs[k]);
    const timeoutSeconds = Math.max(1, Math.min(Number(S().maxTimeoutSeconds) || 300, Number(perms.timeoutSeconds) || 30));
    return { name, description: desc.slice(0, 600), inputs, required, command, test, permissions: { network: perms.network === true, timeoutSeconds }, ignored };
  }

  // Check a drafted tool and turn it into a proposal: read the files, check tool.json, run its tests in the sandbox.
  async function propose(name, note) {
    if (!NAME.test(name)) throw new Error("A tool name is 3-31 lowercase letters, digits or _, starting with a letter.");
    const { files, hash } = readFolder(name), manifest = manifestOf(name, files);
    const t = await o.ws.run({ command: manifest.test, cwd: folderOf(name), timeoutSeconds: Math.min(120, manifest.permissions.timeoutSeconds * 4), noSync: true, label: "tests for tool " + name, by: "drafting" });
    const after = readFolder(name); if (after.hash !== hash) throw new Error("The tool's files changed while its tests ran; draft it again.");
    const prev = st.tools[name];
    st.proposals = st.proposals.filter((p) => p.name !== name); // a newer draft replaces an older unanswered one
    const p = { id: crypto.randomBytes(6).toString("hex"), name, hash, version: prev ? prev.version + 1 : 1, replaces: prev ? prev.hash : null, manifest, files,
      tests: { ok: t.ok, exitCode: t.exitCode, timedOut: t.timedOut, output: (t.stdout + (t.stderr ? "\n" + t.stderr : "")).trim().slice(-4000) }, note: String(note || "").slice(0, 600), at: Date.now() };
    st.proposals.push(p); save();
    log("Drafted tool \"" + name + "\" v" + p.version + " (tests " + (t.ok ? "passed" : "failed") + ") and asked for approval.");
    return p;
  }
  function approve(id) {
    const p = st.proposals.find((x) => x.id === id); if (!p) throw new Error("That proposal is gone (already answered or replaced).");
    const now = readFolder(p.name);
    if (now.hash !== p.hash) { st.proposals = st.proposals.filter((x) => x.id !== id); save(); throw new Error("The tool's files changed after you were shown them, so it was NOT added. Atlas has to propose it again."); }
    if (!p.tests.ok) throw new Error("Its tests failed, so it can't be added.");
    const dir = path.join(o.storeDir, p.name, p.hash.slice(0, 16));
    fs.mkdirSync(dir, { recursive: true });
    p.files.forEach((f) => { const t = path.join(dir, f.path); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, f.text); });
    st.tools[p.name] = { name: p.name, version: p.version, hash: p.hash, manifest: p.manifest, dir, approvedAt: Date.now(), on: true, uses: 0 };
    st.proposals = st.proposals.filter((x) => x.id !== id); save();
    log("You approved tool \"" + p.name + "\" v" + p.version + ".");
    return st.tools[p.name];
  }
  function decline(id) { const p = st.proposals.find((x) => x.id === id); st.proposals = st.proposals.filter((x) => x.id !== id); save(); if (p) log("You declined tool \"" + p.name + "\" v" + p.version + "."); return p; }
  function setOn(name, on) { const t = st.tools[name]; if (!t) throw new Error("No such tool."); t.on = !!on; save(); return t; }
  function remove(name) { const t = st.tools[name]; if (!t) throw new Error("No such tool."); delete st.tools[name]; save(); log("You removed tool \"" + name + "\"."); return t; }

  // Run an approved tool from its approved copy. Inputs go in args.json; nothing comes back into the workspace.
  async function use(name, args) {
    const t = st.tools[name]; if (!t || !t.on) throw new Error("No approved tool \"" + name + "\".");
    const a = {}; Object.keys(t.manifest.inputs).forEach((k) => { if (args && args[k] !== undefined) a[k] = args[k]; });
    const miss = t.manifest.required.filter((k) => a[k] === undefined || a[k] === ""); if (miss.length) throw new Error("Missing inputs: " + miss.join(", "));
    const r = await o.ws.run({ command: t.manifest.command, source: t.dir, files: { "args.json": JSON.stringify(a) }, noSync: true, network: t.manifest.permissions.network, timeoutSeconds: t.manifest.permissions.timeoutSeconds, label: "tool " + name, by: "tool" });
    t.uses = (t.uses || 0) + 1; t.lastUsed = Date.now(); save();
    return r;
  }
  const publicProposal = (p) => ({ id: p.id, name: p.name, version: p.version, replaces: !!p.replaces, manifest: p.manifest, files: p.files, tests: p.tests, note: p.note, at: p.at });
  function view() { return { tools: Object.values(st.tools).map((t) => ({ name: t.name, version: t.version, on: t.on, manifest: t.manifest, approvedAt: t.approvedAt, uses: t.uses || 0, lastUsed: t.lastUsed || null })), proposals: st.proposals.map(publicProposal) }; }
  const active = () => Object.values(st.tools).filter((t) => t.on);
  const proposal = (id) => st.proposals.find((x) => x.id === id) || null;

  return { propose, approve, decline, setOn, remove, use, view, active, proposal, folderOf, NAME };
};
