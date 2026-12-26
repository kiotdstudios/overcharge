// combat-movement-v2 task 11.2: regression for the bug task 11.1 recorded as clip 15
// (_dev/combat_v2_review/README.md, "Bug: a front block fails against a ram that starts
// during the contact cooldown"). Req 1.3 and 3.4: a front block must stop the ram.
//
// The bug: a blocked Shockwave sets his 1.2 s contact cooldown; his fast ram starts while
// it runs; tryContact skips contact during the cooldown, so he drove into the blocking
// Hero's body; the first contact after the cooldown came with his centre 0.3 px past the
// Hero's, and the ram's source x (his centre) read as a hit from behind: 'landed'.
// The fix (src_scroll/enforcer.js):
//   1. a ram, a bash shove and a Shockwave pass approachX() = 1 px from the Hero's
//      centre on the side the hit travels in from, so the front test follows the
//      travel direction (plain body contact keeps his centre);
//   2. during a rush with the contact cooldown running, a step that would overlap a
//      Hero blocking toward him ends the rush in recover, with no hit (guardMeets()).
// Also noted, not changed: the air-strike follow-up in README clip 10 (the Hero lands
// against his back 0.066 s after an air strike, contact -> landed) is real body contact.
//
// The Hero is a real headless Player placed by hand and not stepped (his block clocks
// hold still), with receiveHit wrapped only to log results, as in enforcer_slam_examples.
// headless.mjs first: it stubs Image, which electricity.js (imported by enforcer.js) needs.
import { Player, flat, held, step } from './support/headless.mjs';
import { Enforcer, ENFORCER, approachX, guardMeets } from '../src_scroll/enforcer.js';
import { STUN_COOLDOWN, STUN_DURATION } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const FLOOR_Y = 14 * 32; // 448, top of the floor in flat()
const F = 1 / 60;        // game frame: Level.update runs e.update then e.tryContact

function enforcer(level, x, facing = 1) {
  const e = new Enforcer({ x, y: FLOOR_Y - ENFORCER.H, patrolLeft: 64, patrolRight: 1216, facing });
  level.enemies = [e];
  e.update(1 / 120, level, null); // settle on the floor
  e.x = x; e.facing = facing;
  return e;
}
// Hero centre at cx on the floor, blocking with an old press (never perfect) unless setup says otherwise.
function hero(cx, setup = {}) {
  const p = new Player(0, 0);
  p.x = cx - p.w / 2;
  p.y = FLOOR_Y - p.h;
  p.grounded = true;
  p.giveEnergy(5);
  Object.assign(p, { blocking: true, _blockPerfectOk: false, _blockPressT: 1 }, setup);
  p.calls = [];
  const real = p.receiveHit.bind(p);
  p.receiveHit = (level, hit) => { const r = real(level, hit); p.calls.push({ kind: hit.kind, x: hit.x, r }); return r; };
  return p;
}

