// combat-movement-v2 task 7.4: checkpoint examples for the Enforcer's Hunt
// (Req 12.4, 12.5), through the real Level.snapshot() / Level.restore() and a real
// headless Player driven by step() (Player.update, then Level.update, then Input).
//
// Per scenario: run until the Enforcer is in the wanted state, take level.snapshot(),
// then run n frames twice from that point, each time with a FRESH Player at the
// snapshot-time Hero position and the same scripted keys (main.js rebuilds the Hero on
// respawn): run 1 straight on from the live level, run 2 after level.restore(snap).
// Every Enforcer field must match frame for frame (Object.is), and the snapshot must be
// deep-equal before and after both runs. A third run after a second restore proves
// the replay did not change the snapshot either.
//
// Determinism: street litter (Math.random, never read by the Enforcer) is stubbed out,
// and Math.random is reseeded at the start of every run (the Hero's scatter() spreads
// pickups with it; restore clears pickups).
// headless.mjs first: it stubs Image, which electricity.js (imported by enforcer.js) needs.
import { Player, Level, Input, held, step } from './support/headless.mjs';
import { Enforcer, ENFORCER } from '../src_scroll/enforcer.js';
import { isDeepStrictEqual } from 'node:util';

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

const COLS = 60, FLOOR_Y = 14 * 32; // 448, top of the floor
const FIELDS = ['x', 'y', 'vy', 'facing', 'phase', 'mode', 'modeT', 'lostT', 'attackCd', 'lastAttack',
                'shove', 'windupTime', 'hp', 'alive', 'rushDist', 'rushCd', 'turnT', 'bashT',
                '_cooldown', '_bashStage', '_bashLunge', '_bashHit', '_bashPerfect'];
const HUNT_KEYS = ['phase', 'lostT', 'attackCd', 'lastAttack', 'shove', 'windupTime', 'waves',
                   '_bashStage', '_bashLunge', '_bashHit', '_bashPerfect'];

