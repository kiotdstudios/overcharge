// Tiny PNG reader for the _dev suites (no npm packages in this repo).
// Supports exactly what the sprite pipeline writes: colour type 6 (RGBA),
// bit depth 8, no interlace. Anything else throws a clear error instead of
// returning wrong pixels.
//   readPng(path)    -> { width, height, data }  (data: RGBA Uint8Array, row-major)
//   decodePng(bytes) -> same, from a Buffer / Uint8Array
import fs from 'node:fs';
import zlib from 'node:zlib';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

export function decodePng(bytes, label = 'PNG') {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const fail = msg => { throw new Error(`${label}: ${msg}`); };
  if (buf.length < 8 || SIGNATURE.some((b, i) => buf[i] !== b)) fail('not a PNG (bad signature)');

  let pos = 8, ihdr = null, sawEnd = false;
  const idat = [];
  while (pos < buf.length) {
    if (pos + 12 > buf.length) fail(`truncated chunk header at byte ${pos}`);
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const dataStart = pos + 8, dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) fail(`truncated ${type} chunk at byte ${pos}`);
    if (crc32(buf, pos + 4, dataEnd) !== buf.readUInt32BE(dataEnd)) fail(`CRC mismatch in ${type} chunk`);
    if (type === 'IHDR') {
      if (len !== 13) fail(`IHDR length ${len}, expected 13`);
      ihdr = {
        width: buf.readUInt32BE(dataStart), height: buf.readUInt32BE(dataStart + 4),
        bitDepth: buf[dataStart + 8], colourType: buf[dataStart + 9],
        compression: buf[dataStart + 10], filter: buf[dataStart + 11], interlace: buf[dataStart + 12],
      };
    } else if (type === 'IDAT') {
      idat.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      sawEnd = true;
      break;
    }
    pos = dataEnd + 4;
  }
  if (!ihdr) fail('no IHDR chunk');
  if (!sawEnd) fail('no IEND chunk');
  if (!idat.length) fail('no IDAT chunk');
  const { width, height, bitDepth, colourType, compression, filter, interlace } = ihdr;
  if (colourType !== 6) fail(`colour type ${colourType} not supported (only 6 = RGBA)`);
  if (bitDepth !== 8) fail(`bit depth ${bitDepth} not supported (only 8)`);
  if (compression !== 0 || filter !== 0) fail(`compression ${compression} / filter method ${filter} not supported`);
  if (interlace !== 0) fail(`interlace ${interlace} not supported (only 0)`);
  if (!width || !height) fail(`empty image ${width}x${height}`);

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = width * bpp;
  if (raw.length !== height * (stride + 1)) fail(`pixel data is ${raw.length} bytes, expected ${height * (stride + 1)}`);

  // Undo the per-scanline filters (PNG spec section 9.2).
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, out = y * stride, up = out - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i];
      const a = i >= bpp ? data[out + i - bpp] : 0;
      const b = y > 0 ? data[up + i] : 0;
      const c = y > 0 && i >= bpp ? data[up + i - bpp] : 0;
      let v;
      switch (ft) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: v = x + paeth(a, b, c); break;
        default: fail(`unknown filter type ${ft} on row ${y}`);
      }
      data[out + i] = v & 0xff;
    }
  }
  return { width, height, data };
}

export function readPng(path) {
  return decodePng(fs.readFileSync(path), path);
}
