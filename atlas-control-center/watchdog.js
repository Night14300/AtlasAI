"use strict";
// Keeps Atlas running. Starts server.js, restarts it when asked (exit code 75), after a crash, or if it stops answering.
// A normal stop (exit code 0) ends the watchdog too. stop-atlas.bat stops the watchdog first.
const { spawn, spawnSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

const root = __dirname;
const RESTART_CODE = 75;
const EVERY = Number(process.env.ATLAS_WATCHDOG_EVERY_MS) || 30000;
const GRACE = Number(process.env.ATLAS_WATCHDOG_GRACE_MS) || 60000;
const BACKOFF = [1000, 2000, 5000, 15000, 30000, 60000];
const say = (t) => console.log("Watchdog: " + t);

function healthUrl() {
  if (process.env.ATLAS_WATCHDOG_HEALTH) return process.env.ATLAS_WATCHDOG_HEALTH;
  let port = 3000;
  try { port = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8")).port || 3000; } catch (e) { /* default */ }
  return "http://127.0.0.1:" + port + "/api/whoami";
}

let child = null, startedAt = 0, crashes = 0, misses = 0, stopping = false, killedForHang = false, timer = null;

function start() {
  timer = null; startedAt = Date.now(); misses = 0; killedForHang = false;
  child = spawn(process.execPath, [path.join(root, "server.js")], { cwd: root, stdio: "inherit", windowsHide: true, env: Object.assign({}, process.env, { ATLAS_WATCHDOG: "1" }) });
  child.on("error", (e) => say("could not start Atlas: " + e.message));
  child.on("exit", (code) => {
    child = null;
    if (stopping || code === 0) { say("Atlas stopped."); process.exit(0); }
    if (code === RESTART_CODE || killedForHang) { crashes = 0; say(killedForHang ? "restarting Atlas after it stopped answering." : "restarting Atlas as requested."); timer = setTimeout(start, 1000); return; }
    if (Date.now() - startedAt > 120000) crashes = 0;
    const wait = BACKOFF[Math.min(crashes++, BACKOFF.length - 1)];
    say("Atlas exited (code " + code + "). Trying again in " + Math.round(wait / 1000) + " s.");
    timer = setTimeout(start, wait);
  });
}

function killChild() {
  if (!child) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else child.kill("SIGKILL");
}

function check() {
  if (!child || Date.now() - startedAt < GRACE) return;
  const pid = child.pid;
  const miss = () => {
    if (!child || child.pid !== pid) return;
    misses++;
    if (misses >= 3) { say("Atlas is not answering."); killedForHang = true; killChild(); }
  };
  const req = http.get(healthUrl(), { timeout: Math.min(10000, EVERY) }, (res) => {
    res.resume();
    if (res.statusCode === 200) misses = 0; else miss();
  });
  req.on("timeout", () => req.destroy(new Error("timeout")));
  req.on("error", miss);
}

function stop() { stopping = true; clearTimeout(timer); if (child) killChild(); else process.exit(0); }
process.on("SIGINT", stop); process.on("SIGTERM", stop);

// Only one watchdog per copy of Atlas.
const id = crypto.createHash("sha256").update(root.toLowerCase()).digest("hex").slice(0, 12);
const lock = process.platform === "win32" ? "\\\\.\\pipe\\atlas-watchdog-" + id : path.join(require("os").tmpdir(), "atlas-watchdog-" + id + ".sock");
const holder = net.createServer();
holder.on("error", () => { say("already running."); process.exit(0); });
holder.listen(lock, () => { start(); setInterval(check, EVERY); });
