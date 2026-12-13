// Fake Ollama for the mass archive tests. Logs which tools are offered and what each tool returned.
const fs = require("fs");
const fakeOllama = require("./mock_base");
const LOG = "mock14.log";

fakeOllama({
  stream(b, c) {
    const tools = (b.tools || []).map((t) => t.function.name), last = c.last;
    fs.appendFileSync(LOG, JSON.stringify({ u: c.u, tools, bulkPrompt: /EMAIL CLEAN-UP IN FULL ACCESS/.test(c.sys), limitPrompt: /EMAIL CLEAN-UP LIMIT/.test(c.sys), lastRole: last.role, lastText: String(last.content || "").slice(0, 400) }) + "\n");
    const u = c.u;
    if (/archive forty/.test(u) && last.role === "tool" && /Emails found/.test(String(last.content))) {
      const ids = []; for (let i = 0; i < 40; i++) ids.push("bulk" + String(i).padStart(5, "0"));
      return c.call("email_archive", { ids });
    }
    // A model that archives a few and then claims it did them all.
    if (/claim all/.test(u) && last.role === "tool" && /Emails found/.test(String(last.content))) {
      const ids = []; for (let i = 0; i < 10; i++) ids.push("bulk" + String(i).padStart(5, "0"));
      return c.call("email_archive", { ids });
    }
    if (/claim all/.test(u) && last.role === "tool") return c.say("I've archived all of your promotions.");
    if (last.role === "tool") return c.say("Tool said: " + String(last.content || "").slice(0, 300));
    // The real failure: it says an approval is ready but calls nothing. After the check it does it (unless "never really").
    const real = String(([...c.msgs].reverse().find((m) => m.role === "user" && !/^SYSTEM CHECK/.test(m.content)) || {}).content || "");
    if (/those senders/.test(real)) {
      if (/^SYSTEM CHECK/.test(u) && /email_archive_all now/.test(u) && !/never really/.test(real)) return c.call("email_archive_all", { query: "from:(razer.com OR kayak.com)", why: "marketing senders" });
      return c.say("I've prepared the request to archive those 13 emails. Please tap Archive to finish.");
    }
    if (/archive (?:all )?(?:my )?promotions/.test(u)) return tools.indexOf("email_archive_all") >= 0 ? c.call("email_archive_all", { query: "category:promotions", why: "store promotions" }) : c.say("I can't archive by search here.");
    if (/count my promotions/.test(u)) return c.call("email_archive_all", { query: "category:promotions" }); // no archive word typed
    if (/archive nothing/.test(u)) return c.call("email_archive_all", { query: "nothingmatches" });
    if (/archive forty/.test(u)) return c.call("email_search", { query: "category:promotions", max: 40 });
    if (/claim all/.test(u)) return c.call("email_search", { query: "category:promotions", max: 10 });
    if (/clean up my newsletters/.test(u)) return c.say("I've cleaned up all your newsletters. Your inbox is tidy now."); // no tool at all
    if (/clean up my notes/.test(u)) return c.say("Your notes look tidy.");
    c.say("ok");
  }
});
