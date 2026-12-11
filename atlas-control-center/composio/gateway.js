"use strict";
/*
  The Composio gateway: the ONLY place Atlas code talks to outside services (Gmail, Calendar, Todoist and
  anything else connected in Composio). Nothing else in Atlas may call those services directly.

  Interface (every function resolves to { ok, data, error, retryable, code }; none of them throw):
    listToolkits(opts)        what Atlas can use, with each toolkit's connection state
    searchTools(query, opts)  tools that match a task: slug, toolkit, short description, trimmed inputs
    getToolSchema(slug)       one tool's description and trimmed input schema
    execute(slug, args, opts) run a tool for Atlas's user
    listConnections()         every connected account and its status (active, expired, ...)
    connect(toolkit)          a sign-in link that connects a new service

  Errors are turned into plain words (see explain()). The API key is never logged, returned or put in an error.
  Retries: the SDK already retries its own reads and never retries a tool run (a retry after the service has acted
  could send the same email twice). On top of that, the gateway retries a tool run only when the caller marks it
  read-only and it failed on the network. Nothing that changes data is ever retried.
*/
const fs = require("fs");
const path = require("path");

const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 220);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function result(ok, data, error, retryable, code) { return { ok: !!ok, data: ok ? data : null, error: ok ? null : error, retryable: !!retryable, code: code || (ok ? "ok" : "error") }; }
function fail(error, retryable, code) { return result(false, null, error, retryable, code); }