// 1. Clip 15 replayed headless in the game loop (step(): Player.update, then Level.update,
//    which runs e.update and e.tryContact). The Hero holds I and Left (turns to face him,
//    guard up, no movement). His slam's wave is blocked (cooldown 1.2 s), his fast ram
//    follows during the cooldown, then chase and bash. The gap is scanned. Checked once
//    against the pre-fix rules (approachX returning the old source x, guardMeets false):
//    in every run the ram drove into the guard during the cooldown and his centre passed
//    the Hero's, and this block failed. With only the ram fixed, the chase walk and the
//    bash lunge still carried him through the body, and the next body contact landed
//    from behind in every run; that is why the chase and the lunge also stop at a guard.
{
  let runs = 0, wavesBlocked = 0, ramsStarted = 0, guardStops = 0, landed = 0, crossed = 0, stunned = 0, guardDown = 0;
  const bad = [];
  for (let gap = 60; gap <= 200; gap += 2) {
    const level = flat();
    level.enemies = [];
    const p = new Player(0, 0);
    p.giveEnergy(5);
    p.x = 230 + gap - p.w / 2; p.y = FLOOR_Y - p.h; // centre `gap` px ahead of his front edge
    held([]);
    for (let i = 0; i < 20; i++) step(p, level);     // settle on the floor
    const e = enforcer(level, 200, 1);
    held(['KeyI', 'ArrowLeft']);
    for (let i = 0; i < 20; i++) step(p, level);     // guard up, facing him (old press: not perfect)
    p.calls = [];
    const real = p.receiveHit.bind(p);
    p.receiveHit = (lv, hit) => { const r = real(lv, hit); p.calls.push({ kind: hit.kind, x: hit.x, r }); return r; };
    e._enterHunt();
    e._startAttack('slam');
    let sawRam = false, sawStop = false;
    for (let i = 0; i < 5 * 60; i++) {
      const prev = e.mode;
      step(p, level);
      if (e.mode === 'rush') sawRam = true;
      if (prev === 'rush' && e.mode === 'recover' && e._cooldown > 0 && !p.calls.some(c => c.kind === 'ram')) sawStop = true;
      if (e.cx > p.cx) { crossed++; bad.push(`gap ${gap}: crossed at frame ${i}`); break; }
    }
    runs++;
    if (p.calls.some(c => c.kind === 'wave' && c.r === 'blocked')) wavesBlocked++;
    if (sawRam) ramsStarted++;
    if (sawStop) guardStops++;
    const l = p.calls.filter(c => c.r === 'landed');
    if (l.length) { landed++; bad.push(`gap ${gap}: ${l.map(c => c.kind).join(',')} landed`); }
    if (p._stunTime > 0) stunned++;
    if (!p.blocking) guardDown++;
    held([]);
  }
  if (bad.length) console.error('    ' + bad.slice(0, 6).join('\n    '));
  assert(wavesBlocked === runs, `clip 15 replay: the Shockwave is blocked in all ${runs} runs (sets his contact cooldown)`);
  assert(ramsStarted === runs, 'clip 15 replay: the fast ram follows the slam in every run');
  assert(guardStops > 0, `clip 15 replay: in ${guardStops} runs the ram reached the guard during the cooldown and stopped in recover with no hit`);
  assert(landed === 0 && stunned === 0 && guardDown === 0,
    'clip 15 replay: nothing lands through the raised guard in 5 s (ram, contact, bash or wave); the guard is still up');
  assert(crossed === 0, 'clip 15 replay: his centre never passes the blocking Hero\'s centre (no pass-through)');
}

// 2. The exact clip 15 contact: rush, cooldown just ended, his centre 0.3 px past the
//    Hero's centre. Blocking toward him -> blocked, recover, no stun.
{
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('rush');
  const p = hero(e.cx - 0.3, { _facingRight: false });
  e.tryContact(p, level);
  assert(p.calls.length === 1 && p.calls[0].kind === 'ram' && p.calls[0].r === 'blocked',
    'centres crossed by 0.3 px, Hero guarding toward the ram: blocked');
  assert(p.calls[0].x === approachX(p, 1) && p.calls[0].x < p.cx, 'the ram\'s source x is on the side it travels in from');
  assert(e.mode === 'recover' && e._cooldown === STUN_COOLDOWN && p._stunTime === 0,
    'centres crossed: he recovers with the cooldown; Hero not stunned');
}

// 3. The Hero genuinely has his back to the ram: it still lands (Req 2.7), crossed or not.
for (const off of [-0.3, 6]) {
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('rush');
  const p = hero(e.cx - off, { _facingRight: true }); // faces the way the ram travels
  e.tryContact(p, level);
  assert(p.calls.length === 1 && p.calls[0].r === 'landed' && p._stunTime === STUN_DURATION,
    `Hero blocking with his back to the ram (centre offset ${off} px): lands`);
}

// 4. Plain body contact keeps the centre rule. He stands (recover) with the Hero
//    overlapping his back, the Hero guarding toward his centre -> blocked; the
//    same Hero guarding the other way -> landed.
for (const [faceRight, want] of [[true, 'blocked'], [false, 'landed']]) {
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('recover');
  const p = hero(e.x + 2, { _facingRight: faceRight }); // behind his centre, overlapping his back half
  e.tryContact(p, level);
  assert(p.calls.length === 1 && p.calls[0].kind === 'contact' && p.calls[0].x === e.cx && p.calls[0].r === want,
    `body contact behind his centre, Hero facing ${faceRight ? 'him' : 'away'}: ${want} (source = his centre)`);
}

