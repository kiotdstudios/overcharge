// Export and register the hero-v7 pack (combat-movement-v2, task 10.3).
//
// The east frames are made outside the repo (PixelLab, then palette snap and
// foot placement by _kiro_tools/hero_v7_norm_batch.ps1, see the pack README).
// This script is the repo-side step that turns the folders into a pack:
//
//   1. reads assets/sprites/hero-v7/<folder>/east/frame_NNN.png for every clip;
//   2. checks every frame is CELL x CELL RGBA, names run 000..n-1 with no gaps,
//      and west/ holds the same names as east/;
//   3. checks every west frame is the pixel-exact horizontal mirror of east
//      (with --mirror it first REWRITES west/ from east/, then checks);
//   4. checks the foot anchor: the lowest opaque row of idle frame 0 is FOOT_ANCHOR;
//   5. writes assets/sprites/hero-v7/pack.json.
//
// HERO_PACKS['hero-v7'] in src_scroll/hero-sprites.js must hold the same values
// as pack.json for every key it has (root, frames, cell, footAnchor, rev, counts,
// fps, loopFrom, gaitCycle, alias, standIn). pack.json adds metadata only
// (name, generatedBy, footX, directions, soleRows, notes). Change a value here,
// rerun, and copy it into HERO_PACKS; _dev/hero_v7_assets.mjs (task 10.4) compares them.
//
//   node _dev/tools/export_hero_v7.mjs            verify + write pack.json
//   node _dev/tools/export_hero_v7.mjs --mirror   rewrite west/ from east/ first
//   node _dev/tools/export_hero_v7.mjs --check    verify only, write nothing
import { readdirSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import zlib from 'node:zlib';
import { readPng } from '../support/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PACK_ROOT = 'assets/sprites/hero-v7';
const DIR = ROOT + '/' + PACK_ROOT;
const CELL = 128, FOOT_ANCHOR = 124, FOOT_X = 64;
// Cache-buster appended to every frame URL. Bump it (here and in HERO_PACKS)
// whenever frames are replaced in place.
const REV = 1;
// Frames per stride cycle that the speed-driven walk/run rates were tuned for:
// the game plays hero-gait-v5 (7 frames per cycle) at speed/11 and speed/14 fps.
// v7 walk and run are each one cycle of that same gait, so a v7 clip with n
// frames plays at (speed/11 or speed/14) * n/7, covering the same pixels per
// cycle as today's legs.
const GAIT_CYCLE = 7;

// On-screen fps per folder (pack README clip table). walk and run are only the
// rest rate: in play their rate follows ground speed (see GAIT_CYCLE).
const FPS = {
  // turn 40 (was 20, task 10.7 Chief fix 2): the pivot finishes in 0.125 s = SKID.TURN_TIME.
  idle: 6, walk: 10, run: 14, 'run-start': 16, skid: 12, turn: 40,
  jump: 14, fall: 8, land: 18, duck: 16,
  'ledge-climb': 11, 'ladder-up': 8, 'ladder-down': 7, 'wall-slide': 8, grapple: 11,
  absorb: 8, discharge: 10, hurt: 18, stunned: 6, death: 10, cast: 18,
  jab: 24, cross: 24, uppercut: 18, 'air-strike': 16, dash: 20, block: 6, 'block-hit': 16,
};
// duck plays its drop once, then holds the last frame (frame 6 of 7).
const LOOP_FROM_LAST = ['duck'];
// Canonical HERO_STATES names that read another folder.
//   projectile-cast -> cast   the folder is named cast (as in hero-v6)
//   energy-strike   -> jab    the old single K hit; v7's single hit is the jab (a rename, like v6's melee)
//   double-jump     -> jump   art-only state (nothing triggers it); v7 has no clip, so it is a stand-in
const ALIAS = { 'projectile-cast': 'cast', 'energy-strike': 'jab', 'double-jump': 'jump' };
const STAND_IN = ['double-jump'];

const args = new Set(process.argv.slice(2));
const errors = [];
const err = m => errors.push(m);

// ── minimal RGBA PNG writer (only used by --mirror) ──────────────────
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng({ width, height, data }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function mirror({ width, height, data }) {
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const s = (y * width + x) * 4, d = (y * width + (width - 1 - x)) * 4;
    out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
  }
  return { width, height, data: out };
}
const lowestOpaqueRow = ({ width, height, data }) => {
  for (let y = height - 1; y >= 0; y--) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) return y;
  return -1;
};
const pngs = d => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.png')).sort() : [];

// ── read, check, mirror ─────────────────────────────────────────────
const folders = readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory() && existsSync(`${DIR}/${d.name}/east`)).map(d => d.name).sort();
for (const f of Object.keys(FPS)) if (!folders.includes(f)) err(`missing clip folder ${f}`);
for (const f of folders) if (!(f in FPS)) err(`folder ${f} has no fps entry`);
for (const [state, folder] of Object.entries(ALIAS)) if (!folders.includes(folder)) err(`alias ${state} -> ${folder}: no such folder`);

