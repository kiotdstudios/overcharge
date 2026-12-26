// Enforcer art audit (spec .kiro/specs/enforcer-unit/, task 7.4).
//   Section 1  PNG decoder self-check (_dev/support/png.mjs, all 5 scanline filters)
//   Section 2  Layout: README.md, reference.png, one folder per ENFORCER_ANIMS entry,
//              exactly frame_000..frame_(n-1).png in each            Req 10.2, 10.4
//   Section 3  Frames: one size for every frame, none empty (>= 200 opaque px)  Req 10.4
//   Section 4  Feet: lowest opaque row of idle, walk and slam matches FEET_ANCHOR
//              within 2 px                                           Req 10.5 (slam: combat-movement-v2 Req 15.1)
// Reads the real files in assets/sprites/enforcer/; nothing is written.
import './support/headless.mjs'; // stubs Image before enforcer.js loads electricity.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readPng, decodePng } from './support/png.mjs';
import { ENFORCER, ENFORCER_ANIMS } from '../src_scroll/enforcer.js';

let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'assets', 'sprites', 'enforcer');
const MIN_OPAQUE = 200;   // "not empty"
const FEET_TOL_PX = 2;    // Req 10.5 tolerance, in source pixels
const frameName = i => `frame_${String(i).padStart(3, '0')}.png`;

// ---------------------------------------------------------------------------
// Section 1: decoder self-check. Encode a known RGBA image with filter type
// (row % 5), so None, Sub, Up, Average and Paeth all appear, then decode it.
// CRCs come from zlib.crc32, independent of the decoder's own table.
// ---------------------------------------------------------------------------
{
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const encode = (w, h, px, { colourType = 6, bitDepth = 8 } = {}) => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
    ihdr[8] = bitDepth; ihdr[9] = colourType;
    const stride = w * 4, raw = Buffer.alloc(h * (stride + 1));
    const pa = (a, b, c) => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };
    for (let y = 0; y < h; y++) {
      const ft = y % 5; raw[y * (stride + 1)] = ft;
      for (let i = 0; i < stride; i++) {
        const o = y * stride + i;
        const a = i >= 4 ? px[o - 4] : 0, b = y ? px[o - stride] : 0, c = y && i >= 4 ? px[o - stride - 4] : 0;
        const pred = [0, a, b, (a + b) >> 1, pa(a, b, c)][ft];
        raw[y * (stride + 1) + 1 + i] = (px[o] - pred) & 0xff;
      }
    }
    // Split the compressed stream over two IDAT chunks to exercise concatenation.
    const z = zlib.deflateSync(raw), cut = z.length >> 1;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
      chunk('IDAT', z.subarray(0, cut)), chunk('IDAT', z.subarray(cut)), chunk('IEND', Buffer.alloc(0))]);
  };
  const W = 7, H = 10, px = new Uint8Array(W * H * 4);
  let s = 12345;
  for (let i = 0; i < px.length; i++) { s = (s * 1103515245 + 12345) >>> 0; px[i] = s >>> 24; }
  const img = decodePng(encode(W, H, px), 'self-check');
  check(img.width === W && img.height === H, 'decoder: width and height from IHDR');
  check(img.data.length === W * H * 4 && img.data.every((v, i) => v === px[i]),
    'decoder: pixels round-trip through all 5 scanline filters and split IDAT');
  assert.throws(() => decodePng(encode(W, H, px, { colourType: 2 }), 'rgb'), /colour type 2 not supported/);
  assert.throws(() => decodePng(encode(W, H, px, { bitDepth: 16 }), 'deep'), /bit depth 16 not supported/);
  check(true, 'decoder: colour type other than 6 and bit depth other than 8 fail clearly');
}

// ---------------------------------------------------------------------------
// Section 2: layout
// ---------------------------------------------------------------------------
const ANIMS = Object.keys(ENFORCER_ANIMS);
check(['idle', 'walk', 'windup', 'rush', 'bash', 'hit', 'death'].every(a => ANIMS.includes(a)),
  `ENFORCER_ANIMS declares idle, walk, windup, rush, bash, hit and death (Req 10.2): ${ANIMS.join(', ')}`);
check(ANIMS.includes('slam') && ENFORCER_ANIMS.slam.loop === false,
  'ENFORCER_ANIMS declares the one-shot ground slam (combat-movement-v2 Req 15.1)');
