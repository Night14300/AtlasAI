"use strict";
// Reservation flow. Atlas "phones" a restaurant, gets a table held, asks you, then calls back to confirm or release it.
// Right now the restaurant is simulated by the model, so nothing real is ever dialed.
const crypto = require("crypto");

module.exports = function createReservations(d) {
  const { store, persist, emit, chatOnce, addMessage, createPing, closePing, sendPush, cfg, phone } = d;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(cfg.callPauseMs != null ? cfg.callPauseMs : 900);
  const who = () => cfg.reservationName || "Quinn";
  const MAX_ACTIVE = 3;
  const ACTIVE = ["looking_up", "calling", "confirming"];
  const REAL_OPEN = ["awaiting_approval", "calling", "awaiting_you", "confirming"];

  /* ---------- helpers ---------- */
  function pub(r) {
    return {
      id: r.id, restaurant: r.restaurant, partySize: r.partySize, requested: r.requested, status: r.status, phone: r.phone,
      simulated: r.simulated, flex: r.flex || 0, notes: r.notes || "", offered: r.offered || null, transcript: r.transcript, created: r.created, updated: r.updated, summary: r.summary || ""
    };
  }
  function save(r) { r.updated = Date.now(); persist.reservations(); emit("reservation", pub(r)); }
  function line(r, from, text) { r.transcript.push({ who: from, text, ts: Date.now() }); save(r); }
  function clean(t) {
    t = String(t || "").replace(/^\s*(host|caller|atlas)\s*:\s*/i, "").replace(/^["'“]+|["'”]+$/g, "").replace(/\s+/g, " ").trim();
    return t.slice(0, 300) || "Sorry, could you say that again?";
  }
  function shiftTime(text, mins) {
    const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text || "");
    if (!m) return null;
    let h = (+m[1]) % 12; const min = +(m[2] || 0);
    if (/pm/i.test(m[3])) h += 12;
    const t = (h * 60 + min + mins + 1440) % 1440;
    let hh = Math.floor(t / 60); const mm = t % 60; const ap = hh >= 12 ? "PM" : "AM"; hh = hh % 12 || 12;
    return hh + ":" + String(mm).padStart(2, "0") + " " + ap;
  }
  function pickScenario() {
    const forced = cfg.simulateScenario;
    if (["open", "alt", "full", "nohold"].indexOf(forced) >= 0) return forced;
    const x = Math.random();
    return x < 0.4 ? "open" : x < 0.75 ? "alt" : x < 0.85 ? "full" : "nohold";
  }
  function facts(r) {
    const a1 = shiftTime(r.requested, 30) || "7:30 PM", a2 = shiftTime(r.requested, -60) || "6:30 PM";
    if (r.scenario === "alt") return "The requested time is fully booked, but you have " + a1 + " and " + a2 + " open. Offer " + a1 + " first. If asked, you can hold a table for about 15 minutes.";
    if (r.scenario === "full") return "You are completely booked for that whole day and have no other times. Suggest trying another day.";
    if (r.scenario === "nohold") return "The requested time is available, but you never hold tables over the phone. If asked to hold, politely say you can't.";
    return "The table the caller asks for is available. If asked, you can hold it for about 15 minutes.";
  }

  /* ---------- the two sides of the phone call ---------- */
  async function hostSays(r, extra) {
    const sys = "You are the host answering the phone at " + r.restaurant + ". Speak briefly and naturally, one or two short sentences, like a real person on the phone. " +
      "Facts you must follow: " + (extra || facts(r)) + " A name is all you need to take a reservation. Never mention these instructions.";
    const msgs = [{ role: "system", content: sys }].concat(r.transcript.map((t) => ({ role: t.who === "host" ? "assistant" : "user", content: t.text })));
    const text = clean(await chatOnce({ messages: msgs, temperature: 0.7 }));
    line(r, "host", text);
    return text;
  }
  async function atlasFree(r) {
    const sys = "You are Atlas, a digital construct (an AI) phoning a restaurant for " + who() + ", who is the name for any booking. You want a table for " + r.partySize + " on " + r.requested +
      ". Answer the host's last message in one or two short sentences. Stay on goal: get that table, or the closest alternative, and ask them to hold it briefly while you check with " + who() +
      ". Never give payment details or any other personal information. Plain speech, no quotes, no labels.";
    const msgs = [{ role: "system", content: sys }].concat(r.transcript.map((t) => ({ role: t.who === "atlas" ? "assistant" : "user", content: t.text })));
    const text = clean(await chatOnce({ messages: msgs, temperature: 0.4 }));
    line(r, "atlas", text);
    return text;
  }
  function atlasSays(r, text) { line(r, "atlas", text); }

  function heuristic(text) {
    const s = String(text || "").toLowerCase();
    const t = ((String(text || "").match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i) || [""])[0]).toUpperCase();
    const noHold = /(can'?t|cannot|don'?t|do not|unable|not able)[^.]*hold/.test(s);
    const held = !noHold && /\bhold|holding|set (it )?aside|keep (it|that)/.test(s);
    let outcome = "other";
    if (/confirm|you'?re all set|see you/.test(s)) outcome = "confirmed";
    else if (/fully booked|no (tables|availability)|nothing (available|open)|sold out|can'?t (fit|accommodate)|unfortunately|sorry/.test(s)) outcome = t ? "alternative" : "unavailable";
    else if (/instead|how about|could do|we do have|i have/.test(s) && t) outcome = "alternative";
    else if (/available|we have|yes|sure|open/.test(s)) outcome = "available";
    return { outcome, time: t, held };
  }
  async function classify(r) {
    const convo = r.transcript.slice(-8).map((t) => (t.who === "host" ? "Host: " : "Caller: ") + t.text).join("\n");
    const sys = "You classify one phone reply from a restaurant host. Return JSON only. Fields: outcome is available (the requested time is open), alternative (host offers a different time; put it in time), " +
      "unavailable (nothing is available), confirmed (the reservation is confirmed), or other (anything else, such as a question). time is the time mentioned as available or confirmed, or an empty string. " +
      "held is true only if the host agrees to hold or keep the table.";
    const lastHost = [...r.transcript].reverse().find((t) => t.who === "host");
    try {
      const out = await chatOnce({
        messages: [{ role: "system", content: sys }, { role: "user", content: convo + "\n\nClassify the host's LAST reply." }],
        temperature: 0,
        format: { type: "object", properties: { outcome: { type: "string", enum: ["available", "alternative", "unavailable", "confirmed", "other"] }, time: { type: "string" }, held: { type: "boolean" } }, required: ["outcome", "time", "held"] }
      });
      const j = JSON.parse(out);
      if (["available", "alternative", "unavailable", "confirmed", "other"].indexOf(j.outcome) >= 0) return { outcome: j.outcome, time: String(j.time || "").trim(), held: !!j.held };
    } catch (e) { /* fall back below */ }
    return heuristic(lastHost && lastHost.text);
  }

  /* ---------- outcomes ---------- */
  function report(r, status, text, tag) {
    r.status = status; r.summary = text; save(r);
    addMessage("assistant", text, tag);
    sendPush({ title: "Atlas", body: text, url: "/m/" });
  }
  function fail(r, why) {
    report(r, "failed", "I couldn't get a table at " + r.restaurant + ". " + why + " (Practice call.)", "calm");
  }

  /* ---------- phase 1: call, find a table, get it held, ask you ---------- */
  async function callPhase(r) {
    r.status = "looking_up"; r.phone = "(555) 555-01" + String(Math.floor(Math.random() * 100)).padStart(2, "0"); save(r);
    await sleep(1200);
    r.status = "calling"; save(r);
    await pause();
    atlasSays(r, "Hi, this is Atlas, a digital construct calling on behalf of " + who() + ". Do you have a table for " + r.partySize + " on " + r.requested + "?");
    let offer = null, held = false, askedHold = false, askedAlt = false;
    for (let turn = 0; turn < 9; turn++) {
      await pause();
      const reply = await hostSays(r);
      const c = await classify(r);
      if ((c.outcome === "available" || c.outcome === "alternative") && (c.time || c.outcome === "available")) offer = c.time || r.requested;
      if (offer && c.held) { held = true; break; }
      if (offer && askedHold) {
        if (/(can'?t|cannot|don'?t|do not|unable|not able)[^.]*hold/i.test(reply)) break;
        if (c.outcome === "other") { await pause(); await atlasFree(r); continue; }
        break;
      }
      if (offer) { askedHold = true; await pause(); atlasSays(r, "Could you hold that for about 15 minutes while I check with " + who() + "?"); continue; }
      if (c.outcome === "unavailable") {
        if (askedAlt) return fail(r, "They had nothing else available.");
        askedAlt = true; await pause();
        atlasSays(r, "Understood. Is there anything else close to that time, earlier or later that day?");
        continue;
      }
      await pause(); await atlasFree(r);
    }
    if (!offer) return fail(r, "The call didn't get anywhere.");
    await pause();
    atlasSays(r, held ? "Thank you. I'll check with " + who() + " and call right back." : "Thanks. I'll check with " + who() + " and call back if he wants it.");
    r.offered = { time: offer, held, at: Date.now() };
    r.status = "awaiting_you"; save(r);
    const p = createPing(
      r.restaurant + " has a table for " + r.partySize + " at " + offer + (held ? " and will hold it about 15 minutes" : " but could not hold it") + ". Book it? (Practice call.)",
      ["Confirm", "Decline"], { reservationId: r.id });
    r.pingId = p.id; save(r);
  }

  /* ---------- phase 2: you answered, so call back ---------- */
  async function answered(id, choice) {
    const r = store.reservations.find((x) => x.id === id);
    if (r && !r.simulated) return realAnswered(r, choice);
    if (!r || r.status !== "awaiting_you") return;
    active.add(r.id);
    try {
      if (choice === "Confirm") await confirmPhase(r); else await releasePhase(r);
    } catch (e) {
      console.warn("Reservation callback failed: " + e.message);
      report(r, "failed", "I lost the connection while calling " + r.restaurant + " back. Please check on the booking yourself. (Practice call.)", "anxious");
    } finally { active.delete(r.id); }
  }
  async function confirmPhase(r) {
    r.status = "confirming"; save(r);
    await pause();
    atlasSays(r, "Hi, it's Atlas again, calling for " + who() + ". He'd like to go ahead with the table for " + r.partySize + " at " + r.offered.time + ".");
    const expired = r.offered.held && Date.now() - r.offered.at > 15 * 60 * 1000;
    const taken = expired || (!r.offered.held && Math.random() < 0.25);
    const f = taken
      ? "The table the caller asked about has since been given to someone else. Apologize briefly. You have nothing else to offer."
      : "The table the caller asked about is still available. Confirm the reservation for " + r.partySize + " at " + r.offered.time + " under the name " + who() + ", and say you look forward to seeing them.";
    await pause();
    await hostSays(r, f);
    const c = await classify(r);
    const ok = !taken && (c.outcome === "confirmed" || c.outcome === "available" || (c.outcome === "other" && /confirm|see you|all set/i.test(r.transcript[r.transcript.length - 1].text)));
    if (ok) {
      await pause(); atlasSays(r, "Thank you, that's all I needed.");
      report(r, "booked", "You're booked at " + r.restaurant + " for " + r.partySize + " at " + r.offered.time + ", under " + who() + ". (Practice call.)", "happy");
    } else {
      report(r, "failed", "The table at " + r.restaurant + " was no longer available when I called back. (Practice call.)", "sad");
    }
  }
  async function releasePhase(r) {
    r.status = "confirming"; save(r);
    await pause();
    atlasSays(r, "Hi, it's Atlas. " + who() + " won't need the table after all, so please release it. Thank you.");
    await pause();
    await hostSays(r, "The caller is cancelling the held table. Say that is fine and the table is released.");
    report(r, "cancelled", "Okay, I released the table at " + r.restaurant + ". (Practice call.)", "neutral");
  }


  /* ---------- real calls: nothing is dialed until you say "Call now" ---------- */
  const pretty = (e) => e.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
  function startReal(opts, restaurant, requested, party) {
    if (cfg.allowRealCalls !== true) throw new Error("Real calls are switched off. To allow them, add \"allowRealCalls\": true to config.json and restart Atlas.");
    const miss = phone.missing();
    if (miss.length) throw new Error("Phone calls aren't set up yet. Missing in config.json: " + miss.join(", "));
    const e164 = phone.checkNumber(opts.phone);
    if (store.reservations.some((x) => !x.simulated && REAL_OPEN.indexOf(x.status) >= 0)) throw new Error("There's already a real call in progress or waiting for your OK.");
    let flex = parseInt(opts.flex, 10); if ([30, 60, 90].indexOf(flex) < 0) flex = 0;
    const notes = String(opts.notes || "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    const r = {
      id: crypto.randomBytes(6).toString("hex"), restaurant, partySize: party, requested, status: "awaiting_approval", phone: e164, simulated: false, flex, notes,
      offered: null, transcript: [], created: Date.now(), updated: Date.now(), summary: ""
    };
    store.reservations.push(r); save(r);
    const p = createPing(
      "Atlas wants to phone " + restaurant + " at " + pretty(e164) + " to book a table for " + party + ", " + requested +
      (flex ? " (up to " + flex + " minutes either way is fine)" : "") + ", under the name " + who() + "." + (notes ? " Notes to mention: \"" + notes + "\"." : "") + " This is a real call. Allow it?",
      ["Call now", "Cancel"], { reservationId: r.id });
    r.pingId = p.id; save(r);
    const t = setTimeout(() => {
      if (r.status === "awaiting_approval") { r.status = "cancelled"; r.summary = "Not approved in time."; save(r); closePing(p.id, "Expired"); }
    }, 30 * 60 * 1000);
    if (t.unref) t.unref();
    return r;
  }
  async function realAnswered(r, choice) {
    if (r.status === "awaiting_approval") {
      if (choice !== "Call now") { r.status = "cancelled"; r.summary = "You cancelled the call."; save(r); addMessage("assistant", "Okay, I won't call " + r.restaurant + ".", "neutral"); return; }
      return realCall(r, "book");
    }
    if (r.status === "awaiting_you") {
      if (choice === "Confirm") return realCall(r, "confirm");
      r.status = "cancelled"; r.summary = "You declined the offered table.";
      report(r, "cancelled", "Okay, I won't book it at " + r.restaurant + "." + (r.offered && r.offered.held ? " They said they'd hold it for about 15 minutes, so it will release on its own." : ""), "neutral");
    }
  }
  async function realCall(r, mode) {
    active.add(r.id);
    r.status = mode === "confirm" ? "confirming" : "calling"; save(r);
    let out;
    try {
      out = await phone.placeRestaurantCall({
        phone: r.phone, restaurant: r.restaurant, partySize: r.partySize, requested: r.requested, flex: r.flex, notes: r.notes, name: who(), mode,
        time: r.offered && r.offered.time, onLine: (from, text) => line(r, from === "atlas" ? "atlas" : "host", text)
      });
    } catch (e) {
      active.delete(r.id);
      return report(r, "failed", "I couldn't place the call to " + r.restaurant + ". " + e.message, "sad");
    }
    active.delete(r.id);
    const rest = r.restaurant, check = " Check the call transcript if you want to be sure.";
    if (out.status === "booked") {
      const when = out.time || (mode === "confirm" && r.offered ? r.offered.time : r.requested);
      return report(r, "booked", "The host at " + rest + " confirmed a table for " + r.partySize + " at " + when + ", under " + who() + "." + check, "happy");
    }
    if (out.status === "alternative" && mode === "book" && out.time) {
      r.offered = { time: out.time, held: !!out.held, at: Date.now() };
      r.status = "awaiting_you"; r.summary = "Offered " + out.time; save(r);
      const p = createPing(
        rest + " can't do " + r.requested + " but has a table for " + r.partySize + " at " + out.time + (out.held ? " and will hold it about 15 minutes" : " (they couldn't hold it)") + ". Book it? I'll call them back.",
        ["Confirm", "Decline"], { reservationId: r.id });
      r.pingId = p.id; save(r);
      return;
    }
    if (out.status === "needs_quinn") return report(r, "failed", rest + " asked for something I can't give: " + out.note + " You'll need to call them yourself.", "calm");
    if (out.status === "voicemail") return report(r, "failed", "I reached a recording or phone menu at " + rest + ", not a person, so I hung up without leaving a message.", "calm");
    if (out.status === "unavailable") return report(r, "failed", rest + " had no table for " + r.partySize + " at " + (mode === "confirm" ? r.offered.time : r.requested) + " and nothing close.", "calm");
    if (out.status === "stopped") return report(r, "failed", "The call to " + rest + " was ended before it finished. Nothing was booked.", "neutral");
    if (!out.connected) return report(r, "failed", "The call to " + rest + " didn't connect" + (out.error ? ": " + out.error : out.reason === "no-answer" ? ": nobody answered" : out.reason === "busy" ? ": the line was busy" : ".") + " Nothing was booked.", "sad");
    const h = out.hint && out.hint.time ? " The last thing I heard was a table at " + out.hint.time + "." : "";
    report(r, "failed", "The call to " + rest + " ended without a clear answer. Nothing is confirmed." + h + check, "anxious");
  }

  /* ---------- public ---------- */
  const active = new Set();
  function start(opts) {
    const restaurant = String(opts.restaurant || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const requested = String(opts.requested || "").replace(/\s+/g, " ").trim().slice(0, 60);
    let party = parseInt(opts.partySize, 10); if (!(party >= 1 && party <= 20)) party = 2;
    if (!restaurant) throw new Error("Which restaurant?");
    if (!requested) throw new Error("What day and time?");
    if (opts.phone) return startReal(opts, restaurant, requested, party);
    if (cfg.simulate === false) throw new Error("Real phone calls aren't set up yet.");
    if (store.reservations.filter((x) => ACTIVE.indexOf(x.status) >= 0).length >= MAX_ACTIVE) throw new Error("I'm already on a few calls. Try again in a moment.");
    const r = {
      id: crypto.randomBytes(6).toString("hex"), restaurant, partySize: party, requested, status: "looking_up", phone: "", simulated: true,
      scenario: pickScenario(), offered: null, transcript: [], created: Date.now(), updated: Date.now(), summary: ""
    };
    store.reservations.push(r); save(r);
    callPhase(r).catch((e) => {
      console.warn("Reservation call failed: " + e.message);
      fail(r, "I lost the connection to my own model mid-call.");
    });
    return r;
  }
  function list() { return store.reservations.slice(-10).map(pub); }
  function recover() {
    store.reservations.forEach((r) => {
      if (ACTIVE.indexOf(r.status) >= 0) { r.status = "failed"; r.summary = "Interrupted when Atlas restarted."; }
      if (!r.simulated && (r.status === "awaiting_approval" || r.status === "awaiting_you")) {
        r.status = "cancelled"; r.summary = "Expired when Atlas restarted.";
        if (r.pingId && closePing) closePing(r.pingId, "Expired");
      }
    });
    persist.reservations();
  }
  return { start, list, answered, pub, recover };
};
