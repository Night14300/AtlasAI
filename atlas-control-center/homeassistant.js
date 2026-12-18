"use strict";
// Home Assistant (README 85): Atlas reads and controls your home through Home Assistant's REST API.
//  - config.json: homeAssistantUrl (like http://homeassistant.local:8123) and homeAssistantToken (a long-lived access
//    token from your Home Assistant profile). The token stays in config.json and is never shown or logged.
//  - Reading (states) is free. Lights, switches, fans, media players, scenes and scripts just happen (and are reported).
//    Locks, alarms, garage doors / covers and anything else need your approval first (settings.homeAssistant.approve).
const http = require("http"), https = require("https");

module.exports = function createHomeAssistant(o) {
  // o.cfg (config.json); o.settings() -> settings.homeAssistant
  const S = () => o.settings() || {};
  const url = () => String(o.cfg.homeAssistantUrl || "").replace(/\/+$/, "");
  const configured = () => !!(url() && o.cfg.homeAssistantToken);
  function call(method, path, body) {
    return new Promise((resolve, reject) => {
      let u; try { u = new URL(url() + path); } catch (e) { return reject(new Error("homeAssistantUrl in config.json isn't a valid address.")); }
      const data = body ? JSON.stringify(body) : null, mod = u.protocol === "https:" ? https : http;
      const req = mod.request({ hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method, timeout: 10000,
        headers: Object.assign({ Authorization: "Bearer " + o.cfg.homeAssistantToken, "Content-Type": "application/json" }, data ? { "Content-Length": Buffer.byteLength(data) } : {}) }, (res) => {
        const c = []; res.on("data", (x) => c.push(x));
        res.on("end", () => {
          const t = Buffer.concat(c).toString("utf8");
          if (res.statusCode === 401) return reject(new Error("Home Assistant rejected the token. Make a new long-lived token and put it in config.json."));
          if (res.statusCode >= 400) return reject(new Error("Home Assistant said " + res.statusCode + (t ? ": " + t.slice(0, 120) : "")));
          try { resolve(t ? JSON.parse(t) : null); } catch (e) { resolve(t); }
        });
      });
      req.on("timeout", () => req.destroy(new Error("Home Assistant took too long to answer.")));
      req.on("error", (e) => reject(new Error("Couldn't reach Home Assistant (" + (e.code || e.message) + ").")));
      if (data) req.write(data); req.end();
    });
  }
  const SHOWN = /^(light|switch|fan|media_player|climate|cover|lock|alarm_control_panel|scene|script|sensor|binary_sensor|vacuum|input_boolean|button)\./;
  async function states(filter) {
    const all = await call("GET", "/api/states");
    const f = String(filter || "").toLowerCase();
    return (all || []).filter((e) => SHOWN.test(e.entity_id) && !(e.attributes && e.attributes.hidden))
      .filter((e) => !f || e.entity_id.toLowerCase().indexOf(f) >= 0 || String((e.attributes || {}).friendly_name || "").toLowerCase().indexOf(f) >= 0)
      .map((e) => { const at = e.attributes || {}, x = { id: e.entity_id, name: at.friendly_name || e.entity_id, state: e.state, unit: at.unit_of_measurement || "" };
        // a few numbers the glasses tiles show (README 93): brightness, and a thermostat's room and target temperature
        if (Number.isFinite(at.brightness)) x.bri = Math.round(at.brightness / 2.55);
        if (Number.isFinite(at.current_temperature)) x.cur = at.current_temperature;
        if (Number.isFinite(at.temperature)) x.target = at.temperature;
        if (Number.isFinite(at.volume_level)) x.vol = Math.round(at.volume_level * 100);
        return x; });
  }
  // "yes" for things that just happen, "approve" for things that need the person's OK
  function tier(domain, service) {
    const easy = S().easy || ["light", "switch", "fan", "media_player", "scene", "script", "input_boolean", "vacuum"];
    if (easy.indexOf(domain) >= 0) return "yes";
    if (domain === "climate" && /^set_/.test(service)) return "yes";
    return "approve";
  }
  async function act(entity, service, data) {
    const domain = String(entity || "").split(".")[0], svc = String(service || "").replace(/[^a-z_]/g, "");
    if (!/^[a-z_]+\.[a-z0-9_]+$/.test(String(entity || ""))) throw new Error("That isn't a Home Assistant entity id (like light.kitchen).");
    if (!svc) throw new Error("Which action? For example turn_on, turn_off or toggle.");
    const d = Object.assign({}, data && typeof data === "object" ? data : {}, { entity_id: entity });
    await call("POST", "/api/services/" + domain + "/" + svc, d);
    return { domain, service: svc };
  }
  return { configured, states, act, tier, call };
};
