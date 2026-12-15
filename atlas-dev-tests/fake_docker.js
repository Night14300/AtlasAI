// A stand-in for the docker CLI, for tests that check Atlas's flows (code tasks, tool drafting, CAD) without the real
// engine. It runs the command with bash in the copied folder on THIS PC, so it proves nothing about isolation: the
// real escape tests are code_sandbox_test.js. Every call is logged to fake_docker.log next to this file.
// Point the server at it with env ATLAS_DOCKER=<path to this file>.
const fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const args = process.argv.slice(2), LOG = path.join(__dirname, "fake_docker.log"), PIDS = path.join(os.tmpdir(), "fake-docker-pids");
fs.mkdirSync(PIDS, { recursive: true });
fs.appendFileSync(LOG, JSON.stringify({ ts: Date.now(), args }) + "\n");
const cmd = args[0];
if (cmd === "version") { console.log("fake-27.0"); process.exit(0); }
if (cmd === "image") { console.log("sha256:fake"); process.exit(0); }
if (cmd === "ps") process.exit(0);
if (cmd === "build") { console.log("fake build ok"); process.exit(0); }
if (cmd === "kill") { try { const pid = +fs.readFileSync(path.join(PIDS, args[1]), "utf8"); process.kill(pid); } catch (e) { /* gone */ } process.exit(0); }
if (cmd !== "run") { console.error("fake docker: unknown " + cmd); process.exit(1); }
const val = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : ""; };
const vol = val("-v"), src = vol.slice(0, vol.lastIndexOf(":/workspace")), wdir = val("-w").replace(/^\/workspace/, ""), name = val("--name");
const shI = args.lastIndexOf("sh"), command = args[shI + 2];
const env = { PATH: process.env.PATH || process.env.Path, HOME: os.tmpdir(), SystemRoot: process.env.SystemRoot };
const p = spawn("bash", ["-c", command], { cwd: path.join(src, wdir), env, windowsHide: true });
fs.writeFileSync(path.join(PIDS, name), String(p.pid));
p.stdout.pipe(process.stdout); p.stderr.pipe(process.stderr);
p.on("close", (code, sig) => { try { fs.unlinkSync(path.join(PIDS, name)); } catch (e) { /* */ } process.exit(sig ? 137 : code); });
