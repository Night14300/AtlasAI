"use strict";
// GitHub through its REST API (https://api.github.com), signed in with a personal access token (fine-grained
// recommended: only the repositories you choose). The tool names follow Composio's GitHub toolkit.
//
// Quinn's rule: Atlas asks before anything involving code or other people. So everything that WRITES to GitHub is RED.
// Writes are only issues and comments, which can be public. There is deliberately no tool here that changes code
// (files, commits, branches, pull request merges); such a tool can't be added without a new decision.
// Repository content is other people's text as far as Atlas is concerned (github is not a trusted toolkit), so after
// reading it, changes need approval anyway.
// Note: api.github.com does NOT do post-quantum TLS yet (checked 2026-12-16); it uses X25519. hub.requirePQ would block it.
const { api, props, int, str, list, HubError } = require("../kit");

const BASE = "https://api.github.com";
const enc = encodeURIComponent;
const HEAD = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
const MAX_TEXT = 4000; // an issue or comment must fit, whole, on the approval card

function owner(v) { const s = str(v).trim(); if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(s)) throw new HubError("That isn't a GitHub user or organization name.", "bad_args", false); return s; }
function repo(v) { const s = str(v).trim(); if (!/^[A-Za-z0-9._-]{1,100}$/.test(s) || /^\.+$/.test(s)) throw new HubError("That isn't a repository name.", "bad_args", false); return s; }
function num(v, what) { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 1e9) throw new HubError("That isn't " + what + " number.", "bad_args", false); return n; }
function filePath(v) {
  const s = str(v).replace(/^\/+/, "");
  if (s.length > 400 || s.split("/").some((p) => p === ".." || p === "." || /[\0\\]/.test(p))) throw new HubError("That isn't a file path in the repository.", "bad_args", false);
  return s.split("/").filter(Boolean).map(enc).join("/");
}
const R = (a) => "/repos/" + enc(owner(a.owner)) + "/" + enc(repo(a.repo));
const get = (ctx, p) => api(ctx, "GET", BASE + p, { headers: HEAD });
function text(v, field, need) {
  const s = str(v);
  if (need && !s.trim()) throw new HubError(field + " is empty.", "bad_args", false);
  if (s.length > MAX_TEXT) throw new HubError("The " + field + " is " + s.length + " characters; at most " + MAX_TEXT + " so you can read all of it before approving.", "bad_args", false);
  return s;
}

// GitHub's answers are large; keep what Atlas needs.
const user = (u) => (u ? u.login : null);
const slimRepo = (r) => ({ full_name: r.full_name, owner: user(r.owner), name: r.name, private: r.private, description: r.description, language: r.language, default_branch: r.default_branch, open_issues_count: r.open_issues_count, stargazers_count: r.stargazers_count, updated_at: r.updated_at, html_url: r.html_url });
const slimIssue = (i) => ({ number: i.number, title: i.title, state: i.state, user: user(i.user), labels: (i.labels || []).map((l) => (typeof l === "string" ? l : l.name)), comments: i.comments, is_pull_request: !!i.pull_request, created_at: i.created_at, updated_at: i.updated_at, html_url: i.html_url, body: str(i.body).slice(0, 3000) });
const slimPull = (p) => ({ number: p.number, title: p.title, state: p.state, draft: p.draft, merged: !!p.merged_at, user: user(p.user), head: p.head && p.head.ref, base: p.base && p.base.ref, created_at: p.created_at, updated_at: p.updated_at, html_url: p.html_url, body: str(p.body).slice(0, 3000) });
const slimCommit = (c) => ({ sha: c.sha, message: str(c.commit && c.commit.message).slice(0, 500), author: (c.commit && c.commit.author && c.commit.author.name) || user(c.author), date: c.commit && c.commit.author && c.commit.author.date, html_url: c.html_url });
const REPO_IN = { owner: ["string", "The repository's owner (user or organization)."], repo: ["string", "The repository's name."] };

