"use strict";
/*
  Weather for Atlas.
  Default source: Open-Meteo (free, no key, no account). Optional: Google's Weather API (Google Maps Platform, needs an API key in
  config.json as "googleWeatherKey"). US severe-weather alerts come from the National Weather Service (free, no key).
  Everything is normalised to one shape so the rest of Atlas does not care where it came from.
*/
const http = require("http");
const https = require("https");

const STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia" };
const WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with hail" };
const GOOGLE_UNITS = { KILOMETERS_PER_HOUR: "km/h", MILES_PER_HOUR: "mph", METERS_PER_SECOND: "m/s" };

function create(o) {
  const cfg = o.cfg, settings = o.settings;
  const base = (k, d) => String(cfg[k] || d).replace(/\/+$/, "");
  const B = { meteo: () => base("weatherApiBase", "https://api.open-meteo.com/v1"), geo: () => base("geocodeApiBase", "https://geocoding-api.open-meteo.com/v1"), nws: () => base("nwsApiBase", "https://api.weather.gov"), google: () => base("googleWeatherApiBase", "https://weather.googleapis.com/v1") };
  let cache = null; // { key, at, data }

  function getJson(url, headers) {
    return new Promise((resolve, reject) => {
      let u; try { u = new URL(url); } catch (e) { return reject(new Error("Bad weather address.")); }
      const lib = u.protocol === "http:" ? http : https;
      const req = lib.get(u, { headers: Object.assign({ Accept: "application/json", "User-Agent": "Atlas-ProjectPleiades (personal assistant)" }, headers || {}), timeout: 9000 }, (res) => {
        let d = ""; res.on("data", (c) => { d += c; if (d.length > 3e6) req.destroy(new Error("Weather answer was too large.")); });
        res.on("end", () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            let m = "The weather service answered " + res.statusCode + "."; try { const j = JSON.parse(d); const e = j.error && (j.error.message || j.error); if (e) m = String(e).slice(0, 200); else if (j.reason) m = String(j.reason).slice(0, 200); } catch (e) { /* keep default */ }
            return reject(new Error(m));
          }
          try { resolve(JSON.parse(d)); } catch (e) { reject(new Error("The weather service sent something I couldn't read.")); }
        });
      });
      req.on("timeout", () => req.destroy(new Error("The weather service took too long.")));
      req.on("error", (e) => reject(e));
    });
  }

  const S = () => Object.assign({ place: "Juniper Flats, CA", lat: 35.12, lon: -118.46, units: "imperial", provider: "open-meteo", alerts: true }, settings() || {});
  const imperial = (s) => (s || S()).units !== "metric";
  const tU = (s) => (imperial(s) ? "°F" : "°C"), wU = (s) => (imperial(s) ? "mph" : "km/h");
  const rnd = (x) => (x == null || isNaN(x) ? null : Math.round(Number(x)));

  // "Juniper Flats, CA" -> best match. The geocoder wants just the city name, so the state or country part picks among the matches.
  async function geocode(text) {
    const parts = String(text || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!parts.length) throw new Error("Type a city, like \"Juniper Flats, CA\".");
    const hint = (parts[1] || "").toLowerCase(), hintFull = (STATES[(parts[1] || "").toUpperCase()] || "").toLowerCase();
    const j = await getJson(B.geo() + "/search?name=" + encodeURIComponent(parts[0]) + "&count=10&language=en&format=json");
    const r = (j && j.results) || [];
    if (!r.length) throw new Error("I couldn't find a place called \"" + text + "\".");
    const pick = r.find((x) => hint && [x.admin1, x.country, x.country_code].some((f) => f && (String(f).toLowerCase() === hint || (hintFull && String(f).toLowerCase() === hintFull)))) || r[0];
    const place = pick.name + (pick.admin1 ? ", " + (pick.country_code === "US" ? Object.keys(STATES).find((k) => STATES[k] === pick.admin1) || pick.admin1 : pick.admin1) : pick.country ? ", " + pick.country : "");
    return { place, lat: Number(pick.latitude), lon: Number(pick.longitude), tz: pick.timezone || "" };
  }

  async function fromMeteo(s) {
    const im = imperial(s);
    const q = "latitude=" + s.lat + "&longitude=" + s.lon + "&timezone=auto&forecast_days=7&forecast_hours=12" +
      "&temperature_unit=" + (im ? "fahrenheit" : "celsius") + "&wind_speed_unit=" + (im ? "mph" : "kmh") +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,is_day" +
      "&hourly=temperature_2m,precipitation_probability,weather_code,wind_gusts_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max,wind_gusts_10m_max";
    const j = await getJson(B.meteo() + "/forecast?" + q);
    if (!j || !j.current || !j.daily) throw new Error("The weather service sent an incomplete forecast.");
    const c = j.current, h = j.hourly || {}, d = j.daily;
    const hours = (h.time || []).map((t, i) => ({ time: t, temp: rnd(h.temperature_2m && h.temperature_2m[i]), pop: rnd(h.precipitation_probability && h.precipitation_probability[i]), cond: WMO[h.weather_code && h.weather_code[i]] || "", gust: rnd(h.wind_gusts_10m && h.wind_gusts_10m[i]) }))
      .filter((x) => x.time > c.time).slice(0, 12);
    const days = (d.time || []).map((t, i) => ({ date: t, hi: rnd(d.temperature_2m_max[i]), lo: rnd(d.temperature_2m_min[i]), cond: WMO[d.weather_code[i]] || "", pop: rnd(d.precipitation_probability_max && d.precipitation_probability_max[i]), sunrise: d.sunrise && d.sunrise[i], sunset: d.sunset && d.sunset[i], uv: rnd(d.uv_index_max && d.uv_index_max[i]), gust: rnd(d.wind_gusts_10m_max && d.wind_gusts_10m_max[i]) }));
    return { source: "Open-Meteo", tz: j.timezone || "", now: c.time, current: { temp: rnd(c.temperature_2m), feels: rnd(c.apparent_temperature), cond: WMO[c.weather_code] || "", humidity: rnd(c.relative_humidity_2m), wind: rnd(c.wind_speed_10m), gust: rnd(c.wind_gusts_10m), isDay: c.is_day === 1 }, hours, days };
  }

  async function fromGoogle(s) {
    const key = String(cfg.googleWeatherKey || "").trim();
    if (!key) throw new Error("Google weather needs an API key. Add \"googleWeatherKey\" to config.json, or switch the source back to Open-Meteo.");
    const im = imperial(s), loc = "key=" + encodeURIComponent(key) + "&location.latitude=" + s.lat + "&location.longitude=" + s.lon + "&unitsSystem=" + (im ? "IMPERIAL" : "METRIC");
    const [cur, dys, hrs] = await Promise.all([
      getJson(B.google() + "/currentConditions:lookup?" + loc),
      getJson(B.google() + "/forecast/days:lookup?" + loc + "&days=7"),
      getJson(B.google() + "/forecast/hours:lookup?" + loc + "&hours=12").catch(() => null)
    ]);
    const deg = (x) => rnd(x && x.degrees), spd = (x) => { if (!x || x.value == null) return null; const u = GOOGLE_UNITS[x.unit] || ""; let v = Number(x.value); if (im && u === "km/h") v *= 0.621371; if (!im && u === "mph") v *= 1.609344; return rnd(v); };
    const pad = (n) => String(n).padStart(2, "0");
    const tz = (cur.timeZone && cur.timeZone.id) || "";
    const nowLocal = (() => { try { const f = new Intl.DateTimeFormat("sv-SE", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(cur.currentTime || Date.now())); return f.replace(" ", "T"); } catch (e) { return new Date().toISOString().slice(0, 16); } })();
    const days = ((dys && dys.forecastDays) || []).map((x) => {
      const dd = x.displayDate || {}, dt = x.daytimeForecast || {};
      return { date: dd.year + "-" + pad(dd.month) + "-" + pad(dd.day), hi: deg(x.maxTemperature), lo: deg(x.minTemperature), cond: (dt.weatherCondition && dt.weatherCondition.description && dt.weatherCondition.description.text) || "", pop: rnd(dt.precipitation && dt.precipitation.probability && dt.precipitation.probability.percent), sunrise: null, sunset: null, uv: rnd(dt.uvIndex), gust: spd(dt.wind && dt.wind.gust) };
    });
    const hours = ((hrs && hrs.forecastHours) || []).map((x) => {
      const t = x.interval && x.interval.startTime; let local = "";
      try { local = new Intl.DateTimeFormat("sv-SE", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(t)).replace(" ", "T"); } catch (e) { /* skip */ }
      return { time: local, temp: deg(x.temperature), pop: rnd(x.precipitation && x.precipitation.probability && x.precipitation.probability.percent), cond: (x.weatherCondition && x.weatherCondition.description && x.weatherCondition.description.text) || "", gust: spd(x.wind && x.wind.gust) };
    }).filter((x) => x.time && x.time > nowLocal).slice(0, 12);
    return { source: "Google Weather", tz, now: nowLocal, current: { temp: deg(cur.temperature), feels: deg(cur.feelsLikeTemperature), cond: (cur.weatherCondition && cur.weatherCondition.description && cur.weatherCondition.description.text) || "", humidity: rnd(cur.relativeHumidity), wind: spd(cur.wind && cur.wind.speed), gust: spd(cur.wind && cur.wind.gust), isDay: cur.isDaytime !== false }, hours, days };
  }

  // Severe-weather alerts. US only, best effort: a failure just means "no alerts known".
  async function alerts(s) {
    try {
      const j = await getJson(B.nws() + "/alerts/active?point=" + Number(s.lat).toFixed(4) + "," + Number(s.lon).toFixed(4), { Accept: "application/geo+json" });
      return ((j && j.features) || []).map((f) => f.properties || {}).filter((p) => p.event && p.status !== "Cancelled").slice(0, 5)
        .map((p) => ({ id: String(p.id || p.event + p.ends), event: String(p.event).slice(0, 80), severity: String(p.severity || "").slice(0, 20), headline: String(p.headline || p.event).replace(/\s+/g, " ").slice(0, 240), ends: p.ends || p.expires || "" }));
    } catch (e) { return []; }
  }

  async function get(force) {
    const s = S(), key = [s.provider, s.lat, s.lon, s.units].join("|");
    if (!force && cache && cache.key === key && Date.now() - cache.at < 10 * 60000) return cache.data;
    const data = s.provider === "google" ? await fromGoogle(s) : await fromMeteo(s);
    data.place = s.place; data.units = imperial(s) ? "imperial" : "metric";
    data.alerts = await alerts(s);
    data.fetchedAt = Date.now();
    cache = { key, at: Date.now(), data };
    return data;
  }

  // ---------- plain-text rendering ----------
  const t12 = (iso) => { const m = /T(\d\d):(\d\d)/.exec(iso || ""); if (!m) return ""; let h = Number(m[1]); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return h + (m[2] === "00" ? "" : ":" + m[2]) + " " + ap; };
  const dayName = (iso, i) => { const m = /^(\d+)-(\d+)-(\d+)/.exec(iso || ""); if (!m) return ""; const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])); return (i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })); };
  function describe(w, opt) {
    opt = opt || {}; const T = w.units === "metric" ? "°C" : "°F", W = w.units === "metric" ? "km/h" : "mph", c = w.current, out = [];
    out.push("Weather for " + w.place + " (" + w.source + ", as of " + (t12(w.now) || "now") + ")");
    out.push("Now: " + c.temp + T + (c.feels != null && Math.abs(c.feels - c.temp) >= 3 ? ", feels like " + c.feels + T : "") + (c.cond ? ", " + c.cond : "") + (c.humidity != null ? ". Humidity " + c.humidity + "%" : "") + (c.wind != null ? ", wind " + c.wind + " " + W + (c.gust != null && c.gust - c.wind >= 8 ? " (gusts to " + c.gust + ")" : "") : "") + ".");
    const d0 = w.days[0];
    if (d0) out.push("Today: high " + d0.hi + T + ", low " + d0.lo + T + (d0.cond ? ", " + d0.cond : "") + (d0.pop != null ? ". Rain chance " + d0.pop + "%" : "") + (d0.uv != null ? ". UV up to " + d0.uv : "") + (d0.sunrise && d0.sunset ? ". Sunrise " + t12(d0.sunrise) + ", sunset " + t12(d0.sunset) : "") + ".");
    if (opt.hours !== false && w.hours.length) out.push("Next hours: " + w.hours.slice(0, 6).map((h) => t12(h.time) + " " + h.temp + T + (h.pop != null && h.pop >= 20 ? " (" + h.pop + "% rain)" : "")).join(", ") + ".");
    const n = Math.max(0, Math.min(6, opt.days == null ? 3 : opt.days));
    if (n > 0 && w.days.length > 1) { out.push("Coming days:"); w.days.slice(1, 1 + n).forEach((d, i) => out.push("- " + dayName(d.date, i + 1) + ": " + d.hi + "/" + d.lo + T + (d.cond ? ", " + d.cond : "") + (d.pop != null && d.pop >= 20 ? ", rain " + d.pop + "%" : ""))); }
    if (w.alerts && w.alerts.length) { out.push("Alerts:"); w.alerts.forEach((a) => out.push("- " + a.headline)); }
    return out.join("\n");
  }
  // One compact line for the morning summary: today's picture.
  function morningLines(w) {
    const T = w.units === "metric" ? "°C" : "°F", c = w.current, d0 = w.days[0], l = [];
    l.push("Now " + c.temp + T + (c.cond ? ", " + c.cond : "") + (d0 ? ". Today: high " + d0.hi + T + ", low " + d0.lo + T + (d0.cond ? ", " + d0.cond : "") + (d0.pop != null && d0.pop >= 20 ? ", " + d0.pop + "% chance of rain" : "") : ""));
    const wet = w.hours.find((h) => h.pop != null && h.pop >= 50);
    if (wet) l.push("Rain looks likely around " + t12(wet.time) + " (" + wet.pop + "%).");
    (w.alerts || []).forEach((a) => l.push("ALERT: " + a.headline));
    return l;
  }
  // Things worth a ping on their own. Each has a key so the same thing is only announced once.
  function notable(w) {
    const T = w.units === "metric" ? "°C" : "°F", im = w.units !== "metric", out = [], d0 = w.days[0], day = (w.now || "").slice(0, 10);
    (w.alerts || []).forEach((a) => out.push({ key: "alert:" + a.id, text: a.headline }));
    const cur = w.current, raining = /rain|shower|drizzle|storm|snow/i.test(cur.cond || "");
    const soon = w.hours.slice(0, 3).find((h) => h.pop != null && h.pop >= 60);
    if (soon && !raining) out.push({ key: "rain:" + day + ":" + Math.floor(Number((soon.time || "T00").slice(11, 13)) / 4), text: "Rain is likely around " + t12(soon.time) + " (" + soon.pop + "%)." });
    if (d0 && d0.hi != null && d0.hi >= (im ? 100 : 38)) out.push({ key: "heat:" + day, text: "Hot today: a high of " + d0.hi + T + "." });
    if (d0 && d0.lo != null && d0.lo <= (im ? 32 : 0)) out.push({ key: "freeze:" + day, text: "Freezing tonight: a low of " + d0.lo + T + "." });
    const g = Math.max(cur.gust || 0, ...w.hours.slice(0, 6).map((h) => h.gust || 0));
    if (g >= (im ? 45 : 72)) out.push({ key: "wind:" + day, text: "Strong wind gusts up to " + g + " " + (im ? "mph" : "km/h") + "." });
    return out;
  }

  return { get, geocode, describe, morningLines, notable, settings: S, clearCache() { cache = null; } };
}
module.exports = create;
