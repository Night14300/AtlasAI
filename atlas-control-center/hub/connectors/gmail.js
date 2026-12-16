"use strict";
// Gmail through the Gmail API (https://gmail.googleapis.com/gmail/v1/users/me), signed in with Google (scope gmail.modify).
// Same tool names and result shapes Atlas used through Composio. Email text is other people's content: hidden HTML and
// invisible characters are removed (kit.htmlToText), and Atlas treats it as data (r.untrusted in server.js).
const { api, pool, props, int, str, list, addresses, headerText, mime, htmlToText, clean, HubError } = require("../kit");

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const enc = encodeURIComponent;
const MAX_BODY = 4000; // a sent email's body must fit, whole, on the approval card
const msgId = (v, what) => { const s = str(v).trim(); if (!/^[A-Za-z0-9_-]{6,64}$/.test(s)) throw new HubError("That isn't a Gmail " + (what || "message") + " id.", "bad_args", false); return s; };

function header(m, name) { const h = ((m.payload && m.payload.headers) || []).find((x) => String(x.name).toLowerCase() === name.toLowerCase()); return h ? String(h.value) : ""; }
const b64 = (s) => Buffer.from(String(s || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
// The readable text of a message: the plain part if there is one, else the HTML part without its hidden content.
function textOf(payload) {
  let plain = null, html = null;
  (function walk(p, depth) {
    if (!p || depth > 8) return;
    const type = String(p.mimeType || "").toLowerCase(), isAtt = !!(p.filename || (p.body && p.body.attachmentId));
    if (!isAtt && p.body && p.body.data) {
      if (type === "text/plain" && plain == null) plain = b64(p.body.data);
      else if (type === "text/html" && html == null) html = b64(p.body.data);
    }
    (p.parts || []).forEach((x) => walk(x, depth + 1));
  })(payload, 0);
  return plain != null ? clean(plain) : html != null ? htmlToText(html) : "";
}
function attachments(payload) {
  const out = [];
  (function walk(p, depth) { if (!p || depth > 8) return; if (p.filename) out.push({ filename: str(p.filename).slice(0, 120), mimeType: p.mimeType, size: p.body && p.body.size }); (p.parts || []).forEach((x) => walk(x, depth + 1)); })(payload, 0);
  return out.slice(0, 20);
}
function shape(m, full) {
  const out = {
    messageId: m.id, threadId: m.threadId, sender: header(m, "From"), to: header(m, "To"), subject: header(m, "Subject"),
    messageTimestamp: String(m.internalDate || ""), labelIds: m.labelIds || [], preview: { subject: header(m, "Subject"), body: clean(m.snippet || "") }
  };
  if (full) { out.messageText = textOf(m.payload).slice(0, 20000); const at = attachments(m.payload); if (at.length) out.attachmentList = at; }
  return out;
}
const META = "format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date";
async function getMessages(ctx, ids, full) {
  return pool(ids, 8, async (id) => { try { return shape(await api(ctx, "GET", BASE + "/messages/" + enc(id) + "?" + (full ? "format=full" : META)), full); } catch (e) { if (e.code === "item_not_found") return null; throw e; } })
    .then((l) => l.filter(Boolean));
}
async function listIds(ctx, q, max, pageToken, labelIds) {
  const u = BASE + "/messages?maxResults=" + int(max, 10, 1, 500) + (q ? "&q=" + enc(str(q).slice(0, 1000)) : "") + (pageToken ? "&pageToken=" + enc(str(pageToken)) : "") + list(labelIds).map((l) => "&labelIds=" + enc(l)).join("");
  return api(ctx, "GET", u);
}
function bodyText(v, field) {
  const s = str(v);
  if (s.length > MAX_BODY) throw new HubError("The " + field + " is " + s.length + " characters; at most " + MAX_BODY + " so you can read all of it before approving.", "bad_args", false);
  return s;
}

module.exports = {
  toolkit: "gmail", name: "Gmail", order: 2, auth: "google",
  description: "Your email: read and search mail, archive, write drafts, and send (sending always needs your approval).",
  actions: {
    GMAIL_FETCH_EMAILS: {
      name: "Fetch emails", tier: "green", description: "Emails matching a Gmail search (like \"in:inbox is:unread newer_than:1d\" or \"from:someone\"), with sender, subject and text.",
      inputs: props({ query: ["string", "Gmail search words, exactly as in Gmail's search box."], max_results: ["integer", "Most emails (default 10, max 500)."], page_token: ["string", "nextPageToken from the last call, for the next page."], include_payload: ["boolean", "false: only sender, subject and preview (much faster)."], verbose: ["boolean", "Same as include_payload (kept for older settings)."], label_ids: ["array", "Only mail with these label ids, like INBOX."] }), required: [],
      run: async (a, ctx) => {
        const full = a.include_payload !== false && a.verbose !== false;
        const j = await listIds(ctx, a.query, int(a.max_results, 10, 1, full ? 100 : 500), a.page_token, a.label_ids);
        const messages = await getMessages(ctx, (j.messages || []).map((m) => m.id), full);
        return Object.assign({ messages, resultSizeEstimate: j.resultSizeEstimate || messages.length }, j.nextPageToken ? { nextPageToken: j.nextPageToken } : {});
      }
    },
    GMAIL_LIST_MESSAGES: {
      name: "List messages", tier: "green", description: "Only the ids of emails matching a Gmail search (fast, for counting or archiving many).",
      inputs: props({ q: ["string", "Gmail search words."], max_results: ["integer", "Most ids (default 100, max 500)."], page_token: ["string", "nextPageToken from the last call."], label_ids: ["array", "Only mail with these label ids."] }), required: [],
      run: async (a, ctx) => {
        const j = await listIds(ctx, a.q, int(a.max_results, 100, 1, 500), a.page_token, a.label_ids);
        return Object.assign({ messages: (j.messages || []).map((m) => ({ id: m.id, messageId: m.id, threadId: m.threadId })), resultSizeEstimate: j.resultSizeEstimate || 0 }, j.nextPageToken ? { nextPageToken: j.nextPageToken } : {});
      }
    },
    GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID: {
      name: "Fetch message by id", tier: "green", description: "One email with its full text.",
      inputs: props({ message_id: ["string", "The email's messageId."] }), required: ["message_id"],
      run: async (a, ctx) => shape(await api(ctx, "GET", BASE + "/messages/" + enc(msgId(a.message_id)) + "?format=full"), true)
    },
    GMAIL_BATCH_MODIFY_MESSAGES: {
      name: "Batch modify messages", tier: "yellow", description: "Add or remove labels on many emails at once. Removing INBOX archives them (they stay in All Mail).",
      inputs: props({ messageIds: ["array", "The emails' messageIds (at most 1000)."], addLabelIds: ["array", "Label ids to add."], removeLabelIds: ["array", "Label ids to remove, like INBOX or UNREAD."] }), required: ["messageIds"],
      validate: (a) => { const ids = list(a.messageIds); if (!ids.length || ids.length > 1000) throw new HubError("Give between 1 and 1000 messageIds.", "bad_args", false); ids.forEach((x) => msgId(x)); },
      run: async (a, ctx) => {
        const ids = list(a.messageIds).map((x) => msgId(x));
        if (!ids.length || ids.length > 1000) throw new HubError("Give between 1 and 1000 messageIds.", "bad_args", false);
        const add = list(a.addLabelIds), rem = list(a.removeLabelIds);
        if (!add.length && !rem.length) throw new HubError("Nothing to change: give addLabelIds or removeLabelIds.", "bad_args", false);
        await api(ctx, "POST", BASE + "/messages/batchModify", { json: { ids, addLabelIds: add, removeLabelIds: rem } });
        return { success: true, modified: ids.length };
      }
    },
    GMAIL_CREATE_EMAIL_DRAFT: {
      name: "Create email draft", tier: "yellow", description: "Save a draft in Gmail. Nothing is sent; you send it yourself from Gmail.",
      inputs: props({ recipient_email: ["string", "Who it would go to (one address, or several separated by commas)."], subject: ["string", "The subject line."], body: ["string", "The text (plain text)."], cc: ["array", "Cc addresses."], bcc: ["array", "Bcc addresses."], thread_id: ["string", "Make it a reply in this thread."] }), required: [],
      validate: (a) => { addresses(a.recipient_email, "recipient_email"); addresses(a.cc, "cc"); addresses(a.bcc, "bcc"); headerText(a.subject, "The subject"); if (a.thread_id) msgId(a.thread_id, "thread"); },
      run: async (a, ctx) => {
        const raw = mime({ to: addresses(a.recipient_email, "recipient_email"), cc: addresses(a.cc, "cc"), bcc: addresses(a.bcc, "bcc"), subject: a.subject, body: str(a.body).slice(0, 50000) });
        const j = await api(ctx, "POST", BASE + "/drafts", { json: { message: Object.assign({ raw }, a.thread_id ? { threadId: msgId(a.thread_id, "thread") } : {}) } });
        return { draft_id: j.id, messageId: j.message && j.message.id, threadId: j.message && j.message.threadId };
      }
    },
    GMAIL_SEND_EMAIL: {
      name: "Send email", tier: "red", description: "Send an email. ALWAYS needs your approval, which shows the recipients, subject and the whole body.",
      inputs: props({ recipient_email: ["string", "Who it goes to (one address, or several separated by commas)."], subject: ["string", "The subject line."], body: ["string", "The text (plain text, at most " + MAX_BODY + " characters)."], cc: ["array", "Cc addresses."], bcc: ["array", "Bcc addresses."] }), required: ["recipient_email", "subject", "body"],
      // Checked BEFORE an approval is made, so you are never asked to approve an email that can't be sent as shown.
      validate: (a) => { if (!addresses(a.recipient_email, "recipient_email").length) throw new HubError("Who should it go to? recipient_email is empty.", "bad_args", false); addresses(a.cc, "cc"); addresses(a.bcc, "bcc"); headerText(a.subject, "The subject"); bodyText(a.body, "body"); },
      run: async (a, ctx) => {
        const to = addresses(a.recipient_email, "recipient_email");
        if (!to.length) throw new HubError("Who should it go to? recipient_email is empty.", "bad_args", false);
        const j = await api(ctx, "POST", BASE + "/messages/send", { json: { raw: mime({ to, cc: addresses(a.cc, "cc"), bcc: addresses(a.bcc, "bcc"), subject: a.subject, body: bodyText(a.body, "body") }) } });
        return { sent: true, messageId: j.id, threadId: j.threadId };
      }
    },
    GMAIL_REPLY_TO_THREAD: {
      name: "Reply to thread", tier: "red", description: "Reply in an email thread. ALWAYS needs your approval, which shows the recipient and the whole reply.",
      inputs: props({ thread_id: ["string", "The thread's threadId."], recipient_email: ["string", "Who the reply goes to."], message_body: ["string", "The reply (plain text, at most " + MAX_BODY + " characters)."], cc: ["array", "Cc addresses."], is_html: ["boolean", "Must be false (plain text only)."], include_signature: ["boolean", "Ignored."], timezone: ["string", "Ignored."] }), required: ["thread_id", "recipient_email", "message_body"],
      validate: (a) => { if (a.is_html) throw new HubError("Replies are plain text only (is_html must be false).", "bad_args", false); msgId(a.thread_id, "thread"); if (!addresses(a.recipient_email, "recipient_email").length) throw new HubError("Who should the reply go to? recipient_email is empty.", "bad_args", false); addresses(a.cc, "cc"); bodyText(a.message_body, "message_body"); },
      run: async (a, ctx) => {
        if (a.is_html) throw new HubError("Replies are plain text only (is_html must be false).", "bad_args", false);
        const to = addresses(a.recipient_email, "recipient_email");
        if (!to.length) throw new HubError("Who should the reply go to? recipient_email is empty.", "bad_args", false);
        const tid = msgId(a.thread_id, "thread");
        const t = await api(ctx, "GET", BASE + "/threads/" + enc(tid) + "?format=metadata&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=References");
        const last = (t.messages || [])[(t.messages || []).length - 1];
        if (!last) throw new HubError("That thread has no messages.", "item_not_found", false);
        const subj = header(last, "Subject"), mid = header(last, "Message-ID");
        const raw = mime({ to, cc: addresses(a.cc, "cc"), subject: /^re:/i.test(subj) ? subj : "Re: " + subj, body: bodyText(a.message_body, "message_body"), inReplyTo: mid || null, references: ((header(last, "References") + " " + mid).trim()) || null });
        const j = await api(ctx, "POST", BASE + "/messages/send", { json: { raw, threadId: tid } });
        return { sent: true, messageId: j.id, threadId: j.threadId };
      }
    }
  }
};
