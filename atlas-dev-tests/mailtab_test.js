// Email tab through the Composio gateway (fake SDK): find marketing senders, tick some, approve, archive.
// Run with: bash sandbox.sh mailtab_run.sh
const http = require("http"), fs = require("fs");
const PORT = 3121, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ } res({ status: x.statusCode, body: t, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const execs = (slug) => lines("fake_composio.log").filter((x) => x.exec && (!slug || x.exec === slug));
const batches = () => execs("GMAIL_BATCH_MODIFY_MESSAGES");
const tidy = (b) => req(b ? "POST" : "GET", "/api/mailtidy", b);
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(150); } return null; }
const refresh = async () => { await sleep(4200); return (await req("GET", "/api/composio/status?refresh=1")).json; };

(async () => {
  await until(async () => { const s = (await req("GET", "/api/composio/status")).json; return s && s.refreshedAt; }, 20000);
  fs.writeFileSync("fake_state.json", JSON.stringify({ connected: ["todoist", "googlecalendar"] }));
  await refresh();
  let r = await tidy();
  ok("without Gmail connected the tab says so", r.status === 200 && r.json.ready === false, r.body);
  r = await tidy({ action: "scan" });
  ok("a search without Gmail is refused, pointing to Connections", r.status === 400 && /Connect Gmail/.test(r.json.error), r.body);
  fs.writeFileSync("fake_state.json", "{}");
  await refresh();

  r = await tidy({ action: "scan" });
  ok("the search starts", r.status === 200 && r.json.ready, r.body);
  const v = (await until(async () => { const x = await tidy(); return !x.json.scanning && x.json.scannedAt && x.json; }, 30000)) || {};
  const scans = execs("GMAIL_FETCH_EMAILS").filter((x) => /category:promotions OR unsubscribe/.test(x.args.query));
  ok("the inbox search looks for promotions and unsubscribe links", scans.length > 0 && /^in:inbox \(category:promotions OR unsubscribe\)$/.test(scans[0].args.query), JSON.stringify(scans[0]));
  ok("1,200 emails take 3 Composio calls (500 at a time), not one per email", scans.length === 3 && v.scanned === 1200, scans.length + " calls, " + v.scanned + " scanned");
  ok("the scan never asks for email bodies", scans.every((x) => x.args.include_payload === false));
  const s = v.senders || [], by = Object.fromEntries(s.map((x) => [x.key, x])), nyt = by["newyorktimes.com,nytimes.com"];
  ok("one company on several addresses and domains is one sender", nyt && nyt.count === 450 && nyt.emails.length === 3 && nyt.domains.join() === "newyorktimes.com,nytimes.com", JSON.stringify(s.map((x) => [x.key, x.count])));
  ok("the company shows its most common name, and its other names", nyt && nyt.name === "The New York Times" && nyt.otherNames.join() === "NYT Cooking", nyt && JSON.stringify([nyt.name, nyt.otherNames]));
  ok("two people on gmail.com stay separate", by["jane.doe@gmail.com"] && by["bob.smith@gmail.com"] && by["jane.doe@gmail.com"].name === "Jane Doe" && !by["gmail.com"]);
  ok("six senders in all, biggest first", s.length === 6 && s[0] === nyt && s.slice(1).every((x) => x.count === 150), JSON.stringify(s.map((x) => [x.key, x.count])));
  ok("tags: Promotions from Gmail's label, the rest as unsubscribe mail", by["kayak.example"] && by["kayak.example"].promo && /Sale number/.test(by["kayak.example"].subject) && by["shop.example"].unsub && !by["shop.example"].promo, JSON.stringify([by["kayak.example"], by["shop.example"]].map((x) => x && [x.promo, x.unsub])));
  ok("college senders are flagged", by["state.edu"] && by["state.edu"].edu && by["state.edu"].name === "State College");
  ok("searching archives nothing", !batches().length);

  r = await tidy({ action: "count", senders: [] });
  ok("nothing ticked is refused", r.status === 400, r.body);
  r = await tidy({ action: "count", senders: ["evil.example"] });
  ok("a sender that is not on the list is refused", r.status === 400, r.body);
  r = await tidy({ action: "archive", token: "made-up" });
  ok("archive without a real approval is refused", r.status === 400 && !batches().length, r.body);

  r = await tidy({ action: "count", senders: ["newyorktimes.com,nytimes.com", "KAYAK.example", "evil.example"] });
  const pend = r.json && r.json.pending;
  ok("ticking two senders asks to approve the exact number", pend && pend.n === 600 && pend.senders.join() === "The New York Times,KAYAK" && pend.token, r.body);
  const q = execs("GMAIL_LIST_MESSAGES").pop();
  ok("the count searches the inbox for the whole domains and every address seen", q && ["newyorktimes.com", "nytimes.com", "cooking@nytimes.com", "news@e.newyorktimes.com", "kayak.example"].every((t) => q.args.q.split(/[( )]/).indexOf(t) >= 0) && !/evil/.test(q.args.q), q && q.args.q);
  ok("nothing is archived before approval (the gateway holds it as an approval)", !batches().length);

  r = await tidy({ action: "cancel" });
  ok("Cancel drops the approval and archives nothing", !r.json.pending && !batches().length);
  r = await tidy({ action: "archive", token: pend.token });
  ok("a cancelled approval cannot be used", r.status === 400 && !batches().length, r.body);

  const p2 = (await tidy({ action: "count", senders: ["newyorktimes.com,nytimes.com", "kayak.example"] })).json.pending;
  r = await tidy({ action: "archive", token: p2.token });
  const b = batches();
  ok("Archive moves exactly those 600 out of the inbox, in one call", r.status === 200 && b.length === 1 && b[0].args.messageIds.length === 600 && b[0].args.messageIds.every((id) => [0, 1, 3, 4].indexOf(Number(id.slice(4)) % 8) >= 0), r.body);
  ok("only the INBOX label is removed and nothing is deleted", b.every((x) => x.args.removeLabelIds.join() === "INBOX" && !x.args.addLabelIds));
  ok("the tab says what happened and drops the archived senders", /Archived 600 emails from 2 senders/.test(r.json.last) && r.json.senders.length === 4 && !r.json.senders.some((x) => x.key === "kayak.example"), r.body);
  ok("the chat records it", (await req("GET", "/api/history")).json.messages.some((m) => /Archived 600 emails from 2 senders/.test(m.text) && /The New York Times/.test(m.text)));
  r = await tidy({ action: "archive", token: p2.token });
  ok("the same approval cannot archive twice", r.status === 400 && batches().length === 1, r.body);

  const p3 = (await tidy({ action: "count", senders: ["jane.doe@gmail.com"] })).json.pending;
  const q3 = execs("GMAIL_LIST_MESSAGES").pop();
  ok("a person on gmail.com is searched by address, never the whole of gmail.com", p3 && p3.n === 150 && q3 && /jane\.doe@gmail\.com/.test(q3.args.q) && q3.args.q.split(/[( )]/).indexOf("gmail.com") < 0, q3 && q3.args.q);
  r = await tidy({ action: "archive", token: p3.token });
  ok("archiving her leaves the other gmail.com person alone", batches().length === 2 && batches()[1].args.messageIds.every((id) => Number(id.slice(4)) % 8 === 6) && r.json.senders.some((x) => x.key === "bob.smith@gmail.com"), r.body);

  console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(0); });