const realRandom = Math.random;
function seedRandom(seed) {
  let s = seed >>> 0;
  Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function makeLevel({ ex = 800, facing = 1, patrolLeft = 700, patrolRight = 1000 } = {}) {
  const level = new Level({ cols: COLS, tiles: Array.from({ length: COLS * 18 }, (_, i) => Math.floor(i / COLS) >= 14 ? 16 : 0),
                            playerStart: { x: 64, y: 418 } });
  level.streetLitter = { update() {}, draw() {} };
  const e = new Enforcer({ x: ex, y: FLOOR_Y - ENFORCER.H, patrolLeft, patrolRight, facing });
  level.enemies = [e];
  return { level, e };
}
function freshHero(x, y) {
  const p = new Player(x, y);
  p.giveEnergy(5);
  return p;
}
// Reset the key edges so every run starts from the same Input state.
function clearKeys() { held([]); Input.update(); }

const record = (e, p) => [...FIELDS.map(k => e[k]), JSON.stringify(e.waves.map(w => [w.x, w.dist, w.hitDone, w.dir, w.y])),
                          p.x, p.y];

// Runs one scenario. `heroDx` = Hero centre minus Enforcer centre at the start;
// `keys(f)` = held keys on absolute frame f; `ready(e)` = snapshot predicate;
// `onFrame(f, e, level)` = optional setup hook during the prefix.
function scenario(name, { heroDx, keys = () => [], ready, onFrame, n = 180, hunt = true, maxK = 900 }) {
  const { level, e } = makeLevel();
  e.update(1 / 120, level, null); // settle on the floor
  e.x = 800; e.facing = 1;
  if (hunt) e._enterHunt();
  const p0 = freshHero(0, 0);
  p0.x = e.cx + heroDx - p0.w / 2;
  p0.y = FLOOR_Y - p0.h;
  seedRandom(11);
  clearKeys();
  let k = -1;
  for (let f = 0; f < maxK; f++) {
    if (onFrame) onFrame(f, e, level);
    held(keys(f));
    step(p0, level);
    if (ready(e)) { k = f + 1; break; }
  }
  assert(k > 0, `${name}: reached the snapshot state (frame ${k}, mode ${e.mode}, phase ${e.phase}, waves ${e.waves.length})`);
  if (k < 0) return;
  const snap = level.snapshot();
  const frozen = structuredClone(snap);
  const hx = p0.x, hy = p0.y;
  const run = () => {
    const p = freshHero(hx, hy);
    seedRandom(23);
    clearKeys();
    const t = [];
    for (let j = 0; j < n; j++) { held(keys(k + j)); step(p, level); t.push(record(e, p)); }
    return t;
  };
  const a = run();
  const snapAfterRun1 = isDeepStrictEqual(snap, frozen);
  level.restore(snap);
  const eventsCleared = e.events.length === 0;
  const ownWaves = e.waves !== snap.enemies[0].waves && e.waves.every((w, i) => w !== snap.enemies[0].waves[i]);
  const b = run();
  const snapAfterRun2 = isDeepStrictEqual(snap, frozen);
  level.restore(snap);
  const c = run();
  let firstDiff = null;
  for (let j = 0; j < n && !firstDiff; j++) {
    for (let q = 0; q < a[j].length; q++) {
      if (!Object.is(a[j][q], b[j][q])) { firstDiff = `frame +${j}, ${FIELDS[q] || (q === FIELDS.length ? 'waves' : 'hero')}: ${a[j][q]} vs ${b[j][q]}`; break; }
    }
  }
  assert(eventsCleared && ownWaves, `${name}: restore clears events and gives him his own copies of the waves`);
  assert(!firstDiff, `${name}: replay after restore matches the first run for ${n} frames${firstDiff ? ` (${firstDiff})` : ''}`);
  assert(snapAfterRun1 && snapAfterRun2 && isDeepStrictEqual(snap, frozen), `${name}: the snapshot is not changed by the run or the replay`);
  assert(isDeepStrictEqual(a, c), `${name}: a second restore replays the same frames again`);
  return { snap, a, e };
}

// --- Snapshot contents --------------------------------------------------------------
{
  const { level, e } = makeLevel();
  e.phase = 'hunt'; e.lostT = 1.25; e.attackCd = 0.4; e.lastAttack = 'slam'; e.shove = 1; e.windupTime = ENFORCER.FAST_WINDUP;
  e.waves = [{ x: 900, y: FLOOR_Y, dir: 1, dist: 40, hitDone: false }, { x: 700, y: FLOOR_Y, dir: -1, dist: 8, hitDone: true }];
  const s = level.snapshot().enemies[0];
  assert(s.phase === 'hunt' && s.lostT === 1.25 && s.attackCd === 0.4 && s.lastAttack === 'slam' && s.shove === 1 &&
    s.windupTime === ENFORCER.FAST_WINDUP, 'Level.snapshot saves phase, lostT, attackCd, lastAttack, shove, windupTime');
  assert(isDeepStrictEqual(s.waves, e.waves) && s.waves !== e.waves && s.waves.every((w, i) => w !== e.waves[i]),
    'Level.snapshot saves the waves as deep copies');
}

// --- Round trips through the real Level -------------------------------------------------
const right = to => f => (f < to ? ['ArrowRight'] : []);
scenario('mid-chase (after a fast ram, attack cooldown running)', {
  heroDx: 300, keys: f => (f < 40 ? ['ArrowRight'] : f < 120 ? [] : f < 170 ? ['ArrowLeft'] : []),
  ready: e => e.phase === 'hunt' && e.mode === 'chase' && e.attackCd > 0.1, n: 240,
});
scenario('mid-bash, between the two shoves', {
  heroDx: 44, ready: e => e.mode === 'bash' && e.shove === 0 && e._bashStage === 'gap', n: 150,
});
scenario('mid-bash, second shove wind-up', {
  heroDx: 44, keys: right(10), ready: e => e.mode === 'bash' && e.shove === 1 && e._bashStage === 'windup' && e.modeT > 0.6, n: 150,
});
scenario('mid-slam wind-up', {
  heroDx: 150, ready: e => e.mode === 'slam' && e.modeT > 0.2, n: 180,
});
{
  const r = scenario('one live Shockwave in flight', {
    heroDx: 150, ready: e => e.waves.length === 1 && e.waves[0].dist > 30, n: 150,
  });
  assert(r && r.snap.enemies[0].waves.length === 1 && r.a.some(row => row[FIELDS.indexOf('_cooldown')] > 0),
    'one live Shockwave: the snapshot holds the wave and the replay includes a hit on the Hero');
}
{
  let forced = false;
  const r = scenario('two live Shockwaves (a second slam forced while the first wave travels)', {
    heroDx: 170,
    onFrame: (f, e) => { if (!forced && e.waves.length === 1 && e.waves[0].dist > 10) { forced = true; e._startAttack('slam'); } },
    ready: e => e.waves.length === 2, n: 150,
  });
  assert(r && r.snap.enemies[0].waves.length === 2, 'two live Shockwaves: both are in the snapshot');
}
scenario('fast ram wind-up (0.4 s)', {
  heroDx: 300, ready: e => e.mode === 'windup' && e.windupTime === ENFORCER.FAST_WINDUP && e.modeT > 0.1, n: 180,
});
scenario('mid fast ram rush', {
  heroDx: 300, ready: e => e.mode === 'rush' && e.windupTime === ENFORCER.FAST_WINDUP && e.rushDist > 20, n: 180,
});
scenario('returning after losing the Hero', {
  heroDx: 300, keys: f => (f < 400 ? ['ArrowRight', 'ShiftLeft'] : []), maxK: 1500,
  ready: e => e.phase === 'return' && e.x + e.w > e.patrolRight + 20, n: 240,
});

// --- Old snapshot (no Hunt keys): he restores to phase one ------------------------------
{
  const { level, e } = makeLevel();
  e.update(1 / 120, level, null);
  e.x = 800; e.facing = 1;
  const p0 = freshHero(0, 0);
  p0.x = e.cx + 150 - p0.w / 2; p0.y = FLOOR_Y - p0.h;
  seedRandom(5); clearKeys();
  // Phase one: he sees the Hero 150 px ahead and winds up (0.6 s).
  let k = -1;
  for (let f = 0; f < 300; f++) { step(p0, level); if (e.phase === 'patrol' && e.mode === 'windup' && e.modeT > 0.1) { k = f; break; } }
  assert(k >= 0 && e.windupTime === ENFORCER.WINDUP, `old snapshot: taken during a phase-one wind-up (frame ${k})`);
  const full = level.snapshot();
  const old = structuredClone(full);
  for (const key of HUNT_KEYS) delete old.enemies[0][key];
  const hx = p0.x, hy = p0.y;
  // Live: hunting, with a wave in flight and a fast-ram wind-up (windupTime 0.4), mid-bash fields dirty.
  e._enterHunt();
  e._startAttack('slam');
  for (let i = 0; i < 70 && !e.waves.length; i++) e.update(1 / 120, level, null);
  e._startAttack('ram');
  Object.assign(e, { lostT: 2, attackCd: 0.5, shove: 1, _bashStage: 'gap', _bashLunge: 9, _bashHit: true, _bashPerfect: true });
  assert(e.phase === 'hunt' && e.waves.length === 1 && e.windupTime === ENFORCER.FAST_WINDUP, 'old snapshot: live Enforcer is hunting with a wave and a fast wind-up');
  level.restore(old);
  assert(e.phase === 'patrol' && e.lostT === 0 && e.attackCd === 0 && e.lastAttack === null && e.shove === 0 &&
    e.windupTime === ENFORCER.WINDUP && isDeepStrictEqual(e.waves, []) && e._bashStage === 'windup' && e._bashLunge === 0 &&
    e._bashHit === false && e._bashPerfect === false, 'old snapshot: every Hunt field is back at its default (phase patrol, no waves, wind-up 0.6)');
  assert(e.mode === 'windup' && e.modeT === full.enemies[0].modeT && e.x === full.enemies[0].x, 'old snapshot: the saved phase-one fields are restored (mode windup, modeT, x)');
  const run = () => {
    const p = freshHero(hx, hy); seedRandom(9); clearKeys();
    const t = [];
    for (let j = 0; j < 180; j++) { step(p, level); t.push(record(e, p)); }
    return t;
  };
  const fromOld = run();
  level.restore(full);
  const fromFull = run();
  assert(isDeepStrictEqual(fromOld, fromFull), 'old snapshot: the replay matches a restore from the full snapshot of the same moment');
  const rushAt = fromOld.findIndex(row => row[FIELDS.indexOf('mode')] === 'rush');
  assert(rushAt > 0 && Math.abs(full.enemies[0].modeT + (rushAt + 1) / 60 - ENFORCER.WINDUP) <= 1 / 60 + 1e-9,
    `old snapshot: the wind-up keeps its phase-one 0.6 s length (rush after ${(full.enemies[0].modeT + (rushAt + 1) / 60).toFixed(3)} s)`);
  // A Hunt-only mode is put back to patrol when the snapshot has no phase.
  const odd = structuredClone(old);
  odd.enemies[0].mode = 'bash';
  level.restore(odd);
  assert(e.mode === 'patrol' && e.modeT === 0 && e.phase === 'patrol', 'old snapshot holding a Hunt-only mode: back to patrol');
}

Math.random = realRandom;
console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
