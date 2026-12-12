// Tier rules on sample Composio slugs (no network). Run with: bash sandbox.sh tiers_run.sh
const fs = require("fs"), path = require("path"), os = require("os");
const APP = path.join(__dirname, "atlas-control-center");
const { DEFAULTS } = require(path.join(APP, "settings.js"));
const ovFile = path.join(os.tmpdir(), "atlas-tier-overrides-" + process.pid + ".json");
try { fs.unlinkSync(ovFile); } catch (e) { /* none */ }
const tiers = require(path.join(APP, "composio", "tiers.js"))({ settings: () => DEFAULTS.tiers, overridesFile: ovFile });
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (c || x === undefined ? "" : " | " + x)); };
const RO = ["important", "readOnlyHint"];
const t = (slug, toolkit, tags, args, ctx) => tiers.classify({ slug, toolkit, tags }, args, ctx);
const expect = (want, slug, toolkit, tags, args, ctx) => { const r = t(slug, toolkit, tags, args, ctx); ok(slug + (args ? " " + JSON.stringify(args) : "") + (ctx && ctx.untrusted ? " (after untrusted)" : "") + " is " + want, r.tier === want, r.tier + ": " + r.reason); };

expect("green", "TODOIST_GET_ALL_TASKS", "todoist", RO);
expect("green", "GMAIL_FETCH_EMAILS", "gmail", RO);
expect("green", "GMAIL_LIST_LABELS", "gmail", RO);               // LABELS is a noun here: the first action word decides
expect("green", "GMAIL_GET_DRAFT", "gmail", RO);
expect("green", "GOOGLECALENDAR_FIND_FREE_SLOTS", "googlecalendar", RO);
expect("yellow", "TODOIST_CREATE_TASK", "todoist", []);
expect("yellow", "TODOIST_CLOSE_TASK", "todoist", []);
expect("yellow", "GMAIL_CREATE_EMAIL_DRAFT", "gmail", []);
expect("yellow", "GMAIL_ADD_LABEL_TO_EMAIL", "gmail", []);
expect("yellow", "GOOGLECALENDAR_CREATE_EVENT", "googlecalendar", [], { summary: "Dentist", start_datetime: "2026-12-14T09:00" });
expect("red", "GOOGLECALENDAR_CREATE_EVENT", "googlecalendar", [], { summary: "Lunch", attendees: ["sam@example.com"] });
expect("yellow", "GOOGLECALENDAR_CREATE_EVENT", "googlecalendar", [], { summary: "Hold", attendees: [] });
expect("red", "GMAIL_MODIFY_THREAD_LABELS", "gmail", [], { thread_id: "1", add_label_ids: ["TRASH"] });
expect("yellow", "GMAIL_MODIFY_THREAD_LABELS", "gmail", [], { thread_id: "1", remove_label_ids: ["INBOX"] });
expect("red", "GMAIL_SEND_EMAIL", "gmail", []);
expect("red", "GMAIL_REPLY_TO_THREAD", "gmail", []);
expect("red", "GMAIL_FORWARD_MESSAGE", "gmail", []);
expect("red", "GMAIL_MOVE_TO_TRASH", "gmail", []);
expect("red", "GMAIL_CREATE_FILTER", "gmail", []);              // mail rules affect what happens to mail: sensitive
expect("red", "GMAIL_UPDATE_VACATION_SETTINGS", "gmail", []);   // auto-replies go to other people
expect("red", "TODOIST_DELETE_TASK", "todoist", []);
expect("red", "TODOIST_BULK_CREATE_TASKS", "todoist", []);
expect("red", "TODOIST_INVITE_PROJECT_COLLABORATOR", "todoist", []);
expect("red", "GOOGLECALENDAR_ACL_PATCH", "googlecalendar", []);
expect("red", "SOMEAPP_FROBNICATE_WIDGET", "someapp", []);       // unrecognized
expect("red", "SOMEAPP_LIST_THINGS", "someapp", ["important"]);  // says it reads, Composio does not mark it read-only
expect("green", "SOMEAPP_LIST_THINGS", "someapp", null);         // tags not known yet: the name decides
expect("green", "SOMEAPP_EXPORT_REPORT", "someapp", RO);          // no known word, but Composio marks it read-only
expect("red", "SOMEAPP_GET_THING", "someapp", ["readOnlyHint", "destructiveHint"]);
expect("red", "TODOIST_CREATE_TASK", "todoist", [], { content: "x" }, { untrusted: true });
expect("green", "GMAIL_FETCH_EMAILS", "gmail", RO, {}, { untrusted: true });

ok("an overrides file is created with help text", fs.existsSync(ovFile) && /tier/i.test(fs.readFileSync(ovFile, "utf8")));
fs.writeFileSync(ovFile, JSON.stringify({ overrides: { GMAIL_LIST_SEND_AS: "green", TODOIST_CREATE_TASK: "red" } }));
const later = Date.now() + 3500; while (Date.now() < later) { /* the overrides file is re-read every 3 s */ }
expect("green", "GMAIL_LIST_SEND_AS", "gmail", RO);
expect("red", "TODOIST_CREATE_TASK", "todoist", []);
fs.writeFileSync(ovFile, "{ not json");
const later2 = Date.now() + 3500; while (Date.now() < later2) { /* wait for the re-read */ }
expect("yellow", "TODOIST_CREATE_TASK", "todoist", []);         // a broken overrides file is ignored, not trusted
try { fs.unlinkSync(ovFile); } catch (e) { /* gone */ }
console.log(bad ? "FAILED " + bad : "ALL PASS");
process.exit(bad ? 1 : 0);
