// combat-movement-v2 task 4.1: example checks for the air speed clamp and the take-off /
// landing events added to Player._applyPhysics / update on a real headless Player.
//  - the 600-frame motion baseline (_dev/fixtures/cmv2_motion_baseline.json, task 1.1)
//    replays frame for frame (x, y, vx, vy, grounded) up to the first Skid (frame 200,
//    task 4.2 changes the run there on purpose), so the clamp is a no-op on today's play;
//  - a jump and a charge jump each push exactly one hero-takeoff; a ladder jump-off pushes one;
//  - a high landing pushes hero-land { fallSpeed > 120 }; a 4 px drop pushes none; walking on
//    flat floor never does; _justLanded is true for exactly one frame; _airStrikeUsed resets;
//  - airborne |vx| never exceeds 150 under long seeded sprint / F / J / jump key mashing,
//    a forced airborne vx of 400 is clamped, and stun knockback is left as it was.
// Requirements 4.7, 5.3, 7.1, 7.2. Property 7 suite: hero_motion_guard.mjs (task 4.x).
import fs from 'node:fs';
import { Player, Level, flat, held, step } from './support/headless.mjs';
import { TOP_GROUND_SPEED, SPRINT_SPEED, STUN_DURATION, DASH_JUMP } from '../src_scroll/constants.js';
import { mulberry32 } from './support/prng.mjs';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

// Drain the capped events list every frame into a full log.
function runLog(p, level, keys, n, log, dt = 1 / 60) {
  held(keys);
  for (let i = 0; i < n; i++) { step(p, level, dt); log.push(...p.events); p.events.length = 0; }
}
const count = (log, name) => log.filter(e => e.name === name).length;
function settled(level = flat(), x = 200, energy = 20) {
  const p = new Player(x, 418);
  p.giveEnergy(energy);
  const log = [];
  runLog(p, level, [], 30, log);
  return { p, level };
}

// 1. Baseline replay, skid-aware (Req 5.3 no-op).
// Task 4.2 added the Skid (Req 6), which changes the recorded run ON PURPOSE from the
// first sprint release (frame 200, "release at sprint"): the old ~6 px vx *= 0.75 stop
// becomes a ~23 px skid, so every later frame is shifted. The fixture is not re-recorded
// (it is the pre-feature truth). Instead:
//  - every frame BEFORE the first skid frame must match the recording exactly (this
//    prefix holds the walk, the sprint and the whole sprint jump, so the air clamp is
//    still proven a no-op on recorded airborne frames);
//  - the first differing frame must BE the first skid frame (nothing else changed);
//  - after it, the run goes on with its own trajectory: the same 3 jumps launch and
//    land, the skids are at the script's sprint release / reversal / charge release
//    frames, and airborne |vx| stays <= 150.
{
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/cmv2_motion_baseline.json', import.meta.url), 'utf8'));
  const level = new Level(JSON.parse(JSON.stringify(fx.level)));
  const p = new Player(fx.level.playerStart.x, fx.level.playerStart.y);
  // The baseline was recorded when Shift was always the plain sprint. Shift now charge
  // sprints while he has charge (tester notes 12-27), so the recorded energy is handed
  // over on the script's first F frame (340): the Shift sprints before it stay plain and
  // nothing earlier spent or read the charge, so the replay is the same run as recorded.
  let energyGiven = false;
  const keysAt = f => fx.script.find(s => f >= s.from && f < s.to)?.keys ?? [];
  let firstDiff = null, firstSkid = null, takeoffs = 0, lands = 0, prefixAir = 0, worstAir = 0;
  const skidStarts = [];
  let prevSkid = false, prevGrounded = false, chargeRelease = null;
  for (let f = 0; f < fx.frameCount; f++) {
    if (!energyGiven && keysAt(f).includes('KeyF')) { p.giveEnergy(fx.startEnergy); energyGiven = true; }
    held(keysAt(f));
    step(p, level, fx.dt);
    takeoffs += count(p.events, 'hero-takeoff'); lands += count(p.events, 'hero-land'); p.events.length = 0;
    if (p.skidding && !prevSkid) skidStarts.push(f);
    // The charge release (frame 470) comes mid charge-jump arc: the skid starts on the
    // first frame that begins grounded (he lands at 150 px/s with no key held).
    if (f >= 470 && prevGrounded && chargeRelease === null) chargeRelease = f;
    prevSkid = p.skidding; prevGrounded = p.grounded;
    if (p.skidding && firstSkid === null) firstSkid = f;
    const want = fx.frames[f];
    const got = { f, x: p.x, y: p.y, vx: p.vx, vy: p.vy, grounded: p.grounded };
    if (firstDiff === null && JSON.stringify(got) !== JSON.stringify(want)) firstDiff = { want, got };
    if (firstDiff === null && !p.grounded) prefixAir++;
    if (!p.grounded) worstAir = Math.max(worstAir, Math.abs(p.vx));
  }
  held([]);
  assert(firstSkid === 200, `first skid on frame ${firstSkid} (the script's release at sprint, frame 200)`);
  assert(firstDiff !== null && firstDiff.want.f === firstSkid,
    firstDiff && firstDiff.want.f !== firstSkid ? `baseline replay differs at frame ${firstDiff.want.f} before the first skid: ` +
      `want ${JSON.stringify(firstDiff.want)} got ${JSON.stringify(firstDiff.got)}`
      : `baseline replay matches frames 0-${(firstSkid ?? 0) - 1} exactly and first differs on the skid frame`);
  assert(prefixAir >= 20, `the exact prefix covers the sprint jump: ${prefixAir} recorded airborne frames`);
  assert(skidStarts.length === 3 && skidStarts[1] === 320 && skidStarts[2] === chargeRelease,
    `skids start at the sprint release, the reversal and the landing after the charge release ` +
    `(frames ${skidStarts.join(', ')}; landing skid expected ${chargeRelease})`);
  assert(worstAir <= TOP_GROUND_SPEED, `whole run: airborne |vx| max ${worstAir} <= 150`);
  assert(fx.summary.maxAirborneAbsVx === TOP_GROUND_SPEED, 'baseline max airborne |vx| is exactly 150 (the clamp is at its edge)');
  // The script has a sprint jump, a charge jump and a standing jump.
  assert(takeoffs === 3, `baseline run pushes 3 hero-takeoff events (got ${takeoffs})`);
  assert(lands >= 3, `baseline run pushes a hero-land per jump landing (got ${lands})`);
}

