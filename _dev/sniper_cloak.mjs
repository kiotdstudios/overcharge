// Sniper active camo: hidden while it sneaks, tracks and locks; the shot reveals it, it sprints off
// reloading (visible, the reload clip), then re-cloaks and lines up again. A hit tears the cloak
// off and sends it running. Shadow and HP bar stay hidden while it is cloaked.
import assert from 'node:assert/strict';
import { flat } from './support/headless.mjs';
import { MiorEnemy, MIOR_SPECS, MIOR_SPRITES } from '../src_scroll/mior-enemies.js';

let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; };
const FLOOR = 14 * 32, S = MIOR_SPECS.sniper;
const ctx = new Proxy({}, { get: () => () => {} });
function stubPlayer(x) {
  return { x, y: FLOOR - 30, w: 20, h: 30, dead: false, stuns: 0, vx: 0, vy: 0,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    stun() { this.stuns++; }, scatter() {} };
}
const make = () => { const level = flat(60), e = new MiorEnemy({ type: 'sniper', x: 640, y: FLOOR - S.h, facing: 1 }); level.enemies.push(e); return { level, e }; };

ok(S.cloak === true, 'sniper is a cloaker');
ok(MIOR_SPRITES.sniper.clips.reload?.[0] === 8, 'reload run clip is registered (8 frames)');

// Full cycle against a hero 150 px away who never moves (stun is a no-op so the fight continues).
{
  const { level, e } = make(), p = stubPlayer(e.cx + 150); p.stun = () => {};
  ok(e._cloak === 1, 'spawns fully cloaked');
  const seen = []; let shotT = -1, reloadClip = false, decloakEv = 0, cloakEv = 0, minPreShot = 1, maxReload = 0, startX = 0, ranAway = false;
  for (let t = 0; t < 12; t += 1 / 60) {
    e.update(1 / 60, level, p); e.draw(ctx);
    for (const ev of e.events) { if (ev.name === 'mior-fire' && shotT < 0) shotT = t; if (ev.name === 'mior-decloak') decloakEv++; if (ev.name === 'mior-cloak') cloakEv++; }
    e.events.length = 0;
    if (shotT < 0) minPreShot = Math.min(minPreShot, e._cloak);
    if (e.mode === 'reload') {
      if (!startX) startX = e.cx;
      if (e._animClip === 'reload') reloadClip = true;
      if (e.modeT > 0.3) maxReload = Math.max(maxReload, e._cloak);
      if (e.cx < startX - 30) ranAway = true;
    }
    seen.push(e.mode);
  }
  ok(shotT > 0, 'it still takes its shot');
  ok(minPreShot === 1, 'cloaked through patrol, track and lock until the slug leaves');
  ok(seen.includes('reload'), 'after the shot it goes into reload');
  ok(maxReload === 0, 'fully visible while it runs and reloads');
  ok(reloadClip, 'plays the run-and-reload clip');
  ok(ranAway, 'runs away from the hero while reloading');
  ok(decloakEv >= 1 && cloakEv >= 1, 'emits reveal and vanish events');
  ok(seen.lastIndexOf('track') > seen.indexOf('reload'), 'goes back to tracking for another shot');
}
// Re-cloak ramps back up after reload ends.
{
  const { level, e } = make(), p = stubPlayer(e.cx + 150); p.stun = () => {};
  e._cloak = 0; e._mode('reload'); e.modeT = S.reload;
  e.update(1 / 60, level, p);
  ok(e.mode === 'patrol' && e._cloakFx?.kind === 'vanish', 'reload end starts the vanish');
  for (let i = 0; i < 40; i++) e.update(1 / 60, level, null);
  ok(e._cloak === 1, 'fully cloaked again after the fade');
}
// A hit while cloaked rips it off and it bolts away from the shooter.
{
  const { level, e } = make(), p = stubPlayer(e.cx + 150);
  e._mode('track');
  ok(e.hit(level, { x: e.cx + 40, dirX: -1 }) === 'hit', 'cloaked sniper is still hittable');
  ok(e.mode === 'reload' && e.facing === -1, 'hit sends it running away from the shot');
  ok(e.events.some(ev => ev.name === 'mior-decloak'), 'hit plays the reveal');
  e.update(1 / 60, level, p);
  ok(e._cloak < 1, 'hit starts the decloak');
  for (let i = 0; i < 12; i++) e.update(1 / 60, level, p);
  ok(e._cloak === 0, 'visible while hurt');
}
// Snapshot carries the cloak.
{
  const { e } = make(); e._cloak = 0.4;
  ok(e.snapshotCombat()._cloak === 0.4, 'snapshotCombat records _cloak');
}
// Other enemies never cloak.
{
  const g = new MiorEnemy({ type: 'security-grunt', x: 640, y: FLOOR - 40, facing: 1 });
  ok(g._cloak === 0 && !g._cloaked(), 'grunt has no cloak');
}
console.log(`sniper_cloak OK
RESULTS: ${passed} passed, 0 failed`);
