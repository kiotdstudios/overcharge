// combat-movement-v2 task 7.3: example checks for the Enforcer's Hunt ground slam, its
// floor Shockwave and the fast ram (Req 11.5-11.12), with a real headless Player
// (receiveHit is the real one, wrapped only to log calls). The Player is placed by hand
// and not stepped, so his block / immunity timers hold still and every run is
// deterministic. The Enforcer is driven one 1/120 s sub-step per update (H), as in
// _dev/enforcer_bash_examples.mjs, so times are exact to one sub-step. tryContact is
// not called: the Hero always stands well away from his body, so only the wave hits.
//
// Decisions checked here (documented in src_scroll/enforcer.js):
//   - a dodged wave hit does not use the wave's hit up (same rule as the bash shove);
//   - a Perfect block of a wave does not stagger him (the wave hits far from him);
//   - a wave keeps travelling after his death and after he leaves the Hunt.
// headless.mjs first: it stubs Image, which electricity.js (imported by enforcer.js) needs.
import { Player, Level, flat } from './support/headless.mjs';
import { Enforcer, ENFORCER, chooseAttack } from '../src_scroll/enforcer.js';
import { STUN_COOLDOWN } from '../src_scroll/constants.js';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const H = 1 / 120;
const FLOOR_Y = 14 * 32; // 448, top of the floor
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const B = ENFORCER;

function enforcer(level, x, { patrolLeft = 400, patrolRight = 800, facing = 1 } = {}) {
  const e = new Enforcer({ x, y: FLOOR_Y - B.H, patrolLeft, patrolRight, facing });
  level.enemies = [e];
  e.update(H, level, null); // settle on the floor (grounded) before anything starts
  e.x = x; e.facing = facing; // undo that sub-step's patrol walk (or turn at a wall)
  e._enterHunt();
  return e;
}
// A Hero with his centre at cx, feet `lift` px above the floor; every receiveHit is logged.
function hero(cx, { lift = 0, ...setup } = {}) {
  const p = new Player(0, 0);
  p.x = cx - p.w / 2;
  p.y = FLOOR_Y - p.h - lift;
  p.grounded = lift === 0;
  p.giveEnergy(5);
  Object.assign(p, setup);
  p.calls = [];
  const real = p.receiveHit.bind(p);
  p.receiveHit = (level, hit) => { const r = real(level, hit); p.calls.push({ ...hit, r }); if (p.onHit) p.onHit(p.calls.length); return r; };
  return p;
}
const front = e => (e.facing > 0 ? e.x + e.w : e.x);
const waveCalls = p => p.calls.filter(c => c.kind === 'wave');
// Start a slam and run until its wave is spawned; returns the sub-steps that took.
function slamUntilWave(e, level, p) {
  e._startAttack('slam');
  for (let i = 1; i <= 200; i++) { e.update(H, level, p); if (e.waves.length) return i; }
  return -1;
}
// Run until there are no live waves (at most `max` sub-steps); `each` sees every sub-step.
function runWaves(e, level, p, max = 400, each) {
  for (let i = 1; i <= max; i++) {
    e.update(H, level, p);
    if (each) each(i);
    if (!e.waves.length) return i;
  }
  return -1;
}
const groundLevel = (cols = 40) => Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);

// --- Constants -----------------------------------------------------------------
assert(B.SLAM_WINDUP === 0.5 && B.WAVE_SPEED === 240 && B.WAVE_MAX === 224 && B.WAVE_H === 16 && B.WAVE_W === 20 &&
  B.FAST_WINDUP === 0.4 && B.ATTACK_CD === 0.8, 'slam constants: wind-up 0.5, wave 240 px/s for 224 px, 20 x 16 box; fast wind-up 0.4');

