// combat-movement-v2 task 8.1: juice.observe() drains the Hero's player.events and the Enforcer's
// hunt events, and audio.js has a sound for each new name.
//  - each Hero event emits its name once for the audio bus and adds its documented particles;
//    player.events is empty after observe();
//  - take-off and landing add sparks only (no second 'jump'/'land' emit); landing sparks are
//    2 + fallSpeed/80, capped at 10;
//  - the perfect block requests a 0.06 s hit-stop and a shake; a connected uppercut 0.05 s;
//    a blocked hit adds no hit sparks;
//  - the hero-skid sound is emitted at most once per 0.09 s at 60 fps (real headless skid);
//  - the dash trail adds particles only while player.dashing (real headless dash);
//  - reducedMotion lowers the counts;
//  - Enforcer slam / bash wind-up / slam wind-up / wave hit produce effects and are emitted once;
//  - the new SOUNDS keys exist and play through a fake AudioContext.
// Requirements 2.6, 3.5, 4.10, 4.11, 6.5, 7.1, 7.2, 8.9, 11.12.
import { Player, flat, held, step } from './support/headless.mjs';
import { createJuice, HERO_FX, JUICE_LIMITS } from '../src_scroll/juice.js';
import { createAudio } from '../src_scroll/audio.js';
let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log(`  \u2713 ${m}${d ? ' - ' + d : ''}`); } else { fail++; console.log(`  \u2717 ${m}${d ? ' - ' + d : ''}`); } };
const sec = t => console.log(`\n[ ${t} ]`);
const seeded = (seed = 7) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const DT = 1 / 60;

// A juice with a listener spy, and a stand-in level and hero that hold nothing but what observe() reads.
function rig(opts = {}) {
  const j = createJuice({ rng: seeded(), ...opts });
  const heard = [];
  j.on((name, data) => heard.push({ name, data }));
  const level = { enemies: [], gates: [], checkpoints: [], chests: [], sources: [] };
  const hero = { x: 100, y: 418, w: 18, h: 30, vx: 0, vy: 0, grounded: true, _facingRight: true, events: [] };
  j.observe(hero, level, DT);                       // first call builds the observe memory
  return { j, heard, level, hero };
}
// Particles added by one observe() with the given hero events.
function fire(r, events, patch = {}) {
  Object.assign(r.hero, patch);
  r.hero.events.push(...events);
  const before = r.j.particleCount;
  r.heard.length = 0;
  r.j.observe(r.hero, r.level, DT);
  return r.j.particleCount - before;
}
const names = r => r.heard.map(h => h.name);
const ev = (name, data = {}) => ({ name, x: 109, y: 448, ...data });

sec('EACH HERO EVENT: EMITTED ONCE, PARTICLES ADDED, LIST CLEARED');
// Movement spark counts changed 2026-12-24 (task 10.7, Chief fix 4): take-off 5 -> 8; landing
// 2 + f/80 (max 10) -> 4 + f/60 (max 14) plus a floor ring of min(5, 2 + f/150) per side;
// skid 2 -> 4 sparks plus 1 dust puff per event.
const landCount = f => Math.min(HERO_FX.LAND_SPARKS_MAX, Math.floor(HERO_FX.LAND_SPARKS_BASE + f / HERO_FX.LAND_SPARKS_PER)) +
  2 * Math.min(HERO_FX.LAND_RING_MAX, Math.floor(HERO_FX.LAND_RING_BASE + f / HERO_FX.LAND_RING_PER));
for (const [name, data, min] of [
  ['hero-takeoff', { from: 'ground', charge: false }, HERO_FX.TAKEOFF_SPARKS],
  ['hero-land', { fallSpeed: 400 }, landCount(400)],
  ['hero-skid', { dir: 1 }, HERO_FX.SKID_SPARKS + HERO_FX.SKID_DUST],
  ['hero-block', { kind: 'bash' }, HERO_FX.BLOCK_SPARKS],
  ['hero-perfect-block', { kind: 'ram' }, HERO_FX.PERFECT_SPARKS],
  // + 1: since task 8.6 a landed hit also adds its impact-small sprite effect to the particle list
  ['hero-hit', { move: 'jab', connected: true, result: 'hit', ex: 140, ey: 430 }, HERO_FX.HIT_SPARKS + 1],
]) {
  const r = rig();
  const added = fire(r, [ev(name, data)]);
  ok(names(r).filter(n => n === name).length === 1, `${name} is emitted exactly once`, names(r).join(','));
  ok(added === min, `${name} adds ${min} particles`, `${added}`);
  ok(r.hero.events.length === 0, `${name}: player.events is empty after observe()`);
}
{
  const r = rig();
  fire(r, [ev('hero-dash', { dir: 1 })]);
  ok(names(r).join() === 'hero-dash', 'hero-dash is emitted once (the dash sound)');
}

