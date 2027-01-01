"use strict";
/*
  Atlas settings: everything tunable lives in one file, atlas-settings.json, next to server.js.
  It holds no secrets (API keys stay in config.json or environment variables).

  - On first start the file is written with every setting and its default, so it is easy to read and edit.
  - Settings added in later versions are filled in with their defaults; values you changed are kept.
  - If the file is not valid JSON, Atlas uses the defaults and leaves your file alone so you can fix it.
*/
const fs = require("fs");

const DEFAULTS = {
  composio: {
    userId: "atlas-quinn",        // the one Composio user id every connection belongs to
    timeoutMs: 20000,             // how long one Composio request may take
    readRetries: 2,               // extra tries for READ-ONLY calls after a network failure (never for changes)
    searchLimit: 6,               // most tools returned by one find_tools search
    searchCacheSeconds: 120,      // how long the same search is answered from memory
    schemaCacheMinutes: 10,       // how long a tool's schema is kept before asking Composio again
    refreshMinutes: 15,           // how often Atlas re-asks Composio what is connected (also on start)
    maxResultChars: 6000,         // longest tool result handed to the model (bigger ones are shortened)
    pinnedTools: []               // tool slugs offered directly every turn, max 8 (empty = off)
  },
  // Atlas Hub (hub/index.js): Atlas's own connectors for Todoist, Gmail, Google Calendar and Google Maps. Each service is
  // switched between Composio and the Hub in Connections (data/hub.json). Sign-ins are kept encrypted with Windows DPAPI
  // in %LOCALAPPDATA%\AtlasHub\secrets, never in this file or config.json.
  hub: {
    requirePQ: false              // true: Hub connections offer ONLY post-quantum key exchange (X25519MLKEM768); a service
                                  // that can't do it fails instead of falling back. Off by default: Google and Todoist do it
                                  // anyway (checked 2026-12-16), and Connections shows what each connection used.
  },
  // Composio calls (tool runs and searches; Composio's free plan allows 10,000 a month). Over a limit a call is refused
  // before anything is sent. Approved actions are counted but never stopped. The call log keeps argument NAMES only.
  limits: {
    dailyCalls: 400,              // all Composio calls in a day (about 12,000 a month at most)
    dailyAutoCalls: 150,          // calls Atlas makes on its own in a day (heartbeat, morning summary, work sessions)
    hubDailyCalls: 5000,          // Atlas Hub calls in a day: not billed, so this is only a runaway guard (dailyCalls and
                                  // dailyAutoCalls don't apply to services switched to the Hub)
    perTickCalls: 25,             // calls in one heartbeat tick
    perSessionCalls: 150,         // calls in one work session
    sessionSearches: 40,          // web searches in one work session
    dailyAutoPings: 6,            // phone pings Atlas sends on its own in a day (heartbeat pings and approval cards, work-session
                                  // milestones). Past it they still show in the app, without buzzing your phone. "Finished" pings always go.
                                  // "unlimited" removes the cap.
    logMaxKb: 2048                // the call log (data/composio-calls.jsonl) starts a new file past this size
  },
  // Atlas's journal (journal.js): <notes folder>/journal with journal.md, opinions.md and open_questions.md.
  journal: {
    on: true,                     // reflect after tasks, show the journal in every model call, condense nightly
    folder: "journal",            // folder inside the notes folder
    promptEntries: 5,             // latest entries shown to the model in every call
    promptQuestions: 5,           // newest open questions shown
    promptMaxChars: 3000,         // most journal text added to one call (oldest entries are cut first)
    quietSeconds: 45,             // after a reply that used tools, reflect once the chat has been quiet this long
    idleMinutes: 10,              // after a plain conversation, reflect once it has been quiet this long
    minMessages: 2,               // a plain conversation needs at least this many new messages to be worth an entry
    consolidateTime: "03:30",     // nightly condensing of older entries into opinions (runs at the next chance if missed)
    consolidateWhileResting: true, // condense even in rest mode (the model loads for a minute, then unloads again)
    keepDays: 2,                  // entries older than this many days are condensed and archived
    maxEntries: 60,               // journal.md never holds more entries than this
    maxOpinions: 25,              // opinions.md keeps the most sure ones beyond this
    maxQuestions: 30              // open questions kept (oldest go first)
  },
  // Code (workspace.js, coder.js): Atlas writes and runs code in the atlas-workspace folder, inside a Docker container
  // with no network. Old versions of changed or deleted files go to data/workspace-backups (only you can restore them).
  code: {
    on: true,                     // offer the code tools to Atlas
    timeoutSeconds: 60,           // time limit for one run (Atlas may ask for up to maxTimeoutSeconds)
    maxTimeoutSeconds: 300,
    memoryMb: 512,                // memory limit for one run (no swap)
    cpus: 1,                      // CPU cores one run may use
    pids: 128,                    // most processes one run may start
    maxOutputKb: 64,              // output kept from one run
    maxFileKb: 1024,              // largest file Atlas may write
    maxWorkspaceMb: 200,          // the whole workspace
    maxSteps: 20,                 // steps in one coding task (write, run, fix...)
    maxFailedRuns: 5              // failed runs before Atlas stops and asks you
  },
  // CAD (cad.js): a description becomes a parametric OpenSCAD file, previews, a vision check, and an STL (in the sandbox).
  cad: {
    on: true,
    maxRounds: 3                  // render -> look -> fix rounds before it exports what it has
  },
  // Atlas's own work (mind.js): predictions, its own project, experiments, the weekly self-review, and the daily cap on
  // how long it works on its own (heartbeat ticks, self-started work sessions, project and experiment steps).
  mind: {
    dailyMinutes: 60,             // minutes a day Atlas may spend working on its own ("unlimited" for no cap)
    maxOpenPredictions: 20,
    projectEveryHours: 3,         // a quiet beat returns to its own project at most this often
    experimentEveryHours: 24,
    reviewEveryDays: 7            // the self-review that changes one line of its editable personality file
  },
  // The daily fresh chat (nightly.js): one chat, cleared each night after Atlas has compressed it into a day summary.
  nightly: {
    on: true,                     // false keeps the chat (no nightly summary or clear)
    time: "03:00",                // when it runs; if the PC was off or restarting then, it runs at the next start
    busyMinutes: 30,              // never clears within this many minutes of your last message (it waits and tries again)
    retryMinutes: 15,             // after a failure or while you're chatting, try again this much later
    promptDays: 3                 // the newest day summaries shown to Atlas in every chat
  },
  // The heartbeat (heartbeat.js): Atlas works on its own every few minutes, with no message from you.
  // Each tick: observe (these feeds, GREEN reads only) -> think -> decide (at most maxActions) -> act (tiers apply) -> journal.
  heartbeat: {
    on: true,                     // the kill switch in the control center stops it too
    everyMinutes: 30,             // time between beats (ticks), in minutes; the BPM slider sets it: 1/60 BPM = 60, 60 BPM = 1/60
    feedsEveryMinutes: 15,        // Gmail, Calendar, Todoist and the open-question web search are read at most this often; faster
                                  // beats think again with what was last seen (so a fast heartbeat never floods outside services)
    quietStart: "23:00",          // no ticks from quietStart to quietEnd (same value = no quiet hours)
    quietEnd: "07:30",
    startupDelayMinutes: 5,       // the first tick waits this long after Atlas starts (PC just switched on)
    skipIfChattedMinutes: 3,      // no tick within this many minutes of your last message
    maxActions: 3,                // most actions one tick may take
    maxTickMinutes: 6,            // a tick stops after this long
    maxSearches: 4,               // web searches per tick (observe + curiosity together)
    searchOnObserve: true,        // observe includes one web search on an open question
    curiosity: true,              // with nothing worth doing, research an open question
    curiositySearches: 3,         // searches for one curiosity question
    curiosityReads: 1,            // web pages read for one curiosity question
    researchCooldownHours: 24,    // the same question isn't researched again sooner than this
    wonderEveryHours: 6,          // with no open question left, Atlas thinks of one of its own at most this often
    maxPingsPerDay: 3,            // heartbeat phone pings per day (approval requests are separate); 0 = none, "unlimited" = no cap
    allowSessions: true,          // a tick may hand a bigger job to the work-session loop
    sessionMinutes: 15,           // longest self-started work session
    sessionsPerDay: 1,            // self-started work sessions per day; 0 = none, "unlimited" = no cap
    noteTitle: "Atlas/Heartbeat", // the note heartbeat "note" actions append to
    loopRepeats: 3,               // the same action chosen this many times within loopWindowTicks ticks stops the heartbeat
    loopWindowTicks: 6,
    loopPauseHours: 12,           // how long loop protection pauses the heartbeat (the kill switch off/on or Resume restarts it)
    // Tools a tick may use (only those of connected services are offered). Tiers still decide: red means your approval.
    tools: ["TODOIST_CREATE_TASK", "TODOIST_UPDATE_TASK", "TODOIST_CLOSE_TASK", "GOOGLECALENDAR_CREATE_EVENT", "GMAIL_CREATE_EMAIL_DRAFT"],
    feeds: [
      { title: "Calendar, next 24 hours", slug: "GOOGLECALENDAR_EVENTS_LIST", itemsAt: "items", args: { calendarId: "primary", timeMin: "{now}", timeMax: "{in24h}", singleEvents: true, orderBy: "startTime", maxResults: 15 }, show: ["start", "summary", "location"], empty: "Nothing in the next 24 hours.", limit: 12 },
      { title: "To-dos due today or overdue", slug: "TODOIST_FILTER_TASKS", args: { query: "today | overdue", limit: 30 }, show: ["content", "due", "id"], empty: "Nothing due.", limit: 15 },
      { title: "Unread email from the last day", slug: "GMAIL_FETCH_EMAILS", args: { query: "in:inbox is:unread newer_than:1d", max_results: 10, include_payload: false, verbose: false }, show: ["sender", "subject"], empty: "No new unread email.", limit: 10 }
    ]
  },
  // The ask gate (askgate.js): before Atlas hands a task back to you, it must list three ways to solve it itself and try
  // the cheapest. It may only ask you when something is irreversible, costs money, involves another person, or is your
  // personal preference; then it says what it tried, what failed, what it recommends, and asks one yes/no question.
  askGate: {
    on: true,
    attempts: 4,                  // different failed tool attempts in one reply before Atlas must stop and escalate
    maxChecksPerReply: 2          // times one reply can be sent back to try again before it escalates
  },
  // Honest instead of people-pleasing (honesty.js).
  honesty: {
    critic: true,                 // a blunt reviewer checks substantive replies; Atlas revises when it finds problems
    criticMinChars: 400,          // replies shorter than this skip the critic pass
    positions: true,              // on judgment questions, Atlas forms its own position before weighing your framing
    pairs: true                   // save chosen/rejected preference pairs (data/honesty-pairs.jsonl) for fine-tuning
  },
  // Atlas on smart glasses through Visor (glasses.js): /v1/chat/completions, protected by the glasses key.
  glasses: {
    on: true,                     // false: the /v1 address refuses every request
    answerSeconds: 14,            // the glasses wait about 20 s and Visor keeps 4 s to deliver; past this the glasses say
                                  // Atlas is still working, and the finished answer goes to your phone instead
    lateToPhone: true             // send an answer that missed the glasses to the phone as a notification
  },
  // The glasses HUD (hud.js, README 82): what the glasses web app shows (glassesapp.js, README 92; it has its own key).
  hud: {
    on: true,                     // false: the glasses web app refuses
    allowAnswers: true,           // approvals and questions can be answered on the glasses (Approve / Decline)
    allowControls: true,          // the glasses web app's Home tiles and music controls work (README 93)
    allowAsk: true,               // tapping the core on the glasses web app asks Atlas by Meta's dictation (README 95)
    speakAnswers: true,           // ...and the answer is read out through the glasses speaker
    atlasVoice: true,             // ...in Atlas's own voice (Kokoro or ElevenLabs, as on the phone); false = the glasses' voice
    askWaitSeconds: 60,           // how long the glasses wait for that answer before it goes to the phone instead
    homeDevices: [],              // Home page tiles: Home Assistant entity ids (up to 8); empty = the first 6 lights, switches, locks...
    briefingMinutes: 10,          // after the facts change, Atlas rewrites the briefing at most this often (code writes it meanwhile)
    briefingMaxAgeMinutes: 60,    // an unchanged briefing is rewritten after this long
    briefingChars: 150,           // longest briefing
    maxNotes: 30,                 // notifications sent to the glasses, scrolled with swipes (the rest are counted)
    watchMinutes: 10              // the HUD counts as watched this long after the app last asked; only then are feeds refreshed
  },
  // Atlas speaking on a Cast speaker at home (speaker.js + cast.js, README 85). Pick the speaker in the Home panel.
  // The Copilot (desk/, README 103): Atlas on the screen. It is switched on in the Copilot tab, not here.
  desk: {
    // Shortcut keys: ctrl, alt, shift plus a letter, digit or F1-F12. After changing one, switch the Copilot off and on.
    micKey: "pause",              // the microphone: press, talk, pause (pause and scrolllock may be used alone, other keys not)
    askKey: "ctrl+alt+f10",       // a card to ask Atlas something from anywhere
    lookKey: "ctrl+alt+f11",      // "look at this window"
    stopKey: "ctrl+alt+f1",       // stops him from anywhere
    clipFolder: "",               // where "Atlas, clip that" saves pictures; empty = the folder Atlas Clips in your user folder
    clipCopy: true,               // also put the picture on the clipboard
    clipSound: true,              // the shutter sound
    maxSteps: 12,                 // most steps in one plan
    maxMinutes: 20,               // a job that takes longer is stopped
    robotMinutes: 30,             // how long a job waits for you to do a robot check
    liveMinutes: 30,              // longest a live step (playing a game) may take
    pauseMs: 500,                 // wait between steps, so you can follow along
    watchSeconds: 12,             // while watching: at least this long between two looks
    watchPauseMs: 1500,           // he looks when you haven't touched anything for this long
    suggestSeconds: 90,           // quiet time after a suggestion
    deniedMinutes: 10,            // quiet time after two suggestions in a row were denied
    searchUrl: "https://duckduckgo.com/?q=", // the search page his own browser uses (a braveKey or tavilyKey in config.json goes first)
    searchBackup: "https://en.wikipedia.org/w/index.php?ns0=1&fulltext=1&search=" // when that page asks for a human check or shows nothing
  },
  speaker: {
    on: true,                     // false: Atlas never speaks on the speaker
    device: "",                   // the speaker's name as it shows in Google Home (chosen in the Home panel)
    host: "",                     // optional fixed address of the speaker, if it isn't found by name
    volume: 0,                    // 1-100: volume for Atlas's announcements (put back afterwards); 0 = leave it as it is
    announce: { leaveBy: true, morning: true, reminders: true }, // what Atlas says out loud on its own
    quietStart: "22:00",          // nothing is said on its own between these times (asking in chat still works)
    quietEnd: "07:00",
    interruptMusic: false,        // false: if the speaker is playing something else, Atlas stays quiet there (the phone still gets it)
    clipPort: 3009,               // the home-network port the speaker fetches Atlas's voice from
    lanHost: ""                   // optional: this PC's home network address, if the automatic pick is wrong
  },
  // Leave-by alerts (leaveby.js, README 85): drive time with traffic to calendar events that have a place.
  leaveBy: {
    on: true,                     // needs Google Calendar and Google Maps connected in Connections
    home: "",                     // where you leave from (an address); empty = the weather place
    bufferMinutes: 5,             // extra time added to the drive (parking, walking in)
    leadMinutes: 10,              // the heads-up comes this long before you need to leave
    lookaheadHours: 4,            // events this far ahead are watched
    checkMinutes: 15,             // how often the calendar is read again
    maxRoutesPerDay: 40           // most drive-time lookups in a day
  },
  // Home Assistant (homeassistant.js, README 85). The address and token go in config.json (homeAssistantUrl,
  // homeAssistantToken). These kinds of devices are just switched; everything else (locks, alarms, garage doors)
  // needs your approval first.
  homeAssistant: {
    on: true,
    easy: ["light", "switch", "fan", "media_player", "scene", "script", "input_boolean", "vacuum"],
    hookToken: ""                 // set from the Home panel: lets Home Assistant ask Atlas for a briefing ("Hey Google" routines)
  },
  // Atlas's brain (brain.js, README 83): memories Atlas writes itself and the links it makes. It grows after the same
  // experiences the journal reflects on, recalls by spreading activation, and fades what isn't used (never deletes).
  brain: {
    on: true,                     // false: no growth, and the prompt uses the old memory note again
    maxNewPerGrowth: 3,           // new memories one experience can add
    maxLinksPerNeuron: 4,         // links a new memory can make when it's added
    recallShown: 12,              // memories the conversation can light up for the prompt
    promptChars: 3500,            // memory text in the prompt (lit-up memories first, then the strongest)
    halfLifeDays: 60,             // an unused memory's strength halves toward the floor this often
    linkHalfLifeDays: 45,         // the same for links
    floor: 0.1,                   // a memory never fades below this
    pruneBelow: 0.06,             // links weaker than this (and over two weeks old) are dropped
    maxNeurons: 3000
  },
  // Mission Control's task queue (tasks.js). With autonomy on, Atlas starts the next queued task as a work session when
  // it is idle: highest group first (urgent, high, normal, later). Run now in the tab starts one whatever these say.
  queue: {
    on: true,
    quietHours: true,             // wait during the heartbeat's quiet hours (heartbeat.quietStart to quietEnd)
    idleMinutes: 3,               // no task starts within this many minutes of your last message
    defaultMinutes: 20            // a new task's work-session length
  },
  // The board (board.js): important email and due to-dos as cards. The model only judges new mail, once per email.
  // Archive, Send and Done run on your tap (each is made as an approval and run by that tap).
  board: {
    on: true,
    everyMinutes: 30,             // checked this often in the background while autonomy is on (not in quiet hours); 0 = only when you open the tab or press Check
    maxCards: 25,
    mail: { slug: "GMAIL_FETCH_EMAILS", args: { query: "in:inbox newer_than:3d -category:promotions -category:social", max_results: 25, include_payload: true, verbose: true } },
    tasks: { slug: "TODOIST_FILTER_TASKS", args: { query: "today | overdue", limit: 40 } },
    archive: { slug: "GMAIL_BATCH_MODIFY_MESSAGES", idsArg: "messageIds", args: { removeLabelIds: ["INBOX"] } },
    reply: { slug: "GMAIL_REPLY_TO_THREAD", threadArg: "thread_id", toArg: "recipient_email", bodyArg: "message_body", timezoneArg: "timezone", args: { is_html: false, include_signature: false } },
    done: { slug: "TODOIST_CLOSE_TASK", idArg: "task_id", args: {} }
  },
  // The Sandbox tab (sandbox.js, README 98): boards of boxes Atlas fills when you ask it to pull something up. Searches are
  // green reads only. {words} = the topic's words joined by OR (Gmail), {todoist} = "search: a | search: b".
  sandbox: {
    on: true,
    switchScreen: true,           // asking from a device opens the Sandbox there
    buildPages: true,             // Atlas may build a page for a board when it would help
    codeBoxes: true,              // code runs show up as live boxes
    perSource: 6,                 // most boxes from one source
    maxBoards: 40,
    maxBoxes: 60,
    mail: { slug: "GMAIL_FETCH_EMAILS", args: { query: "({words}) newer_than:1y -category:promotions -category:social", max_results: 8, include_payload: true, verbose: true } },
    todos: { slug: "TODOIST_FILTER_TASKS", args: { query: "{todoist}", limit: 20 } },
    events: { slug: "GOOGLECALENDAR_FIND_EVENT", args: { query: "{word}", timeMin: "{daysAgo90}", timeMax: "{daysAhead365}" } }
  },
  chat: {
    maxSteps: 8,            // tool steps per reply when outside services go through Composio (find + run doubles the steps)
    direct: true            // Direct controls (TOOLS_PLAN.md): plain tools like calendar_find for the everyday services; false = only find_tools/run_tool
  },
  // Autonomy tiers (composio/tiers.js). Words are matched against the parts of a tool's name, like CREATE in
  // TODOIST_CREATE_TASK. Red wins over yellow, yellow over green; anything unrecognized is red. Single tools: tier-overrides.json.
  // How reliably each skill is used, measured from real use (clean tool uses vs. checks that caught a mistake, last 14 days). Only
  // shown in the Autonomy tab. What Atlas may do without asking is the Trust Protocol (trust.js), kept in data/trust.json.
  trust: {
    minUses: 20,                  // clean uses needed before a skill counts as dependable
    minRate: 95                   // percent of uses with no check stepping in
  },
  tiers: {
    green: ["LIST", "GET", "SEARCH", "FETCH", "READ", "FIND"],
    yellow: ["CREATE", "ADD", "UPDATE", "DRAFT", "MOVE", "COMPLETE", "CLOSE", "REOPEN", "ARCHIVE", "UNARCHIVE", "UNTRASH", "REORDER", "MARK", "EDIT", "PATCH", "MODIFY", "RENAME"],
    red: ["SEND", "DELETE", "REMOVE", "PAY", "POST", "INVITE", "SHARE", "FORWARD", "REPLY", "TRASH", "PUBLISH", "CALL", "SMS", "TEXT", "TRANSFER", "CHARGE", "PURCHASE", "CANCEL", "EMPTY", "PURGE", "DESTROY", "BATCH", "BULK"],
    // Changing any of these affects other people or account security, so a change to them is red (reading them stays green).
    sensitive: ["ACL", "PERMISSION", "PERMISSIONS", "SHARED", "SHARING", "COLLABORATOR", "COLLABORATORS", "FORWARDING", "FILTER", "FILTERS", "VACATION", "IMAP", "POP", "SMIME", "CSE", "DELEGATE", "DELEGATES", "WORKSPACE", "WORKSPACES", "WEBHOOK"],
    othersArgs: "attendees?|invitees?|guests?|share_?with|collaborators?|assignees?|add_attendees", // argument names that pull other people in
    redArgValues: "TRASH|SPAM",
    // Per service: words that are a harmless change there even if they are red elsewhere (playing music is not a transfer of money).
    toolkitYellow: { spotify: ["START", "RESUME", "PAUSE", "SKIP", "SEEK", "SET", "TOGGLE", "TRANSFER", "ADD", "PLAY", "QUEUE", "SHUFFLE", "REPEAT", "VOLUME"] },
    untrustedRaisesYellow: true,  // a change made after reading email, invitations or the web needs approval
    trustedToolkits: ["todoist"], // reading these never counts as reading other people's content
    maxChangesPerReply: 5,        // most yellow changes in one reply
    approvalMinutes: 120          // how long a red approval request stays valid
  },
  // Read-only snapshots (composio/feeds.js). Each names a GREEN Composio tool, its inputs ({todayStart}, {todayEnd},
  // {tomorrowStart}, {tomorrowEnd}, {now} become timestamps), the fields to show, the line when nothing comes back, and the
  // phone-ping count text ({n} is the number; (s) becomes s unless it is 1).
  // A feed whose service isn't connected is skipped. Add or remove feeds here; no code change is needed.
  feeds: {
    morning: [
      { title: "Today's calendar", slug: "GOOGLECALENDAR_EVENTS_LIST", itemsAt: "items", args: { calendarId: "primary", timeMin: "{todayStart}", timeMax: "{todayEnd}", singleEvents: true, orderBy: "startTime", maxResults: 25 }, show: ["start", "summary", "location"], empty: "Nothing scheduled.", count: "{n} event(s) today", limit: 15 },
      { title: "Tomorrow", slug: "GOOGLECALENDAR_EVENTS_LIST", itemsAt: "items", args: { calendarId: "primary", timeMin: "{tomorrowStart}", timeMax: "{tomorrowEnd}", singleEvents: true, orderBy: "startTime", maxResults: 10 }, show: ["start", "summary"], empty: "", limit: 5 },
      { title: "To-dos due today or overdue", slug: "TODOIST_FILTER_TASKS", args: { query: "today | overdue", limit: 50 }, show: ["content", "due"], empty: "Nothing due.", count: "{n} to-do(s) due", limit: 20 },
      { title: "Unread email from the last day", slug: "GMAIL_FETCH_EMAILS", args: { query: "in:inbox is:unread newer_than:1d", max_results: 12, include_payload: false, verbose: false }, show: ["sender", "subject"], empty: "No new unread email.", count: "{n} unread", limit: 12 }
    ]
  },
  // What the notification manager's Add button does. {title} {due} {start} {end} {startDate} {endDate} are filled in;
  // an input left empty is dropped. Your Add tap is the approval, so these run whatever their tier.
  actions: {
    addTodo: { slug: "TODOIST_CREATE_TASK", args: { content: "{title}", due_string: "{due}" } },
    addEvent: { slug: "GOOGLECALENDAR_CREATE_EVENT", args: { summary: "{title}", start_datetime: "{start}", end_datetime: "{end}", calendar_id: "primary" } },
    addAllDayEvent: { slug: "GOOGLECALENDAR_CREATE_EVENT", args: { summary: "{title}", start_date: "{startDate}", end_date: "{endDate}", calendar_id: "primary" } }
  },
  // The Email clean-up tab. The archive step is always an approval that only your Archive tap runs.
  emailTidy: {
    scan: { slug: "GMAIL_FETCH_EMAILS", args: { query: "in:inbox (category:promotions OR unsubscribe)", include_payload: false, verbose: false, max_results: 500 }, pageArg: "page_token" },
    list: { slug: "GMAIL_LIST_MESSAGES", queryArg: "q", args: { max_results: 500 }, pageArg: "page_token" },
    archive: { slug: "GMAIL_BATCH_MODIFY_MESSAGES", idsArg: "messageIds", args: { removeLabelIds: ["INBOX"] }, batch: 1000 },
    scanCap: 2000,                // most emails looked at in one scan
    archiveCap: 5000              // most emails archived in one approval
  }
};

