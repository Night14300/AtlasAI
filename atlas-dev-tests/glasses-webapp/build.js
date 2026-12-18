"use strict";
// Builds the glasses web app TEST page (site/index.html): Atlas's Core HUD drawn by the real hud-render.js from
// MADE-UP data, plus swipes, animations and a diagnostics screen. Nothing private goes in it, so it can be hosted
// anywhere public for the test. Run: node build.js
const fs = require("fs"), path = require("path");
const { render } = require("../../atlas-control-center/hud-render");

const notes = [
  { k: "atlas", t: "Approve: send the weekly plan to the team", m: "APPROVE" },
  { k: "cal", t: "Robotics club", m: "3:30 PM" },
  { k: "mail", t: "Alex Rivera: Project files for Friday", m: "12M" },
  { k: "todo", t: "Finish the physics worksheet", m: "OVERDUE" },
  { k: "cal", t: "Leave for practice", m: "BY 5:10" },
  { k: "mail", t: "Library: Your book is ready", m: "1H" },
  { k: "todo", t: "Charge the glasses", m: "TODAY" },
  { k: "atlas", t: "I noticed rain later, so I moved the run", m: "2H" },
];
const feed = {
  design: "core",
  clock: { time: "3:47", ampm: "PM", date: "TUESDAY, DECEMBER 16" },
  weather: { temp: 41, cond: "Partly cloudy", hi: 45, lo: 33, rain: 20, hours: [], alert: "" },
  briefing: { text: "Robotics club at 3:30, then practice. Rain likely after 7, so the run moved to the morning." },
  notes, more: 0, counts: {},
  health: { status: "HEALTHY", task: "Sorting today's email", step: "think", beat: { next: "4 MIN", frac: 0.6, on: true, every: "15 min", waiting: 0 },
    autonomy: { used: 12, cap: 60 }, model: "made-up", uptime: 187, last: "Checked the calendar" },
};
const svgBody = (s) => s.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
const dash = notes.map((_, i) => svgBody(render(feed, { tab: "dashboard", sel: i, design: "core" })));
const health = svgBody(render(feed, { tab: "health", design: "core" }));

const tpl = fs.readFileSync(path.join(__dirname, "template.html"), "utf8");
const out = tpl.replace("/*DATA*/", "const DASH = " + JSON.stringify(dash) + ";\nconst HEALTH = " + JSON.stringify(health) + ";\nconst CLOCK = " + JSON.stringify(feed.clock.time) + ";");
fs.writeFileSync(path.join(__dirname, "site", "index.html"), out);
console.log("site/index.html", Math.round(out.length / 1024) + " KB");
