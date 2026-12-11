"use strict";
/*
  Atlas settings: everything tunable lives in one file, atlas-settings.json, next to server.js.
  It holds no secrets (API keys stay in config.json or environment variables).

  - On first start the file is written with every setting and its default, so it is easy to read and edit.
  - Settings added in later versions are filled in with their defaults; values you changed are kept.
  - If the file is not valid JSON, Atlas uses the defaults and leaves your file alone so you can fix it.
*/
const fs = require("fs");

const DEFAULTS = {
  composio: {
    userId: "atlas-quinn",        // the one Composio user id every connection belongs to
    timeoutMs: 20000,             // how long one Composio request may take
    readRetries: 2,               // extra tries for READ-ONLY calls after a network failure (never for changes)
    searchLimit: 6,               // most tools returned by one find_tools search
    searchCacheSeconds: 120,      // how long the same search is answered from memory
    schemaCacheMinutes: 10,       // how long a tool's schema is kept before asking Composio again
    refreshMinutes: 15,           // how often Atlas re-asks Composio what is connected (also on start)
    maxResultChars: 6000,         // longest tool result handed to the model (bigger ones are shortened)
    pinnedTools: []               // tool slugs offered directly every turn, max 8 (empty = off)
  },
  // TEMPORARY, removed in Step 5: which services still use Atlas's old built-in code ("legacy") and which go
  // through Composio ("composio"). Each one is switched only after the side-by-side comparison on real data.
  integrations: { todoist: "legacy", googlecalendar: "legacy", gmail: "legacy" }
};

function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }
// Defaults fill every gap; a value of the right type from the file wins. Unknown keys in the file are kept.
function merge(def, user) {
  if (!isObj(def)) return user !== undefined && typeof user === typeof def && Array.isArray(user) === Array.isArray(def) ? user : def;
  const out = {}, u = isObj(user) ? user : {};
  Object.keys(def).forEach((k) => { out[k] = merge(def[k], u[k]); });
  Object.keys(u).forEach((k) => { if (!(k in out)) out[k] = u[k]; });
  return out;
}

module.exports = function createSettings(file) {
  let cur = null, broken = false;
  function write(v) {
    try { fs.writeFileSync(file + ".tmp", JSON.stringify(v, null, 2) + "\n"); fs.renameSync(file + ".tmp", file); }
    catch (e) { console.warn("Could not save atlas-settings.json: " + e.message); }
  }
  function load() {
    let user = {}, exists = true;
    try { user = JSON.parse(fs.readFileSync(file, "utf8")); broken = false; }
    catch (e) {
      if (e.code === "ENOENT") exists = false;
      else { broken = true; console.warn("atlas-settings.json is not valid JSON (" + e.message + "). Using defaults until it is fixed; the file was not changed."); }
    }
    cur = merge(DEFAULTS, user);
    if (!broken && (!exists || JSON.stringify(cur) !== JSON.stringify(user))) write(cur);
    return cur;
  }
  load();
  return {
    get: () => cur,
    reload: load,
    broken: () => broken,
    defaults: () => JSON.parse(JSON.stringify(DEFAULTS)),
    // Change one section from the control center. Only keys that already exist, with the same type, are accepted.
    update(section, patch) {
      if (broken) throw new Error("atlas-settings.json has a mistake in it, so it can't be changed from here. Fix the file first.");
      if (!isObj(cur[section]) || !isObj(patch)) throw new Error("Unknown settings section.");
      const next = merge(cur[section], Object.assign({}, cur[section], patch));
      cur = Object.assign({}, cur, { [section]: merge(DEFAULTS[section] || next, next) });
      write(cur);
      return cur[section];
    }
  };
};
module.exports.DEFAULTS = DEFAULTS;