// --- Slam: wind-up, spawn, events, end (Req 11.5, 11.10, 11.11, 11.12) -------------
{
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const x0 = e.x;
  let still = true;
  e._startAttack('slam');
  assert(e.mode === 'slam' && e.events.some(v => v.name === 'enforcer-slam-windup'), 'slam starts: mode slam, enforcer-slam-windup event');
  let n = 0;
  for (; n < 200 && !e.waves.length; ) { e.update(H, level, null); n++; if (!e.waves.length && (e.x !== x0 || e.vx !== 0)) still = false; }
  assert(near(n * H, B.SLAM_WINDUP, 1e-9), `the wave is sent after the 0.5 s wind-up (${(n * H).toFixed(4)} s)`);
  assert(still, 'he stands still (x unchanged, vx 0) through the wind-up');
  const w = e.waves[0];
  const ev = e.events.find(v => v.name === 'enforcer-slam');
  assert(e.waves.length === 1 && w.dir === 1 && w.y === FLOOR_Y && w.hitDone === false,
    `one wave, heading his facing (east), on his floor y ${FLOOR_Y}, hit not used (${JSON.stringify(w)})`);
  assert(ev && ev.x === x0 + B.W && ev.y === FLOOR_Y && ev.dir === 1, `enforcer-slam event at his front edge ${x0 + B.W}, feet y, dir +1 (${JSON.stringify(ev)})`);
  assert(near(w.x - (x0 + B.W), B.WAVE_SPEED * H, 1e-9) && near(w.dist, 2, 1e-9), 'the wave starts at his front edge and makes its first 2 px move on the same sub-step');
  assert(e.mode === 'recover' && e.lastAttack === 'slam' && e.attackCd === B.ATTACK_CD && e.phase === 'hunt',
    'after sending the wave: recover, lastAttack slam, attack cooldown 0.8');
}
{
  // West-facing mirror: the wave starts at his left edge and heads west.
  const level = flat();
  const e = enforcer(level, 600, { facing: -1 });
  slamUntilWave(e, level, null);
  const w = e.waves[0];
  assert(w.dir === -1 && near(w.x, 600 - 2, 1e-9), `facing west: wave from his left edge 600, heading west (x ${w.x})`);
}

// --- Wave travel and range (Req 11.5) ------------------------------------------------
{
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  slamUntilWave(e, level, null);
  const x0 = front(e); // he has not moved since the spawn
  const start = e.waves[0].x - e.waves[0].dist;
  let at60 = null, maxFront = 0, maxDist = 0;
  const life = runWaves(e, level, null, 400, i => {
    const w = e.waves[0];
    if (w) { maxFront = Math.max(maxFront, w.x); maxDist = Math.max(maxDist, w.dist); if (i === 60) at60 = w.x; }
  });
  assert(near(start, x0, 1e-9) && near(at60 - start, 2 + B.WAVE_SPEED * 0.5, 1e-6), `240 px/s: 0.5 s after the spawn it is 122 px out (${(at60 - start).toFixed(4)})`);
  assert(near(maxDist, 222, 1e-6) && maxFront <= start + B.WAVE_MAX + 1e-9,
    `it never passes 224 px from his front edge (furthest live front ${(maxFront - start).toFixed(4)} px)`);
  assert(near((life + 1) * H, B.WAVE_MAX / B.WAVE_SPEED, H + 1e-9), `removed once it has covered 224 px (~0.933 s, took ${((life + 1) * H).toFixed(4)} s)`);
}

