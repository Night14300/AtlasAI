// Fake Todoist API v1 on port 4888. Logs every request to todo_mock.log.
const http = require("http"), fs = require("fs");
const LOG = "todo_mock.log";
const PROJECTS = [{ id: "p1", name: "Inbox" }, { id: "p2", name: "Home" }, { id: "p3", name: "Work" }];
const TASKS = [
  { id: "t1", content: "Buy bread", priority: 4, project_id: "p2", due: { string: "today" } },
  { id: "t2", content: "Dentist", priority: 1, project_id: "p3", due: { string: "tomorrow 9am" } }
];

http.createServer((q, r) => {
  let d = ""; q.on("data", (c) => (d += c)); q.on("end", () => {
    const u = new URL(q.url, "http://x"), p = u.pathname, b = d ? JSON.parse(d) : null;
    fs.appendFileSync(LOG, JSON.stringify({ m: q.method, p, q: Object.fromEntries(u.searchParams), auth: q.headers.authorization, b }) + "\n");
    const send = (code, x) => { r.statusCode = code; r.setHeader("Content-Type", "application/json"); r.end(x === undefined ? "" : JSON.stringify(x)); };
    if (p === "/api/v1/projects") return send(200, { results: PROJECTS, next_cursor: null });
    if (p === "/api/v1/tasks/filter") return send(200, { results: TASKS, next_cursor: null });
    if (q.method === "POST" && p === "/api/v1/tasks") {
      if (b.content === "ratelimit") return send(429, { error: "Too many requests" });
      if (/xyz/.test(b.due_string || "")) return send(400, { error: "Invalid date format" });
      return send(200, { id: "t9", content: b.content, due: b.due_string ? { string: b.due_string } : null });
    }
    if (q.method === "POST" && /\/close$/.test(p)) return send(204);
    if (q.method === "POST" && /^\/api\/v1\/tasks\/[^/]+$/.test(p)) return send(200, { id: p.split("/").pop(), content: b.content || "Dentist" });
    send(404, { error: "Not found" });
  });
}).listen(4888, "127.0.0.1");
