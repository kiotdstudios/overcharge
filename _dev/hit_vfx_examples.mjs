// Hit VFX, part 2 (spec combat-movement-v2, task 8.6): the hit effects are played.
//   Section 1  Real headless hits -> hero-hit fields -> juice (impact, sparks, hit-stop, _whiteT)
//              landed jab, uppercut, Enforcer shield block, killing blows     Req 16.2-16.6
//   Section 2  Bolt hits go through level.fxEvents                              Req 16.2
//   Section 3  playFx particles: held during a hit-stop, drawn, removed         Req 16.2
//   Section 4  White silhouette instead of the alpha flicker (Enforcer, Sky
//              Sentry, Wheel Drone); no flat box drawn as hit feedback          Req 16.3, 16.8
//   Section 5  Level: fxEvents and _whiteT are cosmetic (tick, restore)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Player, Level, held, Input } from './support/headless.mjs';
import { createJuice, HERO_FX } from '../src_scroll/juice.js';
import { FX, fxDuration, WHITE_FLASH, CHEST_K } from '../src_scroll/hit-fx.js';
import { ElectricBolt } from '../src_scroll/entities.js';
import { ENFORCER, enforcerFrames } from '../src_scroll/enforcer.js';
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const seeded = (seed = 11) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const DT = 1 / 60, COLS = 40, FLOOR_Y = 14 * 32;

function fakeCtx() {
  const calls = [];
  const state = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  return new Proxy(state, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k in t) return t[k];
      return (...args) => calls.push({ op: k, args, fill: t.fillStyle, alpha: t.globalAlpha });
    },
    set(t, k, v) { t[k] = v; calls.push({ op: 'set:' + String(k), args: [v] }); return true; },
  });
}
const ops = (c, op) => c.calls.filter(x => x.op === op);

// A flat level with the given enemies, a Hero at x 200 standing still, and a juice whose
// observe memory is already built (so the next observe only reacts to new events).
function rig(enemies) {
  const tiles = Array.from({ length: COLS * 18 }, (_, i) => Math.floor(i / COLS) >= 14 ? 16 : 0);
  const level = new Level({ cols: COLS, tiles, playerStart: { x: 64, y: 418 }, enemies });
  const p = new Player(200, FLOOR_Y - 30);
  held([]);
  for (let i = 0; i < 20; i++) { p.update(DT, level); Input.update(); }
  const j = createJuice({ rng: seeded() });
  p.events.length = 0;
  j.observe(p, level, DT);
  return { level, p, j, e: level.enemies[0] };
}
// One Player-only frame (enemies hold still) with K down on it; returns the hero-hit event.
function pressK(r) {
  r.p.events.length = 0;
  held(['KeyK']); r.p.update(DT, r.level); Input.update();
  held([]);
  return r.p.events.find(ev => ev.name === 'hero-hit');
}
// observe() once; returns the particles it added (sprite FX and sparks separately).
function observe(r) {
  const fx0 = r.j.fxParticles.length, n0 = r.j.particleCount;
  for (const e of r.level.enemies) if (Array.isArray(e.events)) e.events.length = 0; // isolate the hero-hit
  r.j.observe(r.p, r.level, DT);
  const fx = r.j.fxParticles.slice(fx0);
  return { fx, sparks: r.j.particleCount - n0 - fx.length };
}
const drain = (o = {}) => ({ type: 'drain', x: 226, y: FLOOR_Y - 24, patrolLeft: 0, patrolRight: 1000, speed: 0, ...o });
const enforcer = (o = {}) => ({ type: 'enforcer', x: 225, y: FLOOR_Y - ENFORCER.H, patrolLeft: 0, patrolRight: 1000, ...o });

