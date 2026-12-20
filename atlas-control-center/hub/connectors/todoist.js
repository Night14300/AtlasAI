"use strict";
// Todoist through its API v1 (https://api.todoist.com/api/v1), signed in with your personal API token
// (Todoist: Settings > Integrations > Developer). Same tool names and result shapes Atlas used through Composio.
const { api, props, int, str, list, HubError } = require("../kit");

const BASE = "https://api.todoist.com/api/v1";
const enc = encodeURIComponent;
const taskId = (v) => { const s = str(v).trim(); if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) throw new HubError("That isn't a Todoist task id.", "bad_args", false); return s; };

// The task fields Atlas sends on create and update. Only these reach Todoist.
function taskBody(a) {
  const b = {};
  if (a.content != null) b.content = str(a.content).slice(0, 500);
  if (a.description != null) b.description = str(a.description).slice(0, 4000);
  if (a.due_string) b.due_string = str(a.due_string).slice(0, 100);
  if (a.due_date) b.due_date = str(a.due_date).slice(0, 10);
  if (a.due_datetime) b.due_datetime = str(a.due_datetime).slice(0, 40);
  if (a.priority != null && a.priority !== "") b.priority = int(a.priority, 1, 1, 4);
  if (a.project_id) b.project_id = str(a.project_id);
  if (a.labels != null) b.labels = list(a.labels).slice(0, 20);
  if (a.deadline_date) b.deadline_date = str(a.deadline_date).slice(0, 10);
  return b;
}
async function pages(ctx, url, limit) {
  const out = []; let cursor = null;
  for (let i = 0; i < 20 && out.length < limit; i++) {
    const j = await api(ctx, "GET", url + (url.indexOf("?") >= 0 ? "&" : "?") + "limit=" + Math.min(200, limit - out.length) + (cursor ? "&cursor=" + enc(cursor) : ""));
    const items = Array.isArray(j) ? j : j.results || [];
    out.push.apply(out, items);
    cursor = j.next_cursor; if (!cursor) break;
  }
  return out.slice(0, limit);
}

const TASK_FIELDS = {
  content: ["string", "The task's text."], description: ["string", "Longer notes for the task."],
  due_string: ["string", "When it is due, in words, like \"tomorrow at 5pm\" or \"every monday\"."],
  due_date: ["string", "Due date as YYYY-MM-DD (instead of due_string)."], due_datetime: ["string", "Due time as an ISO date-time (instead of due_string)."],
  priority: ["integer", "1 (normal) to 4 (urgent)."], project_id: ["string", "Which project (default: Inbox)."],
  labels: ["array", "Label names."], deadline_date: ["string", "A deadline as YYYY-MM-DD."]
};

module.exports = {
  toolkit: "todoist", name: "Todoist", order: 1, auth: "token", secret: "todoist_token",
  description: "Your to-do list: read, add, change and complete tasks.",
  authHeaders: (token) => ({ Authorization: "Bearer " + token }),
  actions: {
    TODOIST_FILTER_TASKS: {
      name: "Filter tasks", tier: "green", description: "Tasks matching a Todoist filter, like \"today | overdue\", \"p1\", \"#Work\" or \"due before: friday\".",
      inputs: props({ query: ["string", "A Todoist filter query."], limit: ["integer", "Most tasks to return (default 50, max 200)."] }), required: ["query"],
      // Plain words ("movie night") aren't a filter, and Todoist refuses them. When a query with no filter signs in it
      // is refused, it is tried once more as "search: <words>", which is what the person meant.
      run: async (a, ctx) => {
        const q = str(a.query).slice(0, 492), limit = int(a.limit, 50, 1, 200), get = (x) => pages(ctx, BASE + "/tasks/filter?query=" + enc(x), limit);
        try { return { tasks: await get(q) }; } catch (e) {
          if (!(e instanceof HubError) || e.code !== "bad_args" || /[|&!#@:()*]/.test(q) || !q.trim()) throw e;
          return { tasks: await get("search: " + q.trim()) };
        }
      }
    },
    TODOIST_GET_ALL_TASKS: {
      name: "Get all tasks", tier: "green", description: "Every open task, optionally in one project.",
      inputs: props({ project_id: ["string", "Only this project."], limit: ["integer", "Most tasks to return (default 100, max 500)."] }), required: [],
      run: async (a, ctx) => ({ tasks: await pages(ctx, BASE + "/tasks" + (a.project_id ? "?project_id=" + enc(str(a.project_id)) : ""), int(a.limit, 100, 1, 500)) })
    },
    TODOIST_GET_TASK: {
      name: "Get task", tier: "green", description: "One task by its id.",
      inputs: props({ task_id: ["string", "The task's id."] }), required: ["task_id"],
      run: (a, ctx) => api(ctx, "GET", BASE + "/tasks/" + enc(taskId(a.task_id)))
    },
    TODOIST_GET_ALL_PROJECTS: {
      name: "Get all projects", tier: "green", description: "Your Todoist projects with their ids.",
      inputs: props({}), required: [],
      run: async (a, ctx) => ({ projects: await pages(ctx, BASE + "/projects", 200) })
    },
    TODOIST_CREATE_TASK: {
      name: "Create task", tier: "yellow", description: "Add a task to your list.",
      inputs: props(TASK_FIELDS), required: ["content"],
      run: (a, ctx) => { if (!str(a.content).trim()) throw new HubError("A task needs some text (content).", "bad_args", false); return api(ctx, "POST", BASE + "/tasks", { json: taskBody(a) }); }
    },
    TODOIST_UPDATE_TASK: {
      name: "Update task", tier: "yellow", description: "Change a task's text, due date, priority or labels.",
      inputs: props(Object.assign({ task_id: ["string", "The task's id."] }, TASK_FIELDS)), required: ["task_id"],
      run: (a, ctx) => { const b = taskBody(a); delete b.project_id; if (!Object.keys(b).length) throw new HubError("Nothing to change: give a new content, due date, priority or labels.", "bad_args", false); return api(ctx, "POST", BASE + "/tasks/" + enc(taskId(a.task_id)), { json: b }); }
    },
    TODOIST_CLOSE_TASK: {
      name: "Close task", tier: "yellow", description: "Mark a task done (it can be reopened).",
      inputs: props({ task_id: ["string", "The task's id."] }), required: ["task_id"],
      run: async (a, ctx) => { await api(ctx, "POST", BASE + "/tasks/" + enc(taskId(a.task_id)) + "/close"); return { success: true, task_id: str(a.task_id) }; }
    },
    TODOIST_REOPEN_TASK: {
      name: "Reopen task", tier: "yellow", description: "Undo completing a task.",
      inputs: props({ task_id: ["string", "The task's id."] }), required: ["task_id"],
      run: async (a, ctx) => { await api(ctx, "POST", BASE + "/tasks/" + enc(taskId(a.task_id)) + "/reopen"); return { success: true, task_id: str(a.task_id) }; }
    },
    TODOIST_DELETE_TASK: {
      name: "Delete task", tier: "red", description: "Delete a task for good.",
      validate: (a) => { taskId(a.task_id); },
      inputs: props({ task_id: ["string", "The task's id."] }), required: ["task_id"],
      run: async (a, ctx) => { await api(ctx, "DELETE", BASE + "/tasks/" + enc(taskId(a.task_id))); return { success: true, task_id: str(a.task_id) }; }
    }
  }
};
