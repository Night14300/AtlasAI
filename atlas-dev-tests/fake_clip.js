// Stands in for desk/clip.ps1 in tests: "takes" a tiny picture. ATLAS_CLIP_FAKE points here.
const fs = require("fs"), path = require("path"), [dir, copy] = process.argv.slice(2), file = path.join(dir, "Clip " + Date.now() + ".png");
if (fs.existsSync(path.join(dir, "broken"))) { console.log(JSON.stringify({ error: "Windows gave no picture: made-up fault" })); process.exit(1); }
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", jpg = Buffer.from("ffd8ffe000104a46494600010100000100010000ffdb004300" + "08".repeat(64) + "ffc0000b080001000101011100ffc40014000100000000000000000000000000000009ffc40014100100000000000000000000000000000000ffda0008010100003f0054ffd9", "hex");
fs.writeFileSync(file, Buffer.from(png, "base64")); console.log(JSON.stringify({ file, copied: copy === "1", small: jpg.toString("base64") }));