module.exports = {
  toolkit: "github", name: "GitHub", order: 5, auth: "token", secret: "github_token",
  description: "Your GitHub: read repositories, issues, pull requests, commits and files; open issues and comments only with your approval. Never changes code.",
  authHeaders: (t) => ({ Authorization: "Bearer " + t }),
  actions: {
    GITHUB_GET_THE_AUTHENTICATED_USER: {
      name: "Get the authenticated user", tier: "green", description: "Who the token belongs to.",
      inputs: props({}), required: [],
      run: async (a, ctx) => { const u = await get(ctx, "/user"); return { login: u.login, name: u.name, public_repos: u.public_repos, html_url: u.html_url }; }
    },
    GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER: {
      name: "List your repositories", tier: "green", description: "Your repositories, most recently updated first.",
      inputs: props({ per_page: ["integer", "How many (default 30, max 100)."], page: ["integer", "Page number, from 1."] }), required: [],
      run: async (a, ctx) => ({ repositories: (await get(ctx, "/user/repos?sort=updated&per_page=" + int(a.per_page, 30, 1, 100) + "&page=" + int(a.page, 1, 1, 100))).map(slimRepo) })
    },
    GITHUB_GET_A_REPOSITORY: {
      name: "Get a repository", tier: "green", description: "One repository's details.",
      inputs: props(REPO_IN), required: ["owner", "repo"],
      run: async (a, ctx) => slimRepo(await get(ctx, R(a)))
    },
    GITHUB_LIST_REPOSITORY_ISSUES: {
      name: "List repository issues", tier: "green", description: "Issues (and pull requests, marked) in a repository.",
      inputs: props(Object.assign({ state: ["string", "open (default), closed or all."], labels: ["string", "Only with these labels, comma separated."], per_page: ["integer", "How many (default 30, max 100)."] }, REPO_IN)), required: ["owner", "repo"],
      run: async (a, ctx) => {
        const st = ["open", "closed", "all"].indexOf(str(a.state)) >= 0 ? str(a.state) : "open";
        return { issues: (await get(ctx, R(a) + "/issues?state=" + st + "&per_page=" + int(a.per_page, 30, 1, 100) + (a.labels ? "&labels=" + enc(list(a.labels).join(",")) : ""))).map(slimIssue) };
      }
    },
    GITHUB_GET_AN_ISSUE: {
      name: "Get an issue", tier: "green", description: "One issue with its text.",
      inputs: props(Object.assign({ issue_number: ["integer", "The issue's number."] }, REPO_IN)), required: ["owner", "repo", "issue_number"],
      run: async (a, ctx) => slimIssue(await get(ctx, R(a) + "/issues/" + num(a.issue_number, "an issue")))
    },
    GITHUB_LIST_ISSUE_COMMENTS: {
      name: "List issue comments", tier: "green", description: "The comments on an issue or pull request.",
      inputs: props(Object.assign({ issue_number: ["integer", "The issue's number."], per_page: ["integer", "How many (default 30, max 100)."] }, REPO_IN)), required: ["owner", "repo", "issue_number"],
      run: async (a, ctx) => ({ comments: (await get(ctx, R(a) + "/issues/" + num(a.issue_number, "an issue") + "/comments?per_page=" + int(a.per_page, 30, 1, 100))).map((c) => ({ id: c.id, user: user(c.user), created_at: c.created_at, body: str(c.body).slice(0, 2000) })) })
    },
    GITHUB_LIST_PULL_REQUESTS: {
      name: "List pull requests", tier: "green", description: "Pull requests in a repository.",
      inputs: props(Object.assign({ state: ["string", "open (default), closed or all."], per_page: ["integer", "How many (default 30, max 100)."] }, REPO_IN)), required: ["owner", "repo"],
      run: async (a, ctx) => { const st = ["open", "closed", "all"].indexOf(str(a.state)) >= 0 ? str(a.state) : "open"; return { pull_requests: (await get(ctx, R(a) + "/pulls?state=" + st + "&per_page=" + int(a.per_page, 30, 1, 100))).map(slimPull) }; }
    },
    GITHUB_GET_A_PULL_REQUEST: {
      name: "Get a pull request", tier: "green", description: "One pull request.",
      inputs: props(Object.assign({ pull_number: ["integer", "The pull request's number."] }, REPO_IN)), required: ["owner", "repo", "pull_number"],
      run: async (a, ctx) => slimPull(await get(ctx, R(a) + "/pulls/" + num(a.pull_number, "a pull request")))
    },
    GITHUB_LIST_COMMITS: {
      name: "List commits", tier: "green", description: "Recent commits, newest first.",
      inputs: props(Object.assign({ sha: ["string", "Branch name or commit to start from (default: the main branch)."], per_page: ["integer", "How many (default 20, max 100)."] }, REPO_IN)), required: ["owner", "repo"],
      run: async (a, ctx) => {
        if (a.sha && !/^[A-Za-z0-9._/-]{1,200}$/.test(str(a.sha))) throw new HubError("That isn't a branch name or commit.", "bad_args", false);
        return { commits: (await get(ctx, R(a) + "/commits?per_page=" + int(a.per_page, 20, 1, 100) + (a.sha ? "&sha=" + enc(str(a.sha)) : ""))).map(slimCommit) };
      }
    },
    GITHUB_GET_REPOSITORY_CONTENT: {
      name: "Get repository content", tier: "green", description: "A file's text (up to 100 KB), or a folder's list of files.",
      inputs: props(Object.assign({ path: ["string", "The file or folder path (empty for the top folder)."], ref: ["string", "Branch or commit (default: the main branch)."] }, REPO_IN)), required: ["owner", "repo"],
      run: async (a, ctx) => {
        if (a.ref && !/^[A-Za-z0-9._/-]{1,200}$/.test(str(a.ref))) throw new HubError("That isn't a branch name or commit.", "bad_args", false);
        const j = await get(ctx, R(a) + "/contents/" + filePath(a.path) + (a.ref ? "?ref=" + enc(str(a.ref)) : ""));
        if (Array.isArray(j)) return { type: "dir", entries: j.slice(0, 300).map((e) => ({ name: e.name, path: e.path, type: e.type, size: e.size })) };
        if (j.type !== "file") return { type: j.type, path: j.path };
        if (j.encoding !== "base64" || j.size > 100000) return { type: "file", path: j.path, size: j.size, note: "Too large to read here (over 100 KB)." };
        const buf = Buffer.from(String(j.content || ""), "base64");
        if (buf.includes(0)) return { type: "file", path: j.path, size: j.size, note: "A binary file; not shown." };
        return { type: "file", path: j.path, size: j.size, sha: j.sha, text: buf.toString("utf8") };
      }
    },
    GITHUB_SEARCH_ISSUES_AND_PULL_REQUESTS: {
      name: "Search issues and pull requests", tier: "green", description: "GitHub's issue search, like \"repo:owner/name is:open label:bug\" or \"author:@me is:pr\".",
      inputs: props({ q: ["string", "GitHub search words."], per_page: ["integer", "How many (default 20, max 100)."] }), required: ["q"],
      run: async (a, ctx) => { const j = await get(ctx, "/search/issues?q=" + enc(str(a.q).slice(0, 256)) + "&per_page=" + int(a.per_page, 20, 1, 100)); return { total_count: j.total_count, items: (j.items || []).map(slimIssue) }; }
    },
    GITHUB_CREATE_AN_ISSUE: {
      name: "Create an issue", tier: "red", description: "Open an issue (people can see it). Needs your approval, which shows the repository, title and the whole text.",
      inputs: props(Object.assign({ title: ["string", "The issue's title."], body: ["string", "The text (at most " + MAX_TEXT + " characters)."], labels: ["array", "Label names."] }, REPO_IN)), required: ["owner", "repo", "title"],
      validate: (a) => { owner(a.owner); repo(a.repo); text(a.title, "title", true); if (str(a.title).length > 256) throw new HubError("The title is too long (256 at most).", "bad_args", false); text(a.body, "body"); },
      run: async (a, ctx) => { const j = await api(ctx, "POST", BASE + R(a) + "/issues", { headers: HEAD, json: Object.assign({ title: text(a.title, "title", true), body: text(a.body, "body") }, a.labels ? { labels: list(a.labels).slice(0, 10) } : {}) }); return { number: j.number, html_url: j.html_url }; }
    },
    GITHUB_CREATE_AN_ISSUE_COMMENT: {
      name: "Create an issue comment", tier: "red", description: "Comment on an issue or pull request (people can see it). Needs your approval.",
      inputs: props(Object.assign({ issue_number: ["integer", "The issue's or pull request's number."], body: ["string", "The comment (at most " + MAX_TEXT + " characters)."] }, REPO_IN)), required: ["owner", "repo", "issue_number", "body"],
      validate: (a) => { owner(a.owner); repo(a.repo); num(a.issue_number, "an issue"); text(a.body, "body", true); },
      run: async (a, ctx) => { const j = await api(ctx, "POST", BASE + R(a) + "/issues/" + num(a.issue_number, "an issue") + "/comments", { headers: HEAD, json: { body: text(a.body, "body", true) } }); return { id: j.id, html_url: j.html_url }; }
    },
    GITHUB_UPDATE_AN_ISSUE: {
      name: "Update an issue", tier: "red", description: "Change an issue's title, text, labels or open/closed state. Needs your approval.",
      inputs: props(Object.assign({ issue_number: ["integer", "The issue's number."], title: ["string", "New title."], body: ["string", "New text."], state: ["string", "open or closed."], labels: ["array", "The full new list of labels."] }, REPO_IN)), required: ["owner", "repo", "issue_number"],
      validate: (a) => { owner(a.owner); repo(a.repo); num(a.issue_number, "an issue"); if (a.title != null) text(a.title, "title", true); if (a.body != null) text(a.body, "body"); if (a.state != null && ["open", "closed"].indexOf(str(a.state)) < 0) throw new HubError("state is open or closed.", "bad_args", false); if (a.title == null && a.body == null && a.state == null && a.labels == null) throw new HubError("Nothing to change.", "bad_args", false); },
      run: async (a, ctx) => {
        const b = {}; if (a.title != null) b.title = str(a.title); if (a.body != null) b.body = str(a.body); if (a.state != null) b.state = str(a.state); if (a.labels != null) b.labels = list(a.labels).slice(0, 10);
        return slimIssue(await api(ctx, "PATCH", BASE + R(a) + "/issues/" + num(a.issue_number, "an issue"), { headers: HEAD, json: b }));
      }
    }
  }
};
