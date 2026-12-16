/* Draws build/icon.png (512x512): a cartoon board with a black and a white stone. No dependencies. */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 512, SS = 3; // supersampling
const img = new Float32Array(S * S * 4);

function hex(h, a = 1) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}
const INK = hex('#2a2540');

function roundRectDist(x, y, cx, cy, hw, hh, r) {
  const dx = Math.max(Math.abs(x - cx) - (hw - r), 0);
  const dy = Math.max(Math.abs(y - cy) - (hh - r), 0);
  return Math.hypot(dx, dy) - r;
}

/** Returns the colour of a sub-sample, back to front. */
function shade(x, y) {
  let c = [0, 0, 0, 0];
  const over = (col) => {
    const a = col[3];
    c = [col[0] * a + c[0] * (1 - a), col[1] * a + c[1] * (1 - a), col[2] * a + c[2] * (1 - a), a + c[3] * (1 - a)];
  };
  // board shadow + outline + wood
  if (roundRectDist(x, y, 256, 270, 236, 236, 70) < 0) over(INK);
  const d = roundRectDist(x, y, 256, 250, 236, 236, 70);
  if (d < 0) over(INK);
  if (d < -10) {
    const t = (x + y) / 1024;
    over([255 - 12 * t, 214 - 30 * t, 144 - 50 * t, 1]);
    const grain = Math.sin((y + 18 * Math.sin(x / 60)) / 22);
    if (grain > 0.93) over([150, 90, 30, 0.18]);
  }
  // grid lines
  if (d < -10) {
    for (const g of [110, 256, 402]) {
      if (Math.abs(x - g) < 4 && y > 104 && y < 396) over([74, 52, 24, 1]);
      if (Math.abs(y - g + 6) < 4 && x > 104 && x < 408) over([74, 52, 24, 1]);
    }
  }
  const stone = (cx, cy, r, black) => {
    if (Math.hypot(x - cx - 6, y - cy - 10) < r) over([30, 20, 50, 0.3]);
    const dd = Math.hypot(x - cx, y - cy);
    if (dd < r) over(INK);
    if (dd < r - 9) {
      const k = Math.hypot(x - (cx - r * 0.35), y - (cy - r * 0.4)) / (r * 1.6);
      if (black) over([98 - 70 * k, 97 - 70 * k, 124 - 90 * k, 1]);
      else over([255 - 40 * k, 255 - 36 * k, 255 - 22 * k, 1]);
      // shine
      const sx = (x - (cx - r * 0.38)) / (r * 0.3), sy = (y - (cy - r * 0.48)) / (r * 0.16);
      if (sx * sx + sy * sy < 1) over([255, 255, 255, black ? 0.4 : 0.9]);
      // eyes
      for (const ex of [-1, 1]) {
        const ux = (x - (cx + ex * r * 0.3)) / (r * (black ? 0.18 : 0.14));
        const uy = (y - (cy - r * 0.02)) / (r * 0.24);
        if (ux * ux + uy * uy < 1) over(black ? [255, 255, 255, 1] : INK);
        if (black && Math.hypot(x - (cx + ex * r * 0.3 + r * 0.05), y - (cy + r * 0.04)) < r * 0.1) over(INK);
      }
      // smile
      const mx = x - cx, my = y - (cy + r * 0.2);
      const rr = Math.hypot(mx, my);
      if (my > 0 && Math.abs(rr - r * 0.24) < r * 0.055) over(black ? hex('#ffd23f') : hex('#ff7a59'));
      if (!black) for (const ex of [-1, 1]) {
        const bx = (x - (cx + ex * r * 0.56)) / (r * 0.16), by = (y - (cy + r * 0.3)) / (r * 0.09);
        if (bx * bx + by * by < 1) over(hex('#ffb4c8'));
      }
    }
  };
  stone(186, 222, 112, true);
  stone(334, 330, 104, false);
  return c;
}

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = shade(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
      r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
    }
    const i = (y * S + x) * 4, n = SS * SS;
    img[i] = a ? r / a : 0; img[i + 1] = a ? g / a : 0; img[i + 2] = a ? b / a : 0; img[i + 3] = (a / n) * 255;
  }
}

// --- PNG encode ---
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  for (let x = 0; x < S * 4; x++) raw[y * (S * 4 + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(img[y * S * 4 + x])));
}
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc = (buf) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');
