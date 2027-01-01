// A pretend Windows for the Copilot tests: a few windows with buttons and fields, kept in the file DESK_WORLD so the test can change them.
let was = ""; const fs = require("fs"), F = process.env.DESK_WORLD, get = () => JSON.parse((was = fs.readFileSync(F, "utf8"))), put = (w) => { if (fs.readFileSync(F, "utf8") !== was) return; /* the test wrote a new world meanwhile: never put the old one back */ was = JSON.stringify(w); fs.writeFileSync(F + ".t", was); fs.renameSync(F + ".t", F); }, say = (x) => process.stdout.write(JSON.stringify(x) + "\n");
let buf = ""; say({ event: "ready", stopKey: true, lookKey: true, askKey: true, micKey: true });
setInterval(() => { const f = F + ".key"; if (fs.existsSync(f)) { const k = fs.readFileSync(f, "utf8"); fs.unlinkSync(f); say(k[0] === "{" ? JSON.parse(k) : { event: k }); } }, 60);
process.stdin.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const q = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); let r; try { r = run(q); } catch (e) { r = { error: e.message }; } say(Object.assign({ ok: !r.error }, r, { id: q.id })); } }).on("end", () => process.exit());
function run(q) {
  if (q.cmd === "mic") { if (q.cancel) say({ event: "mic", state: "cancelled" }); return {}; }
  if (q.cmd === "askbox") { fs.writeFileSync(F + ".box", "1"); return {}; }
  if (q.cmd === "card") { if (get().noCard) return { error: "no card" }; fs.writeFileSync(F + ".card", JSON.stringify(q)); return {}; }
  const w = get(), win = w.windows.find((x) => x.h === q.h), GF = F + ".game"; // the game has its own file, which only this program writes, so the test can change the windows meanwhile
  if (q.cmd === "frame" || q.cmd === "tap") {
    if (w.front !== q.h) return { front: false, title: win.title, ww: 800, wh: 600 }; const B = require("./fake_board.js"); let g = null; try { g = JSON.parse(fs.readFileSync(GF, "utf8")); } catch (e) { /* not begun */ } if (!g || g.id !== win.game) g = { id: win.game, b: [[0, 0, 0, 0], [0, 2, 0, 0], [0, 0, 2, 0], [0, 0, 0, 0]], keys: [] };
    if (q.cmd === "frame") { const f = B.frame(g.b, { x0: q.x / 800, y0: q.y / 600, x1: (q.x + q.w) / 800, y1: (q.y + q.hh) / 600 }, q.width, Math.round(q.width * q.hh / q.w)); if (!g.keys.length) fs.writeFileSync(GF, JSON.stringify(g)); return { front: true, title: win.title, w: f.w, hh: f.h, ww: 800, wh: 600, bgr: f.px.toString("base64") }; }
    const m = require("./atlas-control-center/desk/games.js").move(g.b, q.keys); g.keys.push(q.keys); if (m.ok) g.b = B.add(m.b); fs.writeFileSync(GF, JSON.stringify(g)); return { front: true };
  }
  if (q.cmd !== "idle" && q.cmd !== "windows" && (q.cmd !== "items" || w.logItems)) { w.log.push(q); put(w); }
  if (q.cmd === "windows") return { windows: w.windows.filter((x) => !x.closed).map((x) => Object.assign({ min: false, admin: false, x: 0, y: 0, w: 800, hh: 600 }, x, { items: undefined })) };
  if (q.cmd === "items") return { items: win.items.map((x, i) => Object.assign({ i, can: true, pw: false, x: 10, y: 10 + i * 30, w: 100, hh: 20 }, x, typeof x.value === "string" ? { value: x.value.slice(0, 400) } : {})), url: win.url || "", password: win.items.some((x) => x.pw), more: false };
  if (q.cmd === "shot") return { png: "aGk=", w: 1, hh: 1, sig: Buffer.from(win.look || [1, 2, 3]).toString("base64") };
  if (q.cmd === "idle") return { ms: w.idle != null ? w.idle : w.touched ? Date.now() - w.touched : 99999, front: w.front || 0 };
  if (q.cmd === "apps") return { apps: [{ name: "Notepad", id: "note" }, { name: "Windows PowerShell", id: "ps" }] };
  if (q.cmd === "launch") { const x = w.windows.find((y) => y.app === q.app); x.closed = false; put(w); return {}; }
  if (q.cmd === "value") return { value: win.items[q.i].value };
  if (q.cmd === "act") { const it = win.items[q.i]; if (it.needs && !q.borrow) return { need: it.needs }; if (q.how === "type") { const was = it.value || ""; it.value = q.add && was ? was + "\n" + q.text : q.text; put(w); return { by: "value", was }; } it.pressed = (it.pressed || 0) + 1; win.title = it.title || win.title; put(w); return { by: "invoke" }; }
  return {};
}