// ---------------------------------------------------------------------------
// Section 1: real hits
// ---------------------------------------------------------------------------
{
  // Landed jab on a Drain (hp 2): impact-small at the near edge, chest height.
  const r = rig([drain()]);
  const ev = pressK(r);
  check(ev && ev.move === 'jab' && ev.connected && ev.result === undefined && ev.defeated === false, 'jab on a Drain: hero-hit, result undefined (landed), not defeated');
  check(ev.dir === 1 && ev.hitX === r.e.x && near(ev.hitY, r.e.y + r.e.h * CHEST_K), 'hitX = the box edge nearest the Hero, hitY = chest height');
  check(r.e._whiteT === WHITE_FLASH && WHITE_FLASH === 0.08, 'the Drain\'s hit() set _whiteT = 0.08');
  const out = observe(r);
  check(out.fx.length === 1 && out.fx[0].name === 'impact-small' && out.fx[0].x === ev.hitX && out.fx[0].y === ev.hitY, 'juice: one impact-small at the contact point');
  check(out.sparks === HERO_FX.HIT_SPARKS && HERO_FX.HIT_SPARKS === 8, '8 sparks');
  check(near(r.j.hitStopRemaining, 0.03), 'hit-stop 0.03 s');
  check(r.j.shakeAmplitude === 0, 'no shake for a plain hit');
  check(r.p.events.length === 0, 'player.events drained');
}
{
  // jab, cross, uppercut on a tough Drain: the uppercut is impact-large with a 0.05 s hit-stop.
  const r = rig([drain()]);
  r.e.hp = r.e.maxHp = 99;
  const moves = [];
  for (let f = 0; f < 60; f++) {
    r.p.events.length = 0;
    const x0 = r.e.x;
    held([0, 20, 40].includes(f) ? ['KeyK'] : []); r.p.update(DT, r.level); Input.update();
    const ev = r.p.events.find(x => x.name === 'hero-hit');
    if (!ev) continue;
    const out = observe(r);
    moves.push({ move: ev.move, fx: out.fx.map(x => x.name).join(), hs: r.j.hitStopRemaining, ev, x0 });
    r.j.update(0.1);                           // let the hit-stop run out between moves
  }
  held([]);
  check(moves.map(m => m.move).join() === 'jab,cross,uppercut', 'K, K, K: jab, cross, uppercut');
  check(moves.map(m => m.fx).join() === 'impact-small,impact-small,impact-large', 'impact-small, impact-small, impact-large');
  check(near(moves[0].hs, 0.03) && near(moves[1].hs, 0.03) && near(moves[2].hs, 0.05), 'hit-stops 0.03, 0.03, 0.05');
  const up = moves[2].ev;
  // The finisher shock knocks the Drain back over the next frames (SHOCK.KNOCK_SPEED), so
  // the contact point is its near edge where the shock found it.
  check(up.hitX === moves[2].x0, 'uppercut (finisher shock) contact point is the Drain\'s near edge when struck');
  check(r.e.x > moves[2].x0, `the shock knocked the Drain back (x ${moves[2].x0} -> ${r.e.x})`);
}
{
  // The Enforcer's shield blocks the jab: clang, 10 sparks, no hit-stop, no white flash.
  const r = rig([enforcer({ facing: -1 })]);
  const ev = pressK(r);
  check(ev.result === 'blocked' && r.e.hp === 4, 'jab into the shield: blocked, HP unchanged');
  check(!(r.e._whiteT > 0), 'a blocked hit does not white-flash');
  const out = observe(r);
  check(out.fx.length === 1 && out.fx[0].name === 'clang' && out.fx[0].x === r.e.x, 'juice: one clang at the shield edge facing the Hero');
  check(out.fx[0].flip === true, 'clang flipped (Hero on the shield\'s left), so its sparks glance back toward him');
  check(out.sparks === HERO_FX.CLANG_SPARKS && HERO_FX.CLANG_SPARKS === 10, '10 blue-white sparks');
  check(r.j.hitStopRemaining === 0 && r.j.shakeAmplitude === 0, 'no hit-stop, no shake');
  // Mirror: Hero on the right of a shield facing east -> not flipped.
  const m = rig([enforcer({ x: 160, facing: 1 })]);
  const mev = pressK(m);
  const mo = observe(m);
  check(mev.result === 'blocked' && mo.fx[0].name === 'clang' && mo.fx[0].flip === false && mo.fx[0].x === m.e.x + m.e.w, 'Hero on the right: clang at the east edge, not flipped');
}
{
  // Killing blow on a Drain (hp 1): defeat at the centre replaces the impact, 16 sparks, shake.
  const r = rig([drain()]);
  r.e.hp = 1;
  const ev = pressK(r);
  check(ev.defeated === true && !r.e.alive, 'killing jab: defeated true');
  check(r.e._whiteT === WHITE_FLASH, 'the killing blow sets _whiteT too');
  const out = observe(r);
  check(out.fx.length === 1 && out.fx[0].name === 'defeat' && out.fx[0].x === ev.ex && out.fx[0].y === ev.ey, 'one defeat burst at the enemy centre, no impact-small');
  check(out.sparks === HERO_FX.DEFEAT_SPARKS && HERO_FX.DEFEAT_SPARKS === 16, '16 sparks');
  check(near(r.j.shakeAmplitude, 2), 'shake(2, 0.15)');
  check(near(r.j.hitStopRemaining, 0.03), 'the landed hit-stop still applies');
  // The Enforcer reports 'killed' on the blow that ends him (hit in the back).
  const k = rig([enforcer({ facing: 1 })]);
  k.e.hp = 1;
  const kev = pressK(k);
  const ko = observe(k);
  check(kev.result === 'killed' && ko.fx.map(x => x.name).join() === 'defeat', 'Enforcer killing blow: result killed, defeat burst');
}
{
  // A whiff and a hit on nothing play nothing.
  const r = rig([]);
  const ev = pressK(r);
  const out = observe(r);
  check(ev.connected === false && out.fx.length === 0 && out.sparks === 0 && r.j.hitStopRemaining === 0, 'a whiff: no effect, no sparks, no hit-stop');
}

