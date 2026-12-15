"use strict";
// Stage directions in a reply: "(Smiling widely)", "(eyes bright)", "*nods*". The core already shows how Atlas feels,
// so these are taken out of the text before it is shown or spoken (README 84). Only short asides about expression or
// body language go; ordinary brackets such as "(deadline is today)" or "*really*" stay.
const BODY = /\b(smil\w*|grin\w*|beam\w*|laugh\w*|chuckl\w*|giggl\w*|nod\w*|wink\w*|sigh\w*|shrug\w*|frown\w*|winc\w*|gasp\w*|blush\w*|glow\w*|sparkl\w*|cheer\w*|clap\w*|hum\w*|tilt\w*|lean\w*|pause\w*|expression|face|eyes?|eyebrows?|brows?|head|warmly|softly|brightly|gently|excitedly|happily|sadly|thoughtfully|enthusiastically|cheerfully)\b/i;
const ASIDE = /[ \t]*(?:\(([A-Za-z][A-Za-z ,'-]{0,48})\)|\*([A-Za-z][A-Za-z ,'-]{0,48})\*)[ \t]*/g;

function isAside(inner) {
  const words = inner.trim().split(/\s+/);
  return words.length <= 6 && BODY.test(inner);
}

function strip(text) {
  const s = String(text == null ? "" : text);
  if (s.indexOf("(") < 0 && s.indexOf("*") < 0) return s;
  return s.replace(ASIDE, (m, a, b, at, all) => {
    if (!isAside(a || b)) return m;
    const before = all.slice(0, at), after = all.slice(at + m.length);
    // keep one space between words; none at a line start or before punctuation
    return /(^|\n)$/.test(before) || /^(\n|$|[.,!?;:])/.test(after) ? "" : " ";
  }).replace(/^[ \t]+/gm, "").replace(/\n{3,}/g, "\n\n");
}

// While a reply is still streaming, hide an aside that has opened but not closed yet ("(Smil"), so it never flashes.
function stripOpen(text) {
  return strip(text).replace(/[ \t]*[(*][A-Za-z][A-Za-z ,'-]{0,48}$/, (m) => (BODY.test(m) || m.trim().length < 8 ? "" : m));
}

module.exports = { strip, stripOpen, isAside };