check(fs.existsSync(path.join(DIR, 'README.md')), 'assets/sprites/enforcer/README.md exists');
check(fs.existsSync(path.join(DIR, 'reference.png')), 'assets/sprites/enforcer/reference.png exists');
const reference = readPng(path.join(DIR, 'reference.png'));
check(reference.width > 0 && reference.height > 0, `reference.png decodes (${reference.width}x${reference.height})`);
const subdirs = fs.readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
const stray = subdirs.filter(d => !ANIMS.includes(d));
check(stray.length === 0, `no animation folder outside ENFORCER_ANIMS (stray: ${stray.join(', ') || 'none'})`);

for (const anim of ANIMS) {
  const n = ENFORCER_ANIMS[anim].frames;
  const dir = path.join(DIR, anim);
  check(fs.existsSync(dir) && fs.statSync(dir).isDirectory(), `${anim}/ folder exists`);
  check(Number.isInteger(n) && n > 0, `${anim} declares a positive frame count (${n})`);
  const files = fs.readdirSync(dir).sort();
  const want = Array.from({ length: n }, (_, i) => frameName(i));
  const missing = want.filter(f => !files.includes(f));
  const extra = files.filter(f => !want.includes(f));
  check(missing.length === 0, `${anim} has all ${n} frames (missing: ${missing.join(', ') || 'none'})`);
  check(extra.length === 0, `${anim} has no files beyond ${frameName(n - 1)} (extra: ${extra.join(', ') || 'none'})`);
}

// ---------------------------------------------------------------------------
// Section 3: one size, none empty
// ---------------------------------------------------------------------------
const frames = []; // { anim, i, width, height, opaque, lowest }
for (const anim of ANIMS) {
  for (let i = 0; i < ENFORCER_ANIMS[anim].frames; i++) {
    const file = path.join(DIR, anim, frameName(i));
    const { width, height, data } = readPng(file);
    let opaque = 0, lowest = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 0) { opaque++; lowest = y; }
      }
    }
    frames.push({ anim, i, width, height, opaque, lowest });
  }
}
const total = ANIMS.reduce((n, a) => n + ENFORCER_ANIMS[a].frames, 0);
check(frames.length === total, `decoded all ${total} frames`);
const W = frames[0].width, H = frames[0].height;
const offSize = frames.filter(f => f.width !== W || f.height !== H);
check(offSize.length === 0,
  `every frame is ${W}x${H} (off size: ${offSize.map(f => `${f.anim}/${f.i} ${f.width}x${f.height}`).join(', ') || 'none'})`);
const empty = frames.filter(f => f.opaque < MIN_OPAQUE);
check(empty.length === 0,
  `no frame is empty, each has >= ${MIN_OPAQUE} opaque px (min ${Math.min(...frames.map(f => f.opaque))}; empty: ${empty.map(f => `${f.anim}/${f.i}`).join(', ') || 'none'})`);

// ---------------------------------------------------------------------------
// Section 4: feet anchor. For each idle and walk frame the bottom edge of the
// lowest opaque row, (lowest + 1) / H, sits within 2 px of FEET_ANCHOR.
// ---------------------------------------------------------------------------
check(ENFORCER.FEET_ANCHOR > 0 && ENFORCER.FEET_ANCHOR <= 1, `FEET_ANCHOR is a fraction in (0, 1] (${ENFORCER.FEET_ANCHOR})`);
// The slam keeps both feet planted, so it is held to the same anchor (combat-movement-v2 Req 15.1).
for (const f of frames.filter(f => f.anim === 'idle' || f.anim === 'walk' || f.anim === 'slam')) {
  const offPx = Math.abs((f.lowest + 1) / f.height - ENFORCER.FEET_ANCHOR) * f.height;
  check(offPx <= FEET_TOL_PX,
    `${f.anim}/${frameName(f.i)} lowest opaque row ${f.lowest} is ${offPx.toFixed(2)} px from FEET_ANCHOR (<= ${FEET_TOL_PX})`);
}

console.log(`Enforcer art: ${ANIMS.length} animations, ${frames.length} frames at ${W}x${H}, ` +
  `opaque px ${Math.min(...frames.map(f => f.opaque))}..${Math.max(...frames.map(f => f.opaque))}, ` +
  `FEET_ANCHOR ${ENFORCER.FEET_ANCHOR} = row ${ENFORCER.FEET_ANCHOR * H - 1}`);
console.log(`RESULTS: ${count} passed, 0 failed`);