// ---------------------------------------------------------------------------
// Section 2: bolts push the same event onto level.fxEvents
// ---------------------------------------------------------------------------
{
  // Counts hit() calls on an enemy, so each bolt is shown to hit exactly once.
  const countHits = e => { let n = 0; const hit = e.hit.bind(e); e.hit = (...a) => { n++; return hit(...a); }; return () => n; };
  const r = rig([drain({ x: 400 })]);
  check(Array.isArray(r.level.fxEvents) && r.level.fxEvents.length === 0, 'Level starts with an empty fxEvents list');
  const hits = countHits(r.e);
  const b = new ElectricBolt(380, r.e.cy, 300, 0);
  for (let i = 0; i < 30 && b.alive; i++) b.update(DT, r.level, r.level.enemies);
  check(!b.alive && r.e.hp === 1, 'the bolt hit the Drain');
  check(hits() === 1 && b.endedBy === 'enemy', 'one hit() call; the bolt ends with the projectile enemy impact');
  const ev = r.level.fxEvents[0];
  check(r.level.fxEvents.length === 1 && ev.name === 'hero-hit' && ev.move === 'bolt' && ev.connected && ev.defeated === false,
    'one hero-hit { move: bolt } on level.fxEvents');
  check(ev.dir === 1 && ev.hitX === r.e.x && near(ev.hitY, r.e.y + r.e.h * CHEST_K), 'bolt contact point: the edge it came in through, chest height');
  check(r.e._whiteT === WHITE_FLASH, 'the bolt hit white-flashes the enemy');
  const out = observe(r);
  // The projectile impact (projectile-fx) already shows a landed bolt, so juice adds no
  // impact-small and no landed sparks for it; the hit-stop stays.
  check(out.fx.length === 0 && out.sparks === 0, 'juice: no impact-small and no sparks for a landed bolt');
  check(near(r.j.hitStopRemaining, 0.03), 'hit-stop 0.03 s');
  check(r.level.fxEvents.length === 0, 'level.fxEvents drained');
  // A bolt into the Enforcer's shield: clang, and the bolt is spent.
  const s = rig([enforcer({ x: 400, facing: -1 })]);
  const shits = countHits(s.e);
  const sb = new ElectricBolt(380, s.e.y + 20, 300, 0);
  for (let i = 0; i < 30 && sb.alive; i++) sb.update(DT, s.level, s.level.enemies);
  check(s.level.fxEvents[0]?.result === 'blocked', 'bolt into the shield: result blocked');
  check(!sb.alive && shits() === 1 && sb.endedBy === 'shield', 'the blocked bolt dies after one hit() call (shield impact)');
  check(observe(s).fx.map(x => x.name).join() === 'clang', 'clang for the blocked bolt');
  // A killing bolt: the defeat burst still plays.
  const k = rig([drain({ x: 400 })]);
  k.e.hp = 1;
  const kb = new ElectricBolt(380, k.e.cy, 300, 0);
  for (let i = 0; i < 30 && kb.alive; i++) kb.update(DT, k.level, k.level.enemies);
  check(!kb.alive && kb.endedBy === 'kill' && k.level.fxEvents[0]?.defeated === true, 'killing bolt: kill impact, defeated true');
  check(observe(k).fx.map(x => x.name).join() === 'defeat' && near(k.j.hitStopRemaining, 0.03), 'killing bolt: defeat burst and the 0.03 s hit-stop');
}

