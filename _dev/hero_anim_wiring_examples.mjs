// combat-movement-v2 task 6.2: the Player passes its new status flags to PlayerSprites, and
// the animation chosen by pickHeroState matches what the Hero is doing. Real headless Player
// and its real _sprites, once with the hero-v7 pack (the default since task 10.7) and once with
// hero-v3 (the old default, passed explicitly, which draws the new states with stand-ins):
//  - a sprint skid shows 'skid'; a dash shows 'dash';
//  - holding I shows 'block', and a blocked hit shows 'block-hit';
//  - K, K, K shows jab -> cross -> uppercut, each clip starting at frame 0, and a jab after a
//    combo reset restarts at frame 0 too; K in the air shows 'air-strike'; L shows 'projectile-cast';
//  - a fall faster than 220 px/s shows 'land' once; a slow fall does not;
//  - a sprint from standing still shows 'run-start' then 'run'; a walk start never does
//    (Req 7.3 says "starts running", so run-start is for Shift / F runs only);
//  - a reversal at sprint shows skid, then turn, then run;
//  - on hero-v3, whose run-start and turn are stand-ins, both are skipped: a sprint start shows
//    run from frame 1 with footfalls in the first 0.5 s, and a reversal shows skid, then run;
//  - a dash reports no footfall on any pack;
//  - pickHeroState(status, prev, { skip }) passes over skipped states to the next rule.
// Chief review 2026-12-24 (task 10.7):
//  - fix 2: the v7 turn finishes within SKID.TURN_TIME (0.125 s) of the skid's stop;
//  - fix 3: skid outranks land. Landing at sprint speed with the direction released shows
//    fall > skid > idle, with no land frame at all (landSkid covers the landing frame).
// Metamorphic (Property 12 spirit, Req 7.7): the same 600-frame random input run twice, once
// with _sprites.update replaced by a stub, gives identical x / y / vx / vy traces.
// Requirements 7.3, 7.4, 7.5, 7.7.
import { Player, flat, held, step, Input } from './support/headless.mjs';
import { PlayerSprites, isStandIn, pickHeroState } from '../src_scroll/hero-sprites.js';
import { mulberry32 } from './support/prng.mjs';
import { SKID } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const DT = 1 / 60, COLS = 60;
function setup(pack, { x = 300, y = 418 } = {}) {
  const level = flat(COLS);
  const p = new Player(x, y);
  p._sprites = new PlayerSprites({ gaitRoot: 'assets/sprites/hero-gait-v5', pack });
  p.giveEnergy(20);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level, DT);
  p.events.length = 0;
  return { p, level };
}
// Step n frames with `keys` held; returns [{ state, frame }] after each frame.
function rec(p, level, keys, n) {
  held(keys);
  const out = [];
  for (let i = 0; i < n; i++) { step(p, level, DT); out.push({ state: p._sprites.state, frame: p._sprites._current._frame, vx: p.vx }); }
  return out;
}
// Collapse runs of the same state: ['a','a','b'] -> ['a','b'].
const runs = list => list.map(r => r.state).filter((s, i, a) => i === 0 || a[i - 1] !== s);

