// combat-movement-v2 task 4.2: example checks for the Skid in Player._handleMovement on a
// real headless Player.
//  - release at a held Shift sprint and at a charge sprint (150): skid 20-28 px, <= 0.4 s;
//  - reversal at sprint: skid first (facing kept), facing flips at the end, _turnT set, then
//    he runs the other way;
//  - walking stop, and a short sprint stop below the entry speed, equal the old
//    vx *= 0.75 formula frame by frame (no skid);
//  - a skid toward a ledge stops with the centre over the floor; one-way tops and mixed
//    solid tile values count as floor;
//  - hero-skid events on entry and at most 0.04 s apart, at the heel, at the feet;
//  - a jump, a dash or the run key again ends the skid; F held does not spend charge.
// Requirements 6.1-6.6. Property suite: hero_skid.mjs (Properties 8-10).
import { Player, Level, flat, held, step } from './support/headless.mjs';
import { SKID, SPRINT_SPEED, TOP_GROUND_SPEED, PLAYER_SPEED, TILE } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const DT = 1 / 60;
const ENTRY = SPRINT_SPEED - SKID.ENTRY_SLACK;
const COLS = 60, ROWS = 18, FLOOR = 14;
// tileFn(col, row) → tile value; default: solid floor rows >= 14.
function levelFrom(tileFn) {
  const tiles = Array.from({ length: COLS * ROWS }, (_, i) => tileFn(i % COLS, Math.floor(i / COLS)));
  return new Level({ cols: COLS, tiles, playerStart: { x: 64, y: 418 } });
}
// energy 0 by default: Shift is the plain sprint only with no charge (tester notes 12-27);
// the charge-sprint checks pass their own energy and hold F.
function setup(level = flat(COLS), x = 100, energy = 0) {
  const p = new Player(x, 418);
  p.giveEnergy(energy);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level);
  p.events.length = 0;
  return { p, level };
}
const run = (p, level, keys, n) => { held(keys); for (let i = 0; i < n; i++) step(p, level, DT); };
// Step with `keys` until the skid ends; returns { frames, dist, log, xs }.
function skidOut(p, level, keys = [], max = 60) {
  const x0 = p.x, log = [], xs = [];
  held(keys);
  let frames = 0;
  do {
    step(p, level, DT); frames++;
    log.push(...p.events.map(e => ({ ...e, frame: frames }))); p.events.length = 0;
    xs.push({ cx: p.cx, grounded: p.grounded, skidding: p.skidding, vx: p.vx, facingRight: p._facingRight });
  } while (p.skidding && frames < max);
  return { frames, dist: Math.abs(p.x - x0), log, xs };
}

// 1. Release at a held Shift sprint (Req 6.1, 6.3)
{
  const { p, level } = setup();
  run(p, level, ['ShiftLeft', 'ArrowRight'], 60);
  const v0 = p.vx;
  assert(v0 >= ENTRY && v0 <= SPRINT_SPEED, `setup: 1 s of Shift sprint reaches vx ${v0.toFixed(3)} (>= ${ENTRY})`);
  const r = skidOut(p, level);
  assert(r.xs[0].skidding, 'release at sprint: the skid starts on the release frame');
  assert(r.dist >= 20 && r.dist <= 28, `release skid covers ${r.dist.toFixed(2)} px (20-28)`);
  assert(r.frames * DT <= 0.4 + 1e-9, `release skid stops in ${(r.frames * DT).toFixed(3)} s (<= 0.4)`);
  assert(p.vx === 0 && !p.skidding && p.grounded && p._facingRight, 'ends standing, facing the slide direction');
  assert(p._turnT === 0, 'a release (no reversal) sets no turn clip');
}

