// MIOR boss v2: attack rotation (volley / rockets / charge, rain in phase 2), rocket flight stages
// climb -> lock -> dive with area burst, charge rev -> dash -> stomp waves, snapshot keeps the
// new state, and the cosmetic fx layer draws without throwing.
import assert from 'node:assert/strict';
import { flat } from './support/headless.mjs';
import { MiorEnemy, MIOR_SPECS, MIOR_BOSS } from '../src_scroll/mior-enemies.js';

const FLOOR = 14 * 32;
let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message); }
}
function stubPlayer(x) {
  return { x, y: FLOOR - 30, w: 20, h: 30, dead: false, stuns: 0, vx: 0, vy: 0,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    stun() { this.stuns++; }, scatter() {} };
}
function boss(level, x = 900) {
  const s = MIOR_SPECS.boss, b = new MiorEnemy({ type: 'boss', x, y: FLOOR - s.h, facing: 1 });
  level.enemies.push(b); return b;
}
const ctx = new Proxy({}, { get: () => () => {} });
const DT = 1 / 60;

check('attack rotation reaches volley, rockets and charge', () => {
  const level = flat(80), b = boss(level), p = stubPlayer(b.cx + 220);
  p.stun = () => {};
  const seen = new Set(), order = [];
  for (let i = 0; i < 60 * 60 && seen.size < 3; i++) {
    const before = b._atk; b.update(DT, level, p);
    if (b._atk && (b.mode === 'windup' || b.mode === 'rev') && b.modeT === 0) { seen.add(b._atk); order.push(b._atk); }
    p.x = b.cx + 220 * b.facing - p.w / 2; b.draw(ctx); b.events.length = 0;
  }
  assert.deepEqual([...seen].sort(), ['charge', 'rockets', 'volley'], 'saw ' + order.join(','));
  let rep = 0; for (let i = 1; i < order.length; i++) if (order[i] === order[i - 1]) rep++;
  assert.ok(rep <= Math.max(1, order.length / 3), 'rarely repeats: ' + order.join(','));
});

check('picker discounts the last attack and honours _next', () => {
  const b = boss(flat(60));
  b._next = 'volley'; assert.equal(b._pickBossAttack(200), 'volley'); assert.equal(b._next, null);
  b._atk = 'rockets'; let r = 0;
  for (let i = 0; i < 200; i++) { b._t = i * 0.37; if (b._pickBossAttack(250) === 'rockets') r++; }
  assert.ok(r < 60, 'rockets picked ' + r + '/200 right after rockets');
});

function rocketRun(two) {
  const level = flat(80), b = boss(level), p = stubPlayer(b.cx + 240);
  if (two) b._phase = 2;
  b._mode('approach'); b.attackCooldown = 0; b._next = two ? 'rain' : 'rockets';
  const stages = new Map(), locks = [], booms = [];
  let fired = 0;
  for (let i = 0; i < 60 * 6; i++) {
    b.update(DT, level, p);
    if (b.mode === 'recover' || b.mode === 'approach') b.attackCooldown = 99;
    for (const s of b._blasts) if (s.kind === 'rocket') { const l = stages.get(s.seed) || []; if (l[l.length - 1] !== s.stage) l.push(s.stage); stages.set(s.seed, l); }
    for (const ev of b.events) {
      if (ev.name === 'mior-rocket-lock') locks.push(ev);
      if (ev.name === 'mior-explode' && ev.big) booms.push(ev);
      if (ev.name === 'mior-fire' && ev.kind === 'rocket') fired++;
    }
    b.draw(ctx); b.events.length = 0;
    if (b.mode === 'approach' && fired && !b._blasts.some(s => s.kind === 'rocket')) break;
  }
  return { b, p, stages, locks, booms, fired };
}

check('rockets fly climb -> lock -> dive and burst', () => {
  const r = rocketRun(false);
  assert.equal(r.fired, MIOR_BOSS.ROCKETS);
  assert.equal(r.stages.size, MIOR_BOSS.ROCKETS);
  for (const l of r.stages.values()) assert.deepEqual(l, ['climb', 'lock', 'dive']);
  assert.equal(r.locks.length, MIOR_BOSS.ROCKETS);
  assert.equal(r.booms.length, MIOR_BOSS.ROCKETS, 'one big explosion per rocket');
  for (const l of r.locks) assert.ok(Math.abs(l.y - FLOOR) < 4, 'lock spot on the floor (' + l.y + ')');
  assert.ok(r.p.stuns > 0, 'a rocket hit the standing hero');
  assert.ok(r.b._fx.some(f => f.kind === 'scorch'), 'scorch decals left on the floor');
});

