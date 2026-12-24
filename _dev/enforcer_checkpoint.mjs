// Enforcer checkpoint suite (spec .kiro/specs/enforcer-unit/, task 5.2).
//   Property 11: checkpoint round trip    Req 9.1, 9.2, 9.3
//
// Per case: a real Level (new Level({...})) with 1-3 Enforcers and random walls, floor
// gaps, crates and closed (sometimes open) gates. A stand-in Player whose position and
// dead flag are pure functions of the frame index; its stun() and scatter() only count
// calls (no Math.random). The level is driven the way Level.update drives enemies:
// for each enemy, e.update(dt, level, player) then e.tryContact(player, level). The
// rest of Level.update (street litter, gates, crates, pickups) is left out on purpose:
// street litter uses Math.random and none of it feeds the Enforcer's fields, so the
// run stays deterministic and the property isolates the Enforcer's checkpoint fields.
// Scripted hits (fixed sources, chosen frames) put some snapshots in stagger, with a
// pending back-hit turn, or after death.
//
// Run 1: k frames, snapshot = level.snapshot(), record frames k..k+n-1.
// Run 2: level.restore(snapshot) (events must be []), replay the same n frames with
// the same dt and hits, and compare every Enforcer's checkpoint fields frame for frame
// with Object.is. The snapshot must be deep-equal to a copy taken before run 1 went on.
//
// Replay a failing case with: $env:SEED='<seed>'; node _dev/enforcer_checkpoint.mjs
import assert from 'node:assert/strict';
import { Level } from './support/headless.mjs';
import { Enforcer, ENFORCER } from '../src_scroll/enforcer.js';
import { TILE } from '../src_scroll/constants.js';
import { int, float, pick, forAll } from './support/prng.mjs';
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };

// ---------------------------------------------------------------------------
// Property 11: checkpoint round trip
// **Validates: Requirements 9.1, 9.2, 9.3**
// ---------------------------------------------------------------------------
{
  const COLS = 40, ROWS = 18, FLOOR_ROW = 14;
  const FLOOR_Y = FLOOR_ROW * TILE;          // 448: top of the floor
  const PW = 20, PH = 30;                    // stand-in Player box
  const FIELDS = ['x', 'y', 'vy', 'facing', 'mode', 'modeT', 'hp', 'alive',
                  'rushDist', 'rushCd', 'turnT', 'deathT'];
  const MODES = ['patrol', 'windup', 'rush', 'stagger', 'recover'];

  // Math.random guard: count calls made while frames are being driven, except inside
  // Enforcer.hit() (defeat drops spread their pickups with Math.random; that never
  // reaches the Enforcer's fields). Anything else on the path would make the replay
  // non-deterministic, so it must stay at 0.
  const realRandom = Math.random;
  let driving = false, inHit = false, pathRandom = 0;
  Math.random = () => { if (driving && !inHit) pathRandom++; return realRandom(); };

  // --- generator -----------------------------------------------------------
  const genCase = rng => {
    // A staged case (see below) takes its snapshot after the first wind-up has begun.
    const stagedRoll = rng() < 0.45;
    const k = stagedRoll ? int(rng, 30, 200) : rng() < 0.1 ? int(rng, 0, 10) : int(rng, 0, 240);
    const n = rng() < 0.1 ? int(rng, 1, 5) : int(rng, 1, 240);
    const total = k + n;

    // dt per absolute frame: 60 fps, random (0, 0.05], or an occasional tab stall.
    const dtKind = pick(rng, ['fixed', 'random', 'mixed']);
    const dts = Array.from({ length: total }, () => {
      if (dtKind === 'fixed') return 1 / 60;
      if (dtKind === 'mixed' && rng() < 0.04) return pick(rng, [0.1, 0.25, 0.4]);
      return rng() < 0.5 ? 1 / 60 : float(rng, 0.001, 0.05);
    });

    // Geometry: floor gaps, walls of height 1 or 2 standing on the floor, crates, gates.
    const gaps = [];
    for (let i = int(rng, 0, 2); i > 0; i--) { const c = int(rng, 3, COLS - 4); gaps.push([c, int(rng, 1, 2)]); }
    const walls = [];
    for (let i = int(rng, 0, 3); i > 0; i--) walls.push([int(rng, 1, COLS - 2), int(rng, 1, 2)]);
    const crates = [];
    for (let i = int(rng, 0, 2); i > 0; i--) { const s = pick(rng, [24, 32, 40]); crates.push({ x: int(rng, 40, COLS * TILE - 80), y: FLOOR_Y - s, w: s, h: s }); }
    const gates = [];
    for (let i = int(rng, 0, 2); i > 0; i--) { const h = int(rng, 48, 96); gates.push({ x: int(rng, 40, COLS * TILE - 80), y: FLOOR_Y - h, w: int(rng, 12, 24), h, open: rng() < 0.2 }); }

    // Enforcers: on the floor or dropped from up to 3 tiles, random facing and range.
    const enemies = [];
    for (let i = int(rng, 1, 3); i > 0; i--) {
      const x = int(rng, 4 * TILE, COLS * TILE - 5 * TILE);
      const y = rng() < 0.75 ? FLOOR_Y - ENFORCER.H : FLOOR_Y - ENFORCER.H - int(rng, 1, 96);
      const narrow = rng() < 0.08;
      const patrolLeft = narrow ? x : x - int(rng, 0, 260);
      const patrolRight = narrow ? x + int(rng, 10, 30) : x + ENFORCER.W + int(rng, 0, 260);
      const entry = { type: 'enforcer', x, y, patrolLeft, patrolRight, facing: pick(rng, [-1, 1]) };
      if (rng() < 0.3) entry.speed = int(rng, 20, 90);
      enemies.push(entry);
    }
    // Keep each spawn box out of walls, crates and gates, with floor under him, so
    // most Enforcers patrol and rush instead of starting stuck or falling out.
    const clearOf = (x0, x1) => {
      for (let i = walls.length - 1; i >= 0; i--) { const wx = walls[i][0] * TILE; if (wx < x1 + 4 && wx + TILE > x0 - 4) walls.splice(i, 1); }
      for (let i = gaps.length - 1; i >= 0; i--) { const gx = gaps[i][0] * TILE, gw = gaps[i][1] * TILE; if (gx < x1 + 4 && gx + gw > x0 - 4) gaps.splice(i, 1); }
      for (const list of [crates, gates]) for (let i = list.length - 1; i >= 0; i--) { const o = list[i]; if (o.x < x1 + 4 && o.x + o.w > x0 - 4) list.splice(i, 1); }
    };
    for (const e of enemies) clearOf(e.x, e.x + ENFORCER.W);

    // Staged rush (45% of cases): Enforcer 0 stands on the floor facing a
    // Player who stands still in sight, with a low Obstacle between them that does
    // not block the chest line (a 12 px crate, a 12 px closed gate or a floor gap).
    // He winds up, rushes into it and staggers, then repeats after the cooldown, so
    // snapshots land in stagger often enough.
    let staged = null;
    if (stagedRoll) {
      const e0 = enemies[0];
      const d = e0.facing;
      e0.y = FLOOR_Y - ENFORCER.H;
      e0.patrolLeft = e0.x - 300; e0.patrolRight = e0.x + ENFORCER.W + 300;
      const dist = int(rng, 90, 185);                         // centre to centre
      const front = d > 0 ? e0.x + ENFORCER.W : e0.x;
      const gapPx = int(rng, 8, dist - 60);                   // front edge to obstacle
      const ox = d > 0 ? front + gapPx : front - gapPx;
      const kind = pick(rng, ['crate', 'gate', 'gap']);
      // 12 px tall: the chest line runs from y 420 (his chest) down to 436 (the
      // Player's chest), so it passes over a 436..448 box placed before the Player.
      if (kind === 'crate') crates.push({ x: d > 0 ? ox : ox - 24, y: FLOOR_Y - 12, w: 24, h: 12 });
      if (kind === 'gate') gates.push({ x: d > 0 ? ox : ox - 16, y: FLOOR_Y - 12, w: 16, h: 12, open: false });
      if (kind === 'gap') { const gw = int(rng, 1, 2); gaps.push([d > 0 ? Math.ceil(ox / TILE) : Math.floor(ox / TILE) - gw, gw]); }
      staged = { kind, baseX: e0.x + ENFORCER.W / 2 + d * dist };
    }

    // Player track: a pure function of the frame index (see placePlayer). It sways
    // around a base x near one Enforcer, on the floor with a small feet offset,
    // sometimes dead for a window of frames. A staged case holds him nearly still.
    const near = pick(rng, enemies);
    const track = staged ? {
      baseX: staged.baseX, amp: float(rng, 0, 6), period: float(rng, 40, 400), phase: 0,
      feet: 0, hop: 0, deadFrom: -1, deadLen: 0,
    } : {
      baseX: near.x + ENFORCER.W / 2 + int(rng, -260, 260),
      amp: rng() < 0.2 ? 0 : float(rng, 10, 220),
      period: float(rng, 40, 400),
      phase: float(rng, 0, 2 * Math.PI),
      feet: rng() < 0.7 ? 0 : int(rng, -24, 24),
      hop: rng() < 0.2 ? float(rng, 4, 40) : 0,
      deadFrom: rng() < 0.15 ? int(rng, 0, total) : -1,
      deadLen: int(rng, 1, 120),
    };

    // Scripted hits: { f, ei, src } applied at the start of absolute frame f.
    // src is null (no source: lands as a back hit), melee { x, dirX: 0 } or a bolt
    // { x, dirX: +-1 }. The x is fixed here, near the Enforcer's spawn.
    const hits = [];
    const srcFor = ei => {
      const r = rng();
      if (r < 0.35) return null;
      const x = enemies[ei].x + ENFORCER.W / 2 + int(rng, -120, 120);
      return { x, dirX: r < 0.65 ? 0 : pick(rng, [-1, 0, 1]) };
    };
    for (let i = int(rng, 0, 6); i > 0; i--) { const ei = int(rng, 0, enemies.length - 1); hits.push({ f: int(rng, 0, total - 1), ei, src: srcFor(ei) }); }
    // Kill burst before the snapshot: 4-5 landing hits so the snapshot holds a dead Enforcer.
    if (k >= 5 && rng() < 0.3) {
      const ei = int(rng, 0, enemies.length - 1);
      for (let i = int(rng, 4, 5); i > 0; i--) hits.push({ f: int(rng, 0, k - 1), ei, src: null });
    }
    // Back hit shortly before the snapshot, so a back-hit turn is often still pending.
    if (k >= 1 && rng() < 0.35) hits.push({ f: Math.max(0, k - int(rng, 1, 16)), ei: int(rng, 0, enemies.length - 1), src: null });
    // A kill burst inside the replay window (death and drops after the snapshot).
    if (rng() < 0.15) {
      const ei = int(rng, 0, enemies.length - 1);
      for (let i = 4; i > 0; i--) hits.push({ f: int(rng, k, total - 1), ei, src: null });
    }
    hits.sort((a, b) => a.f - b.f);

    return { k, n, dts, gaps, walls, crates, gates, enemies, track, hits };
  };

  // --- building and driving -------------------------------------------------
  const build = c => {
    const tiles = Array.from({ length: COLS * ROWS }, (_, i) => Math.floor(i / COLS) >= FLOOR_ROW ? 16 : 0);
    for (const [col, w] of c.gaps) for (let tx = col; tx < col + w; tx++) for (let ty = FLOOR_ROW; ty < ROWS; ty++) tiles[ty * COLS + tx] = 0;
    for (const [col, h] of c.walls) for (let ty = FLOOR_ROW - h; ty < FLOOR_ROW; ty++) tiles[ty * COLS + col] = 16;
    const level = new Level({
      cols: COLS, tiles, playerStart: { x: 64, y: FLOOR_Y - PH },
      enemies: c.enemies.map(e => ({ ...e })),
      crates: c.crates.map(({ x, y, w, h }, i) => ({ id: `c${i}`, x, y, w, h })),
      gates: c.gates.map(({ x, y, w, h }, i) => ({ id: `g${i}`, x, y, w, h, required: 99 })),
    });
    c.gates.forEach((g, i) => { level.gates[i].open = g.open; });
    return level;
  };

  // Stand-in Player at absolute frame f: pure function of (track, f).
  const makePlayer = () => ({
    x: 0, y: 0, w: PW, h: PH, cx: 0, cy: 0, dead: false, stuns: 0, scatters: 0,
    stun() { this.stuns++; },
    scatter() { this.scatters++; },
  });
  const placePlayer = (p, t, f) => {
    p.x = t.baseX - PW / 2 + t.amp * Math.sin((2 * Math.PI * f) / t.period + t.phase);
    p.y = FLOOR_Y - PH + t.feet - t.hop * Math.abs(Math.sin(f / 9));
    p.cx = p.x + PW / 2;
    p.cy = p.y + PH / 2;
    p.dead = t.deadFrom >= 0 && f >= t.deadFrom && f < t.deadFrom + t.deadLen;
  };

  const frame = (c, level, player, f) => {
    for (const h of c.hits) {
      if (h.f !== f) continue;
      inHit = true;
      try { level.enemies[h.ei].hit(level, h.src ? { ...h.src } : undefined); } finally { inHit = false; }
    }
    placePlayer(player, c.track, f);
    for (const e of level.enemies) {
      e.update(c.dts[f], level, player);
      e.tryContact(player, level);
    }
  };
  const record = level => level.enemies.map(e => FIELDS.map(k => e[k]));

  // --- coverage -------------------------------------------------------------
  const tally = { patrol: 0, windup: 0, rush: 0, stagger: 0, recover: 0, dead: 0, turnPending: 0,
                  airborne: 0, replayKills: 0, replayStuns: 0 };
  const res = forAll('Property 11: checkpoint round trip', 200, genCase, c => {
    const level = build(c);
    assert.equal(level.enemies.length, c.enemies.length, 'every entry loaded');
    level.enemies.forEach(e => assert.ok(e instanceof Enforcer, 'loaded as an Enforcer'));
    const player = makePlayer();
    pathRandom = 0;
    driving = true;
    try {
      for (let f = 0; f < c.k; f++) frame(c, level, player, f);

      const snap = level.snapshot();
      const frozen = structuredClone(snap);
      const atSnap = level.enemies.map(e => ({ alive: e.alive, mode: e.mode, turnT: e.turnT, vy: e.vy }));
      const deadAtSnap = atSnap.filter(s => !s.alive).length;

      // Run 1: record the next n frames.
      const stunsAtSnap = player.stuns;
      const first = [];
      for (let j = 0; j < c.n; j++) { frame(c, level, player, c.k + j); first.push(record(level)); }
      const stunsFirst = player.stuns - stunsAtSnap;
      const deadAfterFirst = level.enemies.filter(e => !e.alive).length;

      // Rewind.
      level.restore(snap);
      level.enemies.forEach((e, i) => {
        assert.ok(Array.isArray(e.events) && e.events.length === 0, `enemy ${i}: events is [] right after restore`);
      });
      assert.deepEqual(level.pickups, [], 'pickups cleared on restore');

      // Run 2: replay the same n frames and compare frame for frame.
      for (let j = 0; j < c.n; j++) {
        frame(c, level, player, c.k + j);
        const got = record(level);
        for (let i = 0; i < got.length; i++) {
          for (let q = 0; q < FIELDS.length; q++) {
            if (!Object.is(got[i][q], first[j][i][q])) {
              assert.fail(`frame k+${j} (absolute ${c.k + j}), enemy ${i}, field ${FIELDS[q]}: ` +
                `replay ${got[i][q]} vs first run ${first[j][i][q]}`);
            }
          }
        }
      }
      assert.deepEqual(snap, frozen, 'snapshot not mutated by the recorded run or the replay');
      assert.equal(pathRandom, 0, 'no Math.random on the simulation path (outside defeat drops)');

      // Coverage, counted per case.
      for (const m of MODES) if (atSnap.some(s => s.alive && s.mode === m)) tally[m]++;
      if (deadAtSnap > 0) tally.dead++;
      if (atSnap.some(s => s.alive && s.turnT > 0)) tally.turnPending++;
      if (atSnap.some(s => s.alive && s.vy !== 0)) tally.airborne++;
      if (deadAfterFirst > deadAtSnap) tally.replayKills++;
      if (stunsFirst > 0) tally.replayStuns++;
    } finally {
      driving = false;
    }
  });
  Math.random = realRandom;
  console.log(`Property 11 tally (cases with at least one Enforcer in that state at the snapshot): ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 11: checkpoint round trip (200 cases, seed ${res.seed})`);
  for (const m of MODES) check(tally[m] >= 5, `Property 11: at least 5 snapshots taken in ${m} (${tally[m]})`);
  check(tally.dead >= 5, `Property 11: at least 5 snapshots hold a dead Enforcer (${tally.dead})`);
  check(tally.turnPending >= 5, `Property 11: at least 5 snapshots hold a pending back-hit turn (${tally.turnPending})`);
}

console.log(`RESULTS: ${count} passed, 0 failed`);