// 2. Plain jump: one hero-takeoff (charge false), one hero-land > 120 px/s (Req 7.1, 7.2)
{
  const { p, level } = settled(flat(), 200, 0);
  const log = [];
  runLog(p, level, ['ArrowUp'], 10, log);    // held for 10 frames: still one jump
  runLog(p, level, [], 90, log);
  const t = log.filter(e => e.name === 'hero-takeoff');
  assert(t.length === 1 && t[0].charge === false && t[0].from === 'ground', 'a jump pushes exactly one hero-takeoff (charge false)');
  assert(t[0] && Math.abs(t[0].y - 448) < 1,
    `take-off event is at the feet (y ${t[0]?.y})`);
  const l = log.filter(e => e.name === 'hero-land');
  assert(l.length === 1 && l[0].fallSpeed > 120, `landing pushes one hero-land, fallSpeed ${l[0]?.fallSpeed?.toFixed(1)} > 120`);
  assert(p._landFall === l[0]?.fallSpeed, '_landFall holds the last landing speed');
  assert(p.grounded, 'back on the floor');
}

// 3. Charge jump: one hero-takeoff with charge true
{
  const { p, level } = settled(flat(), 200, 20);
  const log = [];
  runLog(p, level, ['KeyF', 'ArrowUp'], 2, log);
  runLog(p, level, ['KeyF'], 120, log);
  const t = log.filter(e => e.name === 'hero-takeoff');
  assert(p.chargeJumpCount === 1, 'setup: one paid charge jump launched');
  assert(t.length === 1 && t[0].charge === true, 'a charge jump pushes exactly one hero-takeoff (charge true)');
  assert(count(log, 'hero-land') === 1, 'and one hero-land');
}

// 4. Ladder jump-off pushes one hero-takeoff
{
  const level = new Level({ cols: 40, tiles: Array.from({ length: 40 * 18 }, (_, i) => Math.floor(i / 40) >= 14 ? 16 : 0),
    playerStart: { x: 64, y: 418 } });
  level.ladders = [{ x: 192, y: 256, w: 32, h: 192 }];   // Level builds ladders from decorations
  const p = new Player(196, 418);
  const log = [];
  runLog(p, level, [], 20, log);
  runLog(p, level, ['ArrowUp'], 30, log);      // climb
  const onLadder = !!p._ladder;
  log.length = 0;
  runLog(p, level, [], 1, log);                // pause on the rungs (Up released)
  const stillOn = !!p._ladder;
  runLog(p, level, ['ArrowRight', 'ArrowUp'], 1, log);
  runLog(p, level, [], 5, log);
  assert(onLadder && stillOn, 'setup: on the ladder');
  assert(count(log, 'hero-takeoff') === 1 && log.find(e => e.name === 'hero-takeoff')?.from === 'ladder',
    'ladder jump-off pushes exactly one hero-takeoff (from ladder)');
}

// 5. Small drop (4 px): no hero-land, but _justLanded for exactly one frame
{
  const level = flat();
  const p = new Player(200, 448 - 4 - new Player(0, 0).h);
  let justFrames = 0, events = 0;
  for (let i = 0; i < 30; i++) {
    step(p, level);
    if (p._justLanded) justFrames++;
    events += count(p.events, 'hero-land'); p.events.length = 0;
  }
  assert(p.grounded && events === 0, `a 4 px drop (landing at ${p._landFall.toFixed(1)} px/s < 120) pushes no hero-land`);
  assert(justFrames === 1, `_justLanded is true for exactly one frame (got ${justFrames})`);
}

