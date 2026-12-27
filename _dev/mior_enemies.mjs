// MIOR roster: every type builds through Level, has every clip on disk, sees the player and lands
// an attack, takes hits, drops its charge on death, blocks/phases where it should, survives a
// checkpoint snapshot/restore mid-fight and draws without throwing.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { flat, Level } from './support/headless.mjs';
import { MiorEnemy, MIOR_SPECS, MIOR_SPRITES, MIOR_TYPES, isMiorType, miorFramePath } from '../src_scroll/mior-enemies.js';

const FLOOR = 14 * 32;
assert.equal(MIOR_TYPES.length, 13);
assert.ok(!isMiorType('enforcer') && isMiorType('boss'));
for (const t of MIOR_TYPES) {
  for (const c of ['idle', 'move', 'attack', 'hit', 'death']) assert.ok(MIOR_SPRITES[t].clips[c], `${t} has ${c}`);
  for (const [clip, [n]] of Object.entries(MIOR_SPRITES[t].clips))
    for (let i = 0; i < n; i++) assert.ok(existsSync(new URL('../' + miorFramePath(t, clip, i), import.meta.url)), miorFramePath(t, clip, i));
}
function stubPlayer(x) {
  return { x, y: FLOOR - 30, w: 20, h: 30, dead: false, stuns: 0, vx: 0, vy: 0,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    stun() { this.stuns++; }, scatter() {} };
}
function spawn(type, x = 640) {
  const s = MIOR_SPECS[type];
  return { type, x, y: s.fly ? FLOOR - 150 : FLOOR - s.h, facing: 1 };
}
const ctx = new Proxy({}, { get: () => () => {} });
const results = {};
for (const type of MIOR_TYPES) {
  const level = flat(60);
  const e = new MiorEnemy(spawn(type));
  level.enemies.push(e);
  const p = stubPlayer(e.cx + 150);
  let t = 0, fired = 0;
  const modes = new Set();
  while (t < 10 && p.stuns === 0) {
    e.update(1 / 60, level, p); e.tryContact(p, level); t += 1 / 60;
    modes.add(e.mode); fired += e.events.filter(ev => ev.name === 'mior-fire').length;
    e.draw(ctx); e.events.length = 0;
  }
  assert.ok(p.stuns > 0, `${type} landed an attack (modes ${[...modes].join(',')})`);
  results[type] = +t.toFixed(2);
}
// Hits, block, phase, drops.
{
  const level = flat(60);
  const g = new MiorEnemy(spawn('riot-guard')); level.enemies.push(g);
  g._mode('press');
  assert.equal(g.hit(level, { x: g.cx + 30, dirX: -1 }), 'blocked', 'guard blocks a frontal shot');
  assert.equal(g.hit(level, { x: g.cx - 30, dirX: 1 }), 'hit', 'guard is open from behind');
  g._mode('recover');
  assert.equal(g.hit(level, { x: g.cx + 30, dirX: -1 }), 'hit', 'guard is open after a bash');
  assert.equal(g.hit(level, { x: g.cx - 30, dirX: 1 }), 'killed');
  assert.equal(level.pickups.length, MIOR_SPECS['riot-guard'].drops);
  assert.equal(g.drops.length, 0, 'drops are spent once paid out');
}
{
  const level = flat(60);
  const b = new MiorEnemy(spawn('boss')); level.enemies.push(b);
  for (let i = 0; i < 12; i++) b.hit(level, { x: b.cx - 30, dirX: 1 });
  assert.equal(b._phase, 2); assert.equal(b.mode, 'phase');
  assert.equal(b.hit(level, { x: b.cx - 30, dirX: 1 }), 'blocked', 'boss is untouchable while phasing');
  const p = stubPlayer(b.cx + 150);
  for (let i = 0; i < 90; i++) b.update(1 / 60, level, p);
  assert.notEqual(b.mode, 'phase');
  let five = false;
  for (let i = 0; i < 400 && !five; i++) { b.update(1 / 60, level, p); five = b._blasts.filter(s => s.kind === 'plasma').length >= 5; }
  assert.ok(five, 'phase 2 fires a five-way spread');
  assert.ok(b._blasts.some(s => s.kind === 'wave'), 'phase 2 volleys send floor shockwaves');
}
for (const type of MIOR_TYPES) {
  const level = flat(60), e = new MiorEnemy(spawn(type)); level.enemies.push(e);
  let r; for (let i = 0; i < 40 && r !== 'killed'; i++) { r = e.hit(level, { x: e.cx - e.facing * 30, dirX: e.facing }); if (e.mode === 'phase') e._mode('approach'); }
  assert.equal(r, 'killed', type + ' dies');
  assert.equal(level.pickups.length, MIOR_SPECS[type].drops, type + ' drops');
  for (let i = 0; i < 120; i++) { e.update(1 / 60, level, null); e.draw(ctx); }
}
// Checkpoint snapshot / restore mid-volley.
{
  const level = flat(60), e = new MiorEnemy(spawn('combat-drone')); level.enemies.push(e);
  const p = stubPlayer(e.cx + 160); p.stun = () => {};
  for (let i = 0; i < 600 && e._blasts.length < 2; i++) e.update(1 / 60, level, p);
  assert.ok(e._blasts.length >= 2);
  const snap = level.snapshot(p), before = JSON.stringify(snap.enemies[0]._blasts);
  for (let i = 0; i < 60; i++) e.update(1 / 60, level, p);
  assert.equal(JSON.stringify(snap.enemies[0]._blasts), before, 'simulation never mutates the snapshot');
  level.restore(snap);
  assert.equal(JSON.stringify(e._blasts), before, 'restore brings the volley back');
  assert.notEqual(e._blasts, snap.enemies[0]._blasts);
  assert.equal(e.events.length, 0);
}
// Level factory.
{
  const L = new Level({ cols: 40, tiles: Array.from({ length: 40 * 18 }, (_, i) => Math.floor(i / 40) >= 14 ? 16 : 0),
    playerStart: { x: 64, y: 418 }, enemies: MIOR_TYPES.map((type, i) => ({ ...spawn(type, 64 + i * 40) })) });
  assert.equal(L.enemies.length, 13);
  assert.ok(L.enemies.every(e => e instanceof MiorEnemy));
}
console.log('MIOR roster: 13 types, clips on disk, attacks land', JSON.stringify(results), ', guard block, boss phase 2, drops, snapshot: OK');
