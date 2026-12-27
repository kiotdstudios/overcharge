// Enforcer motion suite (spec .kiro/specs/enforcer-unit/): patrol, obstacles, states, rush.
//   Section 1  Property 2: patrol stays inside the patrol range    Req 2.1, 2.2
//   Section 2  Property 3: never inside an Obstacle, never off a ledge (added by task 3.4)
//   Section 3  Property 5: state changes follow the transition table (added by task 3.5)
//   Section 4  Property 6: he stands still in wind-up, stagger and recover (added by task 3.6)
//   Section 5  Property 7: rush end reason matches the model (added by task 3.7)
//   Section 6  Movement examples (added by task 3.8)
// Every Enforcer here is built through the real path: new Level({ enemies: [entry] }).
// Replay a failing property case with: $env:SEED='<seed>'; node _dev/enforcer_motion.mjs
import assert from 'node:assert/strict';
import { Level } from './support/headless.mjs';
import { Enforcer, ENFORCER, seesPlayer } from '../src_scroll/enforcer.js';
import { TILE } from '../src_scroll/constants.js';
import { mulberry32, int, float, pick, forAll } from './support/prng.mjs';
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const EPS = 1e-6;

// A flat level `cols` wide, 18 rows, floor from row 14 down (same layout as headless flat()),
// holding the given enemies. The entries are cloned so the Level cannot write back into a case.
const FLOOR_ROW = 14;
const FLOOR_TOP = FLOOR_ROW * TILE;
const flatWith = (enemies, cols = 80) => new Level({
  cols,
  tiles: Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= FLOOR_ROW ? 16 : 0),
  playerStart: { x: 64, y: 418 },
  enemies: structuredClone(enemies),
});

// ---------------------------------------------------------------------------
// Section 1: Property 2, patrol stays inside the patrol range
// **Validates: Requirements 2.1, 2.2**
//
// Flat floor 80 tiles wide, patrol range at least 30 px wide and well inside the map
// (so no wall, ledge or map edge is involved), start x inside the range, walk speed in
// 10..120, 1..600 frame times in (0, 0.05], no Player (update(dt, level, undefined)).
// After every frame the box [x, x + w] must lie in [patrolLeft, patrolRight] (1e-6 px).
// Non-vacuity: most cases must actually move, and some must reach an edge and turn.
// ---------------------------------------------------------------------------
{
  const COLS = 80; // 2560 px
  const genPatrol = rng => {
    const width = rng() < 0.1 ? 30 + int(rng, 0, 2) : int(rng, 30, 600); // a few "barely fits" ranges
    const patrolLeft = rng() < 0.3 ? float(rng, 64, 1800) : int(rng, 64, 1800);
    const patrolRight = patrolLeft + width;
    const room = patrolRight - ENFORCER.W - patrolLeft;
    const pos = rng();
    const x = pos < 0.1 ? patrolLeft : pos < 0.2 ? patrolLeft + room : patrolLeft + float(rng, 0, room);
    const speed = rng() < 0.5 ? int(rng, 10, 120) : float(rng, 10, 120);
    const facing = rng() < 0.5 ? -1 : 1;
    const frames = rng() < 0.1 ? int(rng, 1, 5) : int(rng, 1, 600);
    const dts = Array.from({ length: frames }, () => 0.05 - float(rng, 0, 0.05)); // (0, 0.05]
    return { patrolLeft, patrolRight, x, y: FLOOR_TOP - ENFORCER.H, speed, facing, dts };
  };

  const tally = { moved: 0, turned: 0, still: 0, narrow: 0 };
  const res = forAll('Property 2: patrol stays inside the patrol range', 200, genPatrol, c => {
    const level = flatWith([{ type: 'enforcer', x: c.x, y: c.y, patrolLeft: c.patrolLeft,
      patrolRight: c.patrolRight, speed: c.speed, facing: c.facing }], COLS);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    const x0 = e.x, f0 = e.facing;
    let moved = false, turned = false;
    for (let i = 0; i < c.dts.length; i++) {
      e.update(c.dts[i], level, undefined);
      assert.ok(e.x >= c.patrolLeft - EPS,
        `frame ${i}: left edge ${e.x} is left of patrolLeft ${c.patrolLeft}`);
      assert.ok(e.x + e.w <= c.patrolRight + EPS,
        `frame ${i}: right edge ${e.x + e.w} is right of patrolRight ${c.patrolRight}`);
      assert.equal(e.mode, 'patrol', `frame ${i}: no Player, so he stays in patrol`);
      if (Math.abs(e.x - x0) > EPS) moved = true;
      if (e.facing !== f0) turned = true;
    }
    if (c.patrolRight - c.patrolLeft - ENFORCER.W < 1) tally.narrow++;
    tally[moved ? 'moved' : 'still']++;
    if (turned) tally.turned++;
  });
  console.log(`Property 2 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 2: patrol stays inside the patrol range (200 cases, seed ${res.seed})`);
  check(tally.moved >= 150, `Property 2: at least 75% of cases actually walk (${tally.moved}/200)`);
  check(tally.turned >= 20, `Property 2: at least 10% of cases reach an edge and turn (${tally.turned}/200)`);
}

