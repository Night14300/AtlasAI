"use strict";
/*
  Atlas Hub secret store: sign-in tokens and keys for the Hub's own connectors (Todoist token, Google client and refresh
  tokens, the Maps key).

  - Encrypted with Windows DPAPI for the current Windows user (System.Security.Cryptography.ProtectedData, scope
    CurrentUser). We use Windows' own protection and write no crypto of our own. A file copied to another
    PC or another Windows account can't be read.
  - Kept OUTSIDE the repo: %LOCALAPPDATA%\AtlasHub\secrets\<name>.dpapi (ATLAS_HUB_SECRETS_DIR overrides it, for tests).
  - Values are never logged, returned by an API or put in an error message. Only "is it set" leaves this file.
  - Decrypted values are kept in memory after the first read, so PowerShell isn't started on every call.
*/
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const NAME = /^[a-z0-9][a-z0-9_.-]{0,60}$/;
// The extra "entropy" binds the blobs to Atlas Hub: another program using DPAPI for the same user can't decrypt them by accident.
const PS = (op) => "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
  "$in=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());$ent=[Text.Encoding]::UTF8.GetBytes('AtlasHub-v1');" +
  "$out=[System.Security.Cryptography.ProtectedData]::" + op + "($in,$ent,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);" +
  "[Console]::Out.Write([Convert]::ToBase64String($out))";

function dpapi(op, b64) {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32") return reject(new Error("The Hub's secret store needs Windows (DPAPI)."));
    const ps = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const child = execFile(ps, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", PS(op)], { windowsHide: true, timeout: 20000, maxBuffer: 1 << 20 }, (err, stdout) => {
      // Never pass PowerShell's error text on: it could echo input.
      if (err) return reject(new Error("Windows couldn't " + (op === "Protect" ? "encrypt" : "decrypt") + " the secret" + (op === "Unprotect" ? " (was it saved by another Windows user or PC?)" : "") + "."));
      resolve(String(stdout).trim());
    });
    child.stdin.end(b64);
  });
}

module.exports = function createSecrets(o) {
  o = o || {};
  const dir = o.dir || process.env.ATLAS_HUB_SECRETS_DIR || path.join(process.env.LOCALAPPDATA || path.join(require("os").homedir(), "AppData", "Local"), "AtlasHub", "secrets");
  const cache = new Map();
  const file = (name) => {
    if (!NAME.test(String(name))) throw new Error("Bad secret name.");
    return path.join(dir, name + ".dpapi");
  };

  async function set(name, value) {
    const f = file(name), v = String(value == null ? "" : value);
    if (!v) return remove(name);
    const blob = await dpapi("Protect", Buffer.from(v, "utf8").toString("base64"));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f + ".tmp", blob, { mode: 0o600 });
    fs.renameSync(f + ".tmp", f);
    cache.set(name, v);
  }
  async function get(name) {
    const f = file(name);
    if (cache.has(name)) return cache.get(name);
    let blob;
    try { blob = fs.readFileSync(f, "utf8").trim(); } catch (e) { return null; }
    const v = Buffer.from(await dpapi("Unprotect", blob), "base64").toString("utf8");
    cache.set(name, v);
    return v;
  }
  function has(name) { try { return cache.has(name) || fs.existsSync(file(name)); } catch (e) { return false; } }
  function remove(name) { const f = file(name); cache.delete(name); try { fs.unlinkSync(f); } catch (e) { /* not there */ } }
  // Every value we hold, so logs and errors can be scrubbed of them.
  function known() { return Array.from(cache.values()).filter((v) => v && v.length >= 8); }
  return { set, get, has, remove, known, dir };
};
