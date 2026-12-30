"use strict";
// One construct passing a task to the other (docs/HANDOFF_FORMAT.md). Only the format: nothing sends or receives these yet.
const crypto = require("crypto");
const FORMAT = "construct-handoff", VERSION = 1, WHO = ["artisan", "atlas"];
const NEXT = { asked: ["accepted", "declined"], accepted: ["done", "failed"], declined: [], done: [], failed: [] };
const FIELDS = ["format", "version", "id", "from", "to", "askedBy", "what", "details", "due", "status", "result", "createdAt", "updatedAt"];
const isText = (v, max, empty) => typeof v === "string" && v.length <= max && (empty || v.trim().length > 0);
const isTime = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v) && !isNaN(Date.parse(v));
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

// Returns a clean copy with only the known fields, or throws saying what is wrong.
function read(value) {
  const h = value && typeof value === "object" && !Array.isArray(value) ? value : {}, no = (m) => { throw new Error("Not a valid handoff: " + m); };
  if (h.format !== FORMAT) no("wrong format."); if (h.version !== VERSION) no("unknown version.");
  if (!/^[a-f0-9]{16}$/.test(h.id)) no("bad id."); if (!WHO.includes(h.from) || !WHO.includes(h.to) || h.from === h.to) no("bad from or to.");
  if (h.askedBy !== "quinn" && h.askedBy !== h.from) no("bad askedBy.");
  if (!isText(h.what, 500)) no("what is missing or too long."); if (!isText(h.details, 4000, true)) no("bad details."); if (h.due !== null && !isDay(h.due)) no("bad due date.");
  if (typeof h.status !== "string" || !Object.hasOwn(NEXT, h.status)) no("unknown status."); if (!isText(h.result, 4000, true)) no("bad result.");
  if ((h.result.trim() !== "") !== (NEXT[h.status].length === 0)) no("a result belongs to a task that has ended, and only then.");
  if (!isTime(h.createdAt) || !isTime(h.updatedAt) || h.updatedAt < h.createdAt) no("bad times.");
  return Object.fromEntries(FIELDS.map((k) => [k, h[k]]));
}
function create(o) {
  const at = new Date().toISOString();
  return read({ format: FORMAT, version: VERSION, id: crypto.randomBytes(8).toString("hex"), from: o.from, to: o.to, askedBy: o.askedBy, what: o.what, details: o.details || "", due: o.due || null, status: "asked", result: "", createdAt: at, updatedAt: at });
}
// Only the construct that was asked may move it on.
function update(handoff, by, status, result) {
  const h = read(handoff);
  if (by !== h.to) throw new Error("Only " + h.to + " can change this handoff.");
  if (!NEXT[h.status].includes(status)) throw new Error("A handoff can't go from " + h.status + " to " + status + ".");
  const at = new Date().toISOString();
  return read(Object.assign(h, { status, result: result || "", updatedAt: at > h.createdAt ? at : h.createdAt }));
}
module.exports = { create, read, update };