// ---------------------------------------------------------------------------
// Section 2: Property 3, never inside an Obstacle, never off a ledge
// **Validates: Requirements 2.3, 2.5, 5.2**
//
// A 40-column strip (floor top 448, floor rows 14..17) with random features in
// separate column slots: gaps (holes through the whole floor), solid wall columns
// 1..4 tiles tall, head-height blocks (row 12, which he cannot pass), overhangs
// (row 11, which he walks under), crates on the floor, closed gates and open gates.
// A clean 4-column spawn zone holds the Enforcer on solid floor. The patrol range is
// the whole map or a random range around the spawn. A still Player stands in sight on
// most cases so rushes happen; tryContact is never called.
// After every frame: the box (shrunk by 1e-6) covers no solid cell and overlaps no
// crate or closed gate. If he was grounded at the frame start, his feet are still on
// the floor top (448) at the frame end and he is still grounded.
// Non-vacuity: rushes, staggers (with every Obstacle kind seen), and patrol turns away
// from the patrol edges (so caused by an Obstacle) must each happen on enough cases.
// ---------------------------------------------------------------------------
{
  const COLS = 40; // 1280 px
  const ROWS = 18;
  const genStrip = rng => {
    const tiles = Array.from({ length: COLS * ROWS }, (_, i) => Math.floor(i / COLS) >= FLOOR_ROW ? 16 : 0);
    const set = (c, r, v) => { tiles[r * COLS + c] = v; };
    const crates = [], gates = [], features = [];
    const sc = int(rng, 3, COLS - 5);                // spawn columns sc..sc+1, zone sc-1..sc+2 kept clean
    const clean = c => c >= sc - 1 && c <= sc + 2;
    let c = 1;
    while (c < COLS - 1) {
      if (clean(c) || rng() >= 0.35) { c++; continue; }
      const kind = rng() < 0.2 ? 'gap' : ['wall', 'head', 'overhang', 'crate', 'gate', 'openGate'][int(rng, 0, 5)];
      let width = 1;
      if (kind === 'gap') width = int(rng, 1, 3);
      if (kind === 'overhang') width = int(rng, 1, 3);
      // A multi-column feature must not run into the spawn zone or the last column.
      while (width > 1 && (clean(c + width - 1) || c + width - 1 >= COLS - 1)) width--;
      if (clean(c + width - 1) || c + width - 1 >= COLS - 1) { c++; continue; }
      if (kind === 'gap') for (let k = 0; k < width; k++) for (let r = FLOOR_ROW; r < ROWS; r++) set(c + k, r, 0);
      if (kind === 'wall') { const tall = int(rng, 1, 4); for (let r = FLOOR_ROW - tall; r < FLOOR_ROW; r++) set(c, r, 16); }
      if (kind === 'head') set(c, FLOOR_ROW - 2, 16);
      if (kind === 'overhang') for (let k = 0; k < width; k++) set(c + k, FLOOR_ROW - 3, 16);
      if (kind === 'crate') crates.push({ id: `cr${crates.length}`, x: c * TILE, y: FLOOR_TOP - TILE });
      if (kind === 'gate' || kind === 'openGate') {
        const w = int(rng, 12, 32), h = int(rng, 64, 128);
        gates.push({ id: `g${gates.length}`, x: c * TILE + int(rng, 0, TILE - w), y: FLOOR_TOP - h, w, h,
          required: 3, blockOnly: true, open: kind === 'openGate' });
      }
      features.push(`${kind}@${c}${width > 1 ? `x${width}` : ''}`);
      c += width + int(rng, 2, 4);                   // at least 2 plain columns between features
    }
    const x = sc * TILE + float(rng, 0, 2 * TILE - ENFORCER.W);
    let patrolLeft, patrolRight;
    if (rng() < 0.5) { patrolLeft = 0; patrolRight = COLS * TILE; }
    else {
      patrolLeft = Math.max(0, x - int(rng, 0, 500));
      patrolRight = Math.min(COLS * TILE, x + ENFORCER.W + int(rng, 0, 500));
    }
    const speed = rng() < 0.5 ? int(rng, 10, 120) : float(rng, 10, 120);
    const facing = rng() < 0.5 ? -1 : 1;
    const p = rng();
    let player = null;
    if (p < 0.6) {                                   // in sight range on one side
      const side = rng() < 0.7 ? facing : -facing;
      player = { x: x + ENFORCER.W / 2 + side * int(rng, 20, 190) - 10, y: FLOOR_TOP - 30 };
    } else if (p < 0.75) {                           // somewhere else on the strip
      player = { x: float(rng, 0, COLS * TILE - 20), y: FLOOR_TOP - 30 - (rng() < 0.5 ? 0 : int(rng, 17, 200)) };
    }
    const frames = rng() < 0.1 ? int(rng, 1, 10) : int(rng, 60, 400);
    const dts = Array.from({ length: frames }, () => 0.05 - float(rng, 0, 0.05)); // (0, 0.05]
    return { tiles, crates, gates, features, x, y: FLOOR_TOP - ENFORCER.H, patrolLeft, patrolRight,
      speed, facing, player, dts };
  };

  const makePlayer = p => p && ({ x: p.x, y: p.y, w: 20, h: 30, dead: false,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    stun() {}, scatter() {} });
  const boxHits = (e, o) => e.x + EPS < o.x + o.w && e.x + e.w - EPS > o.x &&
                            e.y + EPS < o.y + o.h && e.y + e.h - EPS > o.y;

  const tally = { rushed: 0, staggered: 0, turnedAtObstacle: 0, kinds: {} };
  const res = forAll('Property 3: never inside an Obstacle, never off a ledge', 200, genStrip, c => {
    const level = new Level({
      cols: COLS, tiles: c.tiles.slice(), playerStart: { x: 64, y: 418 },
      crates: structuredClone(c.crates), gates: structuredClone(c.gates),
      enemies: [{ type: 'enforcer', x: c.x, y: c.y, patrolLeft: c.patrolLeft,
        patrolRight: c.patrolRight, speed: c.speed, facing: c.facing }],
    });
    // The Level constructor ignores `open`; set it the way a powered gate would be.
    c.gates.forEach((g, i) => { level.gates[i].open = g.open; });
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    const player = makePlayer(c.player);
    let rushed = false, staggered = false, turned = false;
    for (let i = 0; i < c.dts.length; i++) {
      const wasGrounded = e.grounded, bottom0 = e.y + e.h, mode0 = e.mode, facing0 = e.facing;
      e.update(c.dts[i], level, player);
      const at = `frame ${i} (mode ${mode0}->${e.mode}, x ${e.x}, y ${e.y})`;
      // Solid cells under the box shrunk by 1e-6 (map sides count as solid).
      for (let tx = Math.floor((e.x + EPS) / TILE); tx <= Math.floor((e.x + e.w - EPS) / TILE); tx++) {
        for (let ty = Math.floor((e.y + EPS) / TILE); ty <= Math.floor((e.y + e.h - EPS) / TILE); ty++) {
          assert.ok(!level.solidAt(tx, ty), `${at}: box overlaps solid cell (${tx}, ${ty})`);
        }
      }
      for (const cr of level.crates) assert.ok(!boxHits(e, cr), `${at}: box overlaps crate ${cr.id} at ${cr.x}`);
      for (const g of level.gates) if (!g.open) assert.ok(!boxHits(e, g), `${at}: box overlaps closed gate ${g.id} at ${g.x}`);
      if (wasGrounded) {
        assert.ok(Math.abs(e.y + e.h - bottom0) <= EPS && Math.abs(e.y + e.h - FLOOR_TOP) <= EPS,
          `${at}: grounded at frame start on ${bottom0}, feet now at ${e.y + e.h}`);
        assert.equal(e.grounded, true, `${at}: grounded at frame start, not grounded at frame end`);
      }
      for (const ev of e.events) {
        if (ev.name === 'enforcer-impact') tally.kinds[ev.obstacle] = (tally.kinds[ev.obstacle] || 0) + 1;
      }
      e.events.length = 0;
      if (e.mode === 'rush') rushed = true;
      if (e.mode === 'stagger') staggered = true;
      // A patrol turn with the box at least 2 px from both patrol edges was caused by an
      // Obstacle (a walk step is at most 1 px per sub-step at these speeds).
      if (mode0 === 'patrol' && e.mode === 'patrol' && e.facing !== facing0 &&
          e.x - c.patrolLeft >= 2 && c.patrolRight - (e.x + e.w) >= 2) turned = true;
    }
    if (rushed) tally.rushed++;
    if (staggered) tally.staggered++;
    if (turned) tally.turnedAtObstacle++;
  });
  console.log(`Property 3 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 3: never inside an Obstacle, never off a ledge (200 cases, seed ${res.seed})`);
  check(tally.rushed >= 50, `Property 3: at least 25% of cases rush (${tally.rushed}/200)`);
  check(tally.staggered >= 20, `Property 3: at least 10% of cases rush into an Obstacle (${tally.staggered}/200)`);
  check(tally.turnedAtObstacle >= 40, `Property 3: at least 20% of cases turn at an Obstacle on patrol (${tally.turnedAtObstacle}/200)`);
  for (const kind of ['solid', 'crate', 'gate', 'ledge']) {
    check((tally.kinds[kind] || 0) > 0, `Property 3: some rush staggers on a ${kind} (${tally.kinds[kind] || 0})`);
  }
}

