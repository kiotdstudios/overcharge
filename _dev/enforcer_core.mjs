// Enforcer core suite (spec .kiro/specs/enforcer-unit/): loading and, later, sight.
//   Section 1  Load examples          Req 1.2, 1.3, 1.5
//   Section 2  Property 1: load keeps the authored fields    Req 1.1, 1.4, 1.5, 1.7
//   Section 3  Property 4: sight (added by task 2.5)
// Every Enforcer here is built through the real path: new Level({ enemies: [entry] }).
// Replay a failing property case with: $env:SEED='<seed>'; node _dev/enforcer_core.mjs
import assert from 'node:assert/strict';
import { Level } from './support/headless.mjs';
import { Enforcer, ENFORCER, normaliseFacing, seesPlayer } from '../src_scroll/enforcer.js';
import { TILE } from '../src_scroll/constants.js';
import { int, float, pick, forAll } from './support/prng.mjs';
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
// A flat 40x18 level (floor from row 14 down, same as headless flat()) holding the given enemies.
const COLS = 40;
const levelWith = enemies => new Level({
  cols: COLS,
  tiles: Array.from({ length: COLS * 18 }, (_, i) => Math.floor(i / COLS) >= 14 ? 16 : 0),
  playerStart: { x: 64, y: 418 },
  enemies,
});
// Load one entry and return the loaded enemy. The entry is cloned so the Level cannot
// write back into the case being checked.
const loadOne = entry => levelWith([structuredClone(entry)]).enemies[0];

// ---------------------------------------------------------------------------
// Section 1: load examples
// ---------------------------------------------------------------------------
{
  const e = loadOne({ type: 'enforcer', x: 640, y: 562, patrolLeft: 576, patrolRight: 734 });
  check(e instanceof Enforcer, 'type "enforcer" loads as an Enforcer through Level');
  check(e.type === 'enforcer', 'loaded Enforcer keeps type "enforcer"');
  check(e.speed === 45 && ENFORCER.WALK_SPEED === 45, 'missing speed gives 45 px/s');
  check(e.facing === 1, 'missing facing gives +1');
  check(e.w === 30 && e.h === 46 && ENFORCER.W === 30 && ENFORCER.H === 46, 'box is 30x46');
  check(e.x === 640 && e.y === 562, 'x and y are the top-left of the box');
  check(e.overlaps(640, 562, 1, 1) && e.overlaps(669, 607, 1, 1) && !e.overlaps(670, 562, 1, 1) && !e.overlaps(640, 608, 1, 1),
    'box covers x..x+30 by y..y+46 exactly');
  check(loadOne({ type: 'enforcer', x: 0, y: 0, patrolLeft: 0, patrolRight: 60, facing: -1 }).facing === -1, 'facing -1 is kept');
  check(loadOne({ type: 'enforcer', x: 0, y: 0, patrolLeft: 0, patrolRight: 60, speed: 80 }).speed === 80, 'authored speed is kept');
  // Two entries keep their order and the other enemy types are not turned into Enforcers.
  const lv = levelWith([
    { type: 'enforcer', x: 100, y: 400, patrolLeft: 64, patrolRight: 200 },
    { type: 'wheel-drone', x: 300, y: 400, patrolLeft: 256, patrolRight: 400, speed: 55 },
  ]);
  check(lv.enemies.length === 2 && lv.enemies[0] instanceof Enforcer && !(lv.enemies[1] instanceof Enforcer),
    'Enforcer sits beside other enemy types without changing them');
}

