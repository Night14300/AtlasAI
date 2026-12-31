// "Good work today, Atlas. Goodnight": a goodbye, a greeting, thanks or praise that asks for nothing. The word "today" in it, after
// an answer that happened to mention tasks, is no question about the calendar (seen 2026-12-31).
const KIND = /\b(?:good ?night|night[- ]night|sleep (?:well|tight)|sweet dreams|good ?bye|bye|see (?:you|ya)|talk (?:to you )?(?:later|soon|tomorrow)|(?:heading|headed|going|off) to (?:bed|sleep)|good (?:morning|afternoon|evening)|(?:good|great|nice|excellent|amazing|awesome|fantastic) (?:work|job)|well done|thanks?|thank you|you did (?:great|well|good)|proud of you)\b/i;
const ASKS = /\?|\b(?:what|when|which|who|where|why|how|did i|do i|have i|am i|is there|are there|any(?:thing)?|check|show|tell|give|remind|add|move|cancel|delete|remove|put|schedule|book|set|send|reply|draft|read|look|find|wake|can you|could you|will you|please|don['\u2019]t forget|need|want|make|turn|play|open|start|call|write|save|remember)\b/i;
const WISH = /\byou have (?:an? )?(?:very |really |truly )?(?:good|great|nice|lovely|restful|peaceful|pleasant|quiet|wonderful|relaxing|well-deserved)\b/gi;
// "How do you like helping me with tasks?" asks about Atlas, not about the person's own list or day.
const HIM = /\b(?:do|did|would|are|were) you (?:really |still |actually )?(?:like|liking|enjoy|enjoying|feel|feeling|prefer|happy|bored|tired|proud)\b|\bhow (?:are|were) you\b/i, MINE = /\b(?:my|our|tomorrow|tonight|calendar|schedule|todoist|e-?mails?|inbox|when|remind|(?:do|did|am|are|have|should|can) (?:i|we))\b/i;
module.exports = {
  aboutHim: (t) => { t = String(t || ""); return t.length < 200 && HIM.test(t) && !MINE.test(t); },
  only: (t) => { t = String(t || "").trim(); return t.length > 0 && t.length < 200 && KIND.test(t) && !ASKS.test(t); },
  unwish: (t) => String(t || "").replace(WISH, "") // "I hope you have a good night" says nothing about anyone's schedule
};
