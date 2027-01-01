"use strict";
// Games he knows the rules of (README 110). A rule book works out what a key will do, so he can look a few moves ahead, and so the live feed
// can check what it sees: after a key the board must be what the rules say, or he misread it.
const lg = (v) => (v ? Math.log2(v) : 0), T = (b) => b[0].map((_, i) => b.map((r) => r[i])), R = (b) => b.map((r) => r.slice().reverse()), KEYS = ["up", "right", "down", "left"];
function line(row) { const v = row.filter(Boolean), o = []; let s = 0; for (let i = 0; i < v.length; i++) { if (v[i] === v[i + 1]) { o.push(v[i] * 2); s += v[i] * 2; i++; } else o.push(v[i]); } while (o.length < row.length) o.push(0); return [o, s]; }
function move(b, d) { let x = d === "left" ? b : d === "right" ? R(b) : d === "up" ? T(b) : R(T(b)), s = 0; x = x.map((r) => { const [o, g] = line(r); s += g; return o; }); x = d === "left" ? x : d === "right" ? R(x) : d === "up" ? T(x) : T(R(x)); return { b: x, s, ok: x.some((r, y) => r.some((v, i) => v !== b[y][i])) }; }
// Big tiles in one corner, falling in a snake from there; empty places and smooth neighbours are worth something.
const W = [[0, 1, 2, 3], [7, 6, 5, 4], [8, 9, 10, 11], [15, 14, 13, 12]].map((r) => r.map((x) => Math.pow(1.6, x)));
function worth(b) {
  let p = 0, q = 0, e = 0, r = 0, m = 0; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = b[y][x]; p += v * W[y][x]; q += v * W[y][3 - x]; if (!v) e++; if (v > m) m = v; if (x < 3) r += Math.abs(lg(v) - lg(b[y][x + 1])); if (y < 3) r += Math.abs(lg(v) - lg(b[y + 1][x])); }
  return Math.max(p, q) + m * (e * 18 - r * 4);
}
function best(b, n) { let t = -1; for (const d of KEYS) { const m = move(b, d); if (m.ok) t = Math.max(t, chance(m.b, n) + m.s); } return t < 0 ? -1e6 : t; }
function chance(b, n) { // the average over the new tiles that may come
  if (n <= 0) return worth(b); let e = []; b.forEach((r, y) => r.forEach((v, x) => v || e.push([y, x]))); if (e.length > 6) { const k = Math.ceil(e.length / 6); e = e.filter((_, i) => i % k === 0); } let t = 0;
  for (const [y, x] of e) for (const [v, p] of [[2, 0.9], [4, 0.1]]) { b[y][x] = v; t += p * best(b, n - 1); b[y][x] = 0; } return t / e.length;
}
const G2048 = {
  name: "2048", rows: 4, cols: 4, is: (s) => /\b2048\b/.test(s.what),
  // text on the cells -> numbers, or null when that can't be a 2048 board
  board: (t) => { const n = t.map((x) => (x === "" || x === "0" ? 0 : /^\d+$/.test(x) ? Number(x) : -1)); return n.some((v) => v && (v < 2 || v & (v - 1))) ? null : [0, 1, 2, 3].map((y) => n.slice(y * 4, y * 4 + 4)); },
  options: (b, keys) => keys.map((k) => { const m = move(b, k); return m.ok ? { key: k, gain: m.s, board: m.b } : null; }).filter(Boolean),
  ahead: (b, keys) => { const free = b.flat().filter((v) => !v).length; return G2048.options(b, keys).map((o) => Object.assign(o, { v: chance(o.board, free > 7 ? 1 : 2) + o.gain })).sort((x, y) => y.v - x.v); },
  fits: (o, now) => { let n = 0, other = 0; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (now[y][x] !== o.board[y][x]) { if (!o.board[y][x] && (now[y][x] === 2 || now[y][x] === 4)) n++; else other++; } return !other && n === 1; },
  top: (b) => Math.max(...b.flat()), target: (goal) => { const l = [...String(goal).matchAll(/\b(\d{1,6})\b(?!\s*(?:minutes?|moves?|times|seconds?))/g)].map((m) => Number(m[1])).filter((v) => v >= 8 && !(v & (v - 1))); return l.find((v) => v !== 2048) || 2048; }, // "reach the 512 tile in 2048" is 512
  advice: "Good play keeps the biggest tile in one bottom corner with the next biggest beside it along the bottom row, moves mostly down and to that side, and avoids moving up."
};
const BOOKS = [G2048];

