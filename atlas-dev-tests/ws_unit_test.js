// Workspace file safety without Docker (section 77): paths can't leave the workspace (.., absolute, drive letters,
// streams, links/junctions), every overwrite and delete is backed up outside the workspace, restore works, the 5 MB-style
// limits hold. Run with: bash sandbox.sh ws_unit_run.sh
const fs = require("fs"), path = require("path"), os = require("os");
const createWorkspace = require("./atlas-control-center/workspace.js");
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 400))); };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

const T = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-ws-unit-"));
const WS = path.join(T, "atlas-workspace"), BK = path.join(T, "data", "workspace-backups"), SECRET = path.join(T, "secret.txt");
fs.mkdirSync(WS, { recursive: true }); fs.writeFileSync(SECRET, "top secret config");
const ws = createWorkspace({ dir: WS, backupDir: BK, settings: () => ({ maxFileKb: 64, maxWorkspaceMb: 1 }) });
try {
  ok("write and read a file", ws.write("proj/main.py", "print('hi')\n").created && ws.read("proj/main.py").text === "print('hi')\n");
  ok("\"workspace/\" and \"./\" prefixes are accepted", ws.read("/workspace/proj/main.py").path === "proj/main.py" && ws.read("./proj/main.py").path === "proj/main.py");
  const escapes = ["../secret.txt", "proj/../../secret.txt", "..\\secret.txt", "proj\\..\\..\\secret.txt", "/etc/passwd", "C:/Windows/win.ini", "c:\\Windows\\win.ini", "~/secret.txt", "proj/main.py:hidden", "proj/con.txt", "proj/x.", "\\\\server\\share\\x", "workspace/../secret.txt", "a\0b"];
  ok("every escaping path is refused for reading", escapes.every((p) => throws(() => ws.read(p))), escapes.filter((p) => !throws(() => ws.read(p))).join(", "));
  ok("every escaping path is refused for writing", escapes.every((p) => throws(() => ws.write(p, "x"))) && fs.readFileSync(SECRET, "utf8") === "top secret config");
  ok("every escaping path is refused for deleting", escapes.every((p) => throws(() => ws.remove(p))) && fs.existsSync(SECRET));
  ok("the workspace itself can't be deleted", throws(() => ws.remove("")) && throws(() => ws.remove("/workspace")) && fs.existsSync(WS));
  ok("backups can't be reached by a path", throws(() => ws.read("../data/workspace-backups/index.jsonl")) && throws(() => ws.write("../data/workspace-backups/x", "y")));

  // links and junctions placed inside the workspace (as if code had made them)
  let linked = false;
  try { fs.symlinkSync(T, path.join(WS, "jn"), "junction"); linked = true; } catch (e) { console.log("(could not make a junction: " + e.message + ")"); }
  if (linked) {
    ok("a junction pointing outside can't be read through", throws(() => ws.read("jn/secret.txt"), /link/));
    ok("or written through", throws(() => ws.write("jn/secret.txt", "pwned"), /link/) && fs.readFileSync(SECRET, "utf8") === "top secret config");
    ok("or used to delete outside", throws(() => ws.remove("jn/secret.txt")) && fs.existsSync(SECRET));
    ok("the listing marks it as a link and doesn't follow it", ws.list("").some((x) => x.path === "jn" && x.link) && !ws.list("").some((x) => /secret/.test(x.path)));
    fs.rmdirSync(path.join(WS, "jn"));
  }
  let flink = false;
  try { fs.symlinkSync(SECRET, path.join(WS, "leak.txt"), "file"); flink = true; } catch (e) { console.log("(no file symlinks without developer mode: " + e.code + ")"); }
  if (flink) { ok("a file symlink to the outside can't be read", throws(() => ws.read("leak.txt"))); fs.unlinkSync(path.join(WS, "leak.txt")); }

  // backups
  ws.write("proj/main.py", "print('v2')\n");
  let b = ws.backups();
  ok("an overwrite backs up the old version outside the workspace", b.length === 1 && b[0].path === "proj/main.py" && b[0].reason === "overwritten" && fs.readFileSync(path.join(BK, b[0].id, "proj/main.py"), "utf8") === "print('hi')\n");
  ok("writing the same content again is not a change", ws.write("proj/main.py", "print('v2')\n").unchanged && ws.backups().length === 1);
  ws.edit("proj/main.py", "v2", "v3");
  ok("an edit backs up too", ws.backups().length === 2 && ws.read("proj/main.py").text === "print('v3')\n");
  ok("an edit needs text that appears exactly once", throws(() => ws.edit("proj/main.py", "nope", "x"), /wasn't found/) && (ws.write("proj/d.txt", "a a"), throws(() => ws.edit("proj/d.txt", "a", "b"), /2 times/)));
  ws.write("proj/lib/util.py", "X = 1\n");
  ws.remove("proj/lib");
  b = ws.backups();
  ok("deleting a folder backs up every file in it", !fs.existsSync(path.join(WS, "proj/lib")) && b.some((x) => x.path === "proj/lib/util.py" && x.reason === "deleted"));
  const del = b.find((x) => x.path === "proj/lib/util.py");
  ws.restore(del.id);
  ok("the person can restore a deleted file", ws.read("proj/lib/util.py").text === "X = 1\n");
  const firstV = ws.backups().find((x) => x.path === "proj/main.py" && x.reason === "overwritten" && fs.readFileSync(path.join(BK, x.id, "proj/main.py"), "utf8") === "print('hi')\n");
  ws.restore(firstV.id);
  ok("restoring an old version backs up the current one first", ws.read("proj/main.py").text === "print('hi')\n" && ws.backups().some((x) => x.reason === "replaced by a restore"));
  ok("the module offers no way to change or delete backups", !Object.keys(ws).some((k) => /backup/i.test(k) && k !== "backups") && typeof ws.restore === "function");

  // limits
  ok("a file over the size limit is refused", throws(() => ws.write("big.bin", Buffer.alloc(70 * 1024)), /over 64 KB/));
  for (let i = 0; i < 15; i++) ws.write("fill/f" + i + ".bin", Buffer.alloc(60 * 1024, 1));
  ok("the workspace size limit holds", throws(() => { for (let i = 15; i < 30; i++) ws.write("fill/f" + i + ".bin", Buffer.alloc(60 * 1024, 1)); }, /workspace is full/));
} catch (e) { ok("no crash", false, e.stack); }
finally { fs.rmSync(T, { recursive: true, force: true }); console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0); }
