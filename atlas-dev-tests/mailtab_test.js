// Email tab: find marketing senders, tick some, approve, archive. Run with: bash sandbox.sh mailtab_run.sh
const http = require("http"), fs = require("fs");
const PORT = 3121, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(method, path, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { "Content-Type": "application/json" } }, (x) => { let t = ""; x.on("data", (c) => (t += c)); x.on("end", () => { let j = null; try { j = JSON.parse(t); } catch (e) {} res({ status: x.statusCode, body: t, json: j }); }); });
    r.on("error", rej); if (body != null) r.write(JSON.stringify(body)); r.end();
  });
}
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const batches = () => lines("mock_google.log").filter((x) => x.batch);
const tidy = (b) => req(b ? "POST" : "GET", "/api/mailtidy", b);
async function until(fn, ms) { const t = Date.now(); while (Date.now() - t < (ms || 8000)) { const v = await fn(); if (v) return v; await sleep(120); } return null; }

(async () => {
  let r = await tidy();
  ok("before Google is connected it says to connect", r.status === 200 && r.json.ready === false);
  r = await tidy({ action: "scan" });
  ok("a search before connecting is refused", r.status === 400 && /Connect Google/.test(r.json.error), r.body);

  r = await req("POST", "/api/google/connect", {}); const u = new URL(r.json.url);
  await new Promise((res) => http.get("http://127.0.0.1:4999/challenge?c=" + encodeURIComponent(u.searchParams.get("code_challenge")), (x) => { x.resume(); x.on("end", res); }));
  await req("GET", "/google/callback?code=goodcode&state=" + u.searchParams.get("state"));

  r = await tidy({ action: "scan" });
  ok("the search starts", r.status === 200 && r.json.ready && r.json.modify, r.body);
  const v = (await until(async () => { const x = await tidy(); return !x.json.scanning && x.json.scannedAt && x.json; }, 30000)) || {};
  ok("the inbox search looks for promotions and unsubscribe links", lines("mock_google.log").some((x) => x.search === "in:inbox (category:promotions OR unsubscribe)"));
  const s = v.senders || [];
  const by = Object.fromEntries(s.map((x) => [x.key, x]));
  const nyt = by["newyorktimes.com,nytimes.com"];
  ok("one company on several addresses and domains is one sender", nyt && nyt.count === 450 && nyt.emails.length === 3 && nyt.domains.join() === "newyorktimes.com,nytimes.com" && v.scanned === 1200, JSON.stringify(s.map((x) => [x.key, x.count])));
  ok("the company shows its most common name", nyt && nyt.name === "The New York Times", nyt && nyt.name);
  ok("its other names are listed too", nyt && nyt.otherNames.join() === "NYT Cooking" && nyt.moreNames === 0 && by["kayak.example"].otherNames.length === 0, nyt && JSON.stringify(nyt.otherNames));
  ok("two people on gmail.com stay separate", by["jane.doe@gmail.com"] && by["bob.smith@gmail.com"] && by["jane.doe@gmail.com"].emails.length === 1 && by["jane.doe@gmail.com"].name === "Jane Doe" && !by["gmail.com"]);
  ok("six senders in all, biggest first", s.length === 6 && s[0] === nyt && s.slice(1).every((x) => x.count === 150), JSON.stringify(s.map((x) => [x.key, x.count])));
  ok("names, tags and an example subject are shown", by["kayak.example"] && by["kayak.example"].name === "KAYAK" && by["kayak.example"].unsub && by["kayak.example"].promo && /Sale number/.test(by["kayak.example"].subject) && !by["shop.example"].unsub, JSON.stringify(by["kayak.example"]));
  ok("college senders are flagged", by["state.edu"] && by["state.edu"].edu && by["state.edu"].name === "State College" && !by["shop.example"].edu);
  ok("a used-up Gmail quota is waited out instead of failing the search", lines("mock_google.log").some((x) => x.quota) && !v.error && v.scanned === 1200, v.error);
  const busy = lines("mock_google.log").filter((x) => x.busy).length;
  ok("when Gmail is busy the search retries and still reads every email", busy >= 12 && v.missed === 0 && s.reduce((n, x) => n + x.count, 0) === 1200, "busy " + busy + ", missed " + v.missed);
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
  const q = lines("mock_google.log").filter((x) => /^in:inbox \(from:\(/.test(x.search || "")).pop();
  ok("the count searches the inbox for the whole domains and every address seen", q && ["newyorktimes.com", "nytimes.com", "cooking@nytimes.com", "news@e.newyorktimes.com", "kayak.example"].every((t) => q.search.split(/[( )]/).indexOf(t) >= 0) && !/evil/.test(q.search), q && q.search);
  ok("nothing is archived before approval", !batches().length);

  r = await tidy({ action: "cancel" });
  ok("Cancel drops the approval and archives nothing", !r.json.pending && !batches().length);
  r = await tidy({ action: "archive", token: pend.token });
  ok("a cancelled approval cannot be used", r.status === 400 && !batches().length, r.body);

  const p2 = (await tidy({ action: "count", senders: ["newyorktimes.com,nytimes.com", "kayak.example"] })).json.pending;
  r = await tidy({ action: "archive", token: p2.token });
  const b = batches();
  ok("Archive moves exactly those 600 out of the inbox", r.status === 200 && b.length === 1 && b[0].batch === 600 && b[0].ids.every((id) => [1, 3, 4, 5].indexOf(Number(id.slice(4)) % 8) >= 0), r.body);
  ok("only the INBOX label is removed and nothing is deleted", b.every((x) => x.remove.join() === "INBOX" && !x.add));
  ok("the tab says what happened and drops the archived senders", /Archived 600 emails from 2 senders/.test(r.json.last) && r.json.senders.length === 4 && !r.json.senders.some((x) => x.key === "kayak.example"), r.body);
  const h = (await req("GET", "/api/history")).json.messages;
  ok("the chat records it", h.some((m) => /Archived 600 emails from 2 senders/.test(m.text) && /The New York Times/.test(m.text)));
  r = await tidy({ action: "archive", token: p2.token });
  ok("the same approval cannot archive twice", r.status === 400 && batches().length === 1, r.body);

  const p3 = (await tidy({ action: "count", senders: ["jane.doe@gmail.com"] })).json.pending;
  const q3 = lines("mock_google.log").filter((x) => /^in:inbox \(?from:\(/.test(x.search || "")).pop();
  ok("a person on gmail.com is searched by address, never the whole of gmail.com", p3 && p3.n === 150 && q3 && /jane\.doe@gmail\.com/.test(q3.search) && q3.search.split(/[( )]/).indexOf("gmail.com") < 0, q3 && q3.search);
  r = await tidy({ action: "archive", token: p3.token });
  ok("archiving her leaves the other gmail.com person alone", batches().length === 2 && batches()[1].ids.every((id) => Number(id.slice(4)) % 8 === 6) && r.json.senders.some((x) => x.key === "bob.smith@gmail.com"), r.body);

  console.log(bad ? bad + " failed" : "all passed"); process.exit(0);
})().catch((e) => { console.log("FAIL crashed: " + e.stack); process.exit(0); });