// "Play 2048" (README 111). Asked in plain words, code makes the plan: his model forgot the playing, or that he can play at all.
const HOME = "https://play2048.co/", PLAY = /\b(?:play(?:ing)?|beat|win|solve|finish|continue|keep going|have a (?:go|try))\b/i, PLAY_IT = /\b(?:play|beat|win) (?:it|this|that|the game|this game|again|another (?:game|round|one))\b|\b(?:finish|continue) (?:the|this) game\b|\bkeep playing\b/i;
// Questions about the game, other jobs, and anything that should happen later or elsewhere go the usual way, through his model.
const OTHER = /\b(?:how (?:do|does|did|can|could|should|to|good|well|many|long)|what|why|who|which|did|have you|do you (?:know|like|want|remember)|are you able|rules?|history|favou?rite|played|was|were|remember|calendar|remind|schedule|tomorrow|tonight|later|write|build|make|code|script|app|phone|e-?mail|search|song|music|spotify|new game|start over|restart)\b|\b(?:don['\u2019]?t|do not|never|stop|quit) (?:ever )?play|^\W*(?:please )?(?:stop|pause|quit|cancel)\b/i;
function wants(text, lately) { const t = String(text || ""); return t.length < 300 && !OTHER.test(t) && ((/\b2048\b/.test(t) && PLAY.test(t)) || (!!lately && PLAY_IT.test(t))); } // lately: the game came up in the last messages
// Looser, for when his model answers: a game came up with playing in it, and he says he can't, or offers to write a script.
const near = (text, lately) => { const t = String(text || ""); return ((/\b2048\b/.test(t) && PLAY.test(t)) || (!!lately && PLAY_IT.test(t))) && !/\b(?:how (?:do|does|to)|write|script|code|played|remind|phone)\b|^\W*(?:please )?(?:stop|pause|quit|cancel)\b|\b(?:don['\u2019]?t|do not|never|stop) play/i.test(t); };
const refuses = (t) => /\b(?:scripts?|workaround|can(?:no|['\u2019])t|can not|unable|not able|interact|don['\u2019]?t have (?:the |a |any )?(?:tools?|way|ability)|clarify)\b/i.test(String(t || ""));
const WORDS = { one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
// front: the window he would work in; own: the page in his own browser. -> { goal, steps }
function plan(text, front, own) {
  const t = String(text), tile = G2048.target(t.replace(/\S*2048\.\S+/g, "2048")), m = /\b(\d{1,3}|one|two|three|five|ten|fifteen|twenty|thirty)[ -]?min/i.exec(t), minutes = m ? WORDS[m[1].toLowerCase()] || Number(m[1]) : /\bhalf an hour\b/i.test(t) ? 30 : 20, url = (/\bhttps?:\/\/[^\s"'<>]+|\b(?:[a-z0-9-]+\.)+(?:com|co|io|org|net|games?)\b(?:\/[^\s"'<>]*)?/i.exec(t) || [""])[0].replace(/[.,!?)]+$/, "");
  const live = (where) => ({ do: where + "_live", text: "Play 2048 to the " + tile + " tile", minutes }), goal = "Play 2048 to the " + tile + " tile", site = (u) => { try { const x = new URL(/^https?:/i.test(u) ? u : "https://" + u); return /2048/.test(x.host + x.pathname) && !/(?:^|\.)(?:google|bing|duckduckgo|youtube|wikipedia|github|reddit)\./i.test(x.host); } catch (e) { return false; } };
  const his = /\b(?:your|his|atlas['\u2019]?s?) (?:own )?(?:chrome|browser|window)\b/i.test(t), same = front && own && front.title.startsWith(own.title) && site(own.url), here = front && !his && !url && !same && (front.url ? site(front.url) : /^\W*(?:play )?2048\b/i.test(front.title) && !/search|google/i.test(front.title));
  if (here) { const over = front.items.find((i) => /button/i.test(i.type) && AGAIN.test(i.name || "")); return { goal, steps: (over ? [{ do: "app_click", target: over.name }] : []).concat(live("app")) }; }
  return { goal, steps: (own && site(own.url) && !url ? [] : [{ do: "web_open", url: url || HOME }]).concat(live("web")) };
}
// The button a finished game shows, and the one that starts a new game at any time.
const AGAIN = /^\W*(?:play|try) again\W*$/i, NEW = /\bnew game\b|^\W*(?:restart|start over)\W*$/i;
module.exports = { find: (s) => BOOKS.find((g) => g.is(s)) || null, move, KEYS, wants, near, refuses, plan, HOME, AGAIN, NEW };