// Top-level settings from earlier versions that are removed from the file on start.
const RETIRED = ["integrations"]; // the per-service switch used during the move to Composio
function isObj(v) { return v && typeof v === "object" && !Array.isArray(v); }
// Defaults fill every gap; a value of the right type from the file wins. Unknown keys in the file are kept.
function merge(def, user) {
  if (typeof def === "number" && user === "unlimited") return user; // a cap with no limit (see the comments above)
  if (!isObj(def)) return user !== undefined && typeof user === typeof def && Array.isArray(user) === Array.isArray(def) ? user : def;
  const out = {}, u = isObj(user) ? user : {};
  Object.keys(def).forEach((k) => { out[k] = merge(def[k], u[k]); });
  Object.keys(u).forEach((k) => { if (!(k in out)) out[k] = u[k]; });
  return out;
}

// A value still equal to the default it was written with follows a new default; a value the person changed is kept.
function upgrade(user, oldDef, newDef) {
  if (!isObj(user) || !isObj(oldDef) || !isObj(newDef)) return;
  Object.keys(newDef).forEach((k) => {
    if (isObj(newDef[k])) return upgrade(user[k], oldDef[k], newDef[k]);
    if (k in user && k in oldDef && JSON.stringify(user[k]) === JSON.stringify(oldDef[k]) && JSON.stringify(oldDef[k]) !== JSON.stringify(newDef[k])) user[k] = newDef[k];
  });
}