// --- Obstacles stop it (Req 11.6) -------------------------------------------------------
function stopRun(label, build, limit) {
  const level = build();
  const e = enforcer(level, 600, { facing: 1 }); // front edge 630
  slamUntilWave(e, level, null);
  let maxFront = e.waves.length ? e.waves[0].x : 0;
  const life = runWaves(e, level, null, 400, () => { if (e.waves[0]) maxFront = Math.max(maxFront, e.waves[0].x); });
  assert(maxFront <= limit + 1e-9 && maxFront > limit - 2.5 && life > 0 && (life + 1) * H < (limit - 630) / B.WAVE_SPEED + 2 * H,
    `${label}: the wave stops at ${limit} and is removed (front max ${maxFront.toFixed(3)}, after ${((life + 1) * H).toFixed(4)} s)`);
}
stopRun('solid tile', () => {
  const tiles = groundLevel();
  tiles[13 * 40 + 22] = 16; // x 704..736, one tile tall on the floor
  return new Level({ cols: 40, tiles, playerStart: { x: 64, y: 418 } });
}, 704);
stopRun('crate', () => { const l = flat(); l.crates = [{ id: 'c', x: 700, y: FLOOR_Y - 32, w: 32, h: 32 }]; return l; }, 700);
stopRun('closed gate', () => { const l = flat(); l.gates = [{ x: 712, y: FLOOR_Y - 64, w: 16, h: 64, open: false }]; return l; }, 712);
stopRun('ledge', () => {
  const tiles = groundLevel();
  for (let c = 23; c <= 25; c++) for (let r = 14; r < 18; r++) tiles[r * 40 + c] = 0; // gap x 736..832
  return new Level({ cols: 40, tiles, playerStart: { x: 64, y: 418 } });
}, 736);
{
  // An open gate does not stop it.
  const level = flat();
  level.gates = [{ x: 712, y: FLOOR_Y - 64, w: 16, h: 64, open: true }];
  const e = enforcer(level, 600, { facing: 1 });
  slamUntilWave(e, level, null);
  let maxDist = 0;
  runWaves(e, level, null, 400, () => { if (e.waves[0]) maxDist = Math.max(maxDist, e.waves[0].dist); });
  assert(maxDist > 220, `an open gate: the wave runs its full range (${maxDist.toFixed(2)} px)`);
}
{
  // Slam flush against a wall: the first probe stops the wave, so no hit, even with a Hero
  // standing where the wave box would be.
  const tiles = groundLevel();
  tiles[13 * 40 + 20] = 16; // x 640..672
  const level = new Level({ cols: 40, tiles, playerStart: { x: 64, y: 418 } });
  const e = enforcer(level, 610, { facing: 1 }); // front edge 640, flush
  const p = hero(630);
  e._startAttack('slam');
  let spawned = false;
  for (let i = 0; i < 120; i++) { e.update(H, level, p); if (e.events.some(v => v.name === 'enforcer-slam')) spawned = true; }
  assert(spawned && e.waves.length === 0 && waveCalls(p).length === 0 && p._stunTime === 0,
    'slam flush against a wall: the wave is removed by its first probe, no hit');
}

// --- Hits (Req 11.7, 11.8, 1.6, 10.1) ------------------------------------------------
{
  // A grounded Hero on his floor 120 px ahead: hit exactly once, +300, kind wave, landed.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 120, { _immuneT: 99 });
  slamUntilWave(e, level, p); // immune through the wind-up so nothing else can happen first
  p._immuneT = 0;
  p.calls = [];
  runWaves(e, level, p);
  const c = waveCalls(p);
  assert(c.length === 1 && c[0].knockback === B.BASH_KNOCKBACK && c[0].r === 'landed' && c[0].attacker === e,
    `grounded Hero: one wave hit, knockback +300, landed (${JSON.stringify(c.map(x => [x.knockback, x.r]))})`);
  // Task 11.2: the source x is approachX() = 1 px from the Hero's centre on the side the
  // wave travels in from (was the wave front; see _dev/enforcer_ram_block_regression.mjs).
  assert(c.length === 1 && c[0].x === p.cx - 1,
    `the hit's source x is 1 px from the Hero's centre on the side the wave comes from (x ${c[0] && c[0].x}, Hero centre ${p.cx})`);
  assert(p._stunTime > 0 && e._cooldown > 0 && e._cooldown <= STUN_COOLDOWN, 'landed: the Hero is stunned and the contact cooldown starts');
  assert(e.events.filter(v => v.name === 'enforcer-wave-hit' && v.result === 'landed').length === 1, 'one enforcer-wave-hit event');
}
{
  // West: knockback -300.
  const level = flat();
  const e = enforcer(level, 600, { facing: -1 });
  const p = hero(e.cx - 120, { _immuneT: 99 });
  slamUntilWave(e, level, p);
  p._immuneT = 0; p.calls = [];
  runWaves(e, level, p);
  const c = waveCalls(p);
  assert(c.length === 1 && c[0].knockback === -B.BASH_KNOCKBACK && c[0].r === 'landed', `facing west: one hit, knockback -300 (${c.length})`);
}
{
  // A landed wave starts the Hunt again, even after he has left it.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 160, { _immuneT: 99 });
  slamUntilWave(e, level, p);
  e._leaveHunt();
  p._immuneT = 0;
  runWaves(e, level, p);
  assert(waveCalls(p).some(c => c.r === 'landed') && e.phase === 'hunt', 'he left the Hunt, his wave lands: back in the Hunt');
}
{
  // Airborne (jumping over it), and grounded on a different floor height: never hit.
  for (const [label, opts] of [['airborne, 4 px up (box still overlaps)', { lift: 4 }],
                               ['airborne, 30 px up', { lift: 30 }],
                               ['grounded but feet 8 px above his floor', { lift: 8, grounded: true }],
                               ['grounded with feet 3 px above his floor', { lift: 3, grounded: true }]]) {
    const level = flat();
    const e = enforcer(level, 600, { facing: 1 });
    const p = hero(e.cx + 120, opts);
    slamUntilWave(e, level, p);
    runWaves(e, level, p);
    assert(waveCalls(p).length === 0 && p._stunTime === 0, `${label}: not hit`);
  }
  // Feet within 2 px (grounded): hit.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 120, { lift: 2, grounded: true });
  slamUntilWave(e, level, p);
  runWaves(e, level, p);
  assert(waveCalls(p).length === 1, 'grounded with feet 2 px above his floor: hit');
}

