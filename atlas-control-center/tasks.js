"use strict";
/*
  Mission Control's task queue (data/tasks.json). Tasks are goals for Atlas, sorted into priority groups. When Atlas is
  idle (no reply, no work session, autonomy on, outside quiet hours) server.js starts the next queued task as a work
  session: highest group first, then the order inside the group. "Run now" starts one straight away.
  Statuses: queued, running, done, time (ran out of time), stopped, failed. Finished tasks are kept (newest 30).
*/
const fs = require("fs");
const crypto = require("crypto");

const GROUPS = ["urgent", "high", "normal", "later"];
const ENDED = { done: "done", time: "time", stopped: "stopped", stalled: "failed", loop: "failed", error: "failed", interrupted: "stopped" };
const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

module.exports = function createTasks(o) {
  // o.file; o.emit(view)
  let st = { tasks: [] };
  try { const j = JSON.parse(fs.readFileSync(o.file, "utf8")); if (j && Array.isArray(j.tasks)) st = j; } catch (e) { /* first run */ }
  // A task that was running when Atlas stopped goes back to the queue (its session was ended as "interrupted").
  st.tasks.forEach((t) => { if (t.status === "running") { t.status = "queued"; t.sessionId = null; } });

  function save() {
    try { fs.writeFileSync(o.file + ".tmp", JSON.stringify(st, null, 1)); fs.renameSync(o.file + ".tmp", o.file); } catch (e) { console.warn("Could not save tasks.json: " + e.message); }
    if (o.emit) o.emit(view());
  }
  const byId = (id) => st.tasks.find((t) => t.id === String(id || ""));
  const queued = (g) => st.tasks.filter((t) => t.status === "queued" && (!g || t.group === g)).sort((a, b) => a.order - b.order);
  function renumber(g) { queued(g).forEach((t, i) => { t.order = i; }); }

  function view() {
    const groups = {}; GROUPS.forEach((g) => { groups[g] = queued(g); });
    const running = st.tasks.find((t) => t.status === "running") || null;
    const finished = st.tasks.filter((t) => t.status !== "queued" && t.status !== "running").sort((a, b) => (b.ended || 0) - (a.ended || 0)).slice(0, 30);
    return { groups, running, finished, order: GROUPS };
  }
  function add(b) {
    const title = clean(b.title, 300);
    if (title.length < 3) throw new Error("Describe the task in a few words.");
    const group = GROUPS.indexOf(b.group) >= 0 ? b.group : "normal";
    const t = { id: crypto.randomBytes(5).toString("hex"), title, detail: clean(b.detail, 1500), group, minutes: Math.min(240, Math.max(1, Number(b.minutes) || 20)),
      status: "queued", order: queued(group).length, created: Date.now(), by: b.by === "atlas" ? "atlas" : "you" };
    st.tasks.push(t); save();
    return t;
  }
  function update(id, b) {
    const t = byId(id); if (!t) throw new Error("That task is gone.");
    if (t.status === "running") throw new Error("That task is running. Stop it first.");
    if (b.title != null) { const v = clean(b.title, 300); if (v.length < 3) throw new Error("Describe the task in a few words."); t.title = v; }
    if (b.detail != null) t.detail = clean(b.detail, 1500);
    if (b.minutes != null) t.minutes = Math.min(240, Math.max(1, Number(b.minutes) || t.minutes));
    if (b.requeue && t.status !== "queued") { t.status = "queued"; t.order = queued(t.group).length; t.report = ""; t.ended = 0; }
    save(); return t;
  }
  // Move to a group (and a place in it). index past the end, or missing, puts it last.
  function move(id, group, index) {
    const t = byId(id); if (!t) throw new Error("That task is gone.");
    if (t.status !== "queued") throw new Error("Only queued tasks can be moved.");
    if (GROUPS.indexOf(group) < 0) group = t.group;
    const from = t.group, list = queued(group).filter((x) => x !== t);
    const at = Math.max(0, Math.min(list.length, index == null ? list.length : Number(index)));
    list.splice(at, 0, t); t.group = group;
    list.forEach((x, i) => { x.order = i; });
    if (from !== group) renumber(from);
    save(); return t;
  }
  function remove(id) {
    const t = byId(id); if (!t) return;
    if (t.status === "running") throw new Error("That task is running. Stop it first.");
    st.tasks = st.tasks.filter((x) => x !== t); renumber(t.group); save();
  }
  function clearFinished() { st.tasks = st.tasks.filter((t) => t.status === "queued" || t.status === "running"); save(); }
  function next() { for (const g of GROUPS) { const q = queued(g); if (q.length) return q[0]; } return null; }
  function goalOf(t) { return t.title + (t.detail ? ". " + t.detail : ""); }
  function started(id, sessionId) { const t = byId(id); if (!t) return; t.status = "running"; t.sessionId = sessionId; t.started = Date.now(); save(); }
  // A work session ended; if it was a task's, record how.
  function sessionEnded(sessionId, status, report) {
    const t = st.tasks.find((x) => x.status === "running" && x.sessionId === sessionId); if (!t) return null;
    t.status = ENDED[status] || "failed"; t.ended = Date.now(); t.report = String(report || "").slice(0, 4000);
    st.tasks = st.tasks.filter((x) => x.status === "queued" || x.status === "running").concat(st.tasks.filter((x) => x.status !== "queued" && x.status !== "running").sort((a, b) => (b.ended || 0) - (a.ended || 0)).slice(0, 30));
    save(); return t;
  }
  function counts() { return { queued: queued().length, running: st.tasks.some((t) => t.status === "running") }; }
  return { GROUPS, view, add, update, move, remove, clearFinished, next, goalOf, started, sessionEnded, byId, counts };
};
