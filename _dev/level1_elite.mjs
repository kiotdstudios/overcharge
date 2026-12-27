// Level 1 Elite Operative placement (Chief order 2026-12-26: pick up Codex's work "placing elite operative on lvl 1").
// Proves the authored Elite loads on the solid rooftop (row 15, x 864-1504), patrols there without
// leaving his range or falling, ignores a hero off his floor, attacks a hero who walks up the
// rooftop, stays inside his range through the dash, and dies to three player bolts with his 2 charge drop.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Level, Player, step } from './support/headless.mjs';
import { EliteOperative, ELITE } from '../src_scroll/elite-operative.js';
import { Enforcer } from '../src_scroll/enforcer.js';
import { ElectricBolt } from '../src_scroll/entities.js';

let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const def = JSON.parse(fs.readFileSync('src_scroll/levels/level1.json', 'utf8'));
const authored = (def.enemies || []).filter(e => e.type === 'elite-operative');
check(authored.length === 1, 'level1 has exactly one Elite Operative');
const a = authored[0];
check(a.x === 1216 && a.y === 444 && a.patrolLeft === 1088 && a.patrolRight === 1352 && a.facing === -1,
  'Elite authored at x1216 y444, patrol 1088-1352, facing west');
check((def.enemies || []).filter(e => e.type === 'enforcer').length === 1, 'the Enforcer is still the only other enemy');

// The patrol range sits on solid rooftop tiles (row 15, top y 480) with open air above, no drop inside it.
const solid = v => v === 1 || v >= 10;
let roofOk = true;
for (let x = a.patrolLeft; x < a.patrolRight; x += 8) {
  const col = Math.floor(x / 32);
  if (!solid(def.tiles[15 * def.cols + col]) || solid(def.tiles[14 * def.cols + col])) roofOk = false;
}
check(roofOk, 'rooftop under the whole patrol range is solid and open above');
check(a.y + ELITE.H === 480, 'feet on the rooftop top (y 480)');
const npc = id => def.npcs.find(n => n.id === id);
check(a.patrolLeft > npc('npc_graffiti_artist_01').x + 40, 'patrol starts right of the graffiti artist');
check(a.patrolRight < npc('npc_smoke_break_worker_a').x, 'patrol ends left of the smoke-break workers');
check(a.patrolRight < def.checkpoints[0].x, 'he is met before checkpoint CP1');

// No player: on the roof and in range for 60 s.
let level = new Level(def);
let e = level.enemies.find(x => x instanceof EliteOperative);
check(!!e, 'Level loads the entry as an EliteOperative');
check(level.enemies.some(x => x instanceof Enforcer), 'Level still loads the Enforcer');
let moved = false;
for (let i = 0; i < 3600; i++) {
  const x0 = e.x;
  level.update(1 / 60, null);
  if (e.x !== x0) moved = true;
  if (e.x < e.patrolLeft - 1e-6 || e.x + e.w > e.patrolRight + 1e-6) assert.fail(`left patrol range at frame ${i}: x=${e.x}`);
  if (Math.abs(e.y - a.y) > 1e-6) assert.fail(`left the roof at frame ${i}: y=${e.y}`);
}
check(moved, 'he walks his patrol');
check(true, 'stays on the roof (y444) and inside 1088-1352 for 60 s with no player');

// A hero well below his floor, in front of him, is not seen.
level = new Level(def);
e = level.enemies.find(x => x instanceof EliteOperative);
const below = { x: e.x - 60, y: 578, w: 20, h: 30, dead: false,
  get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; } };
for (let i = 0; i < 240; i++) { e.update(1 / 60, level, below); if (e.mode !== 'patrol') break; }
check(e.mode === 'patrol', 'a hero off his floor is not seen');

// A hero on the roof in front of him gets a telegraph, a dash and a slash, all inside the range.
level = new Level(def);
e = level.enemies.find(x => x instanceof EliteOperative);
e.x = 1200; e.facing = -1;
const player = new Player(1040, 450);
player.x = 1040; player.y = 450;
const seen = new Set();
for (let i = 0; i < 240; i++) {
  step(player, level);
  seen.add(e.mode);
  if (e.x < e.patrolLeft - 1e-6) assert.fail(`dash left the patrol range: x=${e.x}`);
}
check(seen.has('telegraph') && seen.has('dash') && seen.has('slash'), 'hero on the roof gets a telegraph, dash and slash');
check(true, 'the dash never crosses the patrol edge');

// Three bolts from the hero kill him and drop his 2 charge.
level = new Level(def);
e = level.enemies.find(x => x instanceof EliteOperative);
e.x = 1240; e.attackCooldown = 99;
const pickups0 = level.pickups.length;
for (let shot = 0; shot < 3; shot++) {
  const b = new ElectricBolt(1110, e.y + 16, 600, 0);
  for (let i = 0; i < 60 && b.alive; i++) b.update(1 / 60, level, level.enemies);
  check(!b.alive && b.endedBy !== 'range' && b.endedBy !== 'wall', `bolt ${shot + 1} ends on him (${b.endedBy})`);
  e.mode = 'patrol'; e.x = 1240;
}
check(!e.alive, 'three bolts defeat the Elite Operative');
check(level.pickups.length - pickups0 === ELITE.DROPS, `he drops ${ELITE.DROPS} charge pickups`);

console.log(`level1_elite: ${count} passed`);
