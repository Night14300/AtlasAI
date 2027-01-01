// A pretend 2048 board, drawn as plain pixels, for the live feed tests (README 110). The board sits at 25-75 % across and 20-80 % down of a window.
const COL = [[204, 192, 179], [238, 228, 218], [237, 220, 180], [242, 177, 121], [245, 149, 99], [246, 124, 60], [246, 94, 20], [237, 207, 114], [230, 200, 60], [200, 180, 20], [120, 200, 120], [60, 140, 220]], LINE = [120, 100, 90], PAGE = [250, 248, 239], AT = { x0: 0.25, y0: 0.2, x1: 0.75, y1: 0.8 }, BOX = [200, 250, 800, 750];
const shape = (n, x, y) => { const i = Math.floor(x * 4), j = Math.floor(y * 4); return i === 0 || ((n * 2654435761 >>> 7) >> ((j * 3 + i) % 16) & 1) === 1; }; // something else drawn for every tile
function at(b, u, v, noise) {
  if (u < AT.x0 || u >= AT.x1 || v < AT.y0 || v >= AT.y1) return PAGE; const x = (u - AT.x0) / (AT.x1 - AT.x0) * 4, y = (v - AT.y0) / (AT.y1 - AT.y0) * 4, i = Math.floor(x), j = Math.floor(y), a = x - i, c = y - j; if (a < 0.05 || a > 0.95 || c < 0.05 || c > 0.95) return LINE;
  const n = b[j][i] ? Math.log2(b[j][i]) : 0; if (n && a > 0.3 && a < 0.7 && c > 0.3 && c < 0.7 && shape(n, (a - 0.3) / 0.4, (c - 0.3) / 0.4)) return [50, 45, 40]; return COL[Math.min(n, COL.length - 1)].map((q) => q + (noise || 0));
}
function frame(b, box, w, h, noise) { const px = Buffer.alloc(w * h * 3); for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = at(b, box.x0 + (x + 0.5) / w * (box.x1 - box.x0), box.y0 + (y + 0.5) / h * (box.y1 - box.y0), noise); px[k++] = c[2]; px[k++] = c[1]; px[k++] = c[0]; } return { w, h, px, bgr: true }; }
let s = 7; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
function add(b) { const e = []; b.forEach((r, y) => r.forEach((v, x) => v || e.push([y, x]))); if (e.length) { const [y, x] = e[Math.floor(rnd() * e.length)]; b[y][x] = rnd() < 0.9 ? 2 : 4; } return b; }
module.exports = { frame, add, BOX, seed: (n) => { s = n; } };