// --- Block, perfect block, dodge (Req 1.2, 1.3, 1.5, 3.1, 11.10) -----------------------
function blockWave(setup) {
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 120, setup);
  slamUntilWave(e, level, p);
  runWaves(e, level, p);
  return { e, p, c: waveCalls(p) };
}
{
  const { e, p, c } = blockWave({ blocking: true, _facingRight: false, _blockPerfectOk: true, _blockPressT: 0.5 });
  assert(c.length === 1 && c[0].r === 'blocked' && p._stunTime === 0 && p.vx > 0,
    `blocking, facing him: blocked once, no stun, pushed away (+x) (${JSON.stringify(c.map(x => x.r))}, vx ${p.vx})`);
  assert(e._cooldown > 0 && e.events.some(v => v.name === 'enforcer-wave-hit' && v.result === 'blocked'), 'blocked: contact cooldown starts, enforcer-wave-hit result blocked');
}
{
  const { e, p, c } = blockWave({ blocking: true, _facingRight: false, _blockPerfectOk: true, _blockPressT: 0 });
  assert(c.length === 1 && c[0].r === 'perfect' && p._stunTime === 0, `perfect block: once, no stun (${JSON.stringify(c.map(x => x.r))})`);
  assert(e.mode !== 'stagger', `perfect block of a wave: he does NOT stagger (he is far away; mode ${e.mode})`);
}
{
  const { p, c } = blockWave({ blocking: true, _facingRight: true, _blockPerfectOk: true, _blockPressT: 0 });
  assert(c.length === 1 && c[0].r === 'landed' && p._stunTime > 0, 'blocking with his back to the wave: landed');
}
{
  // Dodged hits do not use the wave up: while immune every overlapping sub-step is a dodge;
  // the first sub-step after the immunity ends, the same wave lands once.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 120, { _immuneT: 99 });
  slamUntilWave(e, level, p);
  p.calls = [];
  p.onHit = n => { if (n === 3) p._immuneT = 0; };
  runWaves(e, level, p);
  const c = waveCalls(p);
  assert(c.length === 4 && c.slice(0, 3).every(x => x.r === 'dodged') && c[3].r === 'landed',
    `immune for 3 overlapping sub-steps: 3 dodges, then one landed hit from the same wave (${JSON.stringify(c.map(x => x.r))})`);
  const level2 = flat();
  const e2 = enforcer(level2, 600, { facing: 1 });
  const q = hero(e2.cx + 120, { _immuneT: 99 });
  slamUntilWave(e2, level2, q);
  runWaves(e2, level2, q);
  assert(waveCalls(q).length > 0 && waveCalls(q).every(x => x.r === 'dodged') && e2._cooldown === 0 && q._stunTime === 0 &&
    !e2.events.some(v => v.name === 'enforcer-wave-hit'), 'immune all the way: only dodges, no cooldown, no stun, no event');
}
{
  // A wave keeps travelling after he dies, and still hits.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(e.cx + 160, { _immuneT: 99 });
  slamUntilWave(e, level, p);
  p._immuneT = 0;
  e.hp = 1; e.hit(level, null);
  assert(!e.alive && e.waves.length === 1, 'killed with a wave in flight: the wave is still live');
  runWaves(e, level, p);
  assert(waveCalls(p).length === 1 && waveCalls(p)[0].r === 'landed' && p._stunTime > 0 && !e.alive,
    'his wave still resolves after his death (one landed hit), and he stays dead');
}