for (const pack of ['hero-v7', 'hero-v3']) {
  console.log(`\n-- pack ${pack}`);

  // Sprint skid (Req 6, shown by Req 7.6 priority 13)
  {
    const { p, level } = setup(pack);
    rec(p, level, ['ShiftLeft', 'ArrowRight'], 60);
    const r = rec(p, level, [], 30);
    assert(p._sprites.pack === pack, `${pack}: the test Player uses ${pack}`);
    assert(r[0].state === 'skid', `release at sprint: first frame shows 'skid' (got ${r[0].state})`);
    assert(runs(r).join('>') === 'skid>idle', `release at sprint: skid then idle (${runs(r).join('>')})`);
  }

  // Dash
  {
    const { p, level } = setup(pack);
    const r = rec(p, level, ['KeyJ'], 1);
    assert(p.dashing && r[0].state === 'dash', `J: dashing shows 'dash' (got ${r[0].state})`);
    const more = rec(p, level, [], 30);
    assert(more.some(s => s.state === 'dash') && more[more.length - 1].state !== 'dash', 'the dash clip ends with the dash');
  }

  // Block and block-hit
  {
    const { p, level } = setup(pack);
    const r = rec(p, level, ['KeyI'], 5);
    assert(p.blocking && r.every(s => s.state === 'block'), `holding I shows 'block' (${runs(r).join('>')})`);
    const front = p.cx + (p._facingRight ? 20 : -20);
    const res = p.receiveHit(level, { x: front, knockback: p._facingRight ? -300 : 300, kind: 'contact' });
    const h = rec(p, level, ['KeyI'], 30);
    assert(res === 'blocked' || res === 'perfect', `setup: front hit while blocking is ${res}`);
    assert(h[0].state === 'block-hit', `a blocked hit shows 'block-hit' on the next frame (got ${h[0].state})`);
    assert(runs(h).join('>') === 'block-hit>block', `then back to 'block' while I is held (${runs(h).join('>')})`);
  }

  // K, K, K combo, and a jab after a combo reset
  {
    const { p, level } = setup(pack);
    const fires = [];
    const kFrames = [0, 16, 34, 80];   // jab, cross (in window), uppercut (in window), jab after reset
    for (let f = 0; f < 110; f++) {
      held(kFrames.includes(f) ? ['KeyK'] : []);
      p.events.length = 0;
      step(p, level, DT);
      for (const e of p.events) if (e.name === 'hero-hit')
        fires.push({ move: e.move, state: p._sprites.state, frame: p._sprites._current._frame });
    }
    assert(fires.map(f => f.move).join(',') === 'jab,cross,uppercut,jab', `fired moves ${fires.map(f => f.move).join(',')}`);
    assert(fires.every(f => f.state === f.move), `each fire frame shows its own clip (${fires.map(f => f.state).join(',')})`);
    assert(fires.every(f => f.frame === 0), `each clip starts at frame 0 (${fires.map(f => f.frame).join(',')})`);
  }

  // Jab, jab back to back (same move name twice): the second clip restarts
  {
    const { p, level } = setup(pack);
    rec(p, level, ['KeyK'], 1);
    rec(p, level, [], 40);             // past the 0.22 s recovery and the 0.4 s window
    const mid = p._sprites.state;
    const r = rec(p, level, ['KeyK'], 1);
    assert(r[0].state === 'jab' && r[0].frame === 0, `jab after a reset: 'jab' at frame 0 (was ${mid}, now ${r[0].state} f${r[0].frame})`);
  }

  // Air strike and bolt
  {
    const { p, level } = setup(pack);
    rec(p, level, ['ArrowUp'], 1);
    rec(p, level, [], 8);
    assert(!p.grounded, 'setup: airborne');
    const r = rec(p, level, ['KeyK'], 1);
    assert(r[0].state === 'air-strike' && r[0].frame === 0, `K in the air shows 'air-strike' at frame 0 (got ${r[0].state})`);
    rec(p, level, [], 90);
    const b = rec(p, level, ['KeyL'], 1);
    assert(b[0].state === 'projectile-cast' && b[0].frame === 0, `L shows 'projectile-cast' at frame 0 (got ${b[0].state})`);
  }

  // Land after a fast fall, once; no land after a slow one (Req 7.5)
  {
    const { p, level } = setup(pack);
    p.y -= 200; p.grounded = false; p.vy = 0;
    const r = rec(p, level, [], 120);
    const entries = r.filter((s, i) => s.state === 'land' && (i === 0 || r[i - 1].state !== 'land')).length;
    assert(p._landFall > 220, `setup: landed at ${p._landFall.toFixed(1)} px/s`);
    assert(entries === 1, `a fall at ${p._landFall.toFixed(0)} px/s shows 'land' once (${entries})`);
    assert(r[r.length - 1].state === 'idle', `then idle (${runs(r).join('>')})`);
    const q = setup(pack);
    q.p.y -= 20; q.p.grounded = false; q.p.vy = 0;
    const s = rec(q.p, q.level, [], 60);
    assert(q.p._landFall <= 220 && !s.some(t => t.state === 'land'),
      `a fall at ${q.p._landFall.toFixed(0)} px/s (<= 220) shows no 'land' (${runs(s).join('>')})`);
  }

  // run-start from standing still; never for a walk start (Req 7.3).
  // A pack whose run-start is only a stand-in (hero-v3) skips it and shows run from the
  // first frame, with footfalls (footsteps) from the start, exactly as before combat-movement-v2.
  const ownRunStart = !isStandIn(pack, 'run-start');
  {
    const { p, level } = setup(pack);
    held(['ShiftLeft', 'ArrowRight']);
    const r = [], feet = [];
    for (let i = 0; i < 60; i++) {
      step(p, level, DT);
      r.push({ state: p._sprites.state, frame: p._sprites._current._frame });
      if (p._sprites.footfall) feet.push(i);
    }
    if (ownRunStart) {
      assert(runs(r).join('>') === 'run-start>run', `sprint from standstill: run-start then run (${runs(r).join('>')})`);
      assert(r[0].state === 'run-start' && r[0].frame === 0, 'run-start on the first moving frame, from frame 0');
    } else {
      assert(runs(r).join('>') === 'run', `stand-in run-start is skipped: sprint from standstill shows run only (${runs(r).join('>')})`);
      assert(feet.length > 0 && feet[0] < 30, `footfall within the first 0.5 s of the sprint (frames ${feet.join(',')})`);
    }
    const q = setup(pack);
    const w = rec(q.p, q.level, ['ArrowRight'], 40);
    assert(runs(w).join('>') === 'walk', `walk from standstill: walk only (${runs(w).join('>')})`);
    const f = setup(pack);
    const c = rec(f.p, f.level, ['KeyF', 'ArrowRight'], 60);
    const want = ownRunStart ? 'run-start>run' : 'run';
    assert(runs(c).join('>') === want, `charge sprint from standstill: ${want} (${runs(c).join('>')})`);
  }

  // Reversal at sprint: skid, then turn, then run (Req 6.2, 7.4). A stand-in turn is skipped: skid, then run.
  {
    const { p, level } = setup(pack);
    p.setEnergyState(0, 0);   // plain Shift sprint (127.5): Shift charge sprints while he has charge
    rec(p, level, ['ShiftLeft', 'ArrowRight'], 60);
    const r = rec(p, level, ['ShiftLeft', 'ArrowLeft'], 60);
    if (!isStandIn(pack, 'turn')) {
      assert(runs(r).join('>') === 'skid>turn>run', `reversal at sprint: ${runs(r).join('>')}`);
      const firstTurn = r.findIndex(s => s.state === 'turn');
      assert(firstTurn > 0 && r[firstTurn].frame === 0 && p._sprites.dir === 'west', 'turn starts at frame 0 and he ends facing west');
      const turnFrames = r.filter(s => s.state === 'turn');
      const lastFrame = p._sprites.get('turn', 'west').frames.length - 1;
      assert(turnFrames.length <= Math.ceil(SKID.TURN_TIME / DT) + 1 && turnFrames.some(s => s.frame === lastFrame),
        `fix 2: turn shows for ${turnFrames.length} frames (<= ${Math.ceil(SKID.TURN_TIME / DT) + 1}) and reaches its last frame ${lastFrame}`);
      const glide = turnFrames.reduce((a, s) => a + Math.abs(s.vx) * DT, 0);
      assert(glide < 15, `fix 2: the turn pose covers ${glide.toFixed(1)} px of ground (< 15; was ~27 at 0.25 s)`);
    } else {
      // No turn clip: the frames where |vx| <= 20 (the restart from the skid's stop) fall
      // through to idle, as any reversal did before combat-movement-v2; then run.
      const seq = runs(r).join('>'), idles = r.filter(s => s.state === 'idle'), idle = idles.length;
      assert(/^skid>(idle>)?run$/.test(seq) && idle <= 4 && idles.every(s => Math.abs(s.vx) <= 20), `stand-in turn is skipped: reversal at sprint shows skid, ${idle} idle frame(s) while |vx| <= 20, then run (${seq})`);
      assert(p._sprites.dir === 'west', 'he ends facing west');
    }
  }

  // Fix 3: land at sprint speed, direction released just before touchdown -> skid, never land.
  // A sprint landing with the direction still held keeps the land clip (Req 7.5).
  for (const release of [true, false]) {
    const { p, level } = setup(pack);
    rec(p, level, ['ShiftLeft', 'ArrowRight'], 60);
    p.y -= 150; p.grounded = false; p.vy = 0;
    const r = [];
    let let_go = false;
    for (let i = 0; i < 90; i++) {
      if (release && p.vy > 0 && p.y > 418 - 40) let_go = true;
      held(let_go ? [] : ['ShiftLeft', 'ArrowRight']);
      step(p, level, DT);
      r.push({ state: p._sprites.state, frame: p._sprites._current._frame, vx: p.vx, land: p._justLanded });
    }
    const landedAt = r.findIndex(s => s.land);
    if (release) {
      assert(p._landFall > 220 && landedAt > 0 && r[landedAt].state === 'skid',
        `release before a ${p._landFall.toFixed(0)} px/s sprint landing: the landing frame shows skid (got ${r[landedAt]?.state})`);
      assert(!r.some(s => s.state === 'land') && runs(r).join('>') === 'fall>skid>idle', `fall > skid > idle, no land (${runs(r).join('>')})`);
    } else {
      assert(landedAt > 0 && r[landedAt].state === 'land', `holding the run through a sprint landing still plays land (got ${r[landedAt]?.state})`);
    }
  }

  // A dash plays no footsteps on any pack (footfall is reported for walk / run only).
  {
    const { p, level } = setup(pack);
    held(['KeyJ']);
    let feet = 0, dashFrames = 0;
    for (let i = 0; i < 12; i++) {
      step(p, level, DT);
      if (p._sprites.state === 'dash') { dashFrames++; if (p._sprites.footfall) feet++; }
      held([]);
    }
    assert(dashFrames > 0 && feet === 0, `dash: ${dashFrames} dash frames, ${feet} footfalls`);
  }
}

