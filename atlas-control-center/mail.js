"use strict";
// Gmail for Atlas: search and read mail, and send mail ONLY after the person taps Send on an approval that shows
// the exact recipient, subject and text. Atlas cannot send anything by itself.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ADDR = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/g;
const EXPIRE_MS = 2 * 3600 * 1000;

module.exports = function createMail(o) {
  const cfg = o.cfg, google = o.google, file = path.join(o.dataDir, "outbox.json");
  let box = [];
  try { box = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { box = []; }
  const base = () => String(cfg.gmailApiBase || "https://gmail.googleapis.com/gmail/v1/users/me").replace(/\/+$/, "");
  const day = { date: "", n: 0 };

  function persist() {
    box = box.slice(-50);
    try { fs.mkdirSync(o.dataDir, { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(box), { mode: 0o600 }); fs.renameSync(tmp, file); } catch (e) { /* best effort */ }
  }
  const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, n);
  const oneLine = (s, n) => clean(s, n).replace(/\s+/g, " ").trim();
  const addrsIn = (t) => (String(t || "").match(ADDR) || []).map((x) => x.toLowerCase());
  const header = (msg, name) => { const h = ((msg.payload && msg.payload.headers) || []).find((x) => String(x.name).toLowerCase() === name.toLowerCase()); return h ? String(h.value || "") : ""; };

  /* ---------- reading ---------- */
  // Normal mode: up to 15 results. Full access mode (o.full): up to 40 per call, and o.page continues where the last call stopped,
  // so Atlas can walk through a whole inbox. The returned array has .next (a page token) when there is more.
  async function search(query, max, o) {
    o = o || {};
    const q = oneLine(query, 200);
    const n = Math.max(1, Math.min(o.full ? 40 : 15, Number(max) || (o.full ? 25 : 8)));
    let url = base() + "/messages?maxResults=" + n + "&q=" + encodeURIComponent(q || "in:inbox");
    if (o.full && o.page && /^[A-Za-z0-9_\-]{1,200}$/.test(String(o.page))) url += "&pageToken=" + encodeURIComponent(String(o.page));
    const l = await google.api("GET", url);
    const ids = ((l && l.messages) || []).slice(0, n).map((m) => m.id);
    const out = [];
    for (let i = 0; i < ids.length; i += 20) {
      const got = await Promise.all(ids.slice(i, i + 20).map((id) => google.api("GET", base() + "/messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date")
        .then((m) => ({ id, from: oneLine(header(m, "From"), 100), subject: oneLine(header(m, "Subject"), 120) || "(no subject)", date: oneLine(header(m, "Date"), 40), snippet: oneLine(m.snippet, o.full ? 120 : 160), unread: (m.labelIds || []).indexOf("UNREAD") >= 0 }))
        .catch(() => null)));
      got.forEach((g) => { if (g) out.push(g); });
    }
    out.next = o.full && l && l.nextPageToken ? String(l.nextPageToken) : "";
    return out;
  }
  function decode(b64) { return Buffer.from(String(b64 || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); }
  function htmlToText(h) {
    return String(h).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
  }
  function bodyOf(part, acc) {
    if (!part) return;
    const mt = String(part.mimeType || "");
    if (part.filename) { acc.files.push(oneLine(part.filename, 60)); return; }
    if (part.body && part.body.data && mt === "text/plain") acc.plain.push(decode(part.body.data));
    else if (part.body && part.body.data && mt === "text/html") acc.html.push(decode(part.body.data));
    (part.parts || []).forEach((p) => bodyOf(p, acc));
  }
  async function read(id, o) {
    o = o || {};
    id = String(id || "");
    if (!/^[A-Za-z0-9_\-]{6,40}$/.test(id)) throw new Error("That isn't an email id. Search first.");
    const m = await google.api("GET", base() + "/messages/" + encodeURIComponent(id) + "?format=full");
    const acc = { plain: [], html: [], files: [] }; bodyOf(m.payload, acc);
    let text = acc.plain.join("\n").trim() || htmlToText(acc.html.join("\n"));
    text = clean(text, 100000).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n");
    return { id, threadId: m.threadId, from: oneLine(header(m, "From"), 120), replyTo: oneLine(header(m, "Reply-To"), 120), to: oneLine(header(m, "To"), 160), subject: oneLine(header(m, "Subject"), 160) || "(no subject)", date: oneLine(header(m, "Date"), 40), messageId: oneLine(header(m, "Message-ID") || header(m, "Message-Id"), 200), references: oneLine(header(m, "References"), 400), files: acc.files.slice(0, 8), text: o.full ? text.slice(Math.max(0, Number(o.offset) || 0), (Math.max(0, Number(o.offset) || 0)) + 12000) : text.slice(0, 7000), cut: o.full ? text.length > (Math.max(0, Number(o.offset) || 0)) + 12000 : text.length > 7000, nextOffset: o.full && text.length > (Math.max(0, Number(o.offset) || 0)) + 12000 ? (Math.max(0, Number(o.offset) || 0)) + 12000 : 0 };
  }

  /* ---------- sending, always through an approval ---------- */
  function mime(it) {
    const subj = /[^\x20-\x7e]/.test(it.subject) ? "=?UTF-8?B?" + Buffer.from(it.subject, "utf8").toString("base64") + "?=" : it.subject;
    const body = Buffer.from(it.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
    const h = ["To: " + it.to.join(", "), "Subject: " + subj];
    if (it.inReplyTo) h.push("In-Reply-To: " + it.inReplyTo, "References: " + ((it.references ? it.references + " " : "") + it.inReplyTo).trim());
    h.push("MIME-Version: 1.0", "Content-Type: text/plain; charset=\"UTF-8\"", "Content-Transfer-Encoding: base64");
    return Buffer.from(h.join("\r\n") + "\r\n\r\n" + body, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  // Who may an email go to? An address the person typed in their own message, the sender of the mail being replied to,
  // or an address in their Contacts note. Atlas cannot pick any other address, so it can't invent or be told one.
  async function allowed(to, typedText, replyAddr) {
    const ok = new Set(addrsIn(typedText));
    if (replyAddr) addrsIn(replyAddr).forEach((a) => ok.add(a));
    try { addrsIn(o.notes.read("Contacts").text).forEach((a) => ok.add(a)); } catch (e) { /* no Contacts note */ }
    return to.filter((a) => !ok.has(a));
  }
  async function propose(a) {
    let reply = null, replyAddr = "";
    if (a.replyToId) {
      reply = await read(a.replyToId);
      const hasName = (x) => (x.match(/<([^>]+)>/) || [])[1] || x;
      replyAddr = hasName(reply.replyTo || reply.from);
    }
    const to = Array.from(new Set(addrsIn(String(a.to || (replyAddr ? replyAddr : ""))))).slice(0, 3);
    if (!to.length) throw new Error("I need a valid email address to send to. Tell me the address, or add the person to a note called Contacts.");
    let subject = oneLine(a.subject, 200);
    const body = clean(a.body, 8000).replace(/\r/g, "").trim();
    if (!body) throw new Error("The email needs some text.");
    if (box.filter((x) => x.status === "pending" && Date.now() - x.createdAt < EXPIRE_MS).length >= 5) throw new Error("There are already 5 emails waiting for your OK. Answer or cancel those first.");
    if (!subject && reply) subject = "Re: " + reply.subject.replace(/^re:\s*/i, "");
    if (!subject) throw new Error("The email needs a subject.");
    const bad = await allowed(to, a.typedText, replyAddr);
    if (bad.length) throw new Error("I don't have a verified address for " + bad.join(", ") + ". Type the address in your message, reply to one of their emails, or add them to a note called Contacts.");
    const it = { id: crypto.randomBytes(6).toString("hex"), to, subject, body: body + (cfg.emailFooter ? "\n\n" + clean(cfg.emailFooter, 200) : ""), threadId: reply ? reply.threadId : null, inReplyTo: reply ? reply.messageId : null, references: reply ? reply.references : null, status: "pending", createdAt: Date.now(), tainted: !!a.tainted };
    const detail = (it.tainted ? "Atlas wrote this after reading an email or web page, so check the address and every line before you send it.\n\n" : "") + "To: " + it.to.join(", ") + "\nSubject: " + it.subject + "\n\n" + it.body;
    const p = o.createPing("Send this email to " + it.to.join(", ") + "? \"" + it.subject.slice(0, 80) + "\" Open it to read the whole email first.", ["Send", "Cancel"], { emailId: it.id, detail: detail.slice(0, 9000), noActions: true });
    it.pingId = p.id; box.push(it); persist();
    return it;
  }
  async function answered(id, choice) {
    const it = box.find((x) => x.id === id);
    if (!it || it.status !== "pending") return;
    if (choice !== "Send") { it.status = "cancelled"; persist(); o.addMessage("event", "Email to " + it.to.join(", ") + " cancelled. Nothing was sent."); return; }
    if (Date.now() - it.createdAt > EXPIRE_MS) { it.status = "expired"; persist(); o.addMessage("event", "That email waited too long for your OK, so it was not sent. Ask me again."); return; }
    const today = new Date().toDateString(); if (day.date !== today) { day.date = today; day.n = 0; }
    if (day.n >= (Number(cfg.emailsPerDay) || 10)) { it.status = "failed"; persist(); o.addMessage("event", "Not sent: the daily limit of emails was reached (emailsPerDay in config.json)."); return; }
    day.n++;
    try {
      await google.api("POST", base() + "/messages/send", it.threadId ? { raw: mime(it), threadId: it.threadId } : { raw: mime(it) });
      it.status = "sent"; it.sentAt = Date.now(); persist();
      o.addMessage("event", "Email sent to " + it.to.join(", ") + ": " + it.subject);
    } catch (e) {
      it.status = "failed"; it.error = e.message; persist();
      o.addMessage("event", "The email to " + it.to.join(", ") + " was not sent: " + e.message);
    }
  }
  function sweep() {
    box.forEach((it) => {
      if (it.status === "pending" && Date.now() - it.createdAt > EXPIRE_MS) { it.status = "expired"; persist(); try { o.closePing(it.pingId, "Expired"); } catch (e) { /* ignore */ } }
    });
  }
  /* ---------- tidying (archive / mark read). Never trash or delete. ---------- */
  async function tidy(ids, remove, max) {
    const list = (Array.isArray(ids) ? ids : [ids]).map((x) => String(x || "")).filter((x, i, a) => a.indexOf(x) === i);
    max = max || 10;
    if (!list.length) throw new Error("No emails were given. Search first.");
    if (list.length > max) throw new Error("That's more than " + max + " emails at once. Do " + max + " at a time.");
    list.forEach((id) => { if (!/^[A-Za-z0-9_\-]{6,40}$/.test(id)) throw new Error("That isn't an email id. Search first."); });
    let done = 0;
    for (const id of list) { await google.api("POST", base() + "/messages/" + encodeURIComponent(id) + "/modify", { removeLabelIds: [remove] }); done++; }
    return done;
  }
  const archive = (ids, max) => tidy(ids, "INBOX", max);
  const markRead = (ids, max) => tidy(ids, "UNREAD", max);

  /* ---------- mass archive (Full access mode, after the person approves). Only ever removes the INBOX label. ---------- */
  // Every inbox email matching a Gmail search, up to cap. Only ids are fetched, so nothing is read.
  async function inboxIds(query, cap) {
    const rest = oneLine(query, 1000).replace(/(^|\s)-?in:inbox\b/gi, " ").replace(/\s+/g, " ").trim();
    // Brackets keep "from:a OR from:b" inside the inbox as a whole.
    const q = "in:inbox" + (rest ? " " + (/\bOR\b|[{}]/.test(rest) && !/^\(.*\)$/.test(rest) ? "(" + rest + ")" : rest) : "");
    const ids = []; let page = "", more = false;
    do {
      const l = await google.api("GET", base() + "/messages?maxResults=500&q=" + encodeURIComponent(q) + (page ? "&pageToken=" + encodeURIComponent(page) : ""));
      for (const m of (l && l.messages) || []) { if (ids.length >= cap) { more = true; break; } if (ids.indexOf(String(m.id)) < 0) ids.push(String(m.id)); }
      page = l && l.nextPageToken ? String(l.nextPageToken) : "";
      if (page && ids.length >= cap) more = true;
    } while (page && !more);
    return { query: q, rest, ids, more };
  }
  // A few examples for the approval, so the person can see what would go.
  async function peek(ids) {
    const got = await Promise.all(ids.map((id) => google.api("GET", base() + "/messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject")
      .then((m) => oneLine(header(m, "From"), 60) + " | " + (oneLine(header(m, "Subject"), 80) || "(no subject)")).catch(() => null)));
    return got.filter(Boolean);
  }
  async function archiveMany(ids) {
    const list = (ids || []).map(String).filter((id) => /^[A-Za-z0-9_\-]{6,40}$/.test(id));
    let done = 0;
    for (let i = 0; i < list.length; i += 1000) { // Gmail's batch limit
      const part = list.slice(i, i + 1000);
      await google.api("POST", base() + "/messages/batchModify", { ids: part, removeLabelIds: ["INBOX"] });
      done += part.length;
    }
    return done;
  }
  return { archive, markRead, inboxIds, peek, archiveMany, search, read, propose, answered, sweep, _mime: mime };
};