// 6. High fall: hero-land with a large fallSpeed, _justLanded one frame, air strike given back
{
  const level = flat();
  const p = new Player(200, 200);
  p._airStrikeUsed = true;
  held([]);
  let justFrames = 0, landEv = null;
  for (let i = 0; i < 90; i++) {
    step(p, level);
    if (p._justLanded) justFrames++;
    landEv ??= p.events.find(e => e.name === 'hero-land'); p.events.length = 0;
    if (i === 5) assert(!p.grounded && p._airStrikeUsed, 'setup: falling with the air strike used');
  }
  assert(landEv && landEv.fallSpeed > 220, `a ~220 px fall pushes hero-land, fallSpeed ${landEv?.fallSpeed?.toFixed(1)}`);
  assert(justFrames === 1, `_justLanded true for exactly one frame (got ${justFrames})`);
  assert(p._airStrikeUsed === false, 'landing resets _airStrikeUsed');
}

// 7. Walking and sprinting on flat floor never pushes hero-land or hero-takeoff
{
  const { p, level } = settled(flat(80), 200, 0);
  const log = [];
  runLog(p, level, ['ArrowRight'], 60, log);
  runLog(p, level, ['ShiftLeft', 'ArrowRight'], 60, log);
  runLog(p, level, [], 30, log);
  assert(count(log, 'hero-land') === 0 && count(log, 'hero-takeoff') === 0, 'walk / sprint / stop on flat floor: no take-off or land events');
}

// 8. Forced airborne speed is clamped; stun knockback is not (Req 5.3 vs Req 1.4)
{
  const { p, level } = settled();
  p.y -= 100; p.grounded = false; p.vx = 400; p.vy = 0;
  held([]); step(p, level);
  assert(Math.abs(p.vx) <= TOP_GROUND_SPEED, `airborne vx 400 is clamped to ${p.vx}`);
}
{
  const { p, level } = settled();
  p.y -= 100; p.grounded = false; p.vy = 0;
  p.stun(STUN_DURATION, -420);
  held([]); step(p, level);
  assert(Math.abs(p.vx - (-420 * 0.8)) < 1e-9, `stun knockback keeps today's decay in the air (vx ${p.vx})`);
}

// 9. Dash then jump with F held: a dash jump (DASH_JUMP.SPEED carry, tester notes 12-27)
{
  const { p, level } = settled(flat(), 200, 20);
  const log = [];
  runLog(p, level, ['KeyJ', 'ArrowRight'], 1, log);
  runLog(p, level, ['ArrowRight'], 2, log);
  runLog(p, level, ['KeyF', 'ArrowRight', 'ArrowUp'], 1, log);
  assert(!p.grounded && p.dashJumping && Math.abs(p.vx) === DASH_JUMP.SPEED, `jump mid-dash with F: dash jump, airborne |vx| ${Math.abs(p.vx)}`);
  assert(count(log, 'hero-takeoff') === 1, 'jump mid-dash pushes one hero-takeoff');
  assert(log.find(e => e.name === 'hero-takeoff')?.from === 'dash', "the take-off is from 'dash'");
  assert(count(log, 'hero-dash-jump') === 1, 'and one hero-dash-jump');
}

// 10. Seeded key mashing on the baseline terrain: airborne |vx| <= 150 every frame (<= the
//     dash jump carry while one runs)
{
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/cmv2_motion_baseline.json', import.meta.url), 'utf8'));
  const keys = ['ShiftLeft', 'KeyF', 'KeyJ', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'KeyI', 'ArrowDown'];
  let worst = 0, worstDj = 0, airFrames = 0, takeoffs = 0, dashes = 0;
  for (let run = 0; run < 8; run++) {
    const rng = mulberry32(0x4a11 + run);
    const level = new Level(JSON.parse(JSON.stringify(fx.level)));
    const p = new Player(fx.level.playerStart.x + run * 64, fx.level.playerStart.y);
    p.giveEnergy(40);
    let cur = [];
    for (let f = 0; f < 600; f++) {
      if (f % 6 === 0) cur = keys.filter(k => rng() < (k === 'ArrowDown' || k === 'KeyI' ? 0.1 : 0.45));
      held(cur); step(p, level);
      takeoffs += count(p.events, 'hero-takeoff'); dashes += count(p.events, 'hero-dash'); p.events.length = 0;
      if (!p.grounded && !p._ladder && !p._grapple && p._stunTime === 0) {
        airFrames++;
        if (p.dashJumping) worstDj = Math.max(worstDj, Math.abs(p.vx)); else worst = Math.max(worst, Math.abs(p.vx));
      }
    }
  }
  held([]);
  assert(airFrames > 500 && takeoffs > 20 && dashes > 10, `mashing covered ${airFrames} airborne frames, ${takeoffs} jumps, ${dashes} dashes`);
  assert(worst <= TOP_GROUND_SPEED, `airborne |vx| never above 150 outside a dash jump (max ${worst})`);
  assert(worstDj <= DASH_JUMP.SPEED, `dash jump airborne |vx| never above ${DASH_JUMP.SPEED} (max ${worstDj})`);
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