// ---------------------------------------------------------------------------
// Section 3: Property 5, state changes follow the transition table
// **Validates: Requirements 4.1, 4.3, 4.6, 5.7, 5.8**
//
// A 40-column strip with random walls (1..4 tiles), crates, closed gates and gaps,
// a clean spawn zone, a random patrol range and a Player who is placed randomly
// (in sight ahead, behind, off his floor, far away, or dead) and drifts slowly.
// Each frame runs e.update(dt, level, player) then e.tryContact(player, level), the
// same order as Level.update. Modes can change inside a sub-step, so the instance's
// _setMode is wrapped to log every change, and _step is wrapped to add up the
// sub-step time spent in the current mode (modeT itself is reset by _setMode).
// Every logged change must be one of:
//   patrol->windup   seesPlayer() true just before that sub-step, rushCd === 0, and
//                    facing afterwards = sign(player.cx - cx), or unchanged if 0;
//   windup->rush     after 0.6 s +- one sub-step;
//   rush->stagger, rush->recover;
//   stagger->patrol  after 1.2 s +- one sub-step, rushCd === 1.0 right after;
//   recover->patrol  after 0.5 s +- one sub-step, rushCd === 1.0 right after.
// A mode written without _setMode (e.mode differs from the logged mode after a
// sub-step or a tryContact) also fails. Non-vacuity: each of the six kinds occurs
// at least 5 times over the 200 cases.
// ---------------------------------------------------------------------------
{
  const COLS = 40; // 1280 px
  const ROWS = 18;
  const SUB = 1 / 120;
  const TOL = SUB + 1e-9;
  const DURATION = { windup: ENFORCER.WINDUP, stagger: ENFORCER.STAGGER, recover: ENFORCER.RECOVER };
  const ALLOWED = new Set(['patrol>windup', 'windup>rush', 'rush>stagger', 'rush>recover',
    'stagger>patrol', 'recover>patrol']);
  // combat-movement-v2 task 7.1: a landed contact now starts the Hunt (Req 10.1), and
  // this stand-in Player has no receiveHit, so every contact counts as landed. The
  // phase-one table above still applies, unchanged, to every change made while
  // e.phase is 'patrol'. Changes made in the Hunt ('hunt' / 'return', read after the
  // change) must be in HUNT_ALLOWED; their full rules are the Hunt suites' job
  // (Properties 16-19). Durations are checked in both phases; the wind-up lasts
  // e.windupTime (0.6 s in phase one, 0.4 s for the fast ram).
  const HUNT_ALLOWED = new Set(['patrol>chase', 'chase>windup', 'chase>bash', 'chase>slam',
    'windup>rush', 'rush>stagger', 'rush>recover', 'bash>recover', 'slam>recover',
    'stagger>chase', 'recover>chase',
    // leaving the Hunt (Hero dead / 3 s unseen) -> phase 'return', mode patrol
    'chase>patrol', 'windup>patrol', 'rush>patrol', 'stagger>patrol', 'recover>patrol']);

  const genCase = rng => {
    const tiles = Array.from({ length: COLS * ROWS }, (_, i) => Math.floor(i / COLS) >= FLOOR_ROW ? 16 : 0);
    const set = (c, r, v) => { tiles[r * COLS + c] = v; };
    const crates = [], gates = [], features = [];
    const sc = int(rng, 3, COLS - 5);                // spawn columns sc..sc+1, zone sc-1..sc+2 kept clean
    const clean = c => c >= sc - 1 && c <= sc + 2;
    const density = float(rng, 0, 0.3);             // some strips are open, some crowded
    for (let c = 1; c < COLS - 1; c++) {
      if (clean(c) || rng() >= density) continue;
      const kind = pick(rng, ['wall', 'wall', 'crate', 'gate', 'gap']);
      if (kind === 'gap') for (let r = FLOOR_ROW; r < ROWS; r++) set(c, r, 0);
      if (kind === 'wall') { const tall = int(rng, 1, 4); for (let r = FLOOR_ROW - tall; r < FLOOR_ROW; r++) set(c, r, 16); }
      if (kind === 'crate') crates.push({ id: `cr${crates.length}`, x: c * TILE, y: FLOOR_TOP - TILE });
      if (kind === 'gate') {
        const w = int(rng, 12, 32), h = int(rng, 64, 128);
        gates.push({ id: `g${gates.length}`, x: c * TILE + int(rng, 0, TILE - w), y: FLOOR_TOP - h, w, h,
          required: 3, blockOnly: true });
      }
      features.push(`${kind}@${c}`);
      c += int(rng, 1, 3);                           // at least one plain column between features
    }
    const x = sc * TILE + float(rng, 0, 2 * TILE - ENFORCER.W);
    let patrolLeft, patrolRight;
    if (rng() < 0.4) { patrolLeft = 0; patrolRight = COLS * TILE; }
    else {
      patrolLeft = Math.max(0, x - int(rng, 0, 400));
      patrolRight = Math.min(COLS * TILE, x + ENFORCER.W + int(rng, 0, 400));
    }
    const speed = rng() < 0.5 ? int(rng, 10, 120) : float(rng, 10, 120);
    const facing = rng() < 0.5 ? -1 : 1;
    const cx = x + ENFORCER.W / 2;
    const p = rng();
    let player = null, where;
    if (p < 0.45) { where = 'ahead'; player = { x: cx + facing * int(rng, 0, 200) - 10, y: FLOOR_TOP - 30 }; }
    else if (p < 0.6) { where = 'behind'; player = { x: cx - facing * int(rng, 1, 200) - 10, y: FLOOR_TOP - 30 }; }
    else if (p < 0.7) { where = 'high'; player = { x: cx + facing * int(rng, 0, 200) - 10, y: FLOOR_TOP - 30 - int(rng, 10, 120) }; }
    else if (p < 0.8) { where = 'anywhere'; player = { x: float(rng, 0, COLS * TILE - 20), y: FLOOR_TOP - 30 }; }
    else if (p < 0.9) { where = 'dead'; player = { x: cx + facing * int(rng, 0, 190) - 10, y: FLOOR_TOP - 30, dead: true }; }
    else where = 'none';
    const drift = player && rng() < 0.5 ? float(rng, -40, 40) : 0; // px/s, slow
    const frames = rng() < 0.05 ? int(rng, 1, 20) : int(rng, 120, 600);
    const dts = Array.from({ length: frames }, () => 0.05 - float(rng, 0, 0.05)); // (0, 0.05]
    return { tiles, crates, gates, features, x, y: FLOOR_TOP - ENFORCER.H, patrolLeft, patrolRight,
      speed, facing, where, player, drift, dts };
  };

  const makePlayer = p => p && ({ x: p.x, y: p.y, w: 20, h: 30, dead: !!p.dead,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    stun() {}, scatter() {} });

  const kinds = Object.fromEntries([...ALLOWED].map(k => [k, 0]));
  let huntKinds = 0; // changes made in the Hunt, checked against HUNT_ALLOWED
  const res = forAll('Property 5: state changes follow the transition table', 200, genCase, c => {
    const level = new Level({
      cols: COLS, tiles: c.tiles.slice(), playerStart: { x: 64, y: 418 },
      crates: structuredClone(c.crates), gates: structuredClone(c.gates),
      enemies: [{ type: 'enforcer', x: c.x, y: c.y, patrolLeft: c.patrolLeft,
        patrolRight: c.patrolRight, speed: c.speed, facing: c.facing }],
    });
    level.gates.forEach(g => { g.open = false; });
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    const player = makePlayer(c.player);

    let frame = -1, spent = 0, logged = e.mode;
    let seenBefore = false, facingBefore = e.facing;
    const where = () => `frame ${frame}, x ${e.x}, facing ${e.facing}, player ${player ? player.cx : 'none'}`;
    const origStep = e._step.bind(e);
    e._step = (h, lv, pl) => {
      seenBefore = seesPlayer(e, pl, lv);              // the sight check just before this sub-step
      facingBefore = e.facing;
      spent += h;                                     // this sub-step counts toward the mode it starts in
      origStep(h, lv, pl);
      assert.equal(e.mode, logged, `${where()}: mode became ${e.mode} without _setMode (logged ${logged})`);
    };
    const origSet = e._setMode.bind(e);
    e._setMode = to => {
      const from = e.mode, inMode = spent, rushCdAt = e.rushCd, phase = e.phase, windupTime = e.windupTime;
      origSet(to);
      const key = `${from}>${to}`;
      const at = `${where()}: ${from}->${to} (phase ${phase}) after ${inMode.toFixed(6)} s`;
      const want = { ...DURATION, windup: windupTime };
      if (phase !== 'patrol') {
        assert.ok(HUNT_ALLOWED.has(key), `${at}: not in the Hunt transition table`);
        if (to !== 'patrol' && want[from] !== undefined) {
          assert.ok(Math.abs(inMode - want[from]) <= TOL, `${at}: ${from} should last ${want[from]} s +- one sub-step`);
        }
        huntKinds++;
        logged = to;
        spent = 0;
        return;
      }
      assert.ok(ALLOWED.has(key), `${at}: not in the transition table`);
      if (key === 'patrol>windup') {
        assert.ok(seenBefore, `${at}: Player was not seen`);
        assert.equal(rushCdAt, 0, `${at}: rushCd was ${rushCdAt}, not 0`);
        const want = Math.sign(player.cx - e.cx) || facingBefore;
        assert.equal(e.facing, want, `${at}: facing ${e.facing}, want ${want} (toward the Player)`);
      }
      if (want[from] !== undefined) {
        assert.ok(Math.abs(inMode - want[from]) <= TOL,
          `${at}: ${from} should last ${want[from]} s +- one sub-step`);
      }
      if (from === 'windup') {
        assert.equal(windupTime, ENFORCER.WINDUP, `${at}: a phase-one wind-up lasts WINDUP, not ${windupTime}`);
      }
      if (to === 'patrol') {
        assert.equal(e.rushCd, ENFORCER.RUSH_COOLDOWN, `${at}: rushCd ${e.rushCd} right after, want ${ENFORCER.RUSH_COOLDOWN}`);
      }
      kinds[key]++;
      logged = to;
      spent = 0;
    };

    for (frame = 0; frame < c.dts.length; frame++) {
      const dt = c.dts[frame];
      if (player && c.drift) player.x = Math.min(COLS * TILE - 20, Math.max(0, player.x + c.drift * dt));
      e.update(dt, level, player);
      if (player) e.tryContact(player, level);
      assert.equal(e.mode, logged, `${where()}: mode became ${e.mode} without _setMode (logged ${logged})`);
      assert.equal(e.turnT, 0, `${where()}: no hits here, so no back-hit turn may be pending`);
      e.events.length = 0;
    }
  });
  console.log(`Property 5 tally: ${JSON.stringify(kinds)}, Hunt-phase changes ${huntKinds}`);
  check(res.runs === 200, `Property 5: state changes follow the transition table (200 cases, seed ${res.seed})`);
  for (const key of ALLOWED) {
    check(kinds[key] >= 5, `Property 5: transition ${key.replace('>', '->')} occurs at least 5 times (${kinds[key]})`);
  }
}