// ---------------------------------------------------------------------------
// Section 2: Property 1, load keeps the authored fields
// **Validates: Requirements 1.1, 1.4, 1.5, 1.7**
// ---------------------------------------------------------------------------
{
  const MISSING = Symbol('missing');
  const FACINGS = [-1, 1, 0, 2, 'x', MISSING];
  const genEntry = rng => {
    const x = int(rng, -200, 4000);
    const y = int(rng, -200, 1200);
    const patrolLeft = int(rng, -500, 4000);
    const patrolRight = patrolLeft + int(rng, 0, 1200);
    const entry = { type: 'enforcer', x, y, patrolLeft, patrolRight };
    const speedKind = pick(rng, ['missing', 'int', 'float']);
    if (speedKind === 'int') entry.speed = int(rng, 1, 300);
    if (speedKind === 'float') entry.speed = float(rng, 0.5, 300);
    const facing = pick(rng, FACINGS);
    if (facing !== MISSING) entry.facing = facing;
    return entry;
  };
  const res = forAll('Property 1: load keeps the authored fields', 200, genEntry, entry => {
    const e = loadOne(entry);
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    assert.equal(e.x, entry.x, 'x kept');
    assert.equal(e.y, entry.y, 'y kept');
    assert.equal(e.patrolLeft, entry.patrolLeft, 'patrolLeft kept');
    assert.equal(e.patrolRight, entry.patrolRight, 'patrolRight kept');
    assert.equal(e.speed, 'speed' in entry ? entry.speed : 45, 'speed is the given speed or 45');
    const wantFacing = 'facing' in entry ? normaliseFacing(entry.facing) : 1;
    assert.equal(e.facing, wantFacing, 'facing is normaliseFacing(facing) or 1');
    // Independent model for this domain (Req 1.4, 1.7): only -1 is west.
    assert.equal(e.facing, entry.facing === -1 ? -1 : 1, 'facing matches the reference model');
    assert.equal(e.w, 30, 'box width 30');
    assert.equal(e.h, 46, 'box height 46');
  });
  check(res.runs === 200, `Property 1: load keeps the authored fields (200 cases, seed ${res.seed})`);
}

