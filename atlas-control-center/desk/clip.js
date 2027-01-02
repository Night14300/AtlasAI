"use strict";
/*
  "Atlas, clip that." (README 106): a full-size picture of the screen the person is using, saved in their Atlas Clips folder and put on
  the clipboard. Code recognizes the words, so it needs no model and is quick. It only ever happens when the person asks: nothing here
  runs by itself. A model only looks at a clip when the person asks Atlas for pictures (pictures.js, README 121), and that is the one on this PC.
*/
const { spawn } = require("child_process"), fs = require("fs"), path = require("path"), os = require("os");
const SHOT = "(?:screen ?-?shot|screen ?-?grab|screen ?-?cap(?:ture)?)", END = "(?:,? (?:please|atlas|for me|now|real quick))*[\\s.!?]*$";
const WANTS = new RegExp("^[\\s\"']*(?:(?:hey|hi|ok|okay|yo)[\\s,]+)?(?:atlas[\\s,.!:-]+)?(?:(?:please|quick|quickly|now)[\\s,]+)?(?:(?:can|could|will|would) you (?:please )?)?" +
  "(?:clip (?:that|this|it)|(?:take|grab|get|snap)(?: me)? (?:a |another )?(?:quick )?" + SHOT + "(?: of (?:that|this|it|my screen|the screen))?|" + SHOT + "(?: (?:that|this|it|my screen|the screen))?)" + END, "i");
const wants = (t) => { t = String(t || "").trim(); return t.length < 90 && WANTS.test(t); };
const LINES = ["Clipped. That one's going in the highlight reel.", "Clipped. The replay judges are speechless.", "Got it. Chat would be losing its mind right now.", "Clipped, and nobody can say it didn't happen.",
  "Clipped. Instant classic.", "Got it. History will thank us.", "Clipped. I'd watch that again.", "Clipped. Evidence secured."];
// What the hearing makes of it when it is said: "Alice, click that", "Atlas, clip back".
const HEARD = /^[\s"'.,!?-]*(?:(?:hey|hay|hi|okay|ok|yo)[\s,.!?-]+)?(?:atlas|atlass|atlus|adlas|alas|alice|at\s+las[st]?)[\s,.!?:;-]+(?:(?:clip|click|clipped)\s+(?:that|this|it|dat)|clip ?back)[\s.!?]*$/i, meant = (t) => (HEARD.test(String(t || "").slice(0, 80)) ? "Atlas, clip that." : t);
let last = -1; const line = () => { let i; do i = Math.floor(Math.random() * LINES.length); while (i === last); last = i; return LINES[i]; };

let busy = null; // the phone and the PC may both hear it: that is one clip
function take(s) {
  if (busy && Date.now() - busy.at < 3000) return busy.p.then((r) => Object.assign({ again: true }, r));
  const dir = s.clipFolder || path.join(os.homedir(), "Atlas Clips");
  const p = new Promise((resolve, reject) => {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return reject(new Error("I couldn't make the folder " + dir + ".")); }
    const args = [dir, s.clipCopy === false ? "0" : "1", s.clipSound === false ? "0" : "1"], fake = process.env.ATLAS_CLIP_FAKE;
    const c = fake ? spawn(process.execPath, [fake, ...args]) : spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "clip.ps1"), ...args], { windowsHide: true });
    let out = "", err = ""; const timer = setTimeout(() => { reject(new Error("Windows took too long.")); try { c.kill(); } catch (e) { /* gone */ } }, 20000);
    const done = () => { clearTimeout(timer); let j = null; try { j = JSON.parse(out.split("\n")[0]); } catch (e) { /* below */ } if (j && j.file) resolve(j); else reject(new Error((j && j.error) || err.trim().split("\n")[0].slice(0, 200) || "Windows gave no picture.")); };
    c.stdout.setEncoding("utf8"); c.stdout.on("data", (d) => { out += d; if (out.includes("\n")) done(); }); // the small note on the screen stays a moment longer
    c.stderr.on("data", (d) => { err += d; }); c.on("error", (e) => { clearTimeout(timer); reject(e); }); c.on("exit", done);
  });
  busy = { at: Date.now(), p }; p.catch(() => { busy = null; }); return p;
}
module.exports = { meant, wants, take, line };
