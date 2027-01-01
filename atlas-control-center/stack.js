/* The Stack tab (README 114): every part Atlas is made of, how it is right now and what it is connected to.
   build(s) is plain code without side effects: s is what server.js gathered (stackView), the answer is what the page draws.
   It goes to the phone too, so nothing in it may be a key, an address, a device name or text from mail, memory or chat.
   state: ok (ready) | busy (working right now) | off (switched off or not set up) | bad (should work and doesn't) | wait (still checking) */
"use strict";
const LIVE_MS = 12000; // a service called this recently shows as working

module.exports = function build(s) {
  const on = s.power !== false, net = s.internet !== false;
  const node = (id, name, state, note, about, x) => Object.assign({ id, name, state, note, about, where: "pc" }, x || {});
  const needsNet = (n) => (!net && n.state !== "off" ? Object.assign(n, { state: "bad", note: "No internet" }) : n);
  const call = s.call || null, ts = s.tailscale, tsState = ts == null ? "wait" : ts ? "ok" : "off";

  /* ---- top: where the person talks to him ---- */
  const you = [
    node("pc", "This PC", "ok", "Control center", "The page in your browser on this PC: chat, panels and these tabs. It talks to the Atlas server directly and is the only place where the riskier switches can be changed."),
    node("phone", "Phone", s.phones ? "ok" : "off", s.phones ? s.phones + " paired" : "Not paired", "The phone app. It reaches this PC through Tailscale, and only a paired phone gets in. Notifications for your OK arrive here.", { via: "tailscale" }),
    node("glasses", "Glasses", s.glasses ? "ok" : "off", s.glasses ? "Paired" : "Not paired", "The display page for the Meta glasses, or glasses that ask Atlas as if he were a model. Both need their own key.", { via: "tailscale" }),
    node("calls", "Phone calls", !call ? "wait" : !call.configured ? "off" : call.active ? "busy" : "ok", !call ? "Checking" : !call.configured ? "Not set up" : call.active ? "On a call" : "Ready", "Real phone calls through Twilio, which reaches this PC over one public Tailscale address. Every outgoing call needs your OK first.", { via: "tailscale", where: "cloud" })
  ];
  const ways = [node("tailscale", "Tailscale", tsState, tsState === "wait" ? "Checking" : ts ? "Connected" : "Not connected", "The private, encrypted network between your own devices. The control center is only reachable inside it; the phone line and the glasses page are the parts that can have a public address.", { where: "pc" })];

  /* ---- the middle: the server and what lives inside it ---- */
  const core = node("server", "Atlas", on ? (s.thinking || s.session || s.heartbeat.running ? "busy" : "ok") : "off",
    !on ? "Switched off" : s.session ? "In a work session" : s.thinking ? "Answering" : s.heartbeat.running ? "Heartbeat" : s.resting ? "Resting" : "Running",
    "The Atlas server on this PC. Everything passes through it: it gives the model its instructions, runs the tools it asks for, checks the answers and keeps the records. A watchdog starts it again if it stops.");
  const inside = [
    node("memory", "Memory", s.brain.on ? "ok" : "off", s.brain.on ? s.brain.count + (s.brain.count === 1 ? " memory" : " memories") : "Off", "What he remembers, and how the memories hang together. He writes them himself; you can correct or delete them in the Memory tab. Kept only on this PC."),
    node("self", "Personality", s.grow ? "ok" : "off", s.grow ? "Growing" : "Fixed", "The foundation you wrote plus what has grown since. It goes into every conversation, whatever model he uses."),
    node("journal", "Journal", s.journal.on ? (s.journal.busy ? "busy" : "ok") : "off", s.journal.busy ? "Writing" : s.journal.on ? "On" : "Off", "He reflects after working or talking and writes it down. Memory and personality grow from it."),
    node("heartbeat", "Heartbeat", !on || !s.autonomy || !s.heartbeat.on ? "off" : s.heartbeat.running ? "busy" : "ok", !on || !s.autonomy || !s.heartbeat.on ? "Off" : s.heartbeat.running ? "Beating" : "On", "His own rhythm. At every beat he looks at your calendar, to-dos and mail, thinks, and decides whether anything needs doing."),
    node("queue", "Task queue", s.queue.running ? "busy" : "ok", s.queue.running ? "Working" : s.queue.queued ? s.queue.queued + " waiting" : "Empty", "Jobs for when he is idle, from the Mission tab. Each one runs as a work session."),
    node("trust", "Your OK", "ok", s.approvals ? s.approvals + " waiting" : "Nothing waiting", "The gate in front of anything that sends, buys, deletes or changes things. Risky actions run only after you press Approve.")
  ];

  /* ---- below: what he uses, one branch each ---- */
  const branches = [];
  const branch = (b, leaves) => { leaves = leaves.filter(Boolean); branches.push(Object.assign(b, { leaves })); };
  const M = s.models;
  const model = (id, label, name, about) => {
    const loaded = M.loaded.indexOf(name) >= 0, working = id === "m-chat" && M.online && loaded && (s.thinking || s.heartbeat.running || !!s.session);
    return node(id, label, !M.online ? "bad" : !name ? "off" : working ? "busy" : "ok", !M.online ? "Ollama is off" : !name ? "No model" : name, about + (name && M.online ? (loaded ? " In memory now." : " Not in memory now; it loads when needed.") : ""));
  };
  branch(node("ollama", "Ollama", M.online ? (s.thinking ? "busy" : "ok") : "bad", M.online ? (M.loaded.length ? M.loaded.length + " loaded" : "Nothing loaded") : "Not running", "Runs the language models on your own graphics card, so his thinking happens here and not in the cloud."), [
    model("m-chat", "Chat", M.chat, "The model he thinks and talks with."),
    model("m-calls", "Calls", M.calls, "A smaller, quicker model for live phone calls."),
    model("m-builds", "Builds", M.builds, "The model that writes pages, code and 3D parts.")
  ]);

  const V = s.voice, H = V && V.hearing;
  const cloudVoice = !!(V && V.provider === "elevenlabs"), local = !!(V && (cloudVoice ? H && (H.ready || H.device) : V.running));
  branch(node("voice", "Voice", !V ? "wait" : V.enabled === false ? "off" : V.ready ? "ok" : V.installed ? "bad" : "off", !V ? "Checking" : V.enabled === false ? "Off" : V.ready ? "Ready" : V.installed ? "Not ready" : "Not set up", "How he speaks and hears, on this PC, on the phone and in calls."), !V ? [] : [
    cloudVoice && needsNet(node("v-eleven", "ElevenLabs", V.error ? "bad" : "ok", V.error ? "Last try failed" : "Speaking", "His speaking voice, made in the cloud. Only the words he says out loud are sent there.", { where: "cloud" })),
    node("v-kokoro", "Kokoro", local ? "ok" : "off", local ? (cloudVoice ? "Backup" : "Speaking") : "Not running", "A speaking voice that runs on this PC." + (cloudVoice ? " He falls back on it when the cloud voice can't be reached." : "")),
    node("v-hear", "Hearing", H && H.ready ? "ok" : "off", H && H.ready ? "Ready" : "Not ready", "Turns what you say into text, with a model that runs on this PC.")
  ]);

  // Outside services: each one hangs on the connector it really uses.
  const live = (tk) => s.calls.some((c) => String(c.slug || "").toLowerCase().indexOf(tk + "_") === 0 && s.now - c.ts < LIVE_MS);
  const ABOUT = { gmail: "Reads and sorts your mail. Sending always needs your OK.", googlecalendar: "Your calendar: what is coming up, and new events.", googledocs: "Opens and edits Google Docs for the Copilot.", todoist: "Your to-do list: he can read it, add to it and tick things off.", google_maps: "Routes and travel times, also for the reminders to leave.", github: "Your repositories and issues. He has no tools that change code there.", spotify: "What is playing, and the controls for it." };
  const service = (x) => needsNet(node("s-" + x.slug, x.name, x.state === "connected" ? (live(x.slug) ? "busy" : "ok") : x.state === "expired" ? "bad" : "off",
    x.state === "connected" ? (live(x.slug) ? "In use" : "Connected") : x.state === "expired" ? "Sign in again" : "Not connected", ABOUT[x.slug] || "One of your connected services.", { where: "cloud" }));
  const viaHub = s.services.filter((x) => x.via === "hub"), viaComposio = s.services.filter((x) => x.via !== "hub");
  const worst = (list) => (list.some((x) => x.state === "expired") ? "bad" : list.some((x) => x.state === "connected") ? "ok" : "off");
  const count = (list) => { const again = list.filter((x) => x.state === "expired").length; if (again) return again + (again === 1 ? " needs a new sign-in" : " need a new sign-in"); const n = list.filter((x) => x.state === "connected").length; return n ? n + " connected" : "Nothing connected"; };
  branch(node("hub", "Atlas Hub", worst(viaHub), count(viaHub), "His own connections to your accounts, without a company in between. The sign-ins are encrypted on this PC."), viaHub.map(service));
  branch(node("composio", "Composio", !s.composio.configured ? "off" : s.composio.error ? "bad" : "ok", !s.composio.configured ? "Not set up" : s.composio.error ? "Has a problem" : viaComposio.some((x) => x.state === "connected") ? count(viaComposio) : "Standing by",
    "The other way to your accounts, through an outside company and with a daily limit. He uses it for services that aren't on Atlas Hub, and as the backup.", { where: "cloud" }), viaComposio.filter((x) => x.state !== "off").map(service));

  const D = s.desk;
  branch(node("copilot", "Copilot", !D.on ? "off" : D.why ? "bad" : D.busy ? "busy" : "ok", !D.on ? "Off" : D.why ? "Not ready" : D.busy ? "Working" : D.watching ? "Watching" : "Ready", "Lets him see and use your screen. Every job needs one yes, and the risky steps a second one. Your stop key ends it at once."), [
    node("d-screen", "Your screen", !D.on ? "off" : D.why ? "bad" : "ok", !D.on ? "Off" : D.why ? "Not ready" : D.watching ? "Watching" : "When asked", "The windows on this PC. He looks when you ask, or while live watching is on."),
    node("d-chrome", "His browser", D.chrome ? "ok" : "off", !D.chrome ? "No Chrome" : D.browserOpen ? "Open" : "Closed", "A Chrome of his own, separate from yours and without your passwords. This is where he plays 2048."),
    node("d-phone", "Your phone", D.phone.paired ? (D.phone.online ? "ok" : "off") : "off", D.phone.paired ? (D.phone.online ? "Connected" : "Not in reach") : "Not paired", "The Copilot app on your phone, so he can help there too.")
  ]);

  const W = s.web;
  branch(node("web", "Web", !W.on ? "off" : net ? "ok" : "bad", !W.on ? "Off" : net ? "Online" : "No internet", "Looking things up and reading pages. What he reads there is never treated as an order from you."), [
    needsNet(node("w-search", W.search, W.on ? "ok" : "off", W.on ? "Search" : "Off", "Where his web searches go.", { where: "cloud" })),
    needsNet(node("w-weather", W.weather, "ok", "Weather", "Where the weather comes from.", { where: "cloud" }))
  ]);

  const K = s.docker;
  branch(node("workshop", "Workshop", !s.code ? "off" : !K ? "wait" : K.engine ? "ok" : "off", !s.code ? "Off" : !K ? "Checking" : K.engine ? "Ready" : "Docker isn't running", "Where he writes code and designs 3D parts. His code only runs in a sealed box, never on the PC itself."), [
    s.code && node("k-docker", "Docker", !K ? "wait" : K.building ? "busy" : K.engine ? "ok" : "off", !K ? "Checking" : K.building ? "Setting up" : K.engine ? (K.image ? "Ready" : "Box not built yet") : "Not running", "The sealed box. Code in it sees only his own work folder, not your files or accounts.")
  ]);

  const R = s.home;
  branch(node("home", "Home", R.speaker || R.assistant ? "ok" : "off", R.speaker || R.assistant ? "Connected" : "Not set up", "Speaking out loud in the house, and lights and switches."), [
    node("h-speaker", "Speaker", R.speaker ? (R.speaking ? "busy" : "ok") : "off", R.speaker ? (R.speaking ? "Speaking" : "Ready") : "None chosen", "A Google speaker for reminders and the morning summary."),
    node("h-assistant", "Home Assistant", R.assistant ? "ok" : "off", R.assistant ? "Set up" : "Not set up", "Lights, switches and other devices at home.")
  ]);

  const L = s.link;
  branch(node("link", "Construct link", L.set && L.on ? "ok" : "off", L.set && L.on ? "On" : L.set ? "Off" : "Not set up", "The line to Artisan. They can talk, ask each other for help and hand over jobs, but each keeps a separate memory and personality."), [
    node("artisan", "Artisan", !(L.set && L.on) ? "off" : L.otherOn ? (L.otherBusy ? "busy" : "ok") : "off", !(L.set && L.on) ? "No link" : L.otherOn ? (L.otherBusy ? "Busy" : "Running") : L.otherUp ? "Switched off" : "Not running", "His sister from Project Eden. She is a program of her own on this PC.")
  ]);

  return { at: s.now, you, ways, core, inside, branches };
};
