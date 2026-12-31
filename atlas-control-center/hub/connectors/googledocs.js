"use strict";
// Google Docs for the Hub (README 103): read a document, and change exactly what was shown. Every change is red, so nothing here runs
// without the person's yes: either an approval card, or a step in a Copilot plan they approved.
const { HubError, api, props, str } = require("../kit");
const BASE = "https://docs.googleapis.com/v1/documents";
const docId = (v) => { const s = str(v).trim(), m = /\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(s), id = m ? m[1] : s; if (!/^[A-Za-z0-9_-]{20,120}$/.test(id)) throw new HubError("That isn't a Google document's address or id.", "bad_args", false); return id; };
const need = (v, what, max) => { const s = str(v).replace(/\r\n/g, "\n"); if (!s.trim()) throw new HubError("Give " + what + ".", "bad_args", false); if (s.length > max) throw new HubError("That is too long for " + what + ".", "bad_args", false); return s; };

// The text of the first tab, with where each piece sits (Google counts in the same units as JavaScript strings).
function read(d) {
  const tab = d.tabs && d.tabs[0], body = (tab && tab.documentTab && tab.documentTab.body) || d.body || {}, runs = [];
  (function walk(list) { (list || []).forEach((e) => { if (e.paragraph) (e.paragraph.elements || []).forEach((x) => { if (x.textRun) runs.push({ at: x.startIndex || 0, text: x.textRun.content }); }); else if (e.table) (e.table.tableRows || []).forEach((r) => (r.tableCells || []).forEach((c) => walk(c.content))); }); })(body.content);
  const text = runs.map((r) => r.text).join("");
  return { id: d.documentId, title: d.title || "", text, tabs: d.tabs ? d.tabs.length : 1, tabId: tab && tab.tabProperties ? tab.tabProperties.tabId : undefined, indexOf(i) { let n = 0; for (const r of runs) { if (i <= n + r.text.length) return r.at + (i - n); n += r.text.length; } return null; } };
}
const get = async (ctx, id) => read(await api(ctx, "GET", BASE + "/" + docId(id) + "?includeTabsContent=true"));
const change = (ctx, id, requests) => api(ctx, "POST", BASE + "/" + id + ":batchUpdate", { json: { requests } });
// Exactly one place, so a change can never land somewhere the person wasn't shown.
function once(d, find) { const n = d.text.split(find).length - 1; if (n !== 1) throw new HubError(n ? "Those words are in the document " + n + " times, so it isn't clear which one is meant." : "Those words aren't in the document (any more).", "bad_args", false); return d.text.indexOf(find); }
const URL_IN = { document: ["string", "The document's address (or id)."] };

module.exports = {
  toolkit: "googledocs", name: "Google Docs", order: 4, auth: "google", hubOnly: true, description: "Read and edit a Google document you have open or give the address of. Used by the Copilot.", _read: read, _docId: docId,
  actions: {
    GOOGLEDOCS_GET_DOCUMENT: { name: "Read document", tier: "green", description: "The text of one Google document.", inputs: props(URL_IN), required: ["document"], validate: (a) => { docId(a.document); },
      run: async (a, ctx) => { const d = await get(ctx, a.document); return { id: d.id, title: d.title, text: d.text.slice(0, 60000), length: d.text.length, tabs: d.tabs }; } },
    GOOGLEDOCS_REPLACE_TEXT: { name: "Replace text", tier: "red", description: "Replace words that appear exactly once in a document. Needs your approval.",
      inputs: props(Object.assign({ find: ["string", "The exact words now in the document."], replace_with: ["string", "What they become (empty removes them)."] }, URL_IN)), required: ["document", "find"], validate: (a) => { docId(a.document); need(a.find, "the words to change", 20000); },
      run: async (a, ctx) => { const id = docId(a.document), d = await get(ctx, id), find = need(a.find, "the words to change", 20000), at = once(d, find), start = d.indexOf(at), end = d.indexOf(at + find.length), one = /^[\uD800-\uDBFF]/.test(find) ? 2 : 1, to = str(a.replace_with).replace(/\r\n/g, "\n"), loc = (o) => Object.assign(o, d.tabId ? { tabId: d.tabId } : {});
        // The whole text goes in after the first old character and then the rest is taken out, so it keeps that place's formatting.
        const req = to ? [{ insertText: { location: loc({ index: start + one }), text: to } }, { deleteContentRange: { range: loc({ startIndex: start + one + to.length, endIndex: end + to.length }) } }, { deleteContentRange: { range: loc({ startIndex: start, endIndex: start + one }) } }] : [{ deleteContentRange: { range: loc({ startIndex: start, endIndex: end }) } }];
        await change(ctx, id, end - start > one || !to ? req : [req[0], req[2]]); const now = await get(ctx, id); if (to && !now.text.includes(to)) throw new HubError("The change didn't show up in the document.", "error", false); return { id, title: now.title, changed: true }; } },
    GOOGLEDOCS_INSERT_TEXT: { name: "Add text", tier: "red", description: "Add text at the end of a document, or right after some words that appear once. Needs your approval.",
      inputs: props(Object.assign({ text: ["string", "The text to add."], after: ["string", "Add it after these exact words (default: at the end)."] }, URL_IN)), required: ["document", "text"], validate: (a) => { docId(a.document); need(a.text, "the text to add", 60000); },
      run: async (a, ctx) => { const id = docId(a.document), d = await get(ctx, id), text = need(a.text, "the text to add", 60000), after = str(a.after).replace(/\r\n/g, "\n"); let req;
        if (after) req = { insertText: { location: Object.assign({ index: d.indexOf(once(d, after) + after.length) }, d.tabId ? { tabId: d.tabId } : {}), text } };
        else req = { insertText: { endOfSegmentLocation: d.tabId ? { tabId: d.tabId } : {}, text: (d.text.trim() && !/\n\n$/.test(d.text) ? "\n" : "") + text } };
        await change(ctx, id, [req]); const now = await get(ctx, id); if (!now.text.includes(text.trim())) throw new HubError("The text didn't show up in the document.", "error", false); return { id, title: now.title, added: true }; } },
    GOOGLEDOCS_CREATE_DOCUMENT: { name: "New document", tier: "red", description: "Make a new Google document. Needs your approval.", inputs: props({ title: ["string", "The title."], text: ["string", "What it says at first."] }), required: ["title"], validate: (a) => { need(a.title, "a title", 200); },
      run: async (a, ctx) => { const d = await api(ctx, "POST", BASE, { json: { title: need(a.title, "a title", 200) } }); if (str(a.text).trim()) await change(ctx, d.documentId, [{ insertText: { location: { index: 1 }, text: str(a.text).replace(/\r\n/g, "\n") } }]); return { id: d.documentId, title: d.title, url: "https://docs.google.com/document/d/" + d.documentId + "/edit" }; } }
  }
};