// 5. Guard stop in one sub-step: rush with the cooldown running and the Hero 1 px ahead of his
//    front edge, guard toward him -> recover without moving, no hit. Not guarding toward him
//    (or not blocking) -> he rushes on (passes through during the cooldown, as before).
{
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('rush'); e._cooldown = STUN_COOLDOWN;
  const p = hero(e.x + e.w + 1, { _facingRight: false });
  p.x = e.x + e.w + 1;
  const x0 = e.x;
  e.update(1 / 120, level, p);
  assert(e.mode === 'recover' && e.x === x0 && p.calls.length === 0 && e.events.length === 0,
    'cooldown running, guard 1 px ahead: the rush ends in recover without moving, no hit, no event');
  assert(guardMeets(p, 1, { x: x0 + 2, y: e.y, w: e.w, h: e.h }) && !guardMeets(p, -1, { x: x0 + 2, y: e.y, w: e.w, h: e.h }),
    'guardMeets: true only for an attacker coming toward the guard');
}
for (const setup of [{ _facingRight: true }, { blocking: false, _facingRight: false }]) {
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('rush'); e._cooldown = STUN_COOLDOWN;
  const p = hero(0, setup);
  p.x = e.x + e.w + 1;
  const x0 = e.x;
  e.update(1 / 120, level, p);
  assert(e.mode === 'rush' && e.x > x0, `cooldown running, Hero ${setup.blocking === false ? 'not blocking' : 'guarding away'}: the rush goes on`);
}

// 5b. The chase walk and the bash lunge stop at a guard toward him (no body overlap), and
//     the shove's hit box then meets the guard: blocked. A Hero who is not blocking is
//     walked into as before (body contact, which lands).
for (const blocking of [true, false]) {
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('chase'); e.attackCd = 10; // walk only, no attack
  const p = hero(0, { blocking, _facingRight: false });
  p.x = e.x + e.w + 3;
  let overlapped = false;
  for (let i = 0; i < 60; i++) { e.update(F, level, p); e.tryContact(p, level); if (e.overlaps(p.x, p.y, p.w, p.h)) overlapped = true; }
  if (blocking) {
    assert(!overlapped && e.x + e.w <= p.x && e.x + e.w > p.x - 2 && p.calls.length === 0,
      'chase into a guard toward him: he stops at the guard, no overlap, no hit');
  } else {
    assert(overlapped && p.calls.some(c => c.kind === 'contact' && c.r === 'landed'),
      'chase into a Hero who is not blocking: walks into him, body contact lands (unchanged)');
  }
}
{
  const level = flat();
  const e = enforcer(level, 400, 1);
  e._enterHunt(); e._setMode('chase');
  const p = hero(0, { _facingRight: false });
  p.x = e.x + e.w + 1;
  e._startAttack('bash');
  const x0 = e.x;
  for (let i = 0; i < 140; i++) { e.update(1 / 120, level, p); e.tryContact(p, level); }
  assert(e.x === x0 && !e.overlaps(p.x, p.y, p.w, p.h), 'bash against a guard 1 px ahead: the lunge is refused, no overlap');
  assert(p.calls.filter(c => c.kind === 'bash').map(c => c.r).join() === 'blocked,blocked' && p._stunTime === 0,
    'bash against a guard: both shoves meet it (blocked, blocked), Hero not stunned');
}

// 6. Shockwave source follows its travel: a wave whose front has already passed the
//    Hero's centre is still blocked by a guard toward it, and lands on his back.
for (const [faceRight, want] of [[false, 'blocked'], [true, 'landed']]) {
  const level = flat();
  const e = enforcer(level, 100, 1);
  e._enterHunt(); e._setMode('recover');
  const p = hero(600, { _facingRight: faceRight });
  e.waves = [{ x: p.cx + 4, y: FLOOR_Y, dir: 1, dist: 0, hitDone: false }];
  e._wavesStep(1 / 120, level, p);
  assert(p.calls.length === 1 && p.calls[0].kind === 'wave' && p.calls[0].r === want,
    `wave front past his centre, Hero facing ${faceRight ? 'away' : 'the wave'}: ${want}`);
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
