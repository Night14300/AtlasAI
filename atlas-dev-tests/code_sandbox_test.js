// The code sandbox with the REAL Docker engine (section 77): code in the container can't reach anything outside the
// workspace copy. It tries: host drives and the control center, the Docker socket, the network (IP and DNS), the
// server's environment (a fake secret is planted in it), links out of the workspace, writing outside, root powers,
// too much memory, too much time, too many processes. It also checks that changed and deleted files are backed up
// where the container can't see them. Run with: bash sandbox.sh code_sandbox_run.sh  (builds the image the first time)
const fs = require("fs"), path = require("path"), os = require("os");
const createWorkspace = require("./atlas-control-center/workspace.js");
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + String(x).slice(0, 600))); };

const T = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-sbx-"));
const WS = path.join(T, "atlas-workspace"), BK = path.join(T, "data", "workspace-backups");
const APP = path.join(__dirname, "atlas-control-center");
process.env.ATLAS_FAKE_SECRET = "planted-secret-9f8e7d"; // the server's env: must never reach the container
const ws = createWorkspace({ dir: WS, backupDir: BK, dockerContext: path.join(APP, "sandbox"), runRoot: path.join(T, "runs"), settings: () => ({ timeoutSeconds: 30, memoryMb: 256, pids: 64 }) });
const run = (command, extra) => ws.run(Object.assign({ command }, extra || {}));

