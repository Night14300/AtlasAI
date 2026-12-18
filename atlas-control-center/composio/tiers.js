"use strict";
/*
  Autonomy tiers: one rule system for every action, decided here in code (the gateway enforces it; the prompt only explains it).

    GREEN   just do it          reading (LIST, GET, SEARCH, FETCH, READ, FIND)
    YELLOW  do it, then tell    reversible changes to the person's own data (CREATE, ADD, UPDATE, DRAFT, MOVE, COMPLETE ...)
    RED     needs approval      anything that sends, deletes, pays, posts, calls, texts, invites or affects anyone else
                                (SEND, DELETE, REMOVE, PAY, POST, INVITE, SHARE, FORWARD, REPLY ...)

  Anything unrecognized or ambiguous is RED. The word lists live in atlas-settings.json ("tiers"); single tools can be set in
  tier-overrides.json, which wins over every rule.

  Order of the rules:
    1. an override for the exact slug
    2. RED if a red word is in the name, Composio marks the tool destructive, it would involve other people (attendees,
       guests, sharing ...), or an argument moves something to the trash or spam
    3. YELLOW if a yellow word is in the name (raised to RED after untrusted content was read, when that setting is on)
    4. GREEN if a green word is in the name and Composio doesn't contradict it (when tags are known, readOnlyHint is required)
    5. GREEN if Composio marks the tool read-only and nothing else matched
    6. otherwise RED
*/
const fs = require("fs");

const TIERS = ["green", "yellow", "red"];
const rank = (t) => TIERS.indexOf(t);

module.exports = function createTiers(o) {
  // o.settings(): the "tiers" settings section; o.overridesFile: path to tier-overrides.json
  let ov = { at: 0, mtime: 0, map: {} };
  function overrides() {
    if (Date.now() - ov.at < 3000) return ov.map;
    ov.at = Date.now();
    try {
      const st = fs.statSync(o.overridesFile);
      if (st.mtimeMs !== ov.mtime) {
        const j = JSON.parse(fs.readFileSync(o.overridesFile, "utf8")), m = {};
        Object.keys((j && j.overrides) || {}).forEach((k) => { const t = String(j.overrides[k]).toLowerCase(); if (rank(t) >= 0) m[k.toUpperCase()] = t; });
        ov = { at: Date.now(), mtime: st.mtimeMs, map: m };
      }
    } catch (e) {
      if (e.code === "ENOENT") {
        try { fs.writeFileSync(o.overridesFile, JSON.stringify({ help: "Set a single Composio tool's tier here; it wins over every rule. Example: \"GMAIL_CREATE_EMAIL_DRAFT\": \"yellow\". Tiers: green (just do it), yellow (do it, then tell), red (needs approval).", overrides: {} }, null, 2) + "\n"); } catch (e2) { /* read-only folder */ }
      } else console.warn("tier-overrides.json could not be read (" + e.message + "); no overrides are used until it is fixed.");
      ov = { at: Date.now(), mtime: 0, map: {} };
    }
    return ov.map;
  }

  // Words of the tool name without the service prefix: GOOGLECALENDAR_CREATE_EVENT -> CREATE, EVENT.
  function words(slug, toolkit) {
    let s = String(slug || "").toUpperCase();
    const pre = String(toolkit || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (pre && s.indexOf(pre + "_") === 0) s = s.slice(pre.length + 1);
    return s.split("_").filter(Boolean);
  }
  function hasWord(ws, list) { const set = new Set((list || []).map((x) => String(x).toUpperCase())); return ws.find((w) => set.has(w)) || null; }

  function argsInvolveOthers(args, keys) {
    if (!args || typeof args !== "object") return null;
    const re = new RegExp("^(?:" + keys + ")$", "i");
    for (const k of Object.keys(args)) {
      const v = args[k];
      if (re.test(k) && v != null && v !== "" && !(Array.isArray(v) && !v.length) && v !== false) return k;
    }
    return null;
  }
  function argsTrash(args, values) {
    const re = new RegExp("\\b(?:" + values + ")\\b", "i");
    try { return re.test(JSON.stringify(args || {})); } catch (e) { return false; }
  }

  // tool: { slug, toolkit, tags?: string[] | null (null = not known) }, args: the call's arguments (optional),
  // ctx: { untrusted: true when content from other people or the web was read earlier in this task }
  function classify(tool, args, ctx) {
    const S = o.settings(), slug = String(tool.slug || "").toUpperCase(), tags = Array.isArray(tool.tags) ? tool.tags : null;
    const out = (tier, reason) => ({ tier, reason, slug });
    const ovr = overrides()[slug];
    if (ovr) return out(ovr, "set in tier-overrides.json");
    const ws = words(slug, tool.toolkit);
    // 1b. a service's own harmless words (settings tiers.toolkitYellow), unless another red word is in the name too
    const tkw = (S.toolkitYellow || {})[String(tool.toolkit || slug.split("_")[0]).toLowerCase()];
    if (tkw && hasWord(ws, tkw)) {
      const own = new Set(tkw.map((x) => String(x).toUpperCase())), other = ws.find((w) => !own.has(w) && hasWord([w], S.red));
      if (!other && !(tags && tags.indexOf("destructiveHint") >= 0) && !(ctx && ctx.untrusted && S.untrustedRaisesYellow))
        return out("yellow", "a harmless change in " + String(tool.toolkit || "this service").toLowerCase() + " (" + hasWord(ws, tkw).toLowerCase() + ")");
    }
    const red = hasWord(ws, S.red);
    if (red) return out("red", "it would " + red.toLowerCase() + " something");
    if (tags && tags.indexOf("destructiveHint") >= 0) return out("red", "Composio marks it as destructive");
    if (args) {
      const k = argsInvolveOthers(args, S.othersArgs);
      if (k) return out("red", "it involves other people (" + k + ")");
      if (argsTrash(args, S.redArgValues)) return out("red", "it would move something to the trash or spam");
    }
    // Between reading and changing, the FIRST action word decides: LIST_LABELS reads, ADD_LABEL_TO_EMAIL changes.
    const Y = new Set((S.yellow || []).map((x) => String(x).toUpperCase())), G = new Set((S.green || []).map((x) => String(x).toUpperCase()));
    const verb = ws.find((w) => Y.has(w) || G.has(w)) || null;
    const ro = tags && tags.indexOf("readOnlyHint") >= 0;
    if (verb && Y.has(verb)) {
      const sens = hasWord(ws, S.sensitive);
      if (sens) return out("red", "changing " + sens.toLowerCase() + " settings affects other people or account security");
      if (ctx && ctx.untrusted && S.untrustedRaisesYellow) return out("red", "a change after reading content from other people or the web needs approval");
      return out("yellow", "it changes your own data (" + verb.toLowerCase() + ")");
    }
    if (verb && (!tags || ro)) return out("green", "it only reads (" + verb.toLowerCase() + ")");
    if (verb) return out("red", "its name says it reads, but Composio doesn't mark it read-only");
    if (ro) return out("green", "Composio marks it read-only");
    return out("red", "it isn't recognized, so it needs approval");
  }

  const LABEL = { green: "GREEN (just does it)", yellow: "YELLOW (does it, then tells you)", red: "RED (needs your approval)" };
  return { classify, words, rank, label: (t) => LABEL[t] || t, overrides };
};
module.exports.TIERS = TIERS;
