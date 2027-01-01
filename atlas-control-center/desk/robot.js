"use strict";
// Robot checks (README 115): "prove you're a person". Only a person may answer one, so here is how Atlas notices a check, asks for it to
// be done, and goes on once it is gone. Nothing here answers a check, hides what he is, or presses anything on the page.
const TEXT = /bots use DuckDuckGo too|complete the following challenge|\b(?:confirm|verify|verifying|prove|checking)\b[^.]{0,40}\bhuman\b|unusual traffic|\b(?:are|you're|i'?m|i am) not a robot|performing security verification|checking your browser before|press (?:&|and) hold|review the security of your connection/i;
const TITLE = /^(?:just a moment|robot check|are you a robot|human verification|security check)/i;
const NAME = /\b(?:not a robot|(?:i am|i'm|verify you are|verify that you are) (?:a )?human|captcha)\b/i; // a button or box that answers a check

// Runs in the page and only looks. "wall": a check stands in front of everything. "form": one sits in the form of item i, not answered yet. "" : none.
const LOOK = (i) => `(() => {
  const vis = (e, min) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > (min > 0 ? min : 20) && r.height > (min > 0 ? min : 20) && r.bottom + scrollY > 0 && r.right + scrollX > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0; };
  const all = (q, root) => [...(root || document).querySelectorAll(q)], any = (q, root) => all(q, root).some((e) => vis(e));
  const TOKEN = "[name=g-recaptcha-response],[name=h-captcha-response],[name=cf-turnstile-response]", answered = (root) => all(TOKEN, root).some((e) => e.value);
  const t = (document.body ? document.body.innerText : "").trim(), short = t.length < 1800;
  const fields = all("textarea").filter((e) => vis(e, 6)).length * 2 + all("input:not([type]),input[type=text],input[type=email],input[type=tel],input[type=password]").filter((e) => vis(e, 6)).length; // two or more: a form to fill in, with a check in it at most
  if (/bots use DuckDuckGo too/i.test(t.slice(0, 20000)) || any("form#captcha-form,#px-captcha,.anomaly-modal__modal,iframe[src*='captcha-delivery.com']")) return "wall";
  if (all("iframe[src*='/bframe'],iframe[src*='frame=challenge']").some((e) => vis(e) && e.getBoundingClientRect().height > 150)) return "wall"; // the picture puzzle is open
  if (short && !/you have been blocked/i.test(t) && !answered() && (${TITLE}.test(document.title) || (fields < 2 && ${TEXT}.test(t)) || any("#challenge-form,#challenge-stage,#challenge-running"))) return "wall";
  const e = ${i === "active" ? "document.activeElement" : i == null ? "null" : "(globalThis.__els || [])[" + Number(i) + "]"}; if (!e || !e.isConnected || e === document.body || e.tagName === "A") return "";
  const form = e.closest("form"); if (!form && !/^(INPUT|TEXTAREA)$/.test(e.tagName) && !/\\b(?:submit|send|sign|log ?in|continue|next|post|register|search|verify)\\b/i.test(e.innerText || "")) return "";
  const root = form || document.body, box = all("iframe[src*='recaptcha'][src*='anchor']", root).some((f) => vis(f) && !/size=invisible/.test(f.src)) || any(".h-captcha iframe,.cf-turnstile", root), own = all("input[type=checkbox],[role=checkbox]", root).some((c) => vis(c.closest("label") || c, 6) && ${NAME}.test(c.getAttribute("aria-label") || (c.labels && c.labels[0] && c.labels[0].innerText) || "") && !c.checked && c.getAttribute("aria-checked") !== "true");
  return (box && !answered(root)) || own ? "form" : "";
})()`;

// o.web (chrome.js), o.ask(text, yes, no, detail, ms, quiet) -> { answer: promise of true, false or null (no answer in time), close(label) }, o.go(job) throws when
// the job was stopped, o.settings(), o.note(job, text), o.log(text), o.sleep
function create(o) {
  const say = (host) => host.replace(/^www\./, "").slice(0, 60);
  async function look(i) { try { return await o.web.human(i); } catch (e) { if (!o.web.isOpen()) throw new Error("Atlas's browser window was closed."); return "moving"; } } // between two pages
  // Is there a check? Then the person is asked, and this waits until it is gone. Returns false (there was none) or true (it was there and is done).
  // Throws when they skip it or nobody comes. x: { i: the item he is about to use, skip: the page may be left out, quiet, minutes }
  async function wait(j, x) {
    x = x || {}; const S = o.settings(), grace = S.robotGraceMs == null ? 5000 : S.robotGraceMs; if (!(await look(x.i))) return false;
    for (let t = 0; t < grace; t += 500) { await o.sleep(500); o.go(j); if (!(await look(x.i))) return false; } // some only look at the browser for a moment and let it in
    const host = say(new URL(await o.web.url()).hostname); if (j.passed && j.passed[host]) return false;
    if (j.alone) throw skipped("There is a robot check on " + host + ", and you skipped the last one.");
    const from = Date.now(), ms = (x.minutes || S.robotMinutes || 30) * 60000, no = x.skip ? "Skip this page" : "Stop"; let open = null, again = false;
    await o.web.unpoint(); await o.web.front(); o.note(j, "Waiting for you: a robot check on " + host + "."); o.log("A robot check on " + host + ". Asked you to do it.");
    try {
      for (;;) {
        open = o.ask(again ? "I still see a robot check on " + host + ". Is it really done?" : host + " has a robot check, and only you can do it. Do it in Atlas's browser window on the PC, then he goes on by himself.", again ? "Go on anyway" : "I've done it", no,
          "Atlas never answers these checks. When it's gone he notices it himself; you don't have to press anything here.", Math.max(1000, from + ms - Date.now()), !!x.quiet || again);
        let said; open.answer.then((v) => { said = v; }); let clear = 0;
        while (said === undefined) { await o.sleep(700); o.go(j); clear = (await look(x.i)) ? 0 : clear + 1; if (clear > 1 && said === undefined) { open.close("Done"); said = "gone"; } }
        open = null; o.go(j);
        if (said === "gone") break;
        if (said === null) { j.alone = true; throw skipped("Nobody did the robot check on " + host + " in time."); }
        if (said === false) { j.alone = true; throw skipped("You skipped the robot check on " + host + "."); }
        if (again) { (j.passed = j.passed || {})[host] = true; break; } // they say so twice: he takes their word and sees what the page does
        await o.sleep(900); if (!(await look(x.i))) break; again = true;
      }
      await o.web.settle(8000); await o.web.url(); o.log("The robot check on " + host + " is done. Going on."); return true;
    } finally { if (open) open.close("Closed"); j.waited = (j.waited || 0) + Date.now() - from; o.note(j, ""); }
  }
  const skipped = (t) => Object.assign(new Error(t), { robot: true });
  return { wait };
}

// The same for a page fetched without a browser (web.js): only looks at what came back.
function inHtml(status, headers, html) {
  if (/challenge/i.test(String((headers || {})["cf-mitigated"] || ""))) return true;
  const title = ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || "").trim(), t = String(html || "").slice(0, 300000).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return t.length < 1800 && !/you have been blocked/i.test(t) && (TITLE.test(title) || TEXT.test(t) || (status >= 400 && /captcha-delivery\.com|px-captcha|challenge-platform|awswaf[^"']*captcha/i.test(html)));
}
module.exports = { create, inHtml, LOOK, NAME, TEXT, TITLE };
