"use strict";
// Todoist, through its API v1 with the person's own API token. The token never leaves this PC except to Todoist,
// and it is never shown to the model or written to a log.
const http = require("http");
const https = require("https");

module.exports = function createTodoist(o) {
  const cfg = o.cfg;
  const PRIORITY = { urgent: 4, high: 3, medium: 2, normal: 1, low: 1 };
  const DEFAULT_DUE = "today at 7pm"; // used when a new to-do has no date, or a date Todoist cannot read
  const UI_P = { 4: "p1 (urgent)", 3: "p2 (high)", 2: "p3 (medium)", 1: "" };
  let projCache = { at: 0, list: [] };

  const configured = () => /^[A-Za-z0-9_\-]{20,80}$/.test(String(cfg.todoistToken || ""));
  const base = () => String(cfg.todoistApiBase || "https://api.todoist.com/api/v1").replace(/\/+$/, "");

  function call(method, path, body, query) {
    return new Promise((resolve, reject) => {
      if (!configured()) return reject(new Error("Todoist isn't connected yet. Add todoistToken to config.json (Todoist > Settings > Integrations > Developer)."));
      let u;
      try { u = new URL(base() + path); } catch (e) { return reject(new Error("The Todoist address in config.json isn't valid.")); }
      if (query) Object.keys(query).forEach((k) => { if (query[k] != null && query[k] !== "") u.searchParams.set(k, String(query[k])); });
      const data = body ? JSON.stringify(body) : null;
      const lib = u.protocol === "http:" ? http : https;
      const req = lib.request({
        hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method, timeout: 12000,
        headers: Object.assign({ Authorization: "Bearer " + cfg.todoistToken, Accept: "application/json" }, data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {})
      }, (res) => {
        const ch = []; let size = 0;
        res.on("data", (c) => { size += c.length; if (size > 2e6) { req.destroy(new Error("Todoist sent too much data.")); return; } ch.push(c); });
        res.on("end", () => {
          const t = Buffer.concat(ch).toString("utf8"); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* not json */ }
          if (res.statusCode === 401 || res.statusCode === 403) return reject(new Error("Todoist rejected the token. Check todoistToken in config.json."));
          if (res.statusCode === 429) return reject(new Error("Todoist says to slow down. Try again in a minute."));
          if (res.statusCode >= 400) return reject(new Error("Todoist said no (" + res.statusCode + ")" + (typeof j === "string" ? ": " + j.slice(0, 120) : j && (j.error || j.message) ? ": " + String(j.error || j.message).slice(0, 120) : ".")));
          resolve(j);
        });
      });
      req.on("timeout", () => req.destroy(new Error("Todoist didn't answer in time.")));
      req.on("error", (e) => reject(new Error(/^Todoist/.test(e.message) ? e.message : "Couldn't reach Todoist: " + e.message)));
      if (data) req.write(data);
      req.end();
    });
  }
  const rows = (j) => (Array.isArray(j) ? j : j && Array.isArray(j.results) ? j.results : j && Array.isArray(j.items) ? j.items : []);

  async function projects(force) {
    if (!force && Date.now() - projCache.at < 120000 && projCache.list.length) return projCache.list;
    let out = [], cursor = null;
    for (let i = 0; i < 5; i++) {
      const j = await call("GET", "/projects", null, { limit: 200, cursor });
      out = out.concat(rows(j));
      cursor = j && j.next_cursor; if (!cursor) break;
    }
    projCache = { at: Date.now(), list: out.map((p) => ({ id: String(p.id), name: String(p.name || "") })) };
    return projCache.list;
  }
  async function projectId(name) {
    const want = String(name || "").replace(/^#/, "").trim().toLowerCase();
    if (!want) return null;
    const list = await projects();
    const hit = list.find((p) => p.name.toLowerCase() === want) || list.find((p) => p.name.toLowerCase().indexOf(want) >= 0);
    if (!hit) throw new Error("There's no Todoist project called \"" + String(name).slice(0, 40) + "\". Projects: " + list.map((p) => p.name).slice(0, 15).join(", ") + ".");
    return hit.id;
  }

  const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
  function line(t, names) {
    const due = t.due && (t.due.string || t.due.date) ? " | due " + clean(t.due.string || t.due.date, 40) : "";
    const pr = UI_P[t.priority] ? " | " + UI_P[t.priority] : "";
    const pn = names && names[String(t.project_id)] ? " | #" + names[String(t.project_id)] : "";
    return "- [" + t.id + "] " + clean(t.content, 140) + due + pr + pn;
  }

  // filter is Todoist's own filter language: today, overdue, tomorrow, p1, "#Work", "7 days", "search: tax" ...
  async function list(filter, full, skip) {
    const q = clean(filter, 120) || "today | overdue";
    let out = [], cursor = null;
    for (let i = 0; i < (full ? 30 : 3); i++) {
      const j = await call("GET", "/tasks/filter", null, { query: q, limit: 100, cursor });
      out = out.concat(rows(j));
      cursor = j && j.next_cursor; if (!cursor) break;
    }
    let names = {}; try { (await projects()).forEach((p) => { names[p.id] = p.name; }); } catch (e) { /* names are optional */ }
    const per = full ? 80 : 40, sk = full ? Math.max(0, Number(skip) || 0) : 0;
    return { filter: q, count: out.length, lines: out.slice(sk, sk + per).map((t) => line(t, names)), more: Math.max(0, out.length - sk - per), next: sk + per };
  }
  async function add(a) {
    const content = clean(a.content, 500);
    if (!content) throw new Error("What should the to-do say?");
    const body = { content };
    if (a.description) body.description = String(a.description).slice(0, 2000);
    body.due_string = clean(a.due, 80) || DEFAULT_DUE; body.due_lang = "en";
    const p = PRIORITY[String(a.priority || "").toLowerCase()];
    if (p) body.priority = p;
    if (a.project) body.project_id = await projectId(a.project);
    let t, dueChanged = false;
    try { t = await call("POST", "/tasks", body); }
    catch (e) {
      if (body.due_string === DEFAULT_DUE || !/\(400\)/.test(e.message) || !/date/i.test(e.message)) throw e;
      body.due_string = DEFAULT_DUE; dueChanged = true;
      t = await call("POST", "/tasks", body);
    }
    return { id: t && t.id, content, due: t && t.due ? clean(t.due.string || t.due.date, 40) : null, dueChanged };
  }
  async function complete(id) {
    id = String(id || "").trim();
    if (!/^[A-Za-z0-9_\-]{1,40}$/.test(id)) throw new Error("I need the to-do's id from the list. Look it up first.");
    await call("POST", "/tasks/" + encodeURIComponent(id) + "/close");
    return { id };
  }
  async function update(a) {
    const id = String(a.id || "").trim();
    if (!/^[A-Za-z0-9_\-]{1,40}$/.test(id)) throw new Error("I need the to-do's id from the list. Look it up first.");
    const body = {};
    if (a.content) body.content = clean(a.content, 500);
    if (a.due) { body.due_string = clean(a.due, 80); body.due_lang = "en"; }
    const p = PRIORITY[String(a.priority || "").toLowerCase()]; if (p) body.priority = p;
    if (!Object.keys(body).length) throw new Error("What should change: the text, the due date or the priority?");
    const t = await call("POST", "/tasks/" + encodeURIComponent(id), body);
    return { id, content: t && t.content ? clean(t.content, 140) : null };
  }
  async function status() {
    if (!configured()) return { configured: false };
    try { const p = await projects(true); return { configured: true, ok: true, projects: p.length }; }
    catch (e) { return { configured: true, ok: false, error: e.message }; }
  }

  return { configured, list, add, complete, update, projects, status };
};
