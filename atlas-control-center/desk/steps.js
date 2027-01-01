"use strict";
// What a Copilot plan may contain (README 103). The model fills in a form; this file decides what each step may be, how it reads on the
// card, and which buttons need a second yes. Anything not listed here can't be planned, whatever the model writes.
const { offLimits, MONEY, APP_BLOCK } = require("./windows"), { badUrl } = require("./chrome"), { HOME } = require("./games");
const q = (s, n) => "\"" + String(s).replace(/\s+/g, " ").trim().slice(0, n || 90) + "\"", FOUND = "{findings}";
// need: the fields a step must have. where: what must be ready for it. say: the line on the card, which always shows the exact change.
const LIVE = "for a game or anything else that needs many quick looks and presses: watch the place live and press only the arrow keys, one after another, until the goal is reached. One such step covers the whole game, never a list of single keys. text = the goal in one sentence, minutes = at most how long (20 unless they said)", liveSay = (s, place) => "Live: " + q(s.text, 200) + ". He watches " + place + " and presses the arrow keys by himself, for up to " + s.minutes + " minute" + (s.minutes === 1 ? "" : "s");
const KINDS = {
  web_open: { where: "web", need: ["url"], say: (s) => "Open " + s.url + " in Atlas's own browser", help: "open a web page in Atlas's own browser (it opens by itself); url = the full address" },
  web_research: { where: "web", need: ["text"], say: (s) => "Search the web for " + q(s.text, 160) + " and read up to " + s.pages + " page" + (s.pages === 1 ? "" : "s"), help: "search the web and read the best pages; text = the search words, pages = 1 to 5. The result is called " + FOUND },
  web_click: { where: "web", need: ["target"], say: (s) => "Click " + q(s.target) + " on the page", help: "click one thing on the open web page; target = its words on the page" },
  web_type: { where: "web", need: ["target", "text"], say: (s) => "Type into " + q(s.target) + " on the page: " + q(s.text, 4000), help: "fill one field on the open web page; target = the field, text = exactly what to type" },
  web_enter: { where: "web", need: [], say: () => "Press Enter on the page", help: "press Enter in the field just filled" },
  web_live: { where: "web", need: ["text"], say: (s) => liveSay(s, "the page in his browser") + ". If the last game there is finished, he starts a new one", help: "like app_live, but on a page in Atlas's own browser: only when the game isn't in the window in front, or they ask for his browser; open the page first with web_open, and put web_live right after it, with no searching or clicking in between. 2048 is at " + HOME },
  web_read: { where: "web", need: ["text"], say: (s) => "Read the page for " + q(s.text, 160), help: "read the open web page; text = what to look for. Adds to " + FOUND },
  doc_replace: { where: "doc", need: ["find", "text"], say: (s) => "In the Google document, change " + q(s.find, 4000) + " to " + q(s.text, 4000), help: "change words in the open Google document; find = words copied exactly from the document that appear only once (take a few words around it), text = those same words after the change" },
  doc_delete: { where: "doc", need: ["find"], say: (s) => "In the Google document, take out " + q(s.find, 4000), help: "take words, a sentence or a whole section out of the open Google document; find = all of the words to take out, copied exactly" },
  doc_insert: { where: "doc", need: ["find", "text"], say: (s) => "In the Google document, after " + q(s.find, 300) + ", add " + q(s.text, 4000), help: "add text right after some words; find = words copied exactly from the document, text = what to add" },
  doc_append: { where: "doc", need: ["text"], say: (s) => "At the end of the Google document, add " + (s.text === FOUND ? "what was found (you see it first)" : q(s.text, 4000)), help: "add text at the end of the open Google document" },
  doc_new: { where: "newdoc", need: ["target", "text"], say: (s) => "Make a new Google document called " + q(s.target) + " with " + (s.text === FOUND ? "what was found (you see it first)" : q(s.text, 4000)), help: "make a new Google document; target = title, text = what it says, or exactly " + FOUND },
  app_open: { where: "app", need: ["target"], say: (s) => "Open the program " + q(s.target), help: "open a program from the Start menu; target = its name" },
  app_click: { where: "app", need: ["target"], say: (s) => "Click " + q(s.target) + " in the program", help: "click one button, menu or item in the program's window; target = its words" },
  app_type: { where: "app", need: ["target", "text"], say: (s) => (s.add ? "Add to " : "Replace what is in ") + q(s.target) + " in the program" + (s.add ? ": " : " with ") + q(s.text, 4000), help: "type into a field of the program; target = the field, text = exactly what to type, add = true to keep what is there and put the text on a new line at the end (no keys needed), false only when everything in the field should be replaced" },
  app_live: { where: "app", need: ["text"], say: (s) => liveSay(s, "that window"), help: "in the window in front, " + LIVE + ". Use this whenever the game is already open in the window in front, and open nothing then. If they want a new game first, app_click on its New Game button comes before it" },
  app_key: { where: "app", need: ["text"], say: (s) => "Press " + s.text + " in the program", help: "press keys; text = one of: enter, tab, esc, up, down, home, end, ctrl+a, ctrl+b, ctrl+i, ctrl+u, ctrl+z, ctrl+y, ctrl+s (save), ctrl+f (find)" },
  app_replace: { where: "app", need: ["target", "find", "text"], say: (s) => "In " + q(s.target) + ", change " + q(s.find, 4000) + " to " + q(s.text, 4000), help: "change some words in a text field of the program and leave the rest alone (best for corrections; one step per place); target = the field, find = words copied exactly from it that appear only once, text = those same words after the change" },
  phone_open: { where: "phone", need: ["target"], say: (s) => "Open " + q(s.target) + " on the phone", help: "open an app on the phone; target = its name" },
  phone_tap: { where: "phone", need: ["target"], say: (s) => "Tap " + q(s.target) + " on the phone", help: "tap one thing on the phone's screen; target = its words" },
  phone_type: { where: "phone", need: ["target", "text"], say: (s) => "Type into " + q(s.target) + " on the phone: " + q(s.text, 4000), help: "fill one field on the phone; target = the field, text = exactly what to type" },
  phone_back: { where: "phone", need: [], say: () => "Go back on the phone", help: "press Back on the phone" },
  phone_scroll: { where: "phone", need: [], say: () => "Scroll down on the phone", help: "scroll down on the phone" }
};
const APP_KEYS = new Set(["enter", "tab", "esc", "up", "down", "home", "end", "pageup", "pagedown", "ctrl+a", "ctrl+b", "ctrl+i", "ctrl+u", "ctrl+z", "ctrl+y", "ctrl+s", "ctrl+f", "ctrl+home", "ctrl+end"]);
// Buttons that reach other people, cost money, or can't be taken back: a second yes at that moment, by the real name of the button.
const RISKY = /\b(send|sent|submit|buy|purchase|order|pay|payment|checkout|check out|subscribe|book|reserve|delete|remove|discard|trash|erase|empty|clear all|uninstall|install|download|update now|run|post|publish|share|tweet|reply|forward|invite|call|dial|confirm|agree|accept|allow|grant|authorize|sign up|register|transfer|donate|unsubscribe|deactivate|cancel (?:order|subscription|account)|place|bid|sell|trade|deploy|merge|log ?out|sign ?out|don'?t save|overwrite|replace|reset|follow|apply|save password)\b/i;
const risky = (name) => RISKY.test(String(name || "").replace(/([a-z])([A-Z])/g, "$1 $2"));

// One shape per kind of step, with every field it needs: with loose fields a small model leaves out the new text, or the address.
const FIELD = { target: { type: "string" }, text: { type: "string" }, find: { type: "string" }, url: { type: "string" }, pages: { type: "integer" }, minutes: { type: "integer" }, add: { type: "boolean" } };
function formFor(wheres) {
  const one = (k) => { const f = KINDS[k].need.concat(k === "web_research" ? ["pages"] : /_live$/.test(k) ? ["minutes"] : k === "app_type" ? ["add"] : []), p = { do: { type: "string", enum: [k] } }; ["find", "target", "url", "text", "pages", "minutes", "add"].forEach((n) => { if (f.includes(n)) p[n] = FIELD[n]; }); return { type: "object", properties: p, required: Object.keys(p) }; };
  return { type: "object", properties: { goal: { type: "string" }, approach: { type: "string" }, steps: { type: "array", maxItems: 12, items: { anyOf: Object.keys(KINDS).filter((k) => wheres.includes(KINDS[k].where)).map(one) } }, problem: { type: "string" } }, required: ["goal", "approach", "steps", "problem"] };
}
const helpFor = (wheres) => Object.keys(KINDS).filter((k) => wheres.includes(KINDS[k].where)).map((k) => "- " + k + ": " + KINDS[k].help).join("\n");

// Clean steps from the model or from an edit, or an error in plain words. ctx: { wheres, docText, max }
function clean(list, ctx) {
  const out = []; if (!Array.isArray(list) || !list.length) throw new Error("There are no steps in the plan."); if (list.length > (ctx.max || 12)) throw new Error("That plan has too many steps (" + (ctx.max || 12) + " at most).");
  let found = false, web = !!ctx.webOpen;
  list.forEach((x, i) => {
    if (x && x.do === "app_live" && i && /^web_/.test((list[i - 1] || {}).do) && ctx.wheres.includes("web")) x = Object.assign({}, x, { do: "web_live" }); // the game he just opened is in his own browser
    const k = KINDS[x && x.do], n = "Step " + (i + 1) + ": "; if (!k) throw new Error(n + "that isn't something the Copilot can do."); if (!ctx.wheres.includes(k.where)) throw new Error(n + (NOT_READY[k.where] || "that isn't available right now."));
    const s = { do: x.do }; ["target", "text", "find", "url"].forEach((f) => { if (typeof x[f] === "string" && x[f].trim()) s[f] = x[f].replace(/\r\n/g, "\n").slice(0, 8000); });
    k.need.forEach((f) => { if (!s[f]) throw new Error(n + "it doesn't say " + { target: "what to use", text: "what to write", find: "which words", url: "which address" }[f] + "."); });
    if (s.target) s.target = s.target.replace(/\s+/g, " ").trim().replace(/^"(.+)"$/, "$1").replace(/(.)"? \((edit|document|button|field|menuitem|checkbox|link|text|listitem|tabitem|combobox)\)$/i, "$1").slice(0, 200);
    if (x.do === "web_open") { if (!/^https?:\/\//i.test(s.url)) s.url = "https://" + s.url; const b = badUrl(s.url); if (b) throw new Error(n + b + "."); }
    if (x.do === "web_research") { s.pages = Math.min(5, Math.max(1, Math.round(Number(x.pages)) || 3)); if (MONEY.test(s.text) && /\b(log ?in|sign ?in|account)\b/i.test(s.text)) throw new Error(n + "bank and money sign-ins are off limits."); }
    if (/_live$/.test(x.do)) { s.minutes = Math.min(ctx.liveMinutes || 30, Math.max(1, Math.round(Number(x.minutes)) || 20)); s.text = s.text.replace(/\s+/g, " ").slice(0, 300); if (/\b(?:click|tap|buttons?)\b/i.test(s.text)) throw new Error(n + "a live step presses only arrow keys. To press a button use " + k.where + "_click."); }
    if (x.do === "app_open" && APP_BLOCK.test(s.target)) throw new Error(n + s.target + " is off limits (it could run anything, or holds safety settings).");
    if (x.do === "app_key") { s.text = s.text.toLowerCase().replace(/\s+/g, "").replace("escape", "esc"); if (!APP_KEYS.has(s.text)) throw new Error(n + "that key isn't allowed."); }
    if (x.do === "app_type" && x.add) s.add = true;
    const f = /^app_(type|replace)$/.test(x.do) && ctx.fields && ctx.fields.find((y) => y.name.toLowerCase() === s.target.toLowerCase());
    if (f && x.do === "app_type" && !s.add && !f.all) throw new Error(n + "the text in " + q(s.target) + " is too long to replace as a whole. Change only the words that need it (app_replace), or add to the end.");
    if (f && x.do === "app_replace" && f.all) { const c = f.text.split(s.find).length - 1; if (c !== 1) throw new Error(n + (c ? "the words " + q(s.find) + " are in " + q(s.target) + " " + c + " times; use more words around them." : "the words " + q(s.find) + " aren't in " + q(s.target) + " exactly like that.")); }
    if (/^web_(click|type|enter|read|live)$/.test(x.do) && !web) throw new Error(n + "no web page is open at that point. Open one first."); if (/^web_/.test(x.do)) web = true;
    if (s.text && s.text.includes(FOUND)) { if (!found) throw new Error(n + "nothing has been looked up at that point."); if (!/^doc_(append|new)$/.test(x.do)) throw new Error(n + "findings can only go into a document."); s.text = FOUND; }
    if (/^web_(research|read)$/.test(x.do)) found = true;
    if (/^doc_(replace|insert|delete)$/.test(x.do) && ctx.docText != null) { const c = ctx.docText.split(s.find).length - 1; if (c !== 1) throw new Error(n + (c ? "the words " + q(s.find) + " are in the document " + c + " times; use more words around them." : "the words " + q(s.find) + " aren't in the document exactly like that.")); }
    if (/password|passcode|card number|cvv|social security/i.test(s.target || "") && /_(type|replace)$/.test(x.do)) throw new Error(n + "password and card fields are off limits.");
    // Typing finds its field by itself; a click into it first would only ask for the real mouse.
    const last = out[out.length - 1]; if (/_type$/.test(s.do) && last && /_(click|tap)$/.test(last.do) && KINDS[last.do].where === k.where && last.target.toLowerCase() === s.target.toLowerCase()) out.pop();
    out.push(s);
  });
  return out;
}
// What he may offer by himself while watching. Nothing that sends, buys or deletes, no address a page could have given him, no phone.
function mild(list, fields) { list.forEach((s) => {
  if (s.do === "app_type" && !s.add) { const f = (fields || []).find((y) => y.name.toLowerCase() === s.target.toLowerCase()); if (!f || f.text.trim()) throw new Error("A suggestion can't replace everything in a field. Use app_replace for the words that should change."); }
  if (/^(web_open|web_click|web_type|web_enter|phone_\w+|\w+_live)$/.test(s.do) || risky(s.target || "") || (s.do === "app_key" && s.text === "enter")) throw new Error("A suggestion can't have the step \"" + s.do + " " + (s.target || s.url || s.text || "") + "\"."); }); }
const NOT_READY = { web: "the web isn't available right now.", doc: "no Google document is open, or Google Docs isn't connected (Connections).", newdoc: "Google Docs isn't connected (Connections).", app: "Windows control isn't available.", phone: "the phone isn't connected to the Copilot." };
module.exports = { KINDS, FOUND, mild, clean, risky, formFor, helpFor, say: (s) => KINDS[s.do].say(s), offLimits, NOT_READY };