// 2. Release at a charge sprint, 150 px/s (Req 6.1, 6.3); the skid itself spends no charge
{
  const { p, level } = setup(flat(COLS), 100, 40);
  run(p, level, ['KeyF', 'ArrowRight'], 30);
  assert(p.vx === TOP_GROUND_SPEED, `setup: charge sprint at ${p.vx} px/s`);
  const e0 = p.usableEnergy;
  const r = skidOut(p, level, ['KeyF']);
  assert(r.dist >= 20 && r.dist <= 28, `charge-sprint skid covers ${r.dist.toFixed(2)} px (20-28)`);
  assert(r.frames * DT <= 0.4 + 1e-9, `charge-sprint skid stops in ${(r.frames * DT).toFixed(3)} s (<= 0.4)`);
  assert(p.usableEnergy === e0, 'F held through the skid spends no charge');
}

// 3. Reversal at sprint: skid, then facing flips, turn clip, run the other way (Req 6.2)
{
  const { p, level } = setup(flat(COLS), 300);
  run(p, level, ['ShiftLeft', 'ArrowRight'], 60);
  const r = skidOut(p, level, ['ShiftLeft', 'ArrowLeft']);
  const sliding = r.xs.filter(s => s.skidding);
  assert(sliding.length > 10 && sliding.every(s => s.facingRight && s.vx > 0),
    `reversal: ${sliding.length} skid frames still sliding right and facing right`);
  assert(r.dist >= 20 && r.dist <= 28, `reversal skid covers ${r.dist.toFixed(2)} px (20-28)`);
  assert(!p._facingRight && p.vx === 0, 'skid end: facing flips to the new direction, vx 0');
  assert(p._turnT === SKID.TURN_TIME, `skid end: _turnT = ${SKID.TURN_TIME} s`);
  run(p, level, ['ShiftLeft', 'ArrowLeft'], 1);
  assert(p.vx < 0 && !p.skidding && p.running, `next frame he runs left (vx ${p.vx.toFixed(2)})`);
  assert(Math.abs(p._turnT - (SKID.TURN_TIME - DT)) < 1e-9, '_turnT counts down');
  run(p, level, ['ShiftLeft', 'ArrowLeft'], 20);
  assert(p._turnT === 0, '_turnT reaches 0');
}

// 4. Walking stop and short-sprint stop: exactly the old vx *= 0.75 trace (Req 6.6)
for (const [label, keys, frames] of [['walk', ['ArrowRight'], 60], ['short sprint', ['ShiftLeft', 'ArrowRight'], 15]]) {
  const { p, level } = setup();
  run(p, level, keys, frames);
  let v = p.vx;
  assert(Math.abs(v) < ENTRY, `setup (${label}): vx ${v.toFixed(2)} below the skid entry ${ENTRY}`);
  held([]);
  let same = true, skid = false;
  for (let i = 0; i < 30; i++) {
    v *= 0.75; if (Math.abs(v) < 5) v = 0;
    step(p, level, DT);
    if (p.vx !== v) same = false;
    if (p.skidding) skid = true;
  }
  assert(same && !skid, `${label} stop: vx trace equals the old vx *= 0.75 formula, no skid`);
}

// 5. Toward a ledge: the centre stays over the floor, he stays grounded (Req 6.4)
{
  const END = 30;                                       // floor ends at x = 960
  const edgeX = END * TILE;
  const level = levelFrom((c, r) => r >= FLOOR && c < END ? 16 : 0);
  let ok = true, worst = Infinity, stoppedShort = 0;
  for (let gap = 0; gap <= 30; gap += 2) {             // centre 0..30 px from the edge at release
    const { p } = setup(level, 600);
    p.x = edgeX - gap - p.w / 2; p.vx = SPRINT_SPEED; p._facingRight = true;
    const r = skidOut(p, level);
    if (!r.xs.every(s => s.cx <= edgeX && s.grounded)) ok = false;
    run(p, level, [], 30);
    if (!p.grounded || p.cx > edgeX) ok = false;
    worst = Math.min(worst, edgeX - p.cx);
    if (r.dist < 20) stoppedShort++;
  }
  assert(ok, `16 skids released 0-30 px from a ledge: centre over the floor and grounded every frame (closest ${worst.toFixed(2)} px)`);
  assert(stoppedShort >= 10, `the edge rule stopped ${stoppedShort} of them short of the full slide`);
}

