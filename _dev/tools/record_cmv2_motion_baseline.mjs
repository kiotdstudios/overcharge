// _dev/tools/record_cmv2_motion_baseline.mjs
// Combat and Movement v2, task 1.1: records a 600-frame scripted hero run on a
// generated level, BEFORE any feature code lands, to
// _dev/fixtures/cmv2_motion_baseline.json.
//
// Later suites (hero_motion_guard.mjs) replay `script` on `level` and compare
// against `frames` to prove the new air clamp (Req 5.3) changes nothing today.
// Deterministic: no Math.random on the path, fixed dt of 1/60 s.
//
// Usage: node _dev/tools/record_cmv2_motion_baseline.mjs [--check]
//   --check  re-runs the script and compares with the saved fixture, writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { Player, Level, held, step } from '../support/headless.mjs';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const repo = path.resolve(here, '..', '..');
const OUT = path.join(repo, '_dev', 'fixtures', 'cmv2_motion_baseline.json');

const FRAMES = 600;
const DT = 1 / 60;
const START_ENERGY = 2;

// Generated level: 120 x 18, floor rows 14-17 (tile 16).
//  - open floor from x 0 to 736 for the walk, sprint and charge-sprint jumps;
//  - a pit at cols 23-25 (x 736-832) whose floor is two tiles lower (row 16), so
//    the run ends with a walk-off fall without a death;
//  - a two-tile step at cols 34-37 (rows 12-13), not reached by this script.
function buildLevelDef() {
  const cols = 120, rows = 18;
  const tiles = new Array(cols * rows).fill(0);
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    let solid = ty >= 14;
    if (tx >= 23 && tx <= 25 && ty < 16) solid = false;          // pit
    if (tx >= 34 && tx <= 37 && ty >= 12) solid = true;          // step
    if (solid) tiles[ty * cols + tx] = 16;
  }
  return { cols, tiles, playerStart: { x: 64, y: 418 } };
}

// Input script: half-open frame ranges [from, to) and the keys held in them.
const SCRIPT = [
  { from: 0,   to: 20,  keys: [] },                              // settle
  { from: 20,  to: 80,  keys: ['ArrowRight'] },                  // walk right
  { from: 80,  to: 140, keys: ['ShiftLeft', 'ArrowRight'] },     // sprint right
  { from: 140, to: 160, keys: ['ShiftLeft', 'ArrowRight', 'ArrowUp'] }, // sprint jump
  { from: 160, to: 200, keys: ['ShiftLeft', 'ArrowRight'] },     // keep sprinting
  { from: 200, to: 230, keys: [] },                              // release at sprint
  { from: 230, to: 260, keys: ['ArrowLeft'] },                   // walk back
  { from: 260, to: 320, keys: ['ShiftLeft', 'ArrowLeft'] },      // sprint left
  { from: 320, to: 340, keys: ['ArrowRight'] },                  // reverse at sprint
  { from: 340, to: 400, keys: ['KeyF', 'ArrowRight'] },          // charge sprint
  { from: 400, to: 420, keys: ['KeyF', 'ArrowRight', 'ArrowUp'] }, // charge jump
  { from: 420, to: 470, keys: ['KeyF', 'ArrowRight'] },          // charge sprint on
  { from: 470, to: 500, keys: [] },                              // release at charge sprint
  { from: 500, to: 515, keys: ['ArrowUp'] },                     // standing jump
  { from: 515, to: 600, keys: ['ShiftLeft', 'ArrowRight'] },     // air steer, then sprint off the pit edge
];

function keysAt(f) { return SCRIPT.find(s => f >= s.from && f < s.to)?.keys ?? []; }

function runScript() {
  const def = buildLevelDef();
  const level = new Level(JSON.parse(JSON.stringify(def)));
  const p = new Player(def.playerStart.x, def.playerStart.y);
  p.giveEnergy(START_ENERGY);
  const frames = [];
  for (let f = 0; f < FRAMES; f++) {
    held(keysAt(f));
    step(p, level, DT);
    frames.push({ f, x: p.x, y: p.y, vx: p.vx, vy: p.vy, grounded: p.grounded });
  }
  held([]);
  return { def, frames, player: p };
}

const { def, frames, player } = runScript();
const airborne = frames.filter(fr => !fr.grounded);
const maxAirVx = airborne.reduce((m, fr) => Math.max(m, Math.abs(fr.vx)), 0);
const maxVx = frames.reduce((m, fr) => Math.max(m, Math.abs(fr.vx)), 0);

if (process.argv.includes('--check')) {
  const saved = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const same = JSON.stringify(saved.frames) === JSON.stringify(frames);
  console.log(`replay matches saved fixture: ${same}`);
  process.exit(same ? 0 : 1);
}

let commit = 'unknown';
try { commit = execSync('git rev-parse HEAD', { cwd: repo, encoding: 'utf8' }).trim(); } catch {}
const fixture = {
  about: 'Combat and Movement v2 task 1.1 motion baseline. Replay `script` on `level` with Player at level.playerStart, giveEnergy(startEnergy), dt = 1/60, held(keys) then step(p, level, dt) per frame; frames[] is the state after each step. Recorded by _dev/tools/record_cmv2_motion_baseline.mjs.',
  baselineCommit: commit,
  dt: DT,
  frameCount: FRAMES,
  startEnergy: START_ENERGY,
  summary: {
    airborneFrames: airborne.length,
    maxAirborneAbsVx: maxAirVx,
    maxAbsVx: maxVx,
    finalX: player.x,
    dead: player.dead,
  },
  script: SCRIPT,
  level: def,
  frames,
};
fs.writeFileSync(OUT, JSON.stringify(fixture) + '\n');
console.log(`wrote ${path.relative(repo, OUT)}: ${frames.length} frames, ${airborne.length} airborne, ` +
  `max airborne |vx| ${maxAirVx}, max |vx| ${maxVx}, dead ${player.dead}`);