// ---------------------------------------------------------------------------
// Section 4: Property 6, he stands still in wind-up, stagger and recover
// **Validates: Requirements 4.2, 5.9**
//
// A 40-column strip with random walls (1..4 tiles), crates, closed gates and gaps,
// a clean spawn zone (sometimes a few px above the floor, so he lands during a
// wind-up), a random patrol range and a Player placed mostly in sight ahead so he
// cycles windup -> rush -> stagger/recover. The Player drifts and, on some cases,
// hits him now and then from a random side (hits never move him either).
// Each frame runs e.update(dt, level, player) then e.tryContact(player, level).
// The instance's _step is wrapped to record mode and x before and after each
// sub-step, and _setMode is wrapped to count calls. A sub-step qualifies when its
// mode is windup, stagger or recover both before and after it and no _setMode call
// happened during it; for every qualifying sub-step x must be bit-identical
// (Object.is, tolerance 0). Every tryContact call must leave x bit-identical too.
// Non-vacuity: at least 1000 qualifying sub-steps in each of the three modes overall.
// ---------------------------------------------------------------------------
{
  const COLS = 40; // 1280 px
  const ROWS = 18;
  const STILL = new Set(['windup', 'stagger', 'recover']);

  const genCase = rng => {
    const tiles = Array.from({ length: COLS * ROWS }, (_, i) => Math.floor(i / COLS) >= FLOOR_ROW ? 16 : 0);
    const set = (c, r, v) => { tiles[r * COLS + c] = v; };
    const crates = [], gates = [], features = [];
    const sc = int(rng, 3, COLS - 5);                // spawn columns sc..sc+1, zone sc-1..sc+2 kept clean
    const clean = c => c >= sc - 1 && c <= sc + 2;
    const density = float(rng, 0, 0.35);
    for (let c = 1; c < COLS - 1; c++) {
      if (clean(c) || rng() >= density) continue;
      const kind = pick(rng, ['wall', 'wall', 'crate', 'gate', 'gap']);
      if (kind === 'gap') for (let r = FLOOR_ROW; r < ROWS; r++) set(c, r, 0);
      if (kind === 'wall') { const tall = int(rng, 1, 4); for (let r = FLOOR_ROW - tall; r < FLOOR_ROW; r++) set(c, r, 16); }
      if (kind === 'crate') crates.push({ id: `cr${crates.length}`, x: c * TILE, y: FLOOR_TOP - TILE });
      if (kind === 'gate') {
        const w = int(rng, 12, 32), h = int(rng, 64, 128);
        gates.push({ id: `g${gates.length}`, x: c * TILE + int(rng, 0, TILE - w), y: FLOOR_TOP - h, w, h,
          required: 3, blockOnly: true });
      }
      features.push(`${kind}@${c}`);
      c += int(rng, 1, 3);                           // at least one plain column between features
    }
    const x = rng() < 0.3 ? sc * TILE + int(rng, 0, 2 * TILE - ENFORCER.W)
                          : sc * TILE + float(rng, 0, 2 * TILE - ENFORCER.W);
    const lift = rng() < 0.2 ? float(rng, 0, 12) : 0;  // px above the floor at spawn
    let patrolLeft, patrolRight;
    if (rng() < 0.4) { patrolLeft = 0; patrolRight = COLS * TILE; }
    else {
      patrolLeft = Math.max(0, x - int(rng, 0, 400));
      patrolRight = Math.min(COLS * TILE, x + ENFORCER.W + int(rng, 0, 400));
    }
    const speed = rng() < 0.5 ? int(rng, 10, 120) : float(rng, 10, 120);
    const facing = rng() < 0.5 ? -1 : 1;
    const cx = x + ENFORCER.W / 2;
    const p = rng();
    let player = null, where;
    if (p < 0.65) { where = 'ahead'; player = { x: cx + facing * int(rng, 0, 200) - 10, y: FLOOR_TOP - 30 }; }
    else if (p < 0.75) { where = 'behind'; player = { x: cx - facing * int(rng, 1, 200) - 10, y: FLOOR_TOP - 30 }; }
    else if (p < 0.85) { where = 'anywhere'; player = { x: float(rng, 0, COLS * TILE - 20), y: FLOOR_TOP - 30 }; }
    else if (p < 0.92) { where = 'high'; player = { x: cx + facing * int(rng, 0, 200) - 10, y: FLOOR_TOP - 30 - int(rng, 17, 120) }; }
    else where = 'none';
    const drift = player && rng() < 0.5 ? float(rng, -60, 60) : 0; // px/s
    const hitRate = player && rng() < 0.3 ? float(rng, 0, 0.02) : 0; // chance of a hit per frame
    const frames = rng() < 0.05 ? int(rng, 1, 20) : int(rng, 120, 600);
    const dts = Array.from({ length: frames }, () => 0.05 - float(rng, 0, 0.05)); // (0, 0.05]
    const hits = dts.map(() => (hitRate && rng() < hitRate ? { x: float(rng, -60, 60), dirX: pick(rng, [-1, 0, 1]) } : null));
    return { tiles, crates, gates, features, x, y: FLOOR_TOP - ENFORCER.H - lift, patrolLeft, patrolRight,
      speed, facing, where, player, drift, dts, hits };
  };

  const makePlayer = p => p && ({ x: p.x, y: p.y, w: 20, h: 30, dead: false,
    get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
    stun() {}, scatter() {} });

  const tally = { windup: 0, stagger: 0, recover: 0, skippedTransition: 0, contacts: 0, hits: 0 };
  const res = forAll('Property 6: he stands still in wind-up, stagger and recover', 200, genCase, c => {
    const level = new Level({
      cols: COLS, tiles: c.tiles.slice(), playerStart: { x: 64, y: 418 },
      crates: structuredClone(c.crates), gates: structuredClone(c.gates),
      enemies: [{ type: 'enforcer', x: c.x, y: c.y, patrolLeft: c.patrolLeft,
        patrolRight: c.patrolRight, speed: c.speed, facing: c.facing }],
    });
    level.gates.forEach(g => { g.open = false; });
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    const player = makePlayer(c.player);

    let frame = -1, sub = 0, setCalls = 0;
    const origSet = e._setMode.bind(e);
    e._setMode = to => { setCalls++; origSet(to); };
    const origStep = e._step.bind(e);
    e._step = (h, lv, pl) => {
      const mode0 = e.mode, x0 = e.x, calls0 = setCalls;
      origStep(h, lv, pl);
      const mode1 = e.mode, x1 = e.x;
      if (STILL.has(mode0) && STILL.has(mode1)) {
        if (setCalls === calls0) {
          assert.ok(Object.is(x1, x0),
            `frame ${frame} sub-step ${sub}: mode ${mode0} throughout, x moved ${x0} -> ${x1} (delta ${x1 - x0})`);
          tally[mode0]++;
        } else tally.skippedTransition++;
      }
      sub++;
    };

    for (frame = 0; frame < c.dts.length; frame++) {
      const dt = c.dts[frame];
      sub = 0;
      if (player && c.drift) player.x = Math.min(COLS * TILE - 20, Math.max(0, player.x + c.drift * dt));
      e.update(dt, level, player);
      if (player) {
        const xc = e.x, mc = e.mode, cd = e._cooldown;
        e.tryContact(player, level);
        assert.ok(Object.is(e.x, xc), `frame ${frame}: tryContact (mode ${mc}) moved x ${xc} -> ${e.x}`);
        if (cd === 0 && e._cooldown > 0) tally.contacts++;
      }
      const hit = c.hits[frame];
      if (hit && e.alive) {
        const xh = e.x;
        e.hit(level, { x: e.cx + hit.x, dirX: hit.dirX });
        assert.ok(Object.is(e.x, xh), `frame ${frame}: hit() moved x ${xh} -> ${e.x}`);
        tally.hits++;
      }
      e.events.length = 0;
    }
  });
  console.log(`Property 6 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 6: he stands still in wind-up, stagger and recover (200 cases, seed ${res.seed})`);
  for (const mode of STILL) {
    check(tally[mode] >= 1000, `Property 6: at least 1000 qualifying ${mode} sub-steps (${tally[mode]})`);
  }
  check(tally.contacts > 0, `Property 6: tryContact stuns the Player on some frames (${tally.contacts})`);
}