// file: atlas-settings.json; snapFile: where the defaults it was last written with are remembered (in the data folder)
module.exports = function createSettings(file, snapFile) {
  let cur = null, broken = false;
  function write(v) {
    try { fs.writeFileSync(file + ".tmp", JSON.stringify(v, null, 2) + "\n"); fs.renameSync(file + ".tmp", file); }
    catch (e) { console.warn("Could not save atlas-settings.json: " + e.message); }
    if (snapFile) { try { fs.writeFileSync(snapFile, JSON.stringify(DEFAULTS)); } catch (e) { /* only used for upgrades */ } }
  }
  function load() {
    let user = {}, exists = true;
    try { user = JSON.parse(fs.readFileSync(file, "utf8")); broken = false; }
    catch (e) {
      if (e.code === "ENOENT") exists = false;
      else { broken = true; console.warn("atlas-settings.json is not valid JSON (" + e.message + "). Using defaults until it is fixed; the file was not changed."); }
    }
    const asRead = JSON.stringify(user); // the upgrades below change user in place, so compare with the file as it was read
    if (exists && !broken && snapFile) { try { upgrade(user, JSON.parse(fs.readFileSync(snapFile, "utf8")), DEFAULTS); } catch (e) { /* no snapshot yet */ } }
    if (exists && !broken) RETIRED.forEach((k) => { delete user[k]; }); // settings that no longer do anything
    cur = merge(DEFAULTS, user);
    if (!broken && (!exists || JSON.stringify(cur) !== asRead)) write(cur);
    return cur;
  }
  load();
  return {
    get: () => cur,
    reload: load,
    broken: () => broken,
    defaults: () => JSON.parse(JSON.stringify(DEFAULTS)),
    // Change one section from the control center. Only keys that already exist, with the same type, are accepted.
    update(section, patch) {
      if (broken) throw new Error("atlas-settings.json has a mistake in it, so it can't be changed from here. Fix the file first.");
      if (!isObj(cur[section]) || !isObj(patch)) throw new Error("Unknown settings section.");
      const next = merge(cur[section], Object.assign({}, cur[section], patch));
      cur = Object.assign({}, cur, { [section]: merge(DEFAULTS[section] || next, next) });
      write(cur);
      return cur[section];
    }
  };
};
module.exports.DEFAULTS = DEFAULTS;