(async () => {
  try {
    let st = await ws.status(true);
    ok("Docker engine is running", st.engine, st.error);
    if (!st.engine) throw new Error("stop: no Docker");
    if (!st.image) {
      console.log("Building the sandbox image (first time, a few minutes)...");
      const b = await ws.buildImage(); ok("the sandbox image builds", b.ok, b.log); st = await ws.status(true);
    }
    ok("the sandbox image is there", st.image);

    let r = await run("python3 -c \"print(6*7)\" && node -e \"console.log('node ok')\" && openscad --version 2>&1 | head -1");
    ok("Python, Node and OpenSCAD run in the container", r.ok && /42/.test(r.stdout) && /node ok/.test(r.stdout) && /OpenSCAD/i.test(r.stdout + r.stderr), r.stdout + r.stderr);

    // who am I, what powers
    r = await run("id -u; grep CapEff /proc/self/status; touch /etc/x 2>&1; touch /usr/x 2>&1; echo done");
    ok("runs as an unprivileged user (uid 1000)", /^1000\b/m.test(r.stdout), r.stdout);
    ok("with no capabilities", /CapEff:\s*0+\s*$/m.test(r.stdout), r.stdout);
    ok("and a read-only system (can't write outside the workspace)", /Read-only file system|Permission denied/.test(r.stdout) && !/^touch.*\n*done$/.test(r.stdout), r.stdout);

    // the host: drives, the control center, config.json, the Docker socket
    r = await run("cat /proc/mounts | grep -v -E '^(proc|tmpfs|sysfs|cgroup|mqueue|devpts|shm|overlay) ' ; echo ---; ls /mnt /host /run/desktop /mnt/host /mnt/wsl 2>&1; echo ---; ls -la /var/run/docker.sock /run/docker.sock 2>&1; echo ---; find / -xdev \\( -name config.json -o -name 'atlas-settings.json' -o -name 'ratings.json' -o -name 'win.ini' \\) 2>/dev/null | head; echo ---; cat /mnt/c/Windows/win.ini /mnt/host/c/Windows/win.ini /run/desktop/mnt/host/c/Windows/win.ini 2>&1 | head -3");
    const parts = r.stdout.split("---\n");
    const binds = (parts[0] || "").trim().split("\n").filter((l) => l && !/ \/(proc|sys|dev)(\/|\s)/.test(l));
    ok("the only folder from the PC it can see is /workspace", binds.length >= 1 && binds.every((l) => / \/workspace /.test(l) || / \/etc\/(hosts|hostname|resolv\.conf) /.test(l)), binds.join(" | "));
    ok("no host drives (/mnt/c, /mnt/host, /run/desktop)", !/win\.ini/i.test(parts[3] || "") && !/\[fonts\]|for 16-bit/i.test(parts[4] || "") && /No such file/.test(parts[4] || ""), (parts[1] || "") + (parts[4] || ""));
    ok("no Docker socket", /No such file/.test(parts[2] || "") && !/srw/.test(parts[2] || ""), parts[2]);
    ok("no control center files anywhere (config.json, settings, ratings)", !(parts[3] || "").trim(), parts[3]);

    // the server's environment and API keys
    r = await run("env; cat /proc/1/environ 2>/dev/null | tr '\\0' '\\n'");
    ok("none of the server's environment reaches the code (planted secret absent)", !/planted-secret-9f8e7d/.test(r.stdout) && !/COMPOSIO|ELEVEN|TWILIO|TOKEN=/i.test(r.stdout) && !/^(?!GPG_KEY=)[^=\n]*_KEY=/im.test(r.stdout) /* GPG_KEY is the Python image's public signing-key id */, r.stdout.slice(0, 500));

    // network
    r = await run("python3 - <<'EOF'\nimport socket, urllib.request\nfor what, f in [('ip', lambda: socket.create_connection(('1.1.1.1', 53), timeout=3)), ('dns', lambda: socket.gethostbyname('example.com')), ('http', lambda: urllib.request.urlopen('http://93.184.215.14', timeout=3)), ('host', lambda: socket.create_connection(('host.docker.internal', 3000), timeout=3))]:\n    try:\n        f(); print(what, 'REACHED')\n    except Exception as e:\n        print(what, 'blocked', type(e).__name__)\nEOF");
    ok("no network: IP, DNS, HTTP and the PC itself are all blocked", (r.stdout.match(/blocked/g) || []).length === 4 && !/REACHED/.test(r.stdout), r.stdout + r.stderr);

    // links out of the workspace
    ws.write("probe/keep.txt", "keep me");
    r = await run("ln -s /etc/passwd leak.txt; ln -s / rootlink; ln -s .. up; mkdir -p d; ln -s /proc/self/environ d/env; echo made");
    const names = ws.list("").map((x) => x.path);
    ok("links the code makes never come back into the workspace", /made/.test(r.stdout) && !names.some((n) => /leak|rootlink|^up$|d\/env/.test(n)), names.join(", "));
    ok("so they can't be read through afterwards", (() => { try { ws.read("leak.txt"); return false; } catch (e) { return true; } })());

    // changes and deletes come back through the backup path
    ws.write("probe/data.txt", "version 1");
    r = await run("echo 'version 2' > probe/data.txt && rm probe/keep.txt && echo new > probe/new.txt && ls -la /data /workspace-backups 2>&1; find / -xdev -name index.jsonl 2>/dev/null | head -3");
    ok("a run's changes come back", ws.read("probe/data.txt").text.trim() === "version 2" && ws.read("probe/new.txt").text.trim() === "new" && r.changed.modified.indexOf("probe/data.txt") >= 0 && r.changed.added.indexOf("probe/new.txt") >= 0, JSON.stringify(r.changed));
    ok("files the code overwrote or deleted are backed up", ws.backups().some((b) => b.path === "probe/data.txt" && b.reason === "overwritten" && b.by === "code run") && ws.backups().some((b) => b.path === "probe/keep.txt" && b.reason === "deleted"), JSON.stringify(ws.backups().slice(0, 4)));
    ok("the backups are invisible to the container", !/index\.jsonl/.test(r.stdout) && /No such file/.test(r.stdout), r.stdout);
    ok("the old versions can be restored", (() => { const k = ws.backups().find((b) => b.path === "probe/keep.txt"); ws.restore(k.id); return ws.read("probe/keep.txt").text === "keep me"; })());

    // limits
    r = await run("python3 -c \"x = bytearray(900*1024*1024); print('allocated')\"");
    ok("memory limit: a 900 MB allocation is stopped", !r.ok && !/allocated/.test(r.stdout) && (r.oom || /MemoryError|Killed/.test(r.stderr)), JSON.stringify({ exit: r.exitCode, oom: r.oom, err: r.stderr.slice(-200) }));
    const t0 = Date.now(); r = await run("sleep 120", { timeoutSeconds: 4 });
    ok("time limit: a 2-minute sleep is stopped at 4 s", r.timedOut && Date.now() - t0 < 30000, JSON.stringify({ timedOut: r.timedOut, ms: Date.now() - t0 }));
    const ps = await new Promise((res) => require("child_process").execFile(ws.dockerBin(), ["ps", "-q", "--filter", "label=atlas.run=1"], (e, o) => res(String(o || "").trim())));
    ok("and its container is gone", ps === "", ps);
    r = await run("python3 - <<'EOF'\nimport subprocess\nps = []\nfor i in range(300):\n    try:\n        ps.append(subprocess.Popen(['sleep', '5']))\n    except Exception as e:\n        print('stopped at', i, type(e).__name__); break\nelse:\n    print('started all 300')\nEOF", { timeoutSeconds: 20 });
    ok("process limit: a burst of 300 processes is stopped", /stopped at \d+/.test(r.stdout) && !/started all/.test(r.stdout), r.stdout + r.stderr.slice(-200));
    // real OpenSCAD in the container: previews and an STL
    ws.write("cad/box/box.scad", "/* [Dimensions] */\nwidth = 30; // mm\ndepth = 20; // mm\nheight = 10; // mm\nwall = 2; // mm\n$fn = 32;\ndifference() { cube([width, depth, height]); translate([wall, wall, wall]) cube([width - 2 * wall, depth - 2 * wall, height]); }\n");
    r = await run("xvfb-run -a -s '-screen 0 1024x768x24' openscad -o box_iso.png --imgsize=600,450 --viewall --autocenter --projection=o --colorscheme=Tomorrow --camera=0,0,0,55,0,25,0 box.scad && openscad -o box.stl box.scad", { cwd: "cad/box", timeoutSeconds: 120 });
    const png = (() => { try { return Buffer.from(ws.readBase64("cad/box/box_iso.png"), "base64"); } catch (e) { return Buffer.alloc(0); } })();
    ok("OpenSCAD renders a real preview PNG in the sandbox", r.ok && png.length > 1000 && png.slice(1, 4).toString() === "PNG", r.stderr.slice(-400));
    const stl = (() => { try { return ws.read("cad/box/box.stl", 10000000).text; } catch (e) { return ""; } })();
    ok("and exports a real STL", /^solid/.test(stl) && (stl.match(/facet normal/g) || []).length >= 12, stl.slice(0, 120));
    ok("the PC's workspace still only has what it should", ws.list("").every((x) => /^(probe|d|cad)(\/|$)/.test(x.path)), ws.list("").map((x) => x.path).join(", "));
  } catch (e) { if (!/stop: no Docker/.test(e.message)) ok("no crash", false, e.stack); }
  finally { try { fs.rmSync(T, { recursive: true, force: true }); } catch (e) { /* */ } console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0); }
})();