// ---------------------------------------------------------------------------
// Section 5: Property 7, rush end reason matches the model
// **Validates: Requirements 5.2, 5.4, 5.5, 5.6**
//
// A flat 64-column floor (2048 px, floor top 448). The Enforcer stands on it facing
// +-1 and is put straight into rush (_setMode('rush'), rushDist = 0). Measured from his
// front edge, in his facing direction, there are four limits:
//   obstacle  a wall column (1..4 tiles tall), a crate, a closed gate or a ledge gap
//             (2..4 tiles wide) whose near face is dObs ahead, or none;
//   player    a stand-in Player box 20x30 on the floor whose near edge is dPlayer ahead
//             (plain object, stun/scatter stubs; never an Obstacle);
//   edge      the patrol edge on his facing side, dEdge ahead;
//   cap       ENFORCER.RUSH_MAX = 256 px.
// The generator picks the winning limit first and draws every other limit at least
// MARGIN = 10 px further (often past 256). 10 px is more than one whole frame of rush
// (260 px/s * 1/30 s = 8.67 px), so contact, which is checked once per frame by
// tryContact, cannot be overtaken by a later limit inside the same frame.
// Each frame runs e.update(dt, level, player) then e.tryContact(player, level), as
// Level.update does, with dt in [1/120, 1/30], until mode leaves 'rush'.
// Model: the smallest of the four distances wins. Obstacle -> stagger, with his front
// edge 0..2.2 px short of the face (one sub-step is at most 260/120 = 2.17 px) and an
// impact event naming that kind. Player -> recover, boxes overlapping, exactly one stun.
// Edge -> recover with x clamped exactly to the edge. Cap -> recover after 256 px.
// Every case: distance covered and rushDist are at most 256 px (+1e-6), he only moved
// forward and his feet stayed on the floor.
// Non-vacuity: each of the four end reasons wins at least 20 of the 200 cases, and each
// Obstacle kind ends a rush at least 5 times.
// ---------------------------------------------------------------------------
{
  const COLS = 64; // 2048 px
  const ROWS = 18;
  const MARGIN = 10;
  const KINDS = ['solid', 'crate', 'gate', 'ledge'];
  const REASONS = ['obstacle', 'player', 'edge', 'cap'];

  const genCase = rng => {
    const winner = pick(rng, REASONS);
    const f = rng() < 0.5 ? -1 : 1;
    const cap = ENFORCER.RUSH_MAX;
    // The winner's distance; every other limit is at least MARGIN further.
    let dWin;
    if (winner === 'cap') dWin = cap;
    else {
      const r = rng();
      dWin = r < 0.1 ? 0 : r < 0.3 ? int(rng, 1, cap - MARGIN) : float(rng, 0, cap - MARGIN);
    }
    const later = () => (rng() < 0.3 ? int(rng, Math.ceil(dWin + MARGIN), 420) : float(rng, dWin + MARGIN, 420));
    const dObs = winner === 'obstacle' ? dWin : rng() < 0.25 ? Infinity : later();
    const dPlayer = winner === 'player' ? dWin : later();
    const dEdge = winner === 'edge' ? dWin : later();
    const kind = dObs === Infinity ? null : pick(rng, KINDS);
    const tall = int(rng, 1, 4);             // wall height in tiles
    const gapW = int(rng, 2, 4);             // ledge gap width in tiles
    const gateW = int(rng, 12, 32), gateH = int(rng, 64, 128);
    // Obstacle face B: tile-aligned for walls and gaps, anywhere for crates and gates.
    const col = int(rng, 28, 36);
    const B = kind === 'solid' || kind === 'ledge' ? col * TILE : col * TILE + float(rng, 0, TILE);
    const front = kind ? B - f * dObs : 1024 + float(rng, -64, 64);
    const dtLo = 1 / 120, dtHi = 1 / 30;
    const dtFixed = rng() < 0.5 ? pick(rng, [1 / 120, 1 / 90, 1 / 60, 1 / 45, 1 / 30]) : null;
    const dtSeed = int(rng, 0, 0x7fffffff);
    return { winner, f, front, dObs, dPlayer, dEdge, kind, B, col, tall, gapW, gateW, gateH,
      dtLo, dtHi, dtFixed, dtSeed };
  };

  // Build the level for a case and return everything the check needs.
  const build = c => {
    const { f, front } = c;
    const tiles = Array.from({ length: COLS * ROWS }, (_, i) => Math.floor(i / COLS) >= FLOOR_ROW ? 16 : 0);
    const set = (cc, r, v) => { tiles[r * COLS + cc] = v; };
    const crates = [], gates = [];
    let face = null;                                   // world x of the obstacle's near face
    if (c.kind === 'solid') {
      const wc = f > 0 ? c.col : c.col - 1;            // near face at c.col * TILE either way
      for (let r = FLOOR_ROW - c.tall; r < FLOOR_ROW; r++) set(wc, r, 16);
      face = c.col * TILE;
    } else if (c.kind === 'ledge') {
      const first = f > 0 ? c.col : c.col - c.gapW;
      for (let k = 0; k < c.gapW; k++) for (let r = FLOOR_ROW; r < ROWS; r++) set(first + k, r, 0);
      face = c.col * TILE;
    } else if (c.kind === 'crate') {
      crates.push({ id: 'cr0', x: f > 0 ? c.B : c.B - TILE, y: FLOOR_TOP - TILE, w: TILE, h: TILE });
      face = c.B;
    } else if (c.kind === 'gate') {
      gates.push({ id: 'g0', x: f > 0 ? c.B : c.B - c.gateW, y: FLOOR_TOP - c.gateH, w: c.gateW, h: c.gateH,
        required: 3, blockOnly: true });
      face = c.B;
    }
    const x0 = f > 0 ? front - ENFORCER.W : front;
    // Patrol edge on the facing side dEdge ahead of the front edge; the far side is
    // well behind him so it never matters.
    const patrolLeft = f > 0 ? x0 - 128 : front - c.dEdge;
    const patrolRight = f > 0 ? front + c.dEdge : x0 + ENFORCER.W + 128;
    const level = new Level({
      cols: COLS, tiles, playerStart: { x: 64, y: 418 },
      crates, gates,
      enemies: [{ type: 'enforcer', x: x0, y: FLOOR_TOP - ENFORCER.H, patrolLeft, patrolRight,
        speed: ENFORCER.WALK_SPEED, facing: f }],
    });
    level.gates.forEach(g => { g.open = false; });
    const px = f > 0 ? front + c.dPlayer : front - c.dPlayer - 20;
    const player = { x: px, y: FLOOR_TOP - 30, w: 20, h: 30, dead: false, stuns: [], scatters: 0,
      get cx() { return this.x + this.w / 2; }, get cy() { return this.y + this.h / 2; },
      stun(t, kb) { this.stuns.push({ t, kb }); }, scatter() { this.scatters++; } };
    return { level, player, x0, face, patrolLeft, patrolRight };
  };

  const tally = { obstacle: 0, player: 0, edge: 0, cap: 0, kinds: {}, frames: 0 };
  const res = forAll('Property 7: rush end reason matches the model', 200, genCase, c => {
    const { level, player, x0, face, patrolLeft, patrolRight } = build(c);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    assert.equal(e.facing, c.f, 'facing as authored');

    // The model: the nearest of the four limits wins (the generator keeps a MARGIN gap).
    const limits = { obstacle: c.dObs, player: c.dPlayer, edge: c.dEdge, cap: ENFORCER.RUSH_MAX };
    const order = REASONS.slice().sort((a, b) => limits[a] - limits[b]);
    const want = order[0];
    assert.ok(limits[order[1]] - limits[want] >= MARGIN - EPS,
      `generator: ${want} at ${limits[want]} is not ${MARGIN} px ahead of ${order[1]} at ${limits[order[1]]}`);
    assert.equal(want, c.winner, 'generator winner matches the model');

    e._setMode('rush');
    e.rushDist = 0;
    const dtRng = mulberry32(c.dtSeed);
    let frame = 0, lastDt = 0;
    const impacts = [];
    for (; frame < 600 && e.mode === 'rush'; frame++) {
      lastDt = c.dtFixed ?? float(dtRng, c.dtLo, c.dtHi);
      e.update(lastDt, level, player);
      e.tryContact(player, level);
      for (const ev of e.events) if (ev.name === 'enforcer-impact') impacts.push(ev);
      e.events.length = 0;
    }
    tally.frames += frame;
    const frontNow = c.f > 0 ? e.x + e.w : e.x;
    const covered = Math.abs(e.x - x0);
    const at = `after ${frame} frames: mode ${e.mode}, x ${e.x} (start ${x0}), covered ${covered}, ` +
      `rushDist ${e.rushDist}, want ${want}`;
    assert.notEqual(e.mode, 'rush', `${at}: rush never ended`);

    // Every case: at most 256 px, forward only, feet still on the floor.
    assert.ok(covered <= ENFORCER.RUSH_MAX + EPS, `${at}: covered more than ${ENFORCER.RUSH_MAX} px`);
    assert.ok(e.rushDist <= ENFORCER.RUSH_MAX + EPS, `${at}: rushDist over ${ENFORCER.RUSH_MAX}`);
    assert.ok((e.x - x0) * c.f >= -EPS, `${at}: moved backwards`);
    assert.ok(Math.abs(e.y + e.h - FLOOR_TOP) <= EPS && e.grounded, `${at}: feet left the floor (${e.y + e.h})`);

    if (want === 'obstacle') {
      assert.equal(e.mode, 'stagger', `${at}: the ${c.kind} at ${c.dObs} px is nearest, want stagger`);
      const gap = (face - frontNow) * c.f;
      assert.ok(gap >= -EPS && gap <= 2.2, `${at}: front edge ${frontNow} is ${gap} px from the ${c.kind} face ${face}`);
      assert.equal(impacts.length, 1, `${at}: want exactly one impact event, got ${impacts.length}`);
      assert.equal(impacts[0].obstacle, c.kind, `${at}: impact names ${impacts[0].obstacle}, placed ${c.kind}`);
      assert.equal(player.stuns.length, 0, `${at}: stopped by the ${c.kind}, but the Player was stunned`);
      tally.kinds[c.kind] = (tally.kinds[c.kind] || 0) + 1;
    } else {
      assert.equal(e.mode, 'recover', `${at}: ${want} at ${limits[want]} px is nearest, want recover`);
      assert.equal(impacts.length, 0, `${at}: no Obstacle reached, but ${impacts.length} impact event(s)`);
    }
    if (want === 'player') {
      assert.ok(e.overlaps(player.x, player.y, player.w, player.h), `${at}: ended for the Player without touching him`);
      assert.equal(player.stuns.length, 1, `${at}: want exactly one stun, got ${player.stuns.length}`);
      assert.equal(player.scatters, 1, `${at}: want exactly one scatter, got ${player.scatters}`);
      const into = (frontNow - (c.f > 0 ? player.x : player.x + player.w)) * c.f;
      assert.ok(into > 0 && into <= ENFORCER.RUSH_SPEED * lastDt + EPS,
        `${at}: ${into} px into the Player box, want (0, one frame = ${ENFORCER.RUSH_SPEED * lastDt}]`);
    } else {
      assert.equal(player.stuns.length, 0, `${at}: ended by ${want}, but the Player was stunned`);
    }
    if (want === 'edge') {
      const clamp = c.f > 0 ? patrolRight - ENFORCER.W : patrolLeft;
      assert.ok(Object.is(e.x, clamp), `${at}: x ${e.x}, want clamped exactly to ${clamp}`);
    }
    if (want === 'cap') {
      assert.ok(Math.abs(covered - ENFORCER.RUSH_MAX) <= EPS, `${at}: want exactly ${ENFORCER.RUSH_MAX} px covered`);
      assert.ok(e.rushDist >= ENFORCER.RUSH_MAX - EPS, `${at}: rushDist ${e.rushDist} short of the cap`);
    }
    tally[want]++;
  });
  console.log(`Property 7 tally: ${JSON.stringify(tally)}`);
  check(res.runs === 200, `Property 7: rush end reason matches the model (200 cases, seed ${res.seed})`);
  for (const reason of REASONS) {
    check(tally[reason] >= 20, `Property 7: ${reason} ends the rush in at least 20 cases (${tally[reason]})`);
  }
  for (const kind of KINDS) {
    check((tally.kinds[kind] || 0) >= 5, `Property 7: a ${kind} ends the rush in at least 5 cases (${tally.kinds[kind] || 0})`);
  }
}

