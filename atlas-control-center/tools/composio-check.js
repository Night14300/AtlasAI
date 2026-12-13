"use strict";
/*
  Checks the Composio gateway against the real account, read-only.
    node tools/composio-check.js                 discovery + one read-only call per connected service
    node tools/composio-check.js --connect NAME  also print a sign-in link for a service (e.g. todoist)
  It prints only names, counts, statuses and the shape of results, never the content of email, events or to-dos,
  and never the API key.
*/
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const createSettings = require(path.join(root, "settings.js"));
const createGateway = require(path.join(root, "composio", "gateway.js"));
const createTiers = require(path.join(root, "composio", "tiers.js"));

let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8")); } catch (e) { /* env var may still be set */ }
const settings = createSettings(path.join(root, "atlas-settings.json"), path.join(root, "data", "atlas-settings-defaults.json"));
const tiers = createTiers({ settings: () => settings.get().tiers, overridesFile: path.join(root, "tier-overrides.json") });
const gw = createGateway({ apiKey: () => String(cfg.composioApiKey || process.env.COMPOSIO_API_KEY || "").trim(), settings: () => settings.get().composio, tiers, tierSettings: () => settings.get().tiers, dataDir: path.join(root, "data") });

const READ = /_(?:GET|LIST|FETCH|SEARCH|FIND|READ)(?:_|$)/;
const shape = (d) => {
  if (Array.isArray(d)) return "a list of " + d.length;
  if (d && typeof d === "object") {
    const parts = Object.keys(d).slice(0, 8).map((k) => k + (Array.isArray(d[k]) ? "[" + d[k].length + "]" : ""));
    return "fields: " + parts.join(", ");
  }
  return typeof d;
};
const line = (ok, name, detail) => console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " | " + detail : ""));
const t0 = () => Date.now();

(async () => {
  const tierReview = process.argv.indexOf("--tiers") >= 0;
  const want = process.argv.indexOf("--connect") >= 0 ? process.argv[process.argv.indexOf("--connect") + 1] : null;
  console.log("Composio key configured: " + (gw.status().configured ? "yes" : "no") + "; user id: " + gw.status().userId);

  let s = t0(); const tk = await gw.listToolkits();
  line(tk.ok, "list_toolkits", tk.ok ? tk.data.length + " toolkits on the first page (" + (Date.now() - s) + " ms)" : tk.code + ": " + tk.error);
  if (!tk.ok) { console.log("Stopping: the gateway can't reach Composio."); return; }
  s = t0(); const tkc = await gw.listToolkits({ connected: true, all: true });
  line(tkc.ok, "list_toolkits (connected only)", tkc.ok ? (tkc.data.map((x) => x.slug + "=" + x.status).join(", ") || "none") + " (" + (Date.now() - s) + " ms)" : tkc.code + ": " + tkc.error);

  s = t0(); const cn = await gw.listConnections();
  line(cn.ok, "list_connections", cn.ok ? (cn.data.length ? cn.data.map((c) => c.toolkit + "=" + c.state).join(", ") : "nothing connected yet") + " (" + (Date.now() - s) + " ms)" : cn.code + ": " + cn.error);

  s = t0(); const sr = await gw.searchTools("list my open to-do tasks");
  line(sr.ok && sr.data.tools.length > 0, "search_tools (to-dos)", sr.ok ? sr.data.tools.map((x) => x.slug).join(", ") + " (" + (Date.now() - s) + " ms)" : sr.code + ": " + sr.error);
  s = t0(); const sr2 = await gw.searchTools("list my open to-do tasks");
  line(sr2.ok && Date.now() - s < 50, "search cache answers a repeat at once", (Date.now() - s) + " ms");

  if (sr.ok && sr.data.tools[0]) {
    s = t0(); const sc = await gw.getToolSchema(sr.data.tools[0].slug);
    line(sc.ok, "get_tool_schema " + sr.data.tools[0].slug, sc.ok ? "required: [" + sc.data.required.join(", ") + "], inputs shown: " + Object.keys(sc.data.inputs).length + (sc.data.moreOptional ? " (+" + sc.data.moreOptional + " more)" : "") + ", tags: [" + sc.data.tags.join(", ") + "] (" + (Date.now() - s) + " ms)" : sc.code + ": " + sc.error);
  }

  const bad = await gw.execute("ATLAS_NOT_A_REAL_TOOL", {});
  line(!bad.ok && bad.code === "not_found", "unknown tool gives a plain error", bad.code + ": " + bad.error);
  const notSlug = await gw.execute("rm -rf /", {});
  line(!notSlug.ok && notSlug.code === "bad_args", "nonsense slug rejected before any request", notSlug.code);

  // One read-only call per connected service: the first search hit whose name reads and that needs no inputs.
  const connected = (cn.ok ? cn.data : []).filter((c) => c.state === "active").map((c) => c.toolkit);
  const ASK = { todoist: "list my projects", gmail: "list my most recent emails", googlecalendar: "list my calendars" };
  for (const tkName of Array.from(new Set(connected))) {
    const q = ASK[tkName] || ("list my " + tkName + " items");
    const found = await gw.searchTools(q, { toolkits: [tkName] });
    const pick = found.ok && found.data.tools.find((x) => READ.test(x.slug) && (!x.required || !x.required.length));
    if (!pick) { line(false, "read-only call for " + tkName, "no read tool without required inputs found for \"" + q + "\": " + (found.ok ? found.data.tools.map((x) => x.slug + "[" + (x.required || []).join("/") + "]").join(", ") : found.error)); continue; }
    s = t0(); const r = await gw.execute(pick.slug, {}, { readOnly: true });
    line(r.ok, "read-only call " + pick.slug, r.ok ? "returned " + shape(r.data) + " (" + (Date.now() - s) + " ms)" : r.code + ": " + r.error);
  }
  if (!connected.length) console.log("No service is connected yet, so no read-only service call was made.");

  // --tiers: every tool of every connected service with the tier the rules give it, to check the rules by eye.
  if (tierReview) for (const tkName of Array.from(new Set(connected))) {
    const all = await gw.listTools(tkName);
    if (!all.ok) { line(false, "list tools " + tkName, all.error); continue; }
    const by = { green: [], yellow: [], red: [] };
    all.data.forEach((t) => by[t.tier.tier].push(t.slug.replace(/^[A-Z0-9]+?_/, "") + (t.tier.tier === "red" ? " [" + t.tier.reason + "]" : "")));
    console.log("\n== " + tkName + ": " + all.data.length + " tools: " + by.green.length + " green, " + by.yellow.length + " yellow, " + by.red.length + " red");
    ["green", "yellow", "red"].forEach((k) => console.log("  " + k.toUpperCase() + ": " + by[k].join(", ")));
  }

  if (want) {
    const c = await gw.connect(want);
    line(c.ok, "connect " + want, c.ok ? "open this link to sign in:\n  " + c.data.url : c.code + ": " + c.error);
  }
})().catch((e) => { console.log("Unexpected crash: " + String(e && e.message).replace(/\b(?:ak|uak|oak)_[A-Za-z0-9_-]{6,}/g, "[key]")); process.exit(1); });