// ---------------------------------------------------------------------------
// Section 3: Property 4, sight matches the reference model
// **Validates: Requirements 3.1, 3.2, 3.3, 3.4**
//
// Reference model: Player alive, 0 <= (player.cx - cx) * facing <= 192, feet within
// 16 px vertically, and a walk of the chest-to-chest line in steps of at most 1 px
// (both ends included) that never lands in a solid tile (level.solidAt), a crate or a
// closed gate. The model uses its own point test (half-open boxes) and does not call
// ray() or blocked().
//
// Step size: seesPlayer walks the line through ray(), which samples every 2 px from 0
// up to the last even distance <= len and ignores edge-inclusion details our model does
// not share. To make the two walks agree for a correct implementation, the generator
// only keeps in-sight-box cases where every blocking box is clearly clear of the line
// (no point of the line within CLEAR px of it) or clearly crossed (the line runs at
// least CLEAR px through the box shrunk by CLEAR px, ending at least CLEAR px before
// the Player's chest, or the Enforcer's chest point lies inside the shrunk box).
// Cases with a box in that grey zone are regenerated, and the count is printed.
// ---------------------------------------------------------------------------
{
  const PW = 20, PH = 30;   // Player box
  const SIGHT_COLS = 40;    // 1280 px wide map, 18 rows, floor from row 14
  const CLEAR = 2;          // px margin; equals ray()'s step

  // Liang-Barsky: the part [lo, hi] (fractions of the segment, 0..1) of the segment
  // (ox,oy)+(dx,dy)*t that lies in the closed box [x0,x1]x[y0,y1], or null.
  const chord = (ox, oy, dx, dy, x0, y0, x1, y1) => {
    let lo = 0, hi = 1;
    for (const [p, q] of [[-dx, ox - x0], [dx, x1 - ox], [-dy, oy - y0], [dy, y1 - oy]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const r = q / p;
      if (p < 0) { if (r > hi) return null; if (r > lo) lo = r; }
      else       { if (r < lo) return null; if (r < hi) hi = r; }
    }
    return [lo, hi];
  };
  // 'clear' | 'cross' | 'grey' for one blocking box against the segment.
  const classify = (s, r) => {
    const { ox, oy, dx, dy, len } = s;
    if (!chord(ox, oy, dx, dy, r.x - CLEAR, r.y - CLEAR, r.x + r.w + CLEAR, r.y + r.h + CLEAR)) return 'clear';
    if (r.w > 2 * CLEAR && r.h > 2 * CLEAR) {
      const inn = chord(ox, oy, dx, dy, r.x + CLEAR, r.y + CLEAR, r.x + r.w - CLEAR, r.y + r.h - CLEAR);
      if (inn) {
        if (inn[0] === 0) return 'cross'; // the Enforcer's chest point is inside
        const a = inn[0] * len, b = Math.min(inn[1] * len, len - CLEAR);
        if (b - a >= CLEAR) return 'cross';
      }
    }
    return 'grey';
  };

  const inBox = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  const refBlockedAt = (level, x, y) =>
    !!level.solidAt(Math.floor(x / TILE), Math.floor(y / TILE)) ||
    level.crates.some(c => inBox(c, x, y)) ||
    level.gates.some(g => !g.open && inBox(g, x, y));
  // Sight-box gate of the reference model (Req 3.1, 3.2, 3.4); numbers written out
  // from the requirements rather than read from ENFORCER.
  const refInSightBox = (e, p) => {
    if (p.dead) return false;
    const ahead = (p.cx - e.cx) * e.facing;
    if (!(ahead >= 0 && ahead <= 192)) return false;
    return Math.abs((p.y + p.h) - (e.y + e.h)) <= 16;
  };
  const chestSeg = (e, p) => {
    const ox = e.cx, oy = e.y + 18, qx = p.cx, qy = p.y + 18;
    return { ox, oy, dx: qx - ox, dy: qy - oy, len: Math.hypot(qx - ox, qy - oy) };
  };
  // Line check of the reference model (Req 3.3): steps of at most 1 px, both ends.
  const refLineBlocked = (level, s) => {
    const n = Math.ceil(s.len);
    for (let i = 0; i <= n; i++) {
      const t = n === 0 ? 0 : i / n;
      if (refBlockedAt(level, s.ox + s.dx * t, s.oy + s.dy * t)) return true;
    }
    return false;
  };
  const refSees = (e, p, level) => refInSightBox(e, p) && !refLineBlocked(level, chestSeg(e, p));

  // Build the real Level and Player box from a plain case description.
  const build = c => {
    const tiles = Array.from({ length: SIGHT_COLS * 18 }, (_, i) => Math.floor(i / SIGHT_COLS) >= 14 ? 16 : 0);
    for (const [tx, ty] of c.tiles) tiles[ty * SIGHT_COLS + tx] = 16;
    const level = new Level({
      cols: SIGHT_COLS, tiles, playerStart: { x: 64, y: 418 },
      enemies: [{ type: 'enforcer', x: c.ex, y: c.ey, patrolLeft: c.ex - 64, patrolRight: c.ex + 94, facing: c.facing }],
      crates: c.crates.map(({ x, y, w, h }, i) => ({ id: `c${i}`, x, y, w, h })),
      gates: c.gates.map(({ x, y, w, h }, i) => ({ id: `g${i}`, x, y, w, h, required: 1 })),
    });
    c.gates.forEach((g, i) => { level.gates[i].open = g.open; });
    const player = { x: c.px, y: c.py, w: PW, h: PH, dead: c.dead, cx: c.px + PW / 2, cy: c.py + PH / 2 };
    return { level, e: level.enemies[0], player };
  };
  // Every blocking box that could touch the segment: solid cells near it, crates, closed gates.
  const blockers = (level, s) => {
    const out = [];
    const x0 = Math.min(s.ox, s.ox + s.dx) - 3, x1 = Math.max(s.ox, s.ox + s.dx) + 3;
    const y0 = Math.min(s.oy, s.oy + s.dy) - 3, y1 = Math.max(s.oy, s.oy + s.dy) + 3;
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++)
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++)
        if (level.solidAt(tx, ty)) out.push({ kind: 'tile', x: tx * TILE, y: ty * TILE, w: TILE, h: TILE });
    for (const cr of level.crates) out.push({ kind: 'crate', x: cr.x, y: cr.y, w: cr.w, h: cr.h });
    for (const g of level.gates) if (!g.open) out.push({ kind: 'gate', x: g.x, y: g.y, w: g.w, h: g.h });
    return out;
  };

  const makeCase = rng => {
    const floorRow = pick(rng, [14, 14, 12, 10]);
    const facing = pick(rng, [-1, 1]);
    const ex = int(rng, 320, 920);
    const ey = floorRow * TILE - ENFORCER.H;
    const kind = rng() < 0.7 ? 'in' : pick(rng, ['behind', 'far', 'feet', 'dead']);
    const aheadIn = () => rng() < 0.15 ? pick(rng, [0, 192, 191.5, 0.5]) : (rng() < 0.5 ? int(rng, 0, 192) : float(rng, 0, 192));
    const feetIn = () => rng() < 0.2 ? pick(rng, [-16, 16, 0]) : int(rng, -16, 16);
    let ahead = aheadIn(), feet = feetIn(), dead = false;
    if (kind === 'in') dead = rng() < 0.08;
    if (kind === 'in' && rng() < 0.05) { ahead = 0; feet = -16; } // chest points equal: zero-length line
    if (kind === 'behind') ahead = -pick(rng, [0.5, 1, int(rng, 2, 200)]);
    if (kind === 'far') ahead = 192 + pick(rng, [0.5, 1, int(rng, 2, 120)]);
    if (kind === 'feet') feet = pick(rng, [-1, 1]) * pick(rng, [17, 16.5, int(rng, 18, 60)]);
    if (kind === 'dead') dead = true;
    const px = ex + ENFORCER.W / 2 + ahead * facing - PW / 2;
    const py = ey + ENFORCER.H + feet - PH;
    const c = { kind, floorRow, facing, ex, ey, px, py, dead, ahead, feet, tiles: [], crates: [], gates: [] };
    // A raised floor under the Enforcer when he is not on the ground row.
    if (floorRow < 14) for (let tx = Math.floor(ex / TILE); tx <= Math.floor((ex + ENFORCER.W - 1) / TILE); tx++) c.tiles.push([tx, floorRow]);
    // Obstacles placed around random points of the chest line, so they often cross it,
    // sometimes just miss it. About 45% of cases get none.
    if (rng() >= 0.45) {
      const ox = ex + ENFORCER.W / 2, oy = ey + 18, qx = px + PW / 2, qy = py + 18;
      const at = () => { const t = float(rng, 0.05, 0.95); return [ox + (qx - ox) * t, oy + (qy - oy) * t]; };
      const nT = int(rng, 0, 2), nC = int(rng, 0, 2), nG = int(rng, nT + nC === 0 ? 1 : 0, 2);
      for (let i = 0; i < nT; i++) { const [x, y] = at(); c.tiles.push([Math.floor(x / TILE), Math.floor(y / TILE) + int(rng, -1, 1)]); }
      for (let i = 0; i < nC; i++) {
        const [x, y] = at(), w = int(rng, 16, 40), h = int(rng, 16, 40);
        c.crates.push({ x: Math.round(x - float(rng, 0, 1) * w), y: Math.round(y - float(rng, -0.3, 1.3) * h), w, h });
      }
      for (let i = 0; i < nG; i++) {
        const [x, y] = at(), w = int(rng, 8, 24), h = int(rng, 32, 96);
        c.gates.push({ x: Math.round(x - float(rng, 0, 1) * w), y: Math.round(y - float(rng, -0.2, 1.2) * h), w, h, open: rng() < 0.35 });
      }
    }
    return c;
  };

  let regenerated = 0;
  const genSight = rng => {
    for (let attempt = 1; attempt <= 200; attempt++) {
      const c = makeCase(rng);
      const { level, e, player } = build(c);
      if (!refInSightBox(e, player)) return c; // line not consulted: no grey zone to avoid
      const s = chestSeg(e, player);
      if (blockers(level, s).every(b => classify(s, b) !== 'grey')) return c;
      regenerated++;
    }
    throw new Error('Property 4 generator: no case clear of the grey zone in 200 attempts');
  };

  const tally = { seen: 0, notSeen: 0, inBoxBlocked: 0, outOfBox: 0, dead: 0, openGateCrossed: 0, zeroLength: 0 };
  const res = forAll('Property 4: sight matches the reference model', 200, genSight, c => {
    const { level, e, player } = build(c);
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    assert.equal(e.facing, c.facing, 'facing as generated');
    const want = refSees(e, player, level);
    if (refInSightBox(e, player)) {
      const s = chestSeg(e, player);
      // Model self-check: the 1 px walk and the box geometry agree on the line.
      const crossed = blockers(level, s).some(b => classify(s, b) === 'cross');
      assert.equal(refLineBlocked(level, s), crossed, 'reference walk agrees with the box geometry');
      if (crossed) tally.inBoxBlocked++;
      if (s.len === 0) tally.zeroLength++;
      if (level.gates.some(g => g.open && classify(s, g) === 'cross')) tally.openGateCrossed++;
    } else {
      tally.outOfBox++;
    }
    if (player.dead) tally.dead++;
    assert.equal(seesPlayer(e, player, level), want, `seesPlayer must be ${want}`);
    tally[want ? 'seen' : 'notSeen']++;
  });
  console.log(`Property 4 tally: ${JSON.stringify(tally)}, grey-zone cases regenerated: ${regenerated}`);
  check(res.runs === 200, `Property 4: sight matches the reference model (200 cases, seed ${res.seed})`);
  check(tally.seen >= 30, `Property 4: at least 15% of cases are seen (${tally.seen}/200)`);
  check(tally.notSeen >= 30, `Property 4: at least 15% of cases are not seen (${tally.notSeen}/200)`);
}

console.log(`RESULTS: ${count} passed, 0 failed`);