check('phase 2 rain fires RAIN rockets spread across the arena', () => {
  const r = rocketRun(true);
  assert.equal(r.fired, MIOR_BOSS.RAIN);
  const xs = r.locks.map(l => l.x), span = Math.max(...xs) - Math.min(...xs);
  assert.ok(span > MIOR_BOSS.RAIN_SPREAD, 'rain covers ' + span.toFixed(0) + 'px');
});

check('rocket burst damages inside BLAST_R only', () => {
  const level = flat(80), b = boss(level);
  const near = stubPlayer(500), far = stubPlayer(500);
  b._burstRocket({ x: near.cx + MIOR_BOSS.BLAST_R - 8, y: FLOOR - 2, seed: 1, life: 1 }, level, near);
  assert.equal(near.stuns, 1, 'inside the radius hits');
  b._burstRocket({ x: far.cx + far.w / 2 + MIOR_BOSS.BLAST_R + 20, y: FLOOR - 2, seed: 2, life: 1 }, level, far);
  assert.equal(far.stuns, 0, 'outside the radius misses');
});

check('charge revs, dashes, stomps and sends waves both ways', () => {
  const level = flat(80), b = boss(level), p = stubPlayer(b.cx + 300);
  b._mode('approach'); b.attackCooldown = 0; b._next = 'charge';
  const modes = [], x0 = b.x; let ghosts = 0, waves = null, stomped = false;
  for (let i = 0; i < 60 * 4; i++) {
    b.update(DT, level, p);
    if (modes[modes.length - 1] !== b.mode) modes.push(b.mode);
    ghosts = Math.max(ghosts, b._fx.filter(f => f.kind === 'ghost').length);
    if (b.mode === 'stomp' && !waves) waves = b._blasts.filter(s => s.kind === 'wave').map(s => Math.sign(s.vx));
    if (b.events.some(ev => ev.name === 'mior-boss-stomp')) stomped = true;
    b.events.length = 0; b.draw(ctx);
    if (b.mode === 'approach' && modes.includes('recover')) break;
  }
  assert.deepEqual(modes, ['rev', 'dash', 'stomp', 'recover', 'approach'], modes.join(','));
  assert.ok(b.x - x0 > 150, 'dash covers ground (' + (b.x - x0).toFixed(0) + ')');
  assert.ok(p.stuns > 0, 'dash hits the hero in its path');
  assert.ok(stomped && waves && waves.includes(1) && waves.includes(-1), 'stomp waves both ways');
});

check('dash stops at a wall', () => {
  const level = flat(80), b = boss(level, 400), p = stubPlayer(b.cx + 2000);
  b._mode('dash'); b.facing = 1;
  for (let i = 0; i < 60 && b.mode === 'dash'; i++) b.update(DT, level, p);
  assert.equal(b.mode, 'stomp', 'DASH_MAX or a wall ends the dash');
});

check('snapshot keeps the new boss state, restore brings it back', () => {
  const level = flat(80), b = boss(level), p = stubPlayer(b.cx + 240);
  p.stun = () => {};
  b._phase = 2; b._mode('approach'); b.attackCooldown = 0; b._next = 'rain';
  for (let i = 0; i < 80; i++) b.update(DT, level, p);
  assert.ok(b._blasts.some(s => s.kind === 'rocket'));
  const snap = level.snapshot(p), s = snap.enemies[0];
  for (const k of ['_atk', '_next', '_seq', '_fxT']) assert.ok(k in s, k + ' snapshotted');
  const atk = b._atk, seq = b._seq, rockets = JSON.stringify(s._blasts);
  for (let i = 0; i < 120; i++) b.update(DT, level, p);
  level.restore(snap);
  assert.equal(b._atk, atk); assert.equal(b._seq, seq);
  assert.equal(JSON.stringify(b._blasts), rockets);
});

check('fx pool is bounded and ages out', () => {
  const level = flat(80), b = boss(level); b._phase = 2;
  for (let i = 0; i < 2000; i++) b._pushFx({ kind: 'puff', x: 0, y: 0, vx: 0, vy: 0, r0: 1, r1: 2, t: 0, life: 0.2 });
  assert.ok(b._fx.length <= 420);
  b.alive = false;
  for (let i = 0; i < 60; i++) b._stepFx(DT);
  assert.equal(b._fx.length, 0);
});

console.log(`RESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
