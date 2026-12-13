"use strict";
/*
  The Email clean-up tab: find marketing and spam senders in the inbox, the person ticks some, sees the exact count, and
  approves; then every inbox email from them is archived (out of the inbox, still in All Mail, never deleted).
  All mail access goes through the Composio gateway, with the tools named in atlas-settings.json ("emailTidy"):
    scan     up to scanCap inbox emails from Promotions or with "unsubscribe", 500 per call (sender and subject only)
    count    the ids of every inbox email from the ticked senders (ids only)
    archive  ALWAYS an approval made by the gateway at count time; only the person's Archive tap runs it
  The sender grouping (one company, many addresses) is the same as before the move to Composio.
*/
const oneLine = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n || 200);
function addrsIn(s) { return (String(s || "").toLowerCase().match(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/g) || []); }

// One company often mails from many addresses (nytdirect@nytimes.com, cooking@nytimes.com, news@e.newyorktimes.com).
// Addresses on the same main domain are one sender, and domains that send under the same name are joined too.
// Mail providers and newsletter platforms are shared by unrelated senders, so those stay one address each.
const SHARED_DOMAINS = /^(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|zoho|yandex|fastmail|hey|substack|beehiiv|mailchimpapp|mcsv|convertkit|ck|buttondown|ghost|medium|patreon|sendgrid|mailgun|amazonses|sparkpostmail|constantcontact|hubspotemail|klaviyomail|groups\.google|googlegroups)\.[a-z.]+$/;
const GENERIC_NAMES = /^(?:no ?reply|do ?not ?reply|info|news|newsletter|team|support|hello|hi|notifications?|alerts?|updates?|admin|mailer|marketing|sales|service|customer service|store|shop|deals|offers)$/;
function mainDomain(d) {
  const p = d.split(".");
  if (p.length > 2 && p[p.length - 1].length === 2 && /^(?:co|com|org|net|ac|gov|edu|ne|or)$/.test(p[p.length - 2])) return p.slice(-3).join(".");
  return p.slice(-2).join(".");
}
function groupSenders(addrs) {
  const parent = {}, find = (k) => { while (parent[k] !== k) k = parent[k] = parent[parent[k]]; return k; };
  const join = (a, b) => { parent[a] = parent[a] || a; parent[b] = parent[b] || b; const x = find(a), y = find(b); if (x !== y) parent[y] = x; };
  addrs.forEach((s) => {
    const dom = s.email.split("@")[1], main = mainDomain(dom), shared = SHARED_DOMAINS.test(main) || SHARED_DOMAINS.test(dom);
    s.dom = dom; s.main = main; s.shared = shared;
    s.key = shared ? "a:" + s.email : "d:" + main;
    join(s.key, s.key);
    if (shared) return; // a person's or a newsletter's own name never joins two domains together
    Object.keys(s.names).forEach((n) => {
      const k = n.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
      if (k.length >= 4 && !GENERIC_NAMES.test(k)) join(s.key, "n:" + k);
    });
  });
  const groups = new Map();
  addrs.forEach((s) => {
    const root = find(s.key);
    let g = groups.get(root);
    if (!g) groups.set(root, g = { key: "", names: {}, emails: [], domains: [], count: 0, subject: s.subject, top: 0, promo: false, unsub: false, edu: false, shared: s.shared });
    g.emails.push(s.email); g.count += s.count;
    if (!s.shared && g.domains.indexOf(s.main) < 0) g.domains.push(s.main);
    if (s.count > g.top) { g.top = s.count; g.subject = s.subject; }
    Object.keys(s.names).forEach((n) => { g.names[n] = (g.names[n] || 0) + s.names[n]; });
    g.promo = g.promo || s.promo; g.unsub = g.unsub || s.unsub; g.edu = g.edu || /\.edu$/.test(s.dom);
  });
  return [...groups.values()].map((g) => {
    g.emails.sort(); g.domains.sort();
    const ranked = Object.keys(g.names).sort((a, b) => g.names[b] - g.names[a] || a.length - b.length), name = ranked[0] || "";
    // The key names exactly what gets archived: whole domains for a company, the one address otherwise.
    g.key = g.shared ? g.emails[0] : g.domains.join(",");
    return { key: g.key, name: name || (g.shared ? "" : g.domains[0]), email: g.shared ? g.emails[0] : "", emails: g.emails, domains: g.domains, otherNames: ranked.slice(1, 4), moreNames: Math.max(0, ranked.length - 4), count: g.count, subject: g.subject, promo: g.promo, unsub: g.unsub, edu: g.edu };
  }).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

module.exports = function createMailTidy(o) {
  // o.gateway; o.settings() -> the emailTidy section
  const S = () => o.settings();
  const pageOf = (data) => String((data && (data.nextPageToken || data.next_page_token)) || "");

  // Senders in the inbox's marketing mail, grouped by company. progress(done, total) is called after each page.
  async function marketingSenders(progress) {
    const sc = S().scan, cap = S().scanCap, by = new Map();
    let page = "", seen = 0, more = false;
    do {
      const r = await o.gateway.execute(sc.slug, Object.assign({}, sc.args, page ? { [sc.pageArg]: page } : {}), { maxTier: "green", source: "user" });
      if (!r.ok) throw new Error(r.error);
      const list = (r.data && r.data.messages) || [];
      for (const m of list) {
        if (seen >= cap) { more = true; break; }
        seen++;
        const from = String(m.sender || m.from || ""), addr = addrsIn(from)[0];
        if (!addr) continue;
        let s = by.get(addr);
        if (!s) by.set(addr, s = { email: addr, names: {}, count: 0, subject: oneLine(m.subject, 90) || "(no subject)", promo: false, unsub: false });
        const name = oneLine(from.replace(/<[^>]*>/g, " ").replace(/["']/g, ""), 60);
        if (name && name.toLowerCase() !== addr) s.names[name] = (s.names[name] || 0) + 1;
        s.count++;
        const promo = (m.labelIds || []).indexOf("CATEGORY_PROMOTIONS") >= 0;
        if (promo) s.promo = true; else s.unsub = true; // the search only finds Promotions or mail mentioning unsubscribe
      }
      page = pageOf(r.data);
      if (page && seen >= cap) more = true;
      if (progress) progress(seen, Math.max(seen, Math.min(cap, seen + (page ? 500 : 0))));
    } while (page && !more);
    return { senders: groupSenders([...by.values()]), scanned: seen, missed: 0, more };
  }

  // Every inbox email from these senders (ids only): exact addresses, or whole domains. 15 to a search.
  async function idsFromSenders(terms, cap) {
    const ls = S().list, list = [...new Set((terms || []).map((a) => String(a).toLowerCase()))].filter((a) => /^(?:[a-z0-9._%+\-]+@)?[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}$/.test(a));
    const ids = new Set(); let more = false;
    for (let i = 0; i < list.length && !more; i += 15) {
      let page = "";
      do {
        const r = await o.gateway.execute(ls.slug, Object.assign({}, ls.args, { [ls.queryArg]: "in:inbox from:(" + list.slice(i, i + 15).join(" OR ") + ")" }, page ? { [ls.pageArg]: page } : {}), { maxTier: "green", source: "user" });
        if (!r.ok) throw new Error(r.error);
        for (const m of (r.data && r.data.messages) || []) { if (ids.size >= cap) { more = true; break; } ids.add(String(m.id || m.messageId)); }
        page = pageOf(r.data);
      } while (page && !more);
    }
    return { ids: [...ids], more };
  }

  // The archive, as gateway approvals (one per batch of up to 1,000). Nothing moves until runApproved.
  async function proposeArchive(ids) {
    const ar = S().archive, out = [];
    for (let i = 0; i < ids.length; i += ar.batch) {
      const r = await o.gateway.execute(ar.slug, Object.assign({}, ar.args, { [ar.idsArg]: ids.slice(i, i + ar.batch) }), { forceApproval: true, source: "user" });
      if (r.code !== "needs_approval") { out.forEach((id) => o.gateway.cancelApproval(id)); throw new Error(r.error || "Couldn't prepare the archive."); }
      out.push(r.approval.id);
    }
    return out;
  }
  async function runArchive(approvalIds, sizes) {
    let done = 0;
    for (let i = 0; i < approvalIds.length; i++) {
      const r = await o.gateway.runApproved(approvalIds[i]);
      if (!r.ok) { approvalIds.slice(i + 1).forEach((id) => o.gateway.cancelApproval(id)); throw new Error(r.error + (done ? " (" + done + " were archived before this)" : "")); }
      done += sizes[i];
    }
    return done;
  }
  const cancel = (approvalIds) => (approvalIds || []).forEach((id) => o.gateway.cancelApproval(id));
  return { marketingSenders, idsFromSenders, proposeArchive, runArchive, cancel, _groupSenders: groupSenders };
};