// 6. Ordinary floor of mixed solid tile values and one-way tops: never stopped early (Req 6.4)
{
  // cols 0-29: solid floor alternating tile 1 / 16; cols 30-59: a one-way (2) top on void.
  const level = levelFrom((c, r) => c < 30 ? (r >= FLOOR ? (c % 2 ? 1 : 16) : 0) : (r === FLOOR ? 2 : 0));
  const a = setup(level, 300);
  a.p.vx = SPRINT_SPEED;
  const ra = skidOut(a.p, level);
  assert(ra.dist >= 20, `skid across tile seams (1/16) is not cut short (${ra.dist.toFixed(2)} px)`);
  const b = setup(level, 1300);
  assert(b.p.grounded, 'setup: standing on the one-way top');
  b.p.vx = SPRINT_SPEED;
  const rb = skidOut(b.p, level);
  assert(rb.dist >= 20 && b.p.grounded, `skid on a one-way top runs its full length (${rb.dist.toFixed(2)} px)`);
}

// 7. hero-skid events: on entry, at most 0.04 s apart, at the heel and the feet (Req 6.5)
{
  const { p, level } = setup();
  run(p, level, ['ShiftLeft', 'ArrowRight'], 60);
  const r = skidOut(p, level);
  const ev = r.log.filter(e => e.name === 'hero-skid');
  const skidFrames = r.xs.filter(s => s.skidding).length;
  assert(ev.length && ev[0].frame === 1, `first hero-skid on the entry frame (${ev.length} events over ${skidFrames} skid frames)`);
  let maxGap = 0;
  for (let i = 1; i < ev.length; i++) maxGap = Math.max(maxGap, (ev[i].frame - ev[i - 1].frame) * DT);
  maxGap = Math.max(maxGap, (skidFrames + 1 - ev[ev.length - 1].frame) * DT);
  assert(maxGap <= 0.04 + 1e-9, `hero-skid events at most ${maxGap.toFixed(4)} s apart (<= 0.04)`);
  assert(ev.every(e => e.dir === 1 && Math.abs(e.y - 448) < 1e-9), 'events carry dir 1 and the feet y');
  assert(ev.every(e => e.x < r.xs[e.frame - 1].cx - p.w / 4), 'event x is behind the hero (heel side)');
}

// 8. Jump during a skid: ends it, airborne |vx| <= 150, one take-off
{
  const { p, level } = setup(flat(COLS), 100, 40);
  run(p, level, ['KeyF', 'ArrowRight'], 30);
  run(p, level, [], 5);
  assert(p.skidding, 'setup: skidding');
  p.events.length = 0;
  run(p, level, ['ArrowUp'], 1);
  assert(!p.grounded && !p.skidding && p.vy < 0, 'jump during a skid: airborne, skid over');
  let worst = Math.abs(p.vx), takeoffs = p.events.filter(e => e.name === 'hero-takeoff').length;
  p.events.length = 0;
  held([]);
  for (let i = 0; i < 90 && !p.grounded; i++) { step(p, level, DT); worst = Math.max(worst, Math.abs(p.vx)); }
  assert(worst <= TOP_GROUND_SPEED && takeoffs === 1, `airborne |vx| max ${worst.toFixed(2)} <= 150, one hero-takeoff`);
}

// 9. Run key pressed again mid-skid runs on; J mid-skid dashes
{
  const { p, level } = setup();
  run(p, level, ['ShiftLeft', 'ArrowRight'], 60);
  run(p, level, [], 4);
  assert(p.skidding, 'setup: skidding');
  run(p, level, ['ArrowRight'], 1);
  assert(!p.skidding && p.vx > 0 && p.vx >= PLAYER_SPEED, `run key again: skid ends, runs on at ${p.vx.toFixed(2)} px/s`);
  const q = setup().p;
  run(q, level, ['ShiftLeft', 'ArrowRight'], 60);
  run(q, level, [], 4);
  run(q, level, ['KeyJ'], 1);
  assert(q.dashing && !q.skidding, 'J mid-skid: dash starts, skid ends');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
