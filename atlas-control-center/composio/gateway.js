"use strict";
/*
  The Composio gateway: the ONLY place Atlas code talks to outside services (Gmail, Calendar, Todoist and
  anything else connected in Composio). Nothing else in Atlas may call those services directly.

  Interface (every function resolves to { ok, data, error, retryable, code }; none of them throw):
    listToolkits(opts)        what Atlas can use, with each toolkit's connection state
    searchTools(query, opts)  tools that match a task: slug, toolkit, short description, trimmed inputs
    getToolSchema(slug)       one tool's description and trimmed input schema
    execute(slug, args, opts) run a tool for Atlas's user, after the tier check (composio/tiers.js):
                              green runs, yellow runs (caller tells the person), red never runs here: it returns
                              code "needs_approval" with an approval id
    runApproved(id)           run a red action the person approved, exactly as stored, once
    cancelApproval(id)        the person declined
    listTools(toolkit)        every tool of a service with its tier
    listConnections()         every connected account and its status (active, expired, ...)
    connect(toolkit)          a sign-in link that connects a new service

  Atlas Hub (hub/index.js, o.hub): a service switched to "hub" in Connections is run by Atlas's own connector instead of
  Composio, with the same tool names. Only describing and running a tool changes; tiers, approvals, limits and the log
  below are the same code for both. A Hub tool's declared tier can only raise the rules' tier, never lower it (not even
  through tier-overrides.json).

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
  // o.apiKey(): the key or ""; o.settings(): the composio settings section; o.dataDir: where the session id is kept;
  // o.hub: Atlas Hub (optional).
  const hub = o.hub || null;
  const hubSlug = (slug) => !!(hub && hub.handles(slug));
  const hubTk = (tk) => !!(hub && hub.owns(String(tk || "").toLowerCase()));
  // A Hub call with the same time limit as a Composio call.
  async function hubTimed(fn) { try { return await timed(fn); } catch (e) { return e && e.timedOut ? fail("The service didn't answer within " + Math.round(S().timeoutMs / 1000) + " seconds.", true, "timeout") : fail(short(hub.scrub(e && e.message), 200), false, "unknown"); } }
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
      // ATLAS_COMPOSIO_FAKE (tests in the sandbox only): a fake SDK module, so the real gateway code runs offline.
      if (!sdk) sdk = process.env.ATLAS_COMPOSIO_FAKE ? require(process.env.ATLAS_COMPOSIO_FAKE) : await import("@composio/core");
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
    const out = { required: req, inputs: {}, allInputs: Object.keys(props), params: { type: "object", properties: {}, required: req.slice() } };
    const keep = (k) => {
      const p = props[k] || {};
      const t = p.type || (p.anyOf ? p.anyOf.map((x) => x.type).filter(Boolean).join("|") : "") || "any";
      // required inputs keep a longer description: their rules (like a search syntax) must not be cut off
      out.inputs[k] = short((t + (p.enum ? " one of " + p.enum.slice(0, 8).join("/") : "") + (p.description ? ": " + p.description : "")), req.indexOf(k) >= 0 ? 360 : 160);
      // a plain JSON schema for the same inputs, for tools offered to the model directly (pinned tools)
      const js = { type: typeof p.type === "string" ? p.type : "string", description: short(p.description, 160) };
      if (p.enum) js.enum = p.enum.slice(0, 20);
      if (js.type === "array") js.items = p.items && typeof p.items.type === "string" ? { type: p.items.type } : { type: "string" };
      out.params.properties[k] = js;
    };
    req.forEach(keep);
    // Optional inputs, most useful first: search words, counts, dates, which calendar or project, contents and people;
    // technical ones (field selectors, sync tokens, user ids, raw payload switches) last.
    const USEFUL = /^(?:q|query|search|filter|max_?results|limit|count|time_?min|time_?max|start|end|start_?(?:date)?time|end_?(?:date)?time|due_?\w*|calendar_?id|single_?events|order_?by|project\w*|section_?id|labels?|priority|content|summary|title|description|subject|body|text|message|to|recipient\w*|cc|bcc|thread_?id|message_?id|task_?id|event_?id|page_?token|cursor|time_?zone|location)$/i;
    const NOISE = /fields|etag|sync|extended|ical|verbose|payload|spam|trash|^user_?id$|^lang$|always|hidden|deleted|updated_?min|max_?attendees|event_?types/i;
    const TOP = /^(?:q|query|search|filter|max_?results|limit|time_?min|time_?max|calendar_?id|single_?events|content|summary|title|subject|body|to|recipient\w*|due_?string|due_?date|start\w*|end\w*|task_?id|event_?id|message_?id|thread_?id)$/i;
    const score = (k) => (TOP.test(k) ? 0 : USEFUL.test(k) ? 1 : NOISE.test(k) ? 3 : 2);
    Object.keys(props).filter((k) => req.indexOf(k) < 0).map((k, i) => [k, score(k), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2])
      .slice(0, maxOptional == null ? 4 : maxOptional).forEach((x) => keep(x[0]));
    const more = Object.keys(props).length - Object.keys(out.inputs).length;
    if (more > 0) out.moreOptional = more;
    return out;
  }

  async function listToolkits(opts) {
    opts = opts || {};
    const hubItems = hub ? hub.toolkits().filter(hubTk).map((tk) => { const i = hub.info(tk), c = hub.connections().find((x) => x.toolkit === tk); return { slug: tk, name: i.name, noAuth: false, connected: !!(c && c.state === "active"), status: c ? c.state : "not connected", managedAuth: false, hub: true }; })
      .filter((t) => (opts.connected == null || t.connected === !!opts.connected) && (!opts.search || (t.slug + " " + t.name).toLowerCase().indexOf(String(opts.search).toLowerCase()) >= 0)) : [];
    if (!o.apiKey()) return result(true, hubItems);
    const r = await listToolkitsComposio(opts);
    return r.ok ? result(true, r.data.filter((t) => !hubTk(t.slug)).concat(hubItems)) : r;
  }
  async function listToolkitsComposio(opts) {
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
    let toolkits = Array.isArray(opts.toolkits) && opts.toolkits.length ? opts.toolkits.map((t) => String(t).toLowerCase()) : null;
    // Hub services are searched here, with no outside call; Composio is asked only about the services still on it.
    let hubTools = [];
    if (hub) {
      const mine = toolkits ? toolkits.filter(hubTk) : hub.toolkits().filter(hubTk);
      if (mine.length) {
        hubTools = hub.search(query, mine, S().searchLimit).map((slug) => { const t = hub.rawTool(slug); return Object.assign({ slug, toolkit: t.toolkit, primary: true, description: short(t.description, 200) }, trimSchema(t.inputParameters, 5)); });
        if (toolkits) toolkits = toolkits.filter((t) => !hubTk(t));
        if ((toolkits && !toolkits.length) || !o.apiKey()) return result(true, { tools: hubTools, guidance: "", plan: [], pitfalls: [], connections: mine.map((tk) => ({ toolkit: tk, connected: hub.connections().some((c) => c.toolkit === tk && c.state === "active"), paid: false })) });
      }
    }
    const res0 = await searchComposio(query, toolkits, opts);
    if (!hubTools.length || !res0.ok) return res0;
    return result(true, Object.assign({}, res0.data, { tools: hubTools.concat(res0.data.tools.filter((t) => !hubTk(t.toolkit))).slice(0, Math.max(S().searchLimit, hubTools.length)) }));
  }
  async function searchComposio(query, toolkits, opts) {
    const key = JSON.stringify([query.toLowerCase(), toolkits]), hit = searchCache.get(key);
    if (hit && Date.now() - hit.at < S().searchCacheSeconds * 1000) return hit.res;
    const why = blocked(opts);
    if (why) { U.refused(); note({ kind: "refused", slug: null, ok: false, code: "limit", source: opts.source, tickId: opts.tickId, error: why }); return fail(why, false, "limit"); }
    if (U) U.count(opts);
    const t0 = Date.now();
    const res = await guarded(async (s, signal) => {
      const r = await s.search(Object.assign({ query }, toolkits ? { toolkits } : {}), { signal });
      if (r && r.success === false) return fail("Composio couldn't search: " + short(r.error, 160), true, "search_failed");
      const schemas = (r && r.toolSchemas) || {}, seen = new Set(), tools = [];
      const add = (slug, primary) => {
        if (!slug || seen.has(slug) || tools.length >= S().searchLimit) return;
        seen.add(slug);
        const sc = schemas[slug] || {};
        tools.push(Object.assign({ slug, toolkit: String(sc.toolkit || slug.split("_")[0]).toLowerCase(), primary, description: short(sc.description, 200) }, sc.inputSchema ? trimSchema(sc.inputSchema, 5) : {}));
      };
      const results = (r && r.results) || [];
      results.forEach((x) => (x.primaryToolSlugs || []).forEach((sl) => add(sl, true)));
      results.forEach((x) => (x.relatedToolSlugs || []).forEach((sl) => add(sl, false)));
      // Composio's own advice for the task: a short plan and known pitfalls help a small model more than a long description.
      const guidance = results.map((x) => x.executionGuidance).filter((g) => g && !/follow the recommended plan|^found \d+ tools/i.test(g)).map((g) => short(g, 300))[0] || "";
      const first = results[0] || {};
      const plan = (first.recommendedPlanSteps || []).slice(0, 4).map((p) => short(String(p).replace(/^\[[^\]]*\]\s*(?:\[[^\]]*\]\s*)?:?\s*/, ""), 220));
      const pitfalls = (first.knownPitfalls || []).slice(0, 3).map((p) => short(p, 200));
      const connections = ((r && r.toolkitConnectionStatuses) || []).map((c) => ({ toolkit: String(c.toolkit).toLowerCase(), connected: !!c.hasActiveConnection, paid: !!c.instantAccount }));
      return result(true, { tools, guidance, plan, pitfalls, connections });
    }, { retries: 0 });
    note({ kind: "search", ok: res.ok, code: res.code, ms: Date.now() - t0, source: opts.source, tickId: opts.tickId, error: res.error });
    if (res.ok) { searchCache.set(key, { at: Date.now(), res }); if (searchCache.size > 200) searchCache.delete(searchCache.keys().next().value); }
    return res;
  }

  async function getToolSchema(slug) {
    slug = String(slug || "").trim().toUpperCase();
    if (!/^[A-Z0-9_]{3,120}$/.test(slug)) return fail("That isn't a tool slug. Slugs look like TODOIST_GET_ALL_TASKS; use find_tools to get one.", false, "bad_args");
    if (hubSlug(slug)) {
      const t = hub.rawTool(slug);
      return result(true, Object.assign({ slug: t.slug, name: t.name, description: short(t.description, 400), toolkit: t.toolkit, tags: t.tags, deprecated: false, declaredTier: t.tier, hub: true }, trimSchema(t.inputParameters, 12)));
    }
    if (hub && hub.connectorOf(slug) && hub.owns(hub.connectorOf(slug).toolkit) === false && !o.apiKey()) return fail(hub.connectorOf(slug).name + " is switched to Composio, but Composio isn't set up. Switch it to Atlas Hub in Connections.", false, "no_connection");
    return guarded(async (s, signal) => {
      const t = await client.tools.getRawComposioToolBySlug(slug, undefined, { signal });
      return result(true, Object.assign({
        slug: t.slug, name: t.name, description: short(t.description, 400),
        toolkit: String((t.toolkit && t.toolkit.slug) || slug.split("_")[0]).toLowerCase(),
        tags: Array.isArray(t.tags) ? t.tags.slice(0, 20) : [], deprecated: !!t.isDeprecated
      }, trimSchema(t.inputParameters, 6)));
    });
  }

  // Schemas are cached here too: the tier check needs each tool's tags before it runs.
  const schemaCache = new Map();
  async function schemaCached(slug) {
    const hit = schemaCache.get(slug);
    if (hit && Date.now() - hit.at < S().schemaCacheMinutes * 60000) return hit.res;
    const res = await getToolSchema(slug);
    if (res.ok) { schemaCache.set(slug, { at: Date.now(), res }); if (schemaCache.size > 300) schemaCache.delete(schemaCache.keys().next().value); }
    return res;
  }

  /* ---- approvals for RED actions: kept here, so only this code can run an approved action, with the stored arguments ---- */
  const apprFile = path.join(o.dataDir, "composio-approvals.json");
  let approvals = {};
  try { approvals = JSON.parse(fs.readFileSync(apprFile, "utf8")) || {}; } catch (e) { approvals = {}; }
  function saveApprovals() {
    const keep = Date.now() - 7 * 86400000;
    Object.keys(approvals).forEach((k) => { if (approvals[k].created < keep) delete approvals[k]; });
    try { fs.writeFileSync(apprFile + ".tmp", JSON.stringify(approvals)); fs.renameSync(apprFile + ".tmp", apprFile); } catch (e) { console.warn("Could not save composio-approvals.json: " + e.message); }
  }
  const apprMs = () => Math.max(1, Number(o.tierSettings && o.tierSettings().approvalMinutes) || 120) * 60000;

  // Usage limits and the call log (composio/usage.js). Optional, so the gateway also works without them.
  const U = o.usage || null;
  const blocked = (opts) => (U ? U.check(opts || {}) : null);
  function note(e) { if (U) U.log(e); }

  // Run a tool. Every call is classified first (composio/tiers.js) and the tier is enforced here, whatever the prompt says:
  //   green -> runs; yellow -> runs (the caller tells the person); red -> does NOT run: an approval record is made and returned.
  // opts.untrusted: content from other people or the web was read earlier in this task (raises yellow to red when set up so).
  // opts.maxTier: refuse anything above this tier without making an approval (used by loops that must not ask).
  async function execute(slug, args, opts) {
    slug = String(slug || "").trim().toUpperCase(); opts = opts || {};
    if (!/^[A-Z0-9_]{3,120}$/.test(slug)) return fail("That isn't a tool slug. Use find_tools to get one.", false, "bad_args");
    if (/^COMPOSIO_/.test(slug)) return fail("Composio's own helper tools are not run through execute.", false, "forbidden");
    const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
    const sc = await schemaCached(slug);
    if (!sc.ok) return sc;
    // Inputs the tool doesn't know are silently ignored by some services (an approved "move" then moves nothing), so they are
    // refused here, before anything runs or is put up for approval.
    const known = sc.data.allInputs || [];
    const unknown = known.length ? Object.keys(a).filter((k) => known.indexOf(k) < 0) : [];
    if (unknown.length) return fail(slug + " has no input called " + unknown.join(", ") + ". Its inputs are: " + known.slice(0, 40).join(", ") + ". Use exactly these names.", false, "bad_args");
    if (hubSlug(slug)) { const bad = hub.validate(slug, a); if (bad) return fail(bad, false, "bad_args"); }
    let t = o.tiers.classify({ slug, toolkit: sc.data.toolkit, tags: sc.data.tags }, a, { untrusted: !!opts.untrusted });
    if (sc.data.hub && /Composio marks/.test(t.reason)) t = Object.assign({}, t, { reason: t.tier === "red" ? "Atlas Hub marks it as needing approval" : "Atlas Hub marks it read-only" });
    // A Hub connector's own tier is a floor: rules and overrides can raise it, never lower it.
    if (sc.data.declaredTier && o.tiers.rank(sc.data.declaredTier) > o.tiers.rank(t.tier)) t = { tier: sc.data.declaredTier, reason: sc.data.declaredTier === "red" ? "Atlas Hub marks it as needing approval" : "Atlas Hub marks it as a change", slug };
    const meta = { tier: t.tier, tierReason: t.reason, toolkit: sc.data.toolkit, toolName: sc.data.name };
    if (opts.maxTier && o.tiers.rank(t.tier) > o.tiers.rank(opts.maxTier)) { note({ kind: "refused", slug, tier: t.tier, ok: false, code: "tier_blocked", source: opts.source, tickId: opts.tickId, args: a, error: "above " + opts.maxTier }); return Object.assign(fail("That is a " + t.tier.toUpperCase() + " action (" + t.reason + "), which isn't allowed here.", false, "tier_blocked"), meta); }
    // opts.forceApproval: never run now, whatever the tier; make an approval the person confirms (used where a screen of
    // Atlas's own shows the exact count first, like the Email clean-up tab).
    // The Trust Protocol (trust.js): which kind of action this is, and whether it may run now. Raising after untrusted content doesn't
    // change the kind. The person's own taps (source "user") are never gated.
    let kind = "", card = "", guests = false;
    if (o.trust && opts.source !== "user" && t.tier !== "green") {
      let base = t; if (opts.untrusted && t.tier === "red") { base = o.tiers.classify({ slug, toolkit: sc.data.toolkit, tags: sc.data.tags }, a, { untrusted: false }); if (sc.data.declaredTier && o.tiers.rank(sc.data.declaredTier) > o.tiers.rank(base.tier)) base = { tier: sc.data.declaredTier, reason: "" }; }
      kind = o.trust.kindOf({ slug, toolkit: sc.data.toolkit, tier: base.tier, reason: base.reason, self: !!opts.self });
      if (hubSlug(slug) && sc.data.toolkit === "googlecalendar" && base.tier === "yellow" && a.event_id) { // guests are emailed about a change, so it involves other people
        const cur = await run("GOOGLECALENDAR_GET_EVENT", Object.assign({ event_id: a.event_id }, a.calendar_id ? { calendar_id: a.calendar_id } : {}), true).catch(() => null);
        if (!cur || !cur.ok || o.trust.hasGuests(cur.data)) { guests = true; kind = "people"; }
      }
      if (t.tier === "yellow") card = guests ? "it may email the other people on that event" : o.trust.why(kind, { outside: !!(opts.outside || opts.untrusted), self: !!opts.self, from: opts.from });
    }
    if (card) t = Object.assign({}, t, { reason: card });
    meta.kind = kind; meta.tierReason = t.reason;
    if (t.tier === "red" || card || opts.forceApproval) {
      const id = require("crypto").randomBytes(8).toString("hex");
      const target = await previewTarget(slug, sc.data, a).catch(() => null);
      // A copy: nothing that holds the returned object can change what runs after the person approves.
      approvals[id] = { slug, args: JSON.parse(JSON.stringify(a)), toolkit: sc.data.toolkit, name: sc.data.name, reason: t.reason, target, created: Date.now(), used: false };
      saveApprovals();
      note({ kind: "approval", slug, tier: t.tier, ok: true, code: "needs_approval", source: opts.source, tickId: opts.tickId, args: a });
      return Object.assign(fail("This needs a yes first (" + t.reason + "), so it needs the person's approval before it can run. Nothing has happened yet.", false, "needs_approval"), meta, { approval: { id, slug, args: a, toolkit: sc.data.toolkit, name: sc.data.name, reason: t.reason, target } });
    }
    const viaHub = hubSlug(slug), lim = viaHub ? Object.assign({}, opts, { hub: true }) : opts;
    const why = blocked(lim);
    if (why) { U.refused(); note({ kind: "refused", slug, tier: t.tier, ok: false, code: "limit", source: opts.source, tickId: opts.tickId, args: a, error: why }); return Object.assign(fail(why, false, "limit"), meta); }
    const t0 = Date.now();
    if (U) U.count(lim);
    const out = await run(slug, a, t.tier === "green");
    note({ kind: "run", slug, tier: t.tier, ok: out.ok, code: out.code, ms: Date.now() - t0, source: opts.source, tickId: opts.tickId, args: a, error: out.error, via: viaHub ? "hub" : "composio" });
    return Object.assign(out, meta);
  }
  // What a RED action would affect, so the approval can show a real title instead of an opaque id. Generic: for
  // SERVICE_DELETE_TASK(task_id) it tries the service's read tools named like GET_TASK / TASK_GET / GET_TASKS / TASKS_GET,
  // uses one only if it is GREEN and needs no inputs beyond the ids already given, and keeps a few identifying fields.
  // Returns { found: true, summary } / { found: false, summary } (the id matches nothing: a warning sign) / null (no way to tell).
  async function previewTarget(slug, sc, a) {
    const idKeys = Object.keys(a).filter((k) => /(?:^|_)(?:id|number)$|Id$/.test(k) && (typeof a[k] === "string" || typeof a[k] === "number"));
    if (!idKeys.length) return null;
    const TS = o.tierSettings(), V = new Set([].concat(TS.red || [], TS.yellow || []).map((x) => String(x).toUpperCase()));
    const ws = o.tiers.words(slug, sc.toolkit), verbAt = ws.findIndex((w) => V.has(w));
    const noun = ws.filter((w, i) => i !== verbAt && !/^V\d+$|^\d+$/.test(w));
    if (!noun.length) return null;
    const pre = sc.toolkit.toUpperCase() + "_", n = noun.join("_"), n2 = noun.slice(0, -1).concat(noun[noun.length - 1] + "S").join("_");
    const cands = Array.from(new Set(["GET_" + n, n + "_GET", "GET_" + n2, n2 + "_GET", "FETCH_" + n])).map((x) => pre + x);
    for (const c of cands) {
      const s2 = await schemaCached(c);
      if (!s2.ok) continue;
      if (o.tiers.classify({ slug: c, toolkit: sc.toolkit, tags: s2.data.tags }).tier !== "green") continue;
      if ((s2.data.required || []).some((k) => !(k in a))) continue;
      const args2 = {}; Object.keys(s2.data.inputs || {}).forEach((k) => { if (k in a) args2[k] = a[k]; });
      const r = await run(c, args2, true);
      if (!r.ok) return { found: false, via: c, summary: "Looking it up failed: " + short(r.error, 160) + " (the id may be wrong)" };
      const KEY = /^(?:id|content|title|name|summary|subject|description|due|start|end|from|to|project_id|status)$/i, pick = {};
      (function grab(v, depth) { if (!v || typeof v !== "object" || depth > 2) return; Object.keys(v).forEach((k) => { if (KEY.test(k) && v[k] != null && v[k] !== "" && typeof v[k] !== "object" && !(k in pick)) pick[k] = short(v[k], 120); else if (typeof v[k] === "object") grab(v[k], depth + 1); }); })(r.data, 0);
      if (!Object.keys(pick).length) return { found: false, via: c, summary: "Nothing was found for that id." };
      return { found: true, via: c, summary: Object.keys(pick).slice(0, 6).map((k) => k + ": " + pick[k]).join(", ") };
    }
    return null;
  }
  async function run(slug, a, readOnly) {
    if (hubSlug(slug)) {
      let out = await hubTimed(() => hub.run(slug, a));
      // Reads only, and only network trouble, are tried again (never a change: it might already have happened).
      for (let i = 0; readOnly && !out.ok && out.retryable && out.code !== "rate_limited" && i < S().readRetries; i++) { await sleep(600 * (i + 1) * (i + 1) + 400); out = await hubTimed(() => hub.run(slug, a)); }
      if (out.ok) lastError = null; else lastError = out.error;
      return out;
    }
    return guarded(async (s, signal) => {
      const r = await s.execute(slug, a, {}, { signal });
      if (r.resultType === "completed") return result(true, r.data == null ? {} : r.data);
      if (r.resultType === "blocked") return fail("Composio blocked that call" + (r.error ? ": " + short(scrub(r.error), 160) : "."), false, "blocked");
      return explain(new Error(r.error || "The tool failed without saying why."));
    }, { retries: readOnly ? S().readRetries : 0 });
  }
  // The person approved: run exactly what was stored, once, if it hasn't expired.
  async function runApproved(id) {
    const ap = approvals[String(id || "")];
    if (!ap) return fail("That approval isn't known (it may be older than a week).", false, "no_approval");
    if (ap.used) return fail("That approval was already used.", false, "approval_used");
    if (Date.now() - ap.created > apprMs()) { ap.used = true; ap.outcome = "expired"; saveApprovals(); return fail("That approval request expired. Ask Atlas again if you still want it.", false, "approval_expired"); }
    ap.used = true; ap.outcome = "approved"; ap.answered = Date.now(); saveApprovals();
    // The person approved this exact action, so the daily limits count it but never stop it.
    const t0 = Date.now();
    if (U) U.count({ source: "approved", hub: hubSlug(ap.slug) });
    const out = await run(ap.slug, ap.args, false);
    note({ kind: "run", slug: ap.slug, tier: "red", ok: out.ok, code: out.code, ms: Date.now() - t0, source: "approved", args: ap.args, error: out.error, via: hubSlug(ap.slug) ? "hub" : "composio" });
    ap.result = out.ok ? "done" : out.error; saveApprovals();
    return Object.assign(out, { tier: "red", toolkit: ap.toolkit, toolName: ap.name, slug: ap.slug });
  }
  function cancelApproval(id) { const ap = approvals[String(id || "")]; if (ap && !ap.used) { ap.used = true; ap.outcome = "declined"; ap.answered = Date.now(); saveApprovals(); } }
  function approvalInfo(id) { const ap = approvals[String(id || "")]; return ap ? { slug: ap.slug, args: ap.args, toolkit: ap.toolkit, name: ap.name, reason: ap.reason, created: ap.created, used: ap.used, outcome: ap.outcome || null } : null; }
  // The tier a tool would get, for showing in find_tools (tags are used when the schema is already cached).
  function tierOf(slug, toolkit, args, ctx) {
    const hit = schemaCache.get(String(slug).toUpperCase()), raw = hubSlug(slug) ? hub.rawTool(slug) : null;
    const t = o.tiers.classify({ slug, toolkit, tags: raw ? raw.tags : hit ? hit.res.data.tags : null }, args, ctx);
    return raw && o.tiers.rank(raw.tier) > o.tiers.rank(t.tier) ? { tier: raw.tier, reason: raw.tier === "red" ? "Atlas Hub marks it as needing approval" : "Atlas Hub marks it as a change", slug: t.slug } : t;
  }
  // The same, after fetching the tool's tags if they aren't cached yet (so a read-only tool is never shown as red).
  async function tierOfFresh(slug, toolkit) { await schemaCached(String(slug).toUpperCase()).catch(() => null); return tierOf(slug, toolkit); }

  // Every tool of one service, with its tier (for checking the rules and for browsing).
  async function listTools(toolkit, limit) {
    toolkit = String(toolkit || "").trim().toLowerCase();
    if (hubTk(toolkit)) return result(true, hub.listTools(toolkit).map((t) => ({ slug: t.slug, name: t.name, tags: t.tags, description: short(t.description, 160), tier: tierOf(t.slug, toolkit) })));
    return guarded(async (s, signal) => {
      const list = await client.tools.getRawComposioTools({ toolkits: [toolkit], limit: Math.min(500, limit || 300) }, undefined, { signal });
      const items = Array.isArray(list) ? list : (list && list.items) || [];
      return result(true, items.map((t) => ({ slug: t.slug, name: t.name, tags: Array.isArray(t.tags) ? t.tags : [], description: short(t.description, 160), tier: o.tiers.classify({ slug: t.slug, toolkit, tags: Array.isArray(t.tags) ? t.tags : [] }) })));
    });
  }

  async function listConnections() {
    if (!hub) return listConnectionsComposio();
    const mine = hub.connections();
    if (!o.apiKey()) return result(true, mine);
    const r = await listConnectionsComposio();
    return r.ok ? result(true, r.data.filter((c) => !hubTk(c.toolkit)).concat(mine)) : r;
  }
  async function listConnectionsComposio() {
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
    if (hubTk(toolkit)) {
      try { const c = await hub.connect(toolkit); return c.url ? result(true, { toolkit, url: c.url, requestId: null, hub: true }) : fail("Paste the " + c.paste.replace(/_/g, " ") + " in the Atlas Hub part of Connections on the PC.", false, "needs_secret"); }
      catch (e) { return fail(e.message, false, "no_link"); }
    }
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
    if (hub && hub.info(slug) && (hubTk(slug) || !o.apiKey())) return result(true, hub.info(slug));
    return guarded(async (s, signal) => {
      const t = await client.toolkits.get(slug, { signal });
      const m = (t && t.meta) || {};
      return result(true, { slug: t.slug || slug, name: t.name || slug, description: short(m.description, 300), toolsCount: m.toolsCount || 0, categories: (m.categories || []).map((c) => c.name).slice(0, 4) });
    });
  }

  // configured: Composio has a key, or at least one service is signed in on Atlas Hub.
  function status() { return { configured: !!o.apiKey() || !!(hub && hub.anyActive()), composio: !!o.apiKey(), hub: !!hub, started: !!session, lastError, userId: S().userId, usage: U ? U.stats() : null }; }
  // Called when a service switches between Composio and the Hub, so no stale schema or search answer is used.
  function clearCache() { searchCache.clear(); schemaCache.clear(); }

  return { scrub, listToolkits, searchTools, getToolSchema, execute, runApproved, cancelApproval, approvalInfo, tierOf, tierOfFresh, listTools, listConnections, connect, toolkitInfo, status, clearCache, _explain: explain, _trimSchema: trimSchema };
};