// --- Fast ram and the attack sequence (Req 11.2, 11.9, 11.11) --------------------------
{
  // Hero 150 px ahead, immune (every hit dodged, so only the attack choice is read).
  const level = flat();
  const e = enforcer(level, 400, { facing: 1, patrolLeft: 400, patrolRight: 800 });
  const p = hero(e.cx + 150, { _immuneT: 99 });
  const log = [];
  let prev = e.mode;
  for (let i = 1; i <= 600; i++) {
    e.update(H, level, p);
    if (e.mode !== prev) { log.push({ mode: e.mode, t: i * H, cd: e.attackCd, last: e.lastAttack, wt: e.windupTime }); prev = e.mode; }
    p.x = e.cx + 150 - p.w / 2; // keep him 150 px ahead (mid range)
  }
  const first = log.findIndex(s => s.mode === 'slam');
  const ram = log.findIndex(s => s.mode === 'windup');
  const rush = log.findIndex(s => s.mode === 'rush');
  assert(first === 0, `mid range, no last attack: a slam first (${log[0] && log[0].mode})`);
  const rec = log[first + 1];
  assert(rec && rec.mode === 'recover' && rec.last === 'slam' && near(rec.cd, B.ATTACK_CD, 1e-9), 'the slam ends: recover, lastAttack slam, cooldown 0.8');
  assert(chooseAttack(150, 'slam') === 'ram' && ram > first && log[ram].wt === B.FAST_WINDUP,
    `then at mid range again, a fast ram (wind-up time ${log[ram] && log[ram].wt}), not a second slam`);
  assert(rush === ram + 1 && near(log[rush].t - log[ram].t, B.FAST_WINDUP, H + 1e-9),
    `fast ram wind-up lasts 0.4 s (${(log[rush].t - log[ram].t).toFixed(4)} s)`);
  const after = log[rush + 1];
  assert(after && (after.mode === 'recover' || after.mode === 'stagger') && after.last === 'ram' && near(after.cd, B.ATTACK_CD, 1e-9),
    `the ram ends: ${after && after.mode}, lastAttack ram, cooldown 0.8`);
  const next = log.slice(rush + 2).find(s => s.mode === 'slam' || s.mode === 'windup' || s.mode === 'bash');
  assert(next && next.mode === 'slam', `after a ram, mid range: a slam again (${next && next.mode})`);
}

// --- Checkpoint mid-wave (Req 12.4, 12.5) --------------------------------------------------
{
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const mk = () => hero(e.cx + 170, { _immuneT: 0 });
  const p0 = hero(e.cx + 170, { lift: 40 }); // out of the way while the wave is sent
  slamUntilWave(e, level, p0);
  for (let i = 0; i < 10; i++) e.update(H, level, p0); // the wave is in flight
  const snap = e.snapshotCombat();
  const base = { x: e.x, y: e.y, vx: e.vx, hp: e.hp, alive: e.alive, _cooldown: e._cooldown, _hitFlash: e._hitFlash, _t: e._t };
  const saved = JSON.stringify(snap.waves);
  assert(snap.waves.length === 1 && snap.waves[0] !== e.waves[0], 'snapshotCombat holds a copy of the live wave, not the wave itself');
  const heroX = mk().x;
  const trace = () => {
    const p = mk(); p.x = heroX;
    const t = [];
    for (let i = 0; i < 150; i++) {
      e.update(H, level, p);
      t.push([e.x, e.mode, e.modeT, e.attackCd, JSON.stringify(e.waves), p._stunTime, p.calls.length]);
    }
    return t;
  };
  const a = trace();
  assert(JSON.stringify(snap.waves) === saved, 'running on after the snapshot does not change the saved waves');
  Object.assign(e, base, snap, { waves: snap.waves.map(w => ({ ...w })) });
  e.events = [];
  const b = trace();
  assert(a.some(r => r[6] > 0), 'the replayed run includes the wave hitting the Hero');
  assert(JSON.stringify(a) === JSON.stringify(b), 'snapshot mid-wave, restore (deep-copied waves), replay: identical frame for frame');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