sec('TAKE-OFF AND LANDING ADD SPARKS ONLY');
{
  const r = rig();
  fire(r, [ev('hero-takeoff', { from: 'ground' }), ev('hero-land', { fallSpeed: 700 })]);
  ok(!names(r).includes('jump') && !names(r).includes('land'), 'no extra jump or land sound from the events', names(r).join(','));
  ok(r.j.shakeAmplitude === 0, 'and no extra shake (observe\'s own landing watch owns the shake)');
  const counts = [0, 120, 300, 400, 640, 800, 2000].map(f => fire(rig(), [ev('hero-land', { fallSpeed: f })]));
  const want = [0, 120, 300, 400, 640, 800, 2000].map(landCount);
  ok(counts.join() === want.join(), 'landing sparks = min(14, 4 + f/60) + 2 x min(5, 2 + f/150) ring', counts.join(','));
  ok(counts[2] < counts[4], 'a longer fall throws more sparks');
}

sec('MOVEMENT SPARKS READ AT GAME SCALE (CHIEF FIX 4)');
{
  // Draw one take-off, one landing and one skid event into a recording context.
  const r = rig();
  fire(r, [ev('hero-takeoff'), ev('hero-land', { fallSpeed: 405 }), ev('hero-skid', { dir: 1 })]);
  const rects = [];
  let alpha = 1, comp = 'source-over', fill = '';
  const ctx = { save() {}, restore() {}, set globalAlpha(v) { alpha = v; }, get globalAlpha() { return alpha; },
    set globalCompositeOperation(v) { comp = v; }, get globalCompositeOperation() { return comp; },
    set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, imageSmoothingEnabled: true,
    fillRect(x, y, w, h) { rects.push({ w, h, comp, fill }); } };
  r.j.draw(ctx);
  const bodies = rects.filter(q => q.comp === 'source-over' && q.fill !== '#ffffff' && !/^#[7a5]/.test(q.fill));
  const glows = rects.filter(q => q.comp === 'lighter');
  const cores = rects.filter(q => q.fill === '#ffffff');
  ok(bodies.length > 0 && bodies.every(q => Math.max(q.w, q.h) >= 3), 'every spark body is at least 3 px', bodies.map(q => `${q.w}x${q.h}`).slice(0, 8).join(','));
  ok(bodies.some(q => (q.w === 5 && q.h === 2) || (q.w === 2 && q.h === 5)), 'some sparks are 2x5 streaks');
  ok(glows.length === bodies.length, 'each spark has an additive glow', `${glows.length} glows / ${bodies.length} bodies`);
  ok(cores.length >= bodies.length, 'each spark has a white-hot core');
  ok(comp === 'source-over', 'the composite mode is restored after drawing');
  // Longer life: a take-off spark is still alive after 0.3 s (the old ones lived 0.2-0.34 s).
  const t = rig();
  fire(t, [ev('hero-takeoff')]);
  for (let i = 0; i < 18; i++) t.j.update(DT);
  ok(t.j.particleCount > 0, 'take-off sparks still alive 0.3 s later', `${t.j.particleCount}`);
  // reducedMotion keeps a share of each spray (count() at 40 %).
  const calm = fire(rig({ reducedMotion: true }), [ev('hero-land', { fallSpeed: 405 })]);
  ok(calm < landCount(405) && calm >= 3, 'reduced motion: fewer landing sparks', `${landCount(405)} -> ${calm}`);
}

sec('HERO-HURT: IMPACT + RED/WHITE SPARKS, ONE HURT EFFECT (CHIEF FIX 1)');
{
  const r = rig();
  // receiveHit 'landed' raises _hurtFlash and pushes hero-hurt in the same frame
  const added = fire(r, [ev('hero-hurt', { dir: -1, kind: 'ram' })], { _hurtFlash: 0.75 });
  ok(names(r).filter(n => n === 'hurt').length === 1, "'hurt' (the sound) is emitted exactly once, not again by the _hurtFlash watch", names(r).join(','));
  ok(r.j.fxParticles.length === 1 && r.j.fxParticles[0].name === 'impact-small', 'plays impact-small at the hit', JSON.stringify(r.j.fxParticles));
  ok(added === HERO_FX.HURT_SPARKS + 1, `adds ${HERO_FX.HURT_SPARKS} sparks + the impact`, `${added}`);
  ok(Math.abs(r.j.hitStopRemaining - 0.05) < 1e-9 && r.j.shakeAmplitude > 0, 'keeps the old hurt hit-stop (0.05 s) and shake');
  // without an event (e.g. takeDamage), the _hurtFlash watch still plays the old hurt burst
  const w = rig();
  fire(w, [], { _hurtFlash: 0.4 });
  ok(names(w).filter(n => n === 'hurt').length === 1 && w.j.fxParticles.length === 0, 'a hurt with no event: the old burst, once');
}

sec('PERFECT BLOCK AND HIT HIT-STOPS');
{
  const r = rig();
  fire(r, [ev('hero-perfect-block', { kind: 'ram' })]);
  ok(Math.abs(r.j.hitStopRemaining - 0.06) < 1e-9, 'perfect block requests a 0.06 s hit-stop', `${r.j.hitStopRemaining}`);
  ok(r.j.shakeAmplitude > 0, 'and a shake');
  ok(JUICE_LIMITS.maxHitStop >= 0.06, 'the hit-stop ceiling allows it', `${JUICE_LIMITS.maxHitStop}`);
  const b = rig();
  fire(b, [ev('hero-block', { kind: 'bash' })]);
  ok(b.j.hitStopRemaining === 0, 'a plain block has no hit-stop');
  const u = rig();
  fire(u, [ev('hero-hit', { move: 'uppercut', connected: true, result: 'hit', ex: 140, ey: 430 })]);
  ok(Math.abs(u.j.hitStopRemaining - 0.05) < 1e-9, 'a connected uppercut requests a 0.05 s hit-stop', `${u.j.hitStopRemaining}`);
  const jab = rig();
  fire(jab, [ev('hero-hit', { move: 'jab', connected: true, result: 'hit', ex: 140, ey: 430 })]);
  // Task 8.6 (design "Hit VFX" table): every landed hit now has a 0.03 s hit-stop (was none for the jab).
  ok(Math.abs(jab.j.hitStopRemaining - HERO_FX.HIT_HITSTOP) < 1e-9, 'a landed jab requests the 0.03 s hit-stop', `${jab.j.hitStopRemaining}`);
  const blk = rig();
  const added = fire(blk, [ev('hero-hit', { move: 'uppercut', connected: true, result: 'blocked', ex: 140, ey: 430 })]);
  // Task 8.6: a blocked hit now plays the clang (1 sprite effect + CLANG_SPARKS), still no hit-stop.
  ok(added === HERO_FX.CLANG_SPARKS + 1 && blk.j.hitStopRemaining === 0, 'a blocked hit adds the clang and no hit-stop', `${added}`);
  const miss = rig();
  ok(fire(miss, [ev('hero-hit', { move: 'jab', connected: false })]) === 0, 'a whiff adds no hit sparks');
  ok(names(miss).join() === 'hero-hit', 'but is still emitted once');
}

sec('REDUCED MOTION LOWERS THE COUNTS');
{
  const full = fire(rig(), [ev('hero-perfect-block')]);
  const calm = fire(rig({ reducedMotion: true }), [ev('hero-perfect-block')]);
  ok(calm < full && calm >= 1, 'perfect block sparks drop with reducedMotion', `${full} -> ${calm}`);
  const r = rig({ reducedMotion: true });
  fire(r, [ev('hero-perfect-block')]);
  ok(r.j.hitStopRemaining === 0 && r.j.shakeAmplitude === 0, 'and there is no hit-stop or shake');
}

sec('REAL HEADLESS SKID: SOUND AT MOST ONCE PER 0.09 s');
{
  const level = flat(60);
  const p = new Player(100, 418);
  held([]);
  const j = createJuice({ rng: seeded() });
  const heard = [];
  j.on(name => heard.push({ name, t: frame }));
  let frame = 0, skidEvents = 0, skidFrames = 0;
  const go = (keys, n) => { held(keys); for (let i = 0; i < n; i++) {
    step(p, level, DT); frame++;
    skidEvents += p.events.filter(e => e.name === 'hero-skid').length;
    if (p.skidding) skidFrames++;
    j.observe(p, level, DT); j.update(DT);
  } };
  go(['ShiftLeft', 'ArrowRight'], 60);
  go([], 40);
  const t = heard.filter(h => h.name === 'hero-skid').map(h => h.t);
  const gaps = t.slice(1).map((x, i) => (x - t[i]) * DT);
  ok(skidFrames > 0 && skidEvents >= 2, 'the real Hero skidded and pushed hero-skid events', `${skidFrames} frames, ${skidEvents} events`);
  ok(t.length >= 1 && t.length < skidEvents, 'the skid sound is emitted, but fewer times than the events', `${t.length} of ${skidEvents}`);
  ok(gaps.every(g => g >= 0.09 - 1e-9), 'consecutive skid sounds are at least 0.09 s apart', gaps.map(g => g.toFixed(3)).join(','));
  ok(p.events.length === 0, 'player.events is empty after observe()');
}

sec('REAL HEADLESS DASH: TRAIL ONLY WHILE DASHING');
{
  const level = flat(60);
  const p = new Player(200, 418);
  held([]);
  const j = createJuice({ rng: seeded() });
  const heard = [];
  j.on(name => heard.push(name));
  for (let i = 0; i < 20; i++) { step(p, level, DT); j.observe(p, level, DT); }
  let addedDashing = 0, addedIdle = 0, dashFrames = 0, idleFrames = 0;
  const go = (keys, n) => { held(keys); for (let i = 0; i < n; i++) {
    step(p, level, DT);
    const before = j.particleCount, dashing = p.dashing;
    j.observe(p, level, DT);
    const added = j.particleCount - before;
    if (dashing) { addedDashing += added; dashFrames++; } else if (p.grounded && !p.skidding) { addedIdle += added; idleFrames++; }
  } };
  go(['KeyJ'], 1);
  go([], 40);
  ok(dashFrames > 0, 'the real Hero dashed', `${dashFrames} frames`);
  ok(addedDashing >= dashFrames * HERO_FX.DASH_TRAIL, 'every dashing frame adds trail particles', `${addedDashing} over ${dashFrames}`);
  ok(addedIdle === 0, 'no trail particles once the dash is over', `${addedIdle} over ${idleFrames}`);
  ok(heard.filter(n => n === 'hero-dash').length === 1, 'the dash sound is emitted once');
  const off = createJuice({ rng: seeded(), enabled: false });
  off.observe({ ...p, dashing: true, events: [] }, level, DT);
  ok(off.particleCount === 0, 'juice off: no trail');
}

sec('ENFORCER HUNT EVENTS');
{
  const mk = () => {
    const r = rig();
    const e = { x: 300, y: 402, w: 40, h: 46, facing: -1, events: [] };
    r.level.enemies.push(e);
    return { ...r, e };
  };
  for (const [name, data] of [
    ['enforcer-bash-windup', { shove: 0 }],
    ['enforcer-slam-windup', {}],
    ['enforcer-slam', { x: 300, y: 448, dir: -1 }],
    ['enforcer-wave-hit', { x: 200, y: 448, dir: -1, result: 'landed' }],
  ]) {
    const r = mk();
    r.e.events.push({ name, x: 320, y: 420, ...data });
    const before = r.j.particleCount;
    r.heard.length = 0;
    r.j.observe(r.hero, r.level, DT);
    ok(names(r).filter(n => n === name).length === 1, `${name} is emitted once`);
    ok(r.j.particleCount > before, `${name} adds particles`, `${r.j.particleCount - before}`);
    ok(r.e.events.length === 0, `${name}: the Enforcer's events are cleared`);
    if (name === 'enforcer-slam') ok(r.j.shakeAmplitude > 0, 'the slam shakes the camera');
  }
}

sec('SOUNDS: THE NEW KEYS EXIST AND PLAY');
{
  const voices = { n: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = x => ({ connect() {}, ...x });
  const ctx = { state: 'running', currentTime: 1, sampleRate: 8000, destination: node({}),
    createGain: () => node({ gain: param() }),
    createOscillator: () => { voices.n++; return node({ frequency: param(), start() {}, stop() {} }); },
    createBiquadFilter: () => node({ frequency: param(), Q: param() }),
    createBuffer: (c, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => { voices.n++; return node({ start() {}, stop() {} }); } };
  const a = createAudio({ contextFactory: () => ctx });
  a.unlock();
  for (const n of ['hero-dash', 'hero-block', 'hero-perfect-block', 'hero-skid', 'enforcer-slam', 'enforcer-bash-windup', 'enforcer-slam-windup']) {
    const before = voices.n;
    ok(a.soundNames.includes(n) && a.handle(n, {}) === true && voices.n > before, `SOUNDS['${n}'] plays`);
  }
  ok(a.handle('hero-takeoff', {}) === false && a.handle('hero-hit', {}) === false, 'names without a sound fall through play() harmlessly');
}

console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
if (fail === 0) console.log('ALL TESTS PASS \u2713');
process.exit(fail === 0 ? 0 : 1);
