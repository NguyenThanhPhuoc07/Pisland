'use strict';
// Draws the app icon (dark rounded square with a white "island" pill and a blue dot)
// and encodes it as PNG without any image library.
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// Signed distance to a rounded box centred at (cx, cy).
function sdRoundBox(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function coverage(d, px) { return Math.min(1, Math.max(0, 0.5 - d / px)); }

function makePng(size) {
  const px = 1 / size;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const layers = [
    { color: [22, 22, 28], sd: (x, y) => sdRoundBox(x, y, 0.5, 0.5, 0.48, 0.48, 0.22) },
    { color: [250, 250, 252], sd: (x, y) => sdRoundBox(x, y, 0.5, 0.5, 0.34, 0.12, 0.12) },
    { color: [59, 130, 246], sd: (x, y) => Math.hypot(x - 0.28, y - 0.5) - 0.065 },
    { color: [34, 197, 94], sd: (x, y) => Math.hypot(x - 0.72, y - 0.5) - 0.04 },
  ];
  for (let j = 0; j < size; j++) {
    const row = j * (size * 4 + 1);
    raw[row] = 0;
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size;
      const y = (j + 0.5) / size;
      let r = 0; let g = 0; let b = 0; let a = 0;
      for (const l of layers) {
        const c = coverage(l.sd(x, y), px);
        if (!c) continue;
        r = l.color[0] * c + r * (1 - c);
        g = l.color[1] * c + g * (1 - c);
        b = l.color[2] * c + b * (1 - c);
        a = c + a * (1 - c);
      }
      const o = row + 1 + i * 4;
      // colours above are premultiplied by coverage; un-premultiply for PNG
      raw[o] = a ? Math.round(r / a) : 0;
      raw[o + 1] = a ? Math.round(g / a) : 0;
      raw[o + 2] = a ? Math.round(b / a) : 0;
      raw[o + 3] = Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = { makePng };