const counts = {}, soleRows = {};
for (const folder of folders) {
  const east = pngs(`${DIR}/${folder}/east`);
  counts[folder] = east.length;
  east.forEach((f, i) => { if (f !== `frame_${String(i).padStart(3, '0')}.png`) err(`${folder}/east: expected frame_${String(i).padStart(3, '0')}.png, found ${f}`); });
  if (args.has('--mirror') && !args.has('--check')) mkdirSync(`${DIR}/${folder}/west`, { recursive: true });
  let lo = Infinity, hi = -Infinity;
  for (const f of east) {
    const e = readPng(`${DIR}/${folder}/east/${f}`);
    if (e.width !== CELL || e.height !== CELL) err(`${folder}/east/${f}: ${e.width}x${e.height}, expected ${CELL}x${CELL}`);
    const row = lowestOpaqueRow(e); lo = Math.min(lo, row); hi = Math.max(hi, row);
    const wPath = `${DIR}/${folder}/west/${f}`;
    if (args.has('--mirror') && !args.has('--check')) writeFileSync(wPath, encodePng(mirror(e)));
    if (!existsSync(wPath)) { err(`${folder}/west/${f} missing`); continue; }
    const w = readPng(wPath), m = mirror(e);
    if (w.width !== m.width || w.height !== m.height || Buffer.compare(Buffer.from(w.data), Buffer.from(m.data)) !== 0)
      err(`${folder}/west/${f} is not the exact mirror of east`);
  }
  const west = pngs(`${DIR}/${folder}/west`);
  if (JSON.stringify(west) !== JSON.stringify(east)) err(`${folder}: west has ${west.length} frames, east ${east.length}`);
  soleRows[folder] = [lo, hi];
}
if (existsSync(`${DIR}/idle/east/frame_000.png`)) {
  const row = lowestOpaqueRow(readPng(`${DIR}/idle/east/frame_000.png`));
  if (row !== FOOT_ANCHOR) err(`idle frame 0 soles on row ${row}, expected the foot anchor ${FOOT_ANCHOR}`);
}

const loopFrom = Object.fromEntries(LOOP_FROM_LAST.map(f => [f, counts[f] - 1]));
const pack = {
  name: 'hero-v7',
  generatedBy: '_dev/tools/export_hero_v7.mjs',
  root: PACK_ROOT,
  frames: counts.idle,
  cell: CELL,
  footAnchor: FOOT_ANCHOR,
  footX: FOOT_X,
  rev: REV,
  directions: ['east', 'west'],
  counts,
  fps: Object.fromEntries(folders.map(f => [f, FPS[f]])),
  loopFrom,
  gaitCycle: GAIT_CYCLE,
  alias: ALIAS,
  standIn: STAND_IN,
  soleRows,
  notes: {
    fps: 'On-screen frames per second, keyed by folder. Used as is (no frames/8 scaling). walk and run follow ground speed: (speed/11 or speed/14) * counts[folder] / gaitCycle.',
    jump: 'A timed clip (crouch to rising, then fall). Packs with an fps table do not use the velocity-picked jump pose.',
    duck: `Plays the drop once at fps.duck, then holds frame loopFrom.duck (${loopFrom.duck}).`,
    turn: 'A full pivot from facing the other way to facing the folder direction (east = from west to east). Play it from the folder of the NEW facing, i.e. after the facing has flipped.',
    geometry: 'Feet at x 64, row 124 on grounded clips; ledge-climb, ladders, wall-slide and grapple keep hero-v3 geometry; jump, fall and air-strike are shifted so jump frame 0 stands on row 124. soleRows = lowest opaque row range per clip.',
    select: 'Not the default pack. Load the game with ?hero=hero-v7 to review it.',
  },
};

for (const [folder, [lo, hi]] of Object.entries(soleRows)) console.log(`${folder.padEnd(12)} ${String(counts[folder]).padStart(2)} frames  ${String(FPS[folder]).padStart(2)} fps  soles ${lo}-${hi}`);
if (errors.length) {
  for (const e of errors) console.log('ERROR ' + e);
  console.log(`${errors.length} error(s); pack.json not written`);
  process.exit(1);
}
if (!args.has('--check')) {
  writeFileSync(`${DIR}/pack.json`, JSON.stringify(pack, null, 2) + '\n');
  console.log(`wrote ${PACK_ROOT}/pack.json (${folders.length} clips, ${Object.values(counts).reduce((a, b) => a + b, 0)} frames per facing)`);
} else console.log(`check ok (${folders.length} clips)`);