module.exports = function createGateway(o) {
  // o.apiKey(): the key or ""; o.settings(): the composio settings section; o.dataDir: where the session id is kept.
  const stateFile = path.join(o.dataDir, "composio.json");
  let sdk = null, client = null, session = null, starting = null, lastError = null;
  const searchCache = new Map();
  const S = () => o.settings();

  function scrub(text) { // never let the key appear anywhere
    let t = String(text == null ? "" : text);
    const k = o.apiKey();
    if (k && k.length > 6) t = t.split(k).join("[key]");
    return t.replace(/\b(?:ak|uak|oak)_[A-Za-z0-9_-]{6,}/g, "[key]");
  }

  // Composio's exceptions and failed tool results, in plain words. code is stable for the rest of Atlas to act on.
  function explain(e) {
    if (e && e.gw) return e.gw;
    const name = String((e && (e.name || (e.constructor && e.constructor.name))) || "");
    const status = Number(e && (e.status || e.statusCode || (e.response && e.response.status))) || 0;
    const msg = scrub((e && e.message) || e || "");
    const net = msg + " " + ((e && e.code) || "") + " " + ((e && e.cause && (e.cause.code || e.cause.message)) || "");
    if (e && e.timedOut) return fail("Composio didn't answer within " + Math.round(S().timeoutMs / 1000) + " seconds.", true, "timeout");
    if (/NoAPIKey|APIKeyKind/.test(name) || status === 401) return fail("The Composio key is missing or not accepted. Check composioApiKey in config.json.", false, "bad_key");
    if (/APIKey_InsufficientPermissions|does not have the permissions required/i.test(msg)) {
      const need = /requires \\?"([a-z_]+)\\?" (\w+) access/i.exec(msg);
      return fail("The Composio key isn't allowed to do this" + (need ? " (it needs " + need[2] + " access to " + need[1].replace(/_/g, " ") + ")" : "") + ". Make a new key with full project access in the Composio dashboard and put it in config.json.", false, "key_permissions");
    }
    if (/RateLimit/.test(name) || status === 429 || /rate limit/i.test(msg)) return fail("Composio says to slow down (rate limit). Try again in a minute.", true, "rate_limited");
    if (/auth refresh required|token (?:has )?expired|invalid_grant|refresh token|re-?auth|reconnect|EXPIRED|REVOKED/i.test(msg)) return fail("The sign-in for that service has expired. Reconnect it in the Connections panel.", false, "auth_expired");
    if (/ConnectedAccountNotFound/.test(name) || /no (?:active )?connected account|connected account (?:not found|deleted)|not connected|no connection/i.test(msg)) return fail("That service isn't connected for Atlas yet. Connect it in the Connections panel.", false, "no_connection");
    if (/MultipleConnectedAccounts/.test(name)) return fail("More than one account is connected for that service, so Composio doesn't know which to use. Remove the extra one in the Connections panel.", false, "ambiguous_account");
    if (/ToolInputRequired/.test(name)) return fail("That tool needs an answer from the person before it can run.", false, "input_required");
    if (/ToolNotFound|ToolkitNotFound/.test(name) || status === 404 || /tool not found|unknown tool/i.test(msg)) return fail("There is no tool by that name. Use find_tools to get the exact slug. (" + short(msg, 140) + ")", false, "not_found");
    if (/InvalidToolArguments|ValidationError|ToolSchemaInvalid/.test(name) || status === 400 || status === 422 || /invalid (?:argument|param|input)|required (?:field|param)|missing (?:required|field)|validation/i.test(msg)) return fail("The tool did not accept those arguments: " + short(msg, 200), false, "bad_args");
    if (status === 403 || /forbidden|not allowed|permission/i.test(msg)) return fail("Composio or the service says Atlas isn't allowed to do that: " + short(msg, 160), false, "forbidden");
    if (/RequestCancelled/.test(name)) return fail("The request was cancelled.", true, "cancelled");
    if (status >= 500 || /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR|fetch failed|socket hang up|network|getaddrinfo/i.test(net)) return fail("Couldn't reach Composio (a network problem): " + short(msg, 140), true, "network");
    return fail("Composio error: " + short(msg, 200), false, "unknown");
  }

  // Run fn(signal) with a time limit. A late answer is ignored and the request is aborted.
  async function timed(fn) {
    const ac = new AbortController();
    let timer;
    const limit = new Promise((_, rej) => { timer = setTimeout(() => { const e = new Error("timeout"); e.timedOut = true; ac.abort(); rej(e); }, S().timeoutMs); });
    try { return await Promise.race([fn(ac.signal), limit]); } finally { clearTimeout(timer); }
  }

  function readState() { try { return JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch (e) { return {}; } }
  function writeState(v) { try { fs.writeFileSync(stateFile + ".tmp", JSON.stringify(v)); fs.renameSync(stateFile + ".tmp", stateFile); } catch (e) { console.warn("Could not save composio.json: " + e.message); } }

  // The SDK and the session are made on first use. The session id is kept so restarts reuse it.
  async function ready() {
    if (session) return session;
    if (starting) return starting;
    starting = (async () => {
      const key = o.apiKey();
      if (!key) { const e = new Error("no key"); e.gw = fail("Composio isn't set up yet: add composioApiKey to config.json (or the COMPOSIO_API_KEY environment variable) and restart Atlas.", false, "no_key"); throw e; }
      if (!sdk) sdk = await import("@composio/core");
      // allowTracking off: no anonymous usage analytics. disableVersionCheck: no version lookups on start.
      if (!client) client = new sdk.Composio({ apiKey: key, allowTracking: false, disableVersionCheck: true });
      const userId = S().userId, st = readState();
      if (st.sessionId && st.userId === userId) {
        try { session = await timed((signal) => client.sessions.use(st.sessionId, {}, { signal })); return session; }
        catch (e) { /* expired or deleted: make a new one below */ }
      }
      session = await timed((signal) => client.create(userId, {}, { signal }));
      writeState({ userId, sessionId: session.sessionId, created: Date.now() });
      return session;
    })();
    try { return await starting; } finally { starting = null; }
  }

  // One guarded call: set up, time limit, plain-word errors. A lost session is made again once.
  async function guarded(fn, opts) {
    const tries = 1 + ((opts && opts.retries) || 0);
    let last = null;
    for (let i = 0; i < tries; i++) {
      if (i) await sleep(600 * i * i + 400);
      try {
        const s = await ready();
        const out = await timed((signal) => fn(s, signal));
        lastError = null;
        return out;
      } catch (e) {
        last = explain(e);
        if (last.code === "not_found" && /session/i.test(String(e && e.message))) { session = null; writeState({}); }
        if (!last.retryable || last.code === "rate_limited") break;
      }
    }
    lastError = last && last.error;
    return last;
  }

  // Only the required inputs and the few most useful optional ones, with short descriptions, so a small model copes.
  function trimSchema(schema, maxOptional) {
    const props = (schema && schema.properties) || {}, req = Array.isArray(schema && schema.required) ? schema.required.slice() : [];
    const out = { required: req, inputs: {}, params: { type: "object", properties: {}, required: req.slice() } };
    const keep = (k) => {
      const p = props[k] || {};
      const t = p.type || (p.anyOf ? p.anyOf.map((x) => x.type).filter(Boolean).join("|") : "") || "any";
      out.inputs[k] = short((t + (p.enum ? " one of " + p.enum.slice(0, 8).join("/") : "") + (p.description ? ": " + p.description : "")), 160);
      // a plain JSON schema for the same inputs, for tools offered to the model directly (pinned tools)
      const js = { type: typeof p.type === "string" ? p.type : "string", description: short(p.description, 160) };
      if (p.enum) js.enum = p.enum.slice(0, 20);
      if (js.type === "array") js.items = p.items && typeof p.items.type === "string" ? { type: p.items.type } : { type: "string" };
      out.params.properties[k] = js;
    };
    req.forEach(keep);
    Object.keys(props).filter((k) => req.indexOf(k) < 0).slice(0, maxOptional == null ? 4 : maxOptional).forEach(keep);
    const more = Object.keys(props).length - Object.keys(out.inputs).length;
    if (more > 0) out.moreOptional = more;
    return out;
  }

  async function listToolkits(opts) {
    opts = opts || {};
    return guarded(async (s, signal) => {
      const items = [];
      let cursor;
      for (let page = 0; page < 10; page++) {
        const r = await s.toolkits(Object.assign({ limit: 50 }, opts.connected != null ? { isConnected: !!opts.connected } : {}, opts.search ? { search: String(opts.search) } : {}, cursor ? { cursor } : {}), { signal });
        (r.items || []).forEach((t) => items.push({
          slug: t.slug, name: t.name, noAuth: !!t.isNoAuth,
          connected: !!(t.connection && t.connection.isActive),
          status: t.connection && t.connection.connectedAccount ? String(t.connection.connectedAccount.status || "").toLowerCase() : (t.isNoAuth ? "no sign-in needed" : "not connected"),
          managedAuth: !!(t.connection && t.connection.authConfig && t.connection.authConfig.isComposioManaged)
        }));
        cursor = r.cursor;
        if (!cursor || !opts.all) break;
      }
      return result(true, items);
    });
  }

  async function searchTools(query, opts) {
    query = short(query, 300); opts = opts || {};
    if (query.length < 3) return fail("Describe the task in a few words, like \"list today's to-dos\".", false, "bad_args");
    const toolkits = Array.isArray(opts.toolkits) && opts.toolkits.length ? opts.toolkits.map((t) => String(t).toLowerCase()) : null;
    const key = JSON.stringify([query.toLowerCase(), toolkits]), hit = searchCache.get(key);
    if (hit && Date.now() - hit.at < S().searchCacheSeconds * 1000) return hit.res;
    const res = await guarded(async (s, signal) => {
      const r = await s.search(Object.assign({ query }, toolkits ? { toolkits } : {}), { signal });
      if (r && r.success === false) return fail("Composio couldn't search: " + short(r.error, 160), true, "search_failed");
      const schemas = (r && r.toolSchemas) || {}, seen = new Set(), tools = [];
      const add = (slug, primary) => {
        if (!slug || seen.has(slug) || tools.length >= S().searchLimit) return;
        seen.add(slug);
        const sc = schemas[slug] || {};
        tools.push(Object.assign({ slug, toolkit: String(sc.toolkit || slug.split("_")[0]).toLowerCase(), primary, description: short(sc.description, 200) }, sc.inputSchema ? trimSchema(sc.inputSchema, 3) : {}));
      };
      const results = (r && r.results) || [];
      results.forEach((x) => (x.primaryToolSlugs || []).forEach((sl) => add(sl, true)));
      results.forEach((x) => (x.relatedToolSlugs || []).forEach((sl) => add(sl, false)));
      const guidance = results.map((x) => x.executionGuidance).filter(Boolean).map((g) => short(g, 300))[0] || "";
      const connections = ((r && r.toolkitConnectionStatuses) || []).map((c) => ({ toolkit: String(c.toolkit).toLowerCase(), connected: !!c.hasActiveConnection, paid: !!c.instantAccount }));
      return result(true, { tools, guidance, connections });
    }, { retries: 0 });
    if (res.ok) { searchCache.set(key, { at: Date.now(), res }); if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value); }
    return res;
  }

  async function getToolSchema(slug) {
    slug = String(slug || "").trim().toUpperCase();
    if (!/^[A-Z0-9_]{3,120}$/.test(slug)) return fail("That isn't a tool slug. Slugs look like TODOIST_GET_ALL_TASKS; use find_tools to get one.", false, "bad_args");
    return guarded(async (s, signal) => {
      const t = await client.tools.getRawComposioToolBySlug(slug, undefined, { signal });
      return result(true, Object.assign({
        slug: t.slug, name: t.name, description: short(t.description, 400),
        toolkit: String((t.toolkit && t.toolkit.slug) || slug.split("_")[0]).toLowerCase(),
        tags: Array.isArray(t.tags) ? t.tags.slice(0, 20) : [], deprecated: !!t.isDeprecated
      }, trimSchema(t.inputParameters, 6)));
    });
  }

  // opts.readOnly: the caller has checked the tool only reads; only then is a network failure retried.
  async function execute(slug, args, opts) {
    slug = String(slug || "").trim().toUpperCase(); opts = opts || {};
    if (!/^[A-Z0-9_]{3,120}$/.test(slug)) return fail("That isn't a tool slug. Use find_tools to get one.", false, "bad_args");
    if (/^COMPOSIO_/.test(slug)) return fail("Composio's own helper tools are not run through execute.", false, "forbidden");
    const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
    return guarded(async (s, signal) => {
      const r = await s.execute(slug, a, {}, { signal });
      if (r.resultType === "completed") return result(true, r.data == null ? {} : r.data);
      if (r.resultType === "blocked") return fail("Composio blocked that call" + (r.error ? ": " + short(scrub(r.error), 160) : "."), false, "blocked");
      return explain(new Error(r.error || "The tool failed without saying why."));
    }, { retries: opts.readOnly ? S().readRetries : 0 });
  }

  async function listConnections() {
    return guarded(async (s, signal) => {
      const r = await client.connectedAccounts.list({ userIds: [S().userId], limit: 100 }, { signal });
      const items = (r && (r.items || r.data)) || [];
      return result(true, items.map((c) => ({
        id: c.id, toolkit: String((c.toolkit && c.toolkit.slug) || c.toolkitSlug || "").toLowerCase(),
        status: String(c.status || "").toUpperCase(),
        state: { ACTIVE: "active", EXPIRED: "expired", REVOKED: "expired", FAILED: "failed", INACTIVE: "paused", INITIATED: "waiting for sign-in", INITIALIZING: "waiting for sign-in" }[String(c.status || "").toUpperCase()] || "unknown",
        updated: c.updatedAt || c.updated_at || null
      })));
    });
  }

  async function connect(toolkit) {
    toolkit = String(toolkit || "").trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,60}$/.test(toolkit)) return fail("That isn't a service name Composio knows. Use names like gmail, todoist or googlecalendar.", false, "bad_args");
    return guarded(async (s, signal) => {
      const cr = await s.authorize(toolkit, {}, { signal });
      if (!cr || !cr.redirectUrl) return fail("Composio didn't give a sign-in link for " + toolkit + ".", false, "no_link");
      return result(true, { toolkit, url: cr.redirectUrl, requestId: cr.id });
    });
  }

  // A service's name and what it is for, in one short line (used in Atlas's capability summary).
  async function toolkitInfo(slug) {
    slug = String(slug || "").trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,60}$/.test(slug)) return fail("That isn't a service name.", false, "bad_args");
    return guarded(async (s, signal) => {
      const t = await client.toolkits.get(slug, { signal });
      const m = (t && t.meta) || {};
      return result(true, { slug: t.slug || slug, name: t.name || slug, description: short(m.description, 300), toolsCount: m.toolsCount || 0, categories: (m.categories || []).map((c) => c.name).slice(0, 4) });
    });
  }

  function status() { return { configured: !!o.apiKey(), started: !!session, lastError, userId: S().userId }; }
  function clearCache() { searchCache.clear(); }

  return { listToolkits, searchTools, getToolSchema, execute, listConnections, connect, toolkitInfo, status, clearCache, _explain: explain, _trimSchema: trimSchema };
};
