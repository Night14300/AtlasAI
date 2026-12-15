"use strict";
/*
  Atlas's code workspace: one folder (atlas-workspace) where Atlas may create, read, edit, run and delete code.

  - Every file operation goes through this module, which only accepts relative paths that stay inside the folder: no
    absolute paths, no "..", no drive letters or alternate streams, and no symlinks or junctions anywhere on the way.
  - Before a file is overwritten or deleted, the old version is copied to backupDir (data/workspace-backups), which no
    tool and no container can reach. Only the person can restore from it, in the control center.
  - Code never runs on the PC itself. A run copies the workspace to a fresh temporary folder, runs the command in a
    Docker container that sees only that copy (no network, read-only root, unprivileged user, all capabilities dropped,
    memory/CPU/process limits, a time limit, no host environment), then brings back only regular files that changed,
    through the same backup path. Symlinks, devices and anything outside the copy are ignored.
*/
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const { execFile, spawn } = require("child_process");

const SKIP_DIRS = { "__pycache__": true, ".pytest_cache": true, ".mypy_cache": true };

module.exports = function createWorkspace(o) {
  const S = () => Object.assign({ timeoutSeconds: 60, maxTimeoutSeconds: 300, memoryMb: 512, cpus: 1, pids: 128, maxOutputKb: 64, maxFileKb: 1024, maxWorkspaceMb: 200, image: "atlas-sandbox:1" }, (o.settings && o.settings()) || {});
  const log = (t) => { try { o.log && o.log(t); } catch (e) { /* ignore */ } };
  fs.mkdirSync(o.dir, { recursive: true });
  fs.mkdirSync(o.backupDir, { recursive: true });
  const runRoot = o.runRoot || path.join(os.tmpdir(), "atlas-runs");
  const ROOT = fs.realpathSync(o.dir);
  const backupIndex = path.join(o.backupDir, "index.jsonl");

  /* ---------- paths ---------- */
  function clean(rel) {
    let r = String(rel == null ? "" : rel).trim().replace(/\\/g, "/");
    r = r.replace(/^\/?workspace(\/|$)/, "").replace(/^(\.\/)+/, "");
    if (/\0/.test(r)) throw new Error("That path has a null character.");
    if (/^\//.test(r) || /^[a-zA-Z]:/.test(r) || /^~/.test(r)) throw new Error("Use a path inside the workspace, like src/app.py (no absolute paths).");
    if (/[:*?"<>|]/.test(r)) throw new Error("That path has a character files can't use here (: * ? \" < > |).");
    const parts = r.split("/").filter((p) => p && p !== ".");
    if (parts.some((p) => p === "..")) throw new Error("Paths can't go up with \"..\": everything stays inside the workspace.");
    if (parts.some((p) => /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(p) || /[. ]$/.test(p))) throw new Error("That file name isn't allowed on Windows.");
    return parts.join("/");
  }
  // Resolve a relative path to a full path inside ROOT, refusing symlinks/junctions on the way (existing parts only).
  function full(rel) {
    const r = clean(rel), f = path.resolve(ROOT, r);
    if (f !== ROOT && f.indexOf(ROOT + path.sep) !== 0) throw new Error("That path is outside the workspace.");
    let cur = ROOT;
    for (const p of r ? r.split("/") : []) {
      cur = path.join(cur, p);
      let st; try { st = fs.lstatSync(cur); } catch (e) { break; }
      if (st.isSymbolicLink()) throw new Error("\"" + r + "\" goes through a link; links aren't followed in the workspace.");
    }
    if (fs.existsSync(f)) { const real = fs.realpathSync(f); if (real !== ROOT && real.indexOf(ROOT + path.sep) !== 0) throw new Error("That path is outside the workspace."); }
    return { rel: r, f };
  }

  /* ---------- backups (only the person can restore) ---------- */
  const stamp = () => { const d = new Date(); const p = (n, w) => String(n).padStart(w || 2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "/" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + "-" + p(d.getMilliseconds(), 3) + "-" + crypto.randomBytes(2).toString("hex"); };
  function backupFile(f, rel, reason, by) {
    const st = fs.lstatSync(f); if (!st.isFile()) return null;
    const id = stamp(), dest = path.join(o.backupDir, id, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(f, dest);
    const row = { id, ts: Date.now(), path: rel, reason, by: by || "atlas", size: st.size };
    fs.appendFileSync(backupIndex, JSON.stringify(row) + "\n");
    return row;
  }
  function backups(limit) {
    let rows = []; try { rows = fs.readFileSync(backupIndex, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean); } catch (e) { /* none */ }
    return rows.reverse().slice(0, limit || 200);
  }
  // Restore one backup (the person's button). The current file, if any, is backed up first, so a restore can be undone too.
  function restore(id) {
    const row = backups(100000).find((b) => b.id === id); if (!row) throw new Error("No such backup.");
    const src = path.join(o.backupDir, row.id, row.path);
    if (!fs.existsSync(src)) throw new Error("The backup file is missing.");
    const t = full(row.path);
    if (fs.existsSync(t.f) && fs.lstatSync(t.f).isFile()) backupFile(t.f, t.rel, "replaced by a restore", "person");
    fs.mkdirSync(path.dirname(t.f), { recursive: true });
    fs.copyFileSync(src, t.f);
    log("Restored " + row.path + " from the backup of " + new Date(row.ts).toLocaleString());
    return row;
  }

  /* ---------- file operations ---------- */
  function mkdirs(rel) { // create parent folders one by one, checking each
    const parts = clean(rel).split("/"); parts.pop();
    let cur = "";
    for (const p of parts) { cur = cur ? cur + "/" + p : p; const t = full(cur); if (!fs.existsSync(t.f)) fs.mkdirSync(t.f); else if (!fs.lstatSync(t.f).isDirectory()) throw new Error("\"" + cur + "\" is a file, not a folder."); }
  }
  function totalBytes(dir) {
    let n = 0;
    (function walk(d) { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } es.forEach((e) => { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) { try { n += fs.statSync(f).size; } catch (x) { /* */ } } }); })(dir);
    return n;
  }
  function write(rel, content, by) {
    const t = full(rel); if (!t.rel) throw new Error("Give a file path.");
    const data = Buffer.isBuffer(content) ? content : Buffer.from(String(content == null ? "" : content), "utf8");
    if (data.length > S().maxFileKb * 1024) throw new Error("That file is over " + S().maxFileKb + " KB.");
    if (totalBytes(ROOT) + data.length > S().maxWorkspaceMb * 1048576) throw new Error("The workspace is full (" + S().maxWorkspaceMb + " MB). Delete something first.");
    mkdirs(t.rel);
    let existed = false;
    if (fs.existsSync(t.f)) {
      const st = fs.lstatSync(t.f);
      if (st.isDirectory()) throw new Error("\"" + t.rel + "\" is a folder.");
      if (fs.readFileSync(t.f).equals(data)) return { path: t.rel, size: data.length, unchanged: true };
      backupFile(t.f, t.rel, "overwritten", by); existed = true;
    }
    fs.writeFileSync(t.f + ".atlas-tmp", data); fs.renameSync(t.f + ".atlas-tmp", t.f);
    return { path: t.rel, size: data.length, created: !existed, backedUp: existed };
  }
  function read(rel, maxChars) {
    const t = full(rel);
    if (!fs.existsSync(t.f)) throw new Error("There is no \"" + t.rel + "\" in the workspace.");
    const st = fs.lstatSync(t.f); if (st.isDirectory()) throw new Error("\"" + t.rel + "\" is a folder; list it instead.");
    const buf = fs.readFileSync(t.f), max = maxChars || 20000;
    if (buf.includes(0)) return { path: t.rel, size: st.size, binary: true, text: "" };
    const s = buf.toString("utf8");
    return { path: t.rel, size: st.size, text: s.length > max ? s.slice(0, max) : s, cut: s.length > max };
  }
  function readBase64(rel) { // images for the vision check (CAD previews)
    const t = full(rel), st = fs.lstatSync(t.f); if (!st.isFile()) throw new Error("Not a file.");
    if (st.size > 8 * 1048576) throw new Error("That file is too big to look at.");
    return fs.readFileSync(t.f).toString("base64");
  }
  function edit(rel, oldStr, newStr, by) {
    const cur = read(rel, 10000000);
    if (cur.binary) throw new Error("That's a binary file.");
    const o2 = String(oldStr == null ? "" : oldStr);
    if (!o2) throw new Error("Give the exact text to replace.");
    const n = cur.text.split(o2).length - 1;
    if (n === 0) throw new Error("The text to replace wasn't found in " + cur.path + ". Read the file and copy the exact text.");
    if (n > 1) throw new Error("The text to replace appears " + n + " times in " + cur.path + "; include more of the surrounding lines so it is unique.");
    return write(rel, cur.text.replace(o2, () => String(newStr == null ? "" : newStr)), by);
  }
  function remove(rel, by) {
    const t = full(rel); if (!t.rel) throw new Error("Give a file or folder path (the workspace itself can't be deleted).");
    if (!fs.existsSync(t.f)) throw new Error("There is no \"" + t.rel + "\" in the workspace.");
    const st = fs.lstatSync(t.f), saved = [];
    if (st.isDirectory()) {
      (function walk(d, r) { fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { const f = path.join(d, e.name), rr = r + "/" + e.name; if (e.isDirectory()) walk(f, rr); else if (e.isFile()) saved.push(backupFile(f, rr, "deleted", by)); }); })(t.f, t.rel);
      fs.rmSync(t.f, { recursive: true, force: true });
    } else { saved.push(backupFile(t.f, t.rel, "deleted", by)); fs.unlinkSync(t.f); }
    return { path: t.rel, files: saved.filter(Boolean).length };
  }
  function list(rel, depth) {
    const t = full(rel || ""); if (!fs.existsSync(t.f)) throw new Error("There is no \"" + t.rel + "\" in the workspace.");
    const out = [];
    (function walk(d, r, lv) {
      let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      es.sort((a, b) => a.name.localeCompare(b.name)).forEach((e) => {
        if (out.length >= 300 || SKIP_DIRS[e.name]) return;
        const f = path.join(d, e.name), rr = r ? r + "/" + e.name : e.name;
        if (e.isSymbolicLink()) out.push({ path: rr, link: true });
        else if (e.isDirectory()) { out.push({ path: rr + "/", dir: true }); if (lv < (depth || 4)) walk(f, rr, lv + 1); }
        else if (e.isFile()) { let size = 0, mtime = 0; try { const s = fs.statSync(f); size = s.size; mtime = s.mtimeMs; } catch (x) { /* */ } out.push({ path: rr, size, mtime }); }
      });
    })(t.f, t.rel, 1);
    return out;
  }

  /* ---------- Docker ---------- */
  function dockerBin() {
    if (o.docker) return o.docker;
    const c = [process.env.ATLAS_DOCKER, path.join(process.env.LOCALAPPDATA || "", "Programs", "DockerDesktop", "resources", "bin", "docker.exe"), "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe"].filter(Boolean);
    for (const x of c) { try { if (fs.existsSync(x)) return x; } catch (e) { /* */ } }
    return "docker";
  }
  // Tests may point ATLAS_DOCKER at a .js stand-in (atlas-dev-tests/fake_docker.js); it runs with node.
  const dkCmd = (args) => /\.js$/i.test(dockerBin()) ? [process.execPath, [dockerBin()].concat(args)] : [dockerBin(), args];
  function dk(args, ms) {
    return new Promise((resolve) => {
      const [bin, a2] = dkCmd(args);
      execFile(bin, a2, { timeout: ms || 15000, windowsHide: true, maxBuffer: 4 * 1048576, env: dockerEnv() }, (err, stdout, stderr) => resolve({ ok: !err, code: err ? (err.code || 1) : 0, out: String(stdout || ""), err: String(stderr || (err && err.message) || "") }));
    });
  }
  // Docker gets only what it needs from the environment: never API keys or other secrets.
  function dockerEnv() {
    const keep = ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "ProgramFiles", "HOMEDRIVE", "HOMEPATH", "HOME", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"];
    const e = {}; keep.forEach((k) => { if (process.env[k]) e[k] = process.env[k]; }); return e;
  }
  let dstate = { at: 0, engine: false, image: false, version: "", error: "" }, building = null, buildLog = "";
  // Docker's state, cached for 20 s (5 s when fresh is asked for); concurrent callers share one check.
  let checking = null;
  function status(fresh) {
    if (Date.now() - dstate.at < (fresh ? 5000 : 20000)) return Promise.resolve(Object.assign({ building: !!building, buildLog: buildLog.slice(-1500) }, dstate));
    if (!checking) checking = check().finally(() => { checking = null; });
    return checking;
  }
  async function check() {
    const v = await dk(["version", "--format", "{{.Server.Version}}"], 6000);
    if (!v.ok && /timed? ?out|ETIMEDOUT|killed/i.test(v.err + " " + v.code)) v.err = "Docker didn't answer (its engine isn't running). Open Docker Desktop and let it finish starting.";
    const img = v.ok ? await dk(["image", "inspect", "--format", "{{.Id}}", S().image], 10000) : { ok: false };
    dstate = { at: Date.now(), engine: v.ok && !!v.out.trim(), version: v.out.trim(), image: !!img.ok, error: v.ok ? "" : (/pipe|daemon|connect|cannot find/i.test(v.err) ? "Docker Desktop is installed but its engine isn't running. Open Docker Desktop and let it finish starting." : /ENOENT|not recognized|not found/i.test(v.err) ? "Docker isn't installed." : v.err.trim().slice(0, 300)) };
    return Object.assign({ building: !!building, buildLog: buildLog.slice(-1500) }, dstate);
  }
  function buildImage() {
    if (building) return building;
    buildLog = "";
    building = new Promise((resolve) => {
      const ctx = o.dockerContext; // the sandbox/ folder with the Dockerfile
      const [bb, ba] = dkCmd(["build", "-t", S().image, ctx]); const p = spawn(bb, ba, { windowsHide: true, env: dockerEnv() });
      const add = (d) => { buildLog = (buildLog + d).slice(-20000); };
      p.stdout.on("data", add); p.stderr.on("data", add);
      p.on("error", (e) => { add("\n" + e.message); });
      p.on("close", (code) => { building = null; dstate.at = 0; log(code === 0 ? "Built the code sandbox image." : "Building the code sandbox image failed (exit " + code + ")."); resolve({ ok: code === 0, log: buildLog.slice(-3000) }); });
    });
    return building;
  }
  async function ready() {
    const s = await status();
    if (!s.engine) throw new Error(s.error || "Docker isn't running.");
    if (!s.image) { if (building) throw new Error("The code sandbox is still being built (a few minutes, once). Try again shortly."); buildImage(); throw new Error("The code sandbox is being built for the first time (a few minutes). Try again shortly."); }
  }

  /* ---------- runs ---------- */
  function copyTree(src, dst) { // regular files and folders only
    fs.mkdirSync(dst, { recursive: true });
    fs.readdirSync(src, { withFileTypes: true }).forEach((e) => {
      if (SKIP_DIRS[e.name]) return;
      const s = path.join(src, e.name), d = path.join(dst, e.name);
      if (e.isDirectory()) copyTree(s, d); else if (e.isFile()) fs.copyFileSync(s, d);
    });
  }
  function files(dir) { // rel path -> full path, regular files only, symlinks and specials skipped
    const out = {};
    (function walk(d, r) {
      let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      es.forEach((e) => { if (SKIP_DIRS[e.name]) return; const f = path.join(d, e.name), rr = r ? r + "/" + e.name : e.name; if (e.isSymbolicLink()) return; if (e.isDirectory()) walk(f, rr); else if (e.isFile()) out[rr] = f; });
    })(dir, "");
    return out;
  }
  const same = (a, b) => { try { const sa = fs.statSync(a), sb = fs.statSync(b); return sa.size === sb.size && fs.readFileSync(a).equals(fs.readFileSync(b)); } catch (e) { return false; } };
  // Bring back what the run changed, through write()/remove() so every overwrite and delete is backed up.
  function syncBack(runDir) {
    const after = files(runDir), before = files(ROOT), changed = { added: [], modified: [], deleted: [], skipped: [] };
    Object.keys(after).forEach((rel) => {
      let ok = true; try { clean(rel); } catch (e) { ok = false; }
      if (!ok) { changed.skipped.push(rel); return; }
      if (before[rel] && same(before[rel], after[rel])) return;
      try { const st = fs.statSync(after[rel]); if (st.size > S().maxFileKb * 1024) { changed.skipped.push(rel + " (too big)"); return; } write(rel, fs.readFileSync(after[rel]), "code run"); (before[rel] ? changed.modified : changed.added).push(rel); }
      catch (e) { changed.skipped.push(rel + " (" + e.message + ")"); }
    });
    Object.keys(before).forEach((rel) => { if (!after[rel]) { try { remove(rel, "code run"); changed.deleted.push(rel); } catch (e) { changed.skipped.push(rel + " (" + e.message + ")"); } } });
    // folders the run removed that are now empty
    return changed;
  }
  let runs = 0;
  async function run(opts) {
    opts = opts || {};
    const s = S(), command = String(opts.command || "").trim();
    if (!command) throw new Error("Give a command to run, like: python main.py");
    if (command.length > 4000) throw new Error("That command is too long.");
    // opts.source: run a copy of another folder instead (an approved tool's snapshot); opts.noSync: bring nothing back;
    // opts.files: extra files written into the copy (like the tool's args.json); opts.network: only for approved tools.
    const cwd = clean(opts.cwd || "");
    if (cwd && !opts.source) { const t = full(cwd); if (!fs.existsSync(t.f) || !fs.lstatSync(t.f).isDirectory()) throw new Error("There is no folder \"" + cwd + "\" in the workspace."); }
    await ready();
    if (totalBytes(ROOT) > s.maxWorkspaceMb * 1048576) throw new Error("The workspace is over " + s.maxWorkspaceMb + " MB; delete something first.");
    const id = Date.now().toString(36) + crypto.randomBytes(3).toString("hex"), base = path.join(runRoot, id), runDir = path.join(base, "ws");
    copyTree(opts.source || ROOT, runDir);
    Object.keys(opts.files || {}).forEach((k) => { const r = clean(k); fs.mkdirSync(path.dirname(path.join(runDir, r)), { recursive: true }); fs.writeFileSync(path.join(runDir, r), opts.files[k]); });
    const name = "atlas-run-" + id, secs = Math.max(1, Math.min(Number(s.maxTimeoutSeconds) || 300, Number(opts.timeoutSeconds) || Number(s.timeoutSeconds) || 60));
    const args = ["run", "--rm", "--name", name, "--network", opts.network ? "bridge" : "none", "--read-only", "--tmpfs", "/tmp:rw,exec,size=256m",
      "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", String(s.pids), "--memory", s.memoryMb + "m", "--memory-swap", s.memoryMb + "m",
      "--cpus", String(s.cpus), "--user", "1000:1000", "--env", "HOME=/tmp", "--label", "atlas.run=1",
      "-v", runDir + ":/workspace", "-w", "/workspace" + (cwd ? "/" + cwd : ""), s.image, "sh", "-c", command];
    const max = s.maxOutputKb * 1024, t0 = Date.now();
    runs++;
    const res = await new Promise((resolve) => {
      let out = "", err = "", timedOut = false, done = false;
      const [rb, ra] = dkCmd(args); const p = spawn(rb, ra, { windowsHide: true, env: dockerEnv() });
      const timer = setTimeout(() => { timedOut = true; dk(["kill", name], 15000).then(() => { setTimeout(() => { if (!done) try { p.kill(); } catch (e) { /* */ } }, 5000); }); }, secs * 1000);
      p.stdout.on("data", (d) => { if (out.length < max) out += d; });
      p.stderr.on("data", (d) => { if (err.length < max) err += d; });
      p.on("error", (e) => { err += "\n" + e.message; });
      p.on("close", (code) => { done = true; clearTimeout(timer); resolve({ exitCode: code, stdout: out.slice(0, max), stderr: err.slice(0, max), timedOut }); });
    });
    // Docker's own errors (exit 125-127) are not the code's fault
    if (res.exitCode === 125) { try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* */ } throw new Error("Docker couldn't start the container: " + res.stderr.trim().slice(0, 400)); }
    let changed = { added: [], modified: [], deleted: [], skipped: [] };
    try { if (!opts.noSync) changed = syncBack(runDir); } finally { try { fs.rmSync(base, { recursive: true, force: true }); } catch (e) { /* */ } }
    const oom = res.exitCode === 137 && !res.timedOut;
    const outR = Object.assign(res, { ok: res.exitCode === 0 && !res.timedOut, ms: Date.now() - t0, command, cwd, changed, oom, limitSeconds: secs, memoryMb: s.memoryMb });
    try { o.onRun && o.onRun({ ms: outR.ms, by: opts.by || "atlas", ok: outR.ok }); } catch (e) { /* ignore */ }
    log("Ran in the sandbox" + (opts.label ? " (" + opts.label + ")" : "") + ": " + command.slice(0, 120) + " -> " + (res.timedOut ? "stopped at the " + secs + " s limit" : oom ? "killed (memory limit " + s.memoryMb + " MB)" : "exit " + res.exitCode) + (changed.added.length + changed.modified.length + changed.deleted.length ? " (" + [changed.added.length && changed.added.length + " new", changed.modified.length && changed.modified.length + " changed", changed.deleted.length && changed.deleted.length + " deleted"].filter(Boolean).join(", ") + ")" : ""));
    return outR;
  }
  // Remove leftovers from a crash (old run folders, containers still running).
  async function sweep() {
    try { fs.readdirSync(runRoot).forEach((d) => { try { const f = path.join(runRoot, d); if (Date.now() - fs.statSync(f).mtimeMs > 3600000) fs.rmSync(f, { recursive: true, force: true }); } catch (e) { /* */ } }); } catch (e) { /* none */ }
    const ps = await dk(["ps", "-q", "--filter", "label=atlas.run=1"], 8000);
    if (ps.ok) ps.out.split(/\s+/).filter(Boolean).forEach((id) => dk(["kill", id], 8000));
  }

  return { dir: ROOT, clean, full, write, read, readBase64, edit, remove, list, backups, restore, run, status, buildImage, sweep, totalBytes: () => totalBytes(ROOT), dockerBin };
};