// ---------------------------------------------------------------------------
// Section 6: Movement examples
// _Requirements: 2.1, 2.4, 5.1, 5.5_
//
// Plain deterministic examples on the flat 80-column floor (floor top 448), no Player.
//   - One update(1/60) in patrol moves exactly 45/60 = 0.75 px in the facing direction,
//     for both facings; facing: -1 in the entry walks west, no facing walks east.
//   - One update(1/60) in rush moves exactly 260/60 px.
//   - Dropped from 3 tiles above the floor he lands with his feet on the tile top,
//     vy 0 and grounded, and his feet never go below the tile top on the way.
//   - A patrol range narrower than his box: no movement, no throw, facing constant.
//   - A rush with clear floor and a wide range ends in recover after exactly 256 px.
// ---------------------------------------------------------------------------
{
  const STAND_Y = FLOOR_TOP - ENFORCER.H;
  const entry = (over = {}) => ({ type: 'enforcer', x: 640, y: STAND_Y, patrolLeft: 64,
    patrolRight: 2496, ...over });
  const one = over => {
    const level = flatWith([entry(over)]);
    const e = level.enemies[0];
    assert.ok(e instanceof Enforcer, 'loaded as an Enforcer');
    return { level, e };
  };
  const STEP_TOL = 1e-9;

  // Patrol: 45 px/s for one 1/60 s frame, both facings (Req 2.1).
  for (const facing of [1, -1]) {
    const { level, e } = one({ facing });
    const x0 = e.x;
    e.update(1 / 60, level, undefined);
    const moved = e.x - x0;
    check(e.mode === 'patrol' && e.facing === facing,
      `Example: patrol facing ${facing} stays in patrol with the same facing (mode ${e.mode}, facing ${e.facing})`);
    check(Math.abs(moved - facing * ENFORCER.WALK_SPEED / 60) <= STEP_TOL,
      `Example: one patrol frame facing ${facing} moves ${facing * 0.75} px (moved ${moved})`);
  }

  // Facing default: facing -1 in the entry walks west; no facing walks east.
  {
    const { level, e } = one({ facing: -1 });
    const x0 = e.x;
    e.update(1 / 60, level, undefined);
    check(e.facing === -1 && Math.abs((e.x - x0) + 0.75) <= STEP_TOL,
      `Example: entry facing -1 walks west 0.75 px in one frame (facing ${e.facing}, moved ${e.x - x0})`);
  }
  {
    const { level, e } = one();
    const x0 = e.x;
    e.update(1 / 60, level, undefined);
    check(e.facing === 1 && Math.abs((e.x - x0) - 0.75) <= STEP_TOL,
      `Example: entry without facing walks east 0.75 px in one frame (facing ${e.facing}, moved ${e.x - x0})`);
  }

  // Rush: 260 px/s for one 1/60 s frame, both facings (Req 5.1).
  for (const facing of [1, -1]) {
    const { level, e } = one({ facing });
    e._setMode('rush');
    e.rushDist = 0;
    const x0 = e.x;
    e.update(1 / 60, level, undefined);
    const moved = e.x - x0;
    check(e.mode === 'rush', `Example: one rush frame facing ${facing} is still in rush (mode ${e.mode})`);
    check(Math.abs(moved - facing * ENFORCER.RUSH_SPEED / 60) <= STEP_TOL,
      `Example: one rush frame facing ${facing} moves ${facing * ENFORCER.RUSH_SPEED / 60} px (moved ${moved})`);
    check(Math.abs(e.rushDist - ENFORCER.RUSH_SPEED / 60) <= STEP_TOL,
      `Example: one rush frame adds 260/60 px to rushDist (${e.rushDist})`);
  }

  // Landing: dropped from 3 tiles above the floor, feet end on the tile top.
  {
    const { level, e } = one({ y: STAND_Y - 3 * TILE });
    let below = 0, landedAt = -1;
    for (let i = 0; i < 120; i++) {
      e.update(1 / 60, level, undefined);
      if (e.y + e.h > FLOOR_TOP + EPS) below++;
      if (landedAt < 0 && e.grounded) landedAt = i;
    }
    check(below === 0, `Example: dropped from 3 tiles, his feet never go below the tile top (${below} frames below)`);
    check(landedAt > 0, `Example: dropped from 3 tiles, he falls for a while before landing (landed on frame ${landedAt})`);
    check(Object.is(e.y, STAND_Y) && e.vy === 0 && e.grounded === true,
      `Example: dropped from 3 tiles, he lands on the tile top (y ${e.y}, want ${STAND_Y}, vy ${e.vy}, grounded ${e.grounded})`);
  }

  // A patrol range narrower than his box: no movement, no throw, no facing flicker (Req 2.4).
  for (const facing of [1, -1]) {
    const { level, e } = one({ x: 640, patrolLeft: 640, patrolRight: 640 + ENFORCER.W - 10, facing });
    const x0 = e.x;
    let moved = 0, flips = 0;
    assert.doesNotThrow(() => {
      for (let i = 0; i < 180; i++) {
        e.update(1 / 60, level, undefined);
        if (!Object.is(e.x, x0)) moved++;
        if (e.facing !== facing) flips++;
      }
    }, `narrow range facing ${facing} threw`);
    check(moved === 0, `Example: range narrower than the box, facing ${facing}, he never moves (${moved} frames moved)`);
    check(flips === 0, `Example: range narrower than the box, facing ${facing}, facing stays ${facing} every frame (${flips} frames flipped)`);
    check(e.mode === 'patrol', `Example: range narrower than the box, facing ${facing}, he stays in patrol (mode ${e.mode})`);
  }

  // A rush of exactly 256 px with nothing in the way ends in recover (Req 5.5).
  for (const facing of [1, -1]) {
    const { level, e } = one({ x: 1200, facing });
    e._setMode('rush');
    e.rushDist = 0;
    const x0 = e.x;
    let frames = 0;
    while (frames < 600 && e.mode === 'rush') { e.update(1 / 60, level, undefined); frames++; }
    check(e.mode === 'recover',
      `Example: clear rush facing ${facing} ends in recover (mode ${e.mode} after ${frames} frames)`);
    check(Math.abs(e.rushDist - ENFORCER.RUSH_MAX) <= EPS,
      `Example: clear rush facing ${facing} ends with rushDist 256 (${e.rushDist})`);
    check(Math.abs((e.x - x0) * facing - ENFORCER.RUSH_MAX) <= EPS,
      `Example: clear rush facing ${facing} covers 256 px forward (${(e.x - x0) * facing})`);
  }
}

console.log(`RESULTS: ${count} passed, 0 failed`);