// pickHeroState skip option (pure): a skipped state falls through to the next rule.
{
  console.log('\n-- pickHeroState { skip }');
  const skip = new Set(['run-start', 'turn']);
  const run = { moving: true, running: true, runStart: true };
  assert(pickHeroState(run, {}) === 'run-start', 'no skip: runStart -> run-start');
  assert(pickHeroState(run, {}, { skip }) === 'run', 'skip run-start: runStart -> run');
  assert(pickHeroState({ moving: true, running: true }, { state: 'run-start', done: false }, { skip: ['run-start'] }) === 'run',
    'skip (array) run-start: an unfinished run-start does not hold');
  assert(pickHeroState({ turnT: 0.1, moving: true, running: true }, {}, { skip }) === 'run', 'skip turn: turnT > 0 while running -> run');
  assert(pickHeroState({ turnT: 0.1 }, {}, { skip }) === 'idle', 'skip turn: turnT > 0 standing -> idle');
  assert(pickHeroState({ turnT: 0.1, ducking: true }, {}, { skip }) === 'duck', 'skip turn: turnT > 0 ducking -> duck');
  assert(pickHeroState({ turnT: 0.1 }, {}) === 'turn', 'no skip: turnT > 0 -> turn');
  assert(pickHeroState({ skidding: true, turnT: 0.1 }, {}, { skip }) === 'skid', 'skid is not skipped');
  assert(pickHeroState({ dashing: true }, {}, { skip }) === 'dash', 'dash is not skipped');
  // fix 3: skid outranks land
  assert(pickHeroState({ skidding: true, justLanded: true, landFall: 400 }, {}) === 'skid', 'skid and a hard landing on the same frame -> skid');
  assert(pickHeroState({ skidding: true }, { state: 'land', done: false }) === 'skid', 'a skid interrupts an unfinished land');
  assert(pickHeroState({ landSkid: true, justLanded: true, landFall: 400 }, {}) === 'skid', 'landSkid on the landing frame -> skid');
  assert(pickHeroState({ justLanded: true, landFall: 400 }, {}) === 'land', 'a hard landing without a skid -> land');
  assert(pickHeroState({ airborne: true, vy: 100, landSkid: true }, {}) === 'fall', 'airborne still outranks skid');
  const v3 = new PlayerSprites({ pack: 'hero-v3' }), v6 = new PlayerSprites({ pack: 'hero-v6' }), v7 = new PlayerSprites({ pack: 'hero-v7' });
  assert([...v3.skipStates].sort().join(',') === 'run-start,turn', `hero-v3 skips run-start and turn (${[...v3.skipStates]})`);
  assert([...v6.skipStates].sort().join(',') === 'run-start,turn', `hero-v6 skips run-start and turn (${[...v6.skipStates]})`);
  assert(v7.skipStates.size === 0, `hero-v7 skips nothing (${[...v7.skipStates]})`);
}

// Metamorphic (Req 7.7): physics never reads the chosen animation.
{
  const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft', 'KeyF', 'KeyK', 'KeyL', 'KeyI', 'KeyJ'];
  const rng = mulberry32(0x6a2e);
  const inputs = [];
  let cur = [];
  for (let f = 0; f < 600; f++) {
    if (rng() < 0.15) cur = KEYS.filter(() => rng() < 0.25);
    inputs.push(cur);
  }
  const trace = stub => {
    const { p, level } = setup('hero-v7');
    if (stub) p._sprites.update = () => {};
    const out = [];
    for (const keys of inputs) { held(keys); step(p, level, DT); out.push([p.x, p.y, p.vx, p.vy]); }
    held([]); Input.update();
    return out;
  };
  const a = trace(false), b = trace(true);
  const diff = a.findIndex((r, i) => r.some((v, k) => !Object.is(v, b[i][k])));
  const moved = new Set(a.map(r => Math.round(r[0]))).size;
  assert(moved > 20, `setup: the random run moved through ${moved} distinct x values`);
  assert(diff === -1, `600 random frames: x/y/vx/vy identical with the real and a stub _sprites.update${diff === -1 ? '' : ` (first diff at ${diff})`}`);
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
