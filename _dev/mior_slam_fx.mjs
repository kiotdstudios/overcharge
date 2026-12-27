// Power suit slam VFX: the strike spawns flash, crater, debris and dust at the fist, shockwaves
// leave a glowing scar and kick chips as they roll, debris lands on the floor, everything draws
// without throwing and ages out. The boss stomp reuses the same slam fx.
import assert from 'node:assert/strict';
import { flat } from './support/headless.mjs';
import { MiorEnemy, MIOR_SPECS } from '../src_scroll/mior-enemies.js';

const FLOOR = 14 * 32, DT = 1 / 60;
let passed = 0, failed = 0;
function check(name, fn) { try { fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + ': ' + e.message); } }
function stubPlayer(x) {
  return { x, y: FLOOR - 30, w: 20, h: 30, dead: false, stuns: 0, vx: 0, vy: 0,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; }, stun() { this.stuns++; }, scatter() {} };
}
function make(type, level, x = 900) { const s = MIOR_SPECS[type], e = new MiorEnemy({ type, x, y: FLOOR - s.h, facing: 1 }); level.enemies.push(e); return e; }
const calls = { n: 0 };
const ctx = new Proxy({}, { get: (_, k) => k === 'globalAlpha' || k === 'fillStyle' ? 1 : () => { calls.n++; } , set: () => true });

function slamRun() {
  const level = flat(80), e = make('power-suit', level), p = stubPlayer(e.cx + 60);
  const seen = new Set(); let slamEv = null, fist = null;
  for (let i = 0; i < 60 * 6 && !slamEv; i++) {
    e.update(DT, level, p); e.draw(ctx);
    for (const ev of e.events) if (ev.name === 'mior-slam') slamEv = ev;
    e.events.length = 0;
  }
  for (const f of e._fx) seen.add(f.kind);
  return { level, e, p, seen, slamEv };
}

check('slam spawns flash, crater, debris, dust and sparks', () => {
  const { seen, slamEv } = slamRun();
  assert.ok(slamEv && slamEv.heavy, 'heavy slam event');
  for (const k of ['slamflash', 'crater', 'debris', 'puff', 'ember']) assert.ok(seen.has(k), k);
});

check('impact sits at the fist, in front of the suit', () => {
  const { e, slamEv } = slamRun();
  const fl = e._fx.find(f => f.kind === 'slamflash');
  assert.ok((fl.x - e.cx) * e.facing > 15, 'flash ahead of centre (' + (fl.x - e.cx).toFixed(1) + ')');
  assert.equal(fl.x, slamEv.x);
  assert.ok(Math.abs(fl.y - (e.y + e.h)) < 1, 'on the floor');
});

check('shockwaves leave a scar trail and kick chips', () => {
  const { level, e, p } = slamRun();
  p.x = 99999;
  for (let i = 0; i < 30; i++) { e.update(DT, level, p); e.draw(ctx); e.events.length = 0; }
  const scars = e._fx.filter(f => f.kind === 'scar');
  assert.ok(scars.length > 10, 'scars ' + scars.length);
  assert.ok(scars.some(s => s.x < e.cx - 40) && scars.some(s => s.x > e.cx + 40), 'both directions');
});

check('debris falls and settles on the floor', () => {
  const { level, e, p } = slamRun();
  p.x = 99999;
  for (let i = 0; i < 45; i++) e.update(DT, level, p);
  const deb = e._fx.filter(f => f.kind === 'debris');
  assert.ok(deb.length > 0);
  for (const d of deb) assert.ok(d.y <= d.gy - d.sz + 0.001, 'never sinks below the floor');
  assert.ok(deb.some(d => d.vy === 0 && d.y === d.gy - d.sz), 'some chunks at rest');
});

check('all slam fx age out and the pool stays bounded', () => {
  const { level, e, p } = slamRun();
  p.x = 99999;
  for (let i = 0; i < 60 * 4; i++) { e.update(DT, level, p); e.draw(ctx); }
  assert.ok(e._fx.length <= 420);
  e.alive = false; for (let i = 0; i < 60 * 4; i++) e._stepFx(DT);
  assert.equal(e._fx.length, 0);
});

check('wind-up tell and every fx stage draw without throwing', () => {
  const level = flat(80), e = make('power-suit', level), p = stubPlayer(e.cx + 60);
  let sawWindup = false;
  for (let i = 0; i < 60 * 5; i++) { e.update(DT, level, p); if (e.mode === 'windup') sawWindup = true; calls.n = 0; e.draw(ctx); assert.ok(calls.n > 0); }
  assert.ok(sawWindup);
});

check('boss stomp reuses the slam fx', () => {
  const level = flat(80), b = make('boss', level), p = stubPlayer(b.cx + 300);
  b._mode('approach'); b.attackCooldown = 0; b._next = 'charge';
  for (let i = 0; i < 60 * 3 && b.mode !== 'stomp'; i++) b.update(DT, level, p);
  assert.equal(b.mode, 'stomp');
  assert.ok(b._fx.some(f => f.kind === 'crater' && f.p > 1));
});

console.log(`RESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
