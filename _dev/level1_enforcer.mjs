// Level 1 Enforcer placement (Chief order 2026-12-24: "just add the enforcer to lvl 1 so i can test").
// Proves the placed Enforcer loads, stands on the street floor in front of the exit gate,
// patrols without leaving his range or walking through the closed gate, and that a rush
// toward the gate ends in a stagger (the gate is the wall he can be baited into).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Level, Player, step } from './support/headless.mjs';
import { Enforcer } from '../src_scroll/enforcer.js';

let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const def = JSON.parse(fs.readFileSync('src_scroll/levels/level1.json', 'utf8'));
const authored = (def.enemies || []).filter(e => e.type === 'enforcer');
check(authored.length === 1, 'level1 has exactly one Enforcer');
const a = authored[0];
check(a.x === 2816 && a.y === 562 && a.patrolLeft === 2560 && a.patrolRight === 3136 && a.facing === -1,
  'Enforcer authored at x2816 y562, patrol 2560-3136, facing west');

const gate = def.gates.find(g => g.isExit);
check(a.patrolRight <= gate.x, 'patrol range stops at the exit gate');

// No player: he must stay on the floor and inside his range for 60 s.
let level = new Level(def);
let e = level.enemies.find(x => x instanceof Enforcer);
check(!!e, 'Level loads the entry as an Enforcer');
const y0 = e.y;
for (let i = 0; i < 3600; i++) {
  level.update(1 / 60, null);
  if (e.x < e.patrolLeft - 1e-6 || e.x + e.w > e.patrolRight + 1e-6) assert.fail(`left patrol range at frame ${i}: x=${e.x}`);
  if (Math.abs(e.y - y0) > 1e-6) assert.fail(`left the floor at frame ${i}: y=${e.y}`);
}
check(true, 'stays on the floor (y562) and inside 2560-3136 for 60 s with no player');

// A player standing just left of the gate, in front of him, triggers a rush into the gate.
level = new Level(def);
e = level.enemies.find(x => x instanceof Enforcer);
e.facing = 1; e.x = 2900;
const player = new Player(3060, 578);
player.x = 3060; player.y = 578;
const seen = new Set();
for (let i = 0; i < 300 && !seen.has('stagger'); i++) {
  step(player, level);
  seen.add(e.mode);
  // Once he commits to the rush, put the hero behind him so the rush reaches the gate.
  if (e.mode === 'rush' && player.x > 2600) { player.x = 2500; player.vx = 0; }
}
check(seen.has('windup') && seen.has('rush'), 'player in front on the street floor gets a wind-up and a rush');
check(seen.has('stagger'), 'rush toward the closed exit gate ends in a stagger');
check(e.x + e.w <= gate.x + 1e-6, 'he stops in front of the gate, not inside it');

console.log(`level1_enforcer: ${count} passed`);