// ---------------------------------------------------------------------------
// Section 3: playFx particles
// ---------------------------------------------------------------------------
{
  const j = createJuice({ rng: seeded() });
  j.playFx('impact-small', 100, 50);
  check(j.fxParticles.length === 1 && j.fxParticles[0].t === 0, 'playFx adds one sprite particle at t 0');
  j.hitStop(0.05);
  j.update(DT);
  check(j.fxParticles[0].t === 0, 'held on its first frame during a hit-stop');
  for (let i = 0; i < 4; i++) j.update(DT);   // hit-stop over
  check(j.fxParticles[0].t > 0, 'advances once the hit-stop is over');
  const c = fakeCtx();
  j.draw(c);
  const di = ops(c, 'drawImage');
  check(di.length === 1 && FX['impact-small'].images.includes(di[0].args[0]) && JSON.stringify(di[0].args.slice(1)) === '[-24,-24,48,48]',
    'draw: the effect frame, 48x48 centred on the contact point');
  let frames = 0;
  while (j.fxParticles.length && frames < 200) { j.update(DT); frames++; }
  check(j.fxParticles.length === 0 && frames <= Math.ceil(fxDuration('impact-small') / DT) + 1, `removed after its last frame (${frames} frames)`);
  j.playFx('clang', 10, 10, { flip: true });
  const c2 = fakeCtx(); j.draw(c2);
  check(ops(c2, 'scale').some(s => s.args[0] === -1), 'flip mirrors the clang');
  j.playFx('nope', 0, 0);
  check(j.fxParticles.length === 1, 'an unknown effect name adds nothing');
  const off = createJuice({ enabled: false });
  off.playFx('defeat', 0, 0);
  check(off.fxParticles.length === 0, 'juice switched off: no sprite effect');
  const calm = createJuice({ reducedMotion: true });
  calm.playFx('defeat', 0, 0);
  check(calm.fxParticles.length === 1, 'reduced motion keeps the sprite effect');
}

// ---------------------------------------------------------------------------
// Section 4: white silhouette instead of the alpha flicker
// ---------------------------------------------------------------------------
{
  const r = rig([
    enforcer({ x: 500 }),
    { type: 'sky-sentry', x: 300, y: 200, patrolLeft: 0, patrolRight: 1000 },
    { type: 'wheel-drone', x: 700, y: FLOOR_Y - 34, patrolLeft: 0, patrolRight: 1000 },
  ]);
  for (const e of r.level.enemies) {
    // Flash only: no _whiteT -> one image at full alpha (the old flicker would lower it).
    e._hitFlash = 0.2; e._whiteT = 0;
    let c = fakeCtx(); e.draw(c);
    const plain = ops(c, 'drawImage');
    check(plain.length >= 1 && plain.every(d => d.alpha === 1), `${e.type}: _hitFlash alone draws at full alpha (no flicker)`);
    e._whiteT = 0.05;
    c = fakeCtx(); e.draw(c);
    const d = ops(c, 'drawImage');
    const base = d.length - 1;
    check(d.length === plain.length + 1 && d[base].args[0] !== d[base - 1].args[0] &&
      JSON.stringify(d[base].args.slice(1)) === JSON.stringify(d[base - 1].args.slice(1)),
      `${e.type}: while _whiteT > 0 the frame is drawn again as a white silhouette, same rectangle`);
    check(ops(c, 'fillRect').length === 0, `${e.type}: no filled rectangle drawn as hit feedback (full HP, loaded frames)`);
  }
  // Dead Enforcer, killing blow: still flashes white (replaces the deathT flicker).
  const e = r.level.enemies[0];
  Object.assign(e, { alive: false, deathT: 0.02, hp: 0, _whiteT: 0.05 });
  const d = ops((() => { const c = fakeCtx(); e.draw(c); return c; })(), 'drawImage');
  check(d.length === 2 && d[0].args[0] === enforcerFrames('death')[0] && d[0].alpha === 1, 'dead Enforcer: death frame at full alpha plus its white silhouette');
  // Source scan: no alpha flicker left in the Enforcer or city-drone draw code.
  for (const f of ['src_scroll/enforcer.js', 'src_scroll/city-drones.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    check(!/globalAlpha\s*=[^;\n]*cos\([^)]*\*\s*40\)/.test(src), `${f}: no globalAlpha cos(_t*40) flicker`);
  }
}

// ---------------------------------------------------------------------------
// Section 5: Level ticks _whiteT down and clears the cosmetic state on restore
// ---------------------------------------------------------------------------
{
  const r = rig([drain({ x: 600 })]);
  const snap = r.level.snapshot();
  r.e.hit(r.level);
  check(r.e._whiteT === WHITE_FLASH, 'hit() sets _whiteT');
  r.level.update(0.05, r.p, 960);
  check(near(r.e._whiteT, 0.03), 'Level.update counts it down');
  r.level.update(0.05, r.p, 960);
  check(r.e._whiteT === 0, 'and stops at 0');
  check(!('_whiteT' in snap.enemies[0]) && !('fxEvents' in snap), 'not in the snapshot');
  r.e._whiteT = 0.05;
  r.level.fxEvents.push({ name: 'hero-hit' });
  r.level.restore(snap);
  check(r.e._whiteT === 0 && r.level.fxEvents.length === 0, 'restore clears _whiteT and fxEvents');
}

console.log(`RESULTS: ${count} passed, 0 failed`);
