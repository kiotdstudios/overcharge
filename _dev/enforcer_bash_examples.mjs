// combat-movement-v2 task 7.2: example checks for the Enforcer's Hunt shield bash
// (Req 11.4, 11.10, 11.11, 11.12), with a real headless Player (receiveHit is the
// real one, wrapped only to count calls). The Player is placed by hand and not
// stepped, so his block / immunity timers hold still and every run is deterministic.
// The Enforcer is driven one 1/120 s sub-step per update (H), then tryContact, as
// Level.update does, so times are exact to one sub-step.
// headless.mjs first: it stubs Image, which electricity.js (imported by enforcer.js) needs.
import { Player, Level, flat } from './support/headless.mjs';
import { Enforcer, ENFORCER, SHOVE_TIME } from '../src_scroll/enforcer.js';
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
  e._enterHunt();
  return e;
}
// A Hero standing on the floor with his left edge at x; every receiveHit call is logged.
function hero(x, setup = {}) {
  const p = new Player(0, 0);
  p.x = x;
  p.y = FLOOR_Y - p.h;
  p.grounded = true;
  p.giveEnergy(5);
  Object.assign(p, setup);
  p.calls = [];
  const real = p.receiveHit.bind(p);
  p.receiveHit = (level, hit) => { const r = real(level, hit); p.calls.push({ ...hit, r }); if (p.onHit) p.onHit(p.calls.length); return r; };
  return p;
}
// Sub-steps until the bash is over (mode leaves 'bash'), at most `max`.
function runBash(e, level, p, max = 400, each) {
  for (let i = 0; i < max; i++) {
    e.update(H, level, p);
    if (p) e.tryContact(p, level);
    if (each) each(i + 1);
    if (e.mode !== 'bash') return i + 1;
  }
  return -1;
}
const front = e => (e.facing > 0 ? e.x + e.w : e.x);

// --- Constants -----------------------------------------------------------------
assert(B.BASH_WINDUP === 0.25 && B.BASH_ACTIVE === 0.1 && B.BASH_GAP === 0.2 && B.BASH_LUNGE === 16 &&
  B.BASH_REACH === 28 && B.BASH_KNOCKBACK === 300 && near(SHOVE_TIME, 0.55, 1e-12),
  'bash constants: wind-up 0.25, active 0.1, gap 0.2 (shove 0.55 s), lunge 16, reach 28, knockback 300');

// --- Start from chase, timings, events, bash clip (Req 11.1, 11.4, 11.12) -----------
{
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(0, { _immuneT: 99 }); // seen, centre 40 px off, never hit (dodged)
  p.x = e.cx + 40 - p.w / 2;
  e.update(H, level, p);
  assert(e.mode === 'bash' && e.shove === 0 && e._bashStage === 'windup', 'chase, Hero 40 px away, cooldown 0: the bash starts');
  const stages = [];
  let prev = 'windup:0', bashTAtActive = [];
  const end = runBash(e, level, p, 400, i => {
    const s = e.mode === 'bash' ? `${e._bashStage}:${e.shove}` : e.mode;
    if (s !== prev) { stages.push([s, i * H]); prev = s; if (e._bashStage === 'active' && e.mode === 'bash') bashTAtActive.push(e.bashT); }
  });
  const want = [['active:0', 0.25], ['gap:0', 0.35], ['windup:1', 0.55], ['active:1', 0.80], ['gap:1', 0.90], ['recover', 1.10]];
  const okTimes = stages.length === want.length && want.every(([s, t], k) => stages[k][0] === s && near(stages[k][1], t, H + 1e-9));
  assert(okTimes, `stages: wind-up 0.25, active 0.1, gap 0.2, twice, then recover at ~1.1 s (${JSON.stringify(stages.map(([s, t]) => [s, +t.toFixed(4)]))})`);
  assert(end > 0 && near(end * H, 2 * SHOVE_TIME, H + 1e-9), `the whole bash lasts ~1.1 s (${(end * H).toFixed(4)} s)`);
  const winds = e.events.filter(v => v.name === 'enforcer-bash-windup');
  assert(winds.length === 2 && winds[0].shove === 0 && winds[1].shove === 1, `two enforcer-bash-windup events, one per shove (${winds.length})`);
  assert(bashTAtActive.length === 2 && bashTAtActive.every(t => near(t, B.BASH_TIME, 1e-9)),
    'bashT is set to BASH_TIME at the start of each active window (the bash clip plays once per shove)');
  assert(e.mode === 'recover' && e.attackCd === B.ATTACK_CD && e.lastAttack === 'bash' && e.phase === 'hunt',
    `after the bash: recover, attack cooldown 0.8, lastAttack bash (cd ${e.attackCd})`);
  assert(e.vx === 0, 'vx reads 0 while bashing (the lunge moves x directly)');
}

// --- Lunge (Req 11.4) ------------------------------------------------------------------
{
  // Open floor: 16 px per shove, only during the active windows.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  e._startAttack('bash');
  const x0 = e.x;
  const xs = {};
  let moveOutside = false, prevX = e.x;
  runBash(e, level, null, 400, () => {
    const key = `${e._bashStage}:${e.shove}`;
    if (e.mode === 'bash') xs[key] = e.x;
    if (e.x !== prevX && !(e._bashStage === 'active' || e._bashStage === 'gap')) moveOutside = true;
    prevX = e.x;
  });
  const after1 = xs['windup:1'] - x0, total = e.x - x0;
  assert(near(after1, 16, 1e-6) && near(total, 32, 1e-6), `open floor: lunges 16 px per shove (${after1.toFixed(4)}, total ${total.toFixed(4)})`);
  assert(!moveOutside, 'he only moves in the active windows');
  // West-facing mirror.
  const level2 = flat();
  const w = enforcer(level2, 600, { facing: -1 });
  w._startAttack('bash');
  const wx0 = w.x;
  runBash(w, level2, null);
  assert(near(wx0 - w.x, 32, 1e-6), `facing west: lunges 32 px west in total (${(wx0 - w.x).toFixed(4)})`);
}
{
  // A wall 10 px in front: the lunge stops at it and never enters it, on both shoves.
  const cols = 40;
  const tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);
  tiles[13 * cols + 20] = 16; // column 20 = x 640..672, one tile tall on the floor
  const level = new Level({ cols, tiles, playerStart: { x: 64, y: 418 } });
  const e = enforcer(level, 600, { facing: 1 }); // front edge 630
  e._startAttack('bash');
  let maxFront = 0;
  runBash(e, level, null, 400, () => { maxFront = Math.max(maxFront, front(e)); });
  assert(maxFront <= 640 + 1e-9 && maxFront > 640 - 16 / 12 - 1e-9, `wall: the lunge stops short of the wall at 640 (front edge max ${maxFront.toFixed(3)})`);
  assert(e.x - 600 < 16 && e.mode === 'recover', `wall: less than one lunge in total (${(e.x - 600).toFixed(3)} px), bash still ends in recover`);
}
{
  // A ledge 10 px in front (gap at columns 20-22): refused like the wall, he stays on his floor.
  const cols = 40;
  const tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);
  for (let c = 20; c <= 22; c++) for (let r = 14; r < 18; r++) tiles[r * cols + c] = 0;
  const level = new Level({ cols, tiles, playerStart: { x: 64, y: 418 } });
  const e = enforcer(level, 600, { facing: 1 });
  e._startAttack('bash');
  let maxFront = 0, onFloor = true;
  runBash(e, level, null, 400, () => { maxFront = Math.max(maxFront, front(e)); if (e.y !== FLOOR_Y - B.H) onFloor = false; });
  assert(maxFront <= 640 + 1e-9 && onFloor, `ledge: the lunge stops at the edge (front max ${maxFront.toFixed(3)}), still on his floor`);
}
{
  // The Hunt range edge refuses the lunge too: patrol 400..800 -> Hunt range 208..992.
  const level = flat();
  const e = enforcer(level, 992 - B.W - 5, { facing: 1 });
  e._startAttack('bash');
  let maxRight = 0;
  runBash(e, level, null, 400, () => { maxRight = Math.max(maxRight, e.x + e.w); });
  assert(maxRight <= e.huntRight + 1e-9, `Hunt range edge: the lunge never leaves it (right edge max ${maxRight.toFixed(3)})`);
}

// --- Hit box and one Attack hit per shove (Req 11.4) -----------------------------
{
  // Overlapping the box from the start: exactly one receiveHit per shove, kind bash,
  // knockback +300, x = his centre; landed both times; no extra hit from tryContact.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(front(e) + 4);
  e._startAttack('bash');
  const cxAtHit = [];
  p.onHit = () => cxAtHit.push(e.cx);
  runBash(e, level, p);
  const bash = p.calls.filter(c => c.kind === 'bash');
  assert(p.calls.length === 2 && bash.length === 2, `overlapping Hero: 2 receiveHit calls, both bash (${JSON.stringify(p.calls.map(c => c.kind))})`);
  // Task 11.2: the shove's source x is approachX() = 1 px from the Hero's centre on the
  // side it comes from (was his centre; see _dev/enforcer_ram_block_regression.mjs).
  assert(bash.every((c, k) => c.knockback === B.BASH_KNOCKBACK && c.r === 'landed' && c.attacker === e &&
                             c.x === p.cx - e.facing && c.x < p.cx && cxAtHit[k] < p.cx),
    'each shove: knockback +300 (his facing), landed, attacker him, x 1 px from the Hero\'s centre on his side');
  assert(e._cooldown > 0 && e._cooldown <= STUN_COOLDOWN && p._stunTime > 0, 'a landed shove stuns the Hero and sets the contact cooldown');
  const ev = e.events.filter(v => v.name === 'enforcer-bash');
  assert(ev.length === 2 && ev.every(v => !v.blocked && v.dir === 1), `two enforcer-bash events, not blocked (${ev.length})`);
  assert(e.mode === 'recover' && e.phase === 'hunt', 'landed shoves: recover, still hunting');
}
{
  // West: the box is [x - 28, x]; a Hero overlapping it by 1 px is hit once per shove.
  const level = flat();
  const e = enforcer(level, 600, { facing: -1 });
  const p = hero(0);
  p.x = e.x - B.BASH_REACH - p.w + 1;
  e._startAttack('bash');
  runBash(e, level, p);
  assert(p.calls.length === 2 && p.calls.every(c => c.knockback === -B.BASH_KNOCKBACK),
    `facing west, 1 px inside the reach: one hit per shove, knockback -300 (${p.calls.length})`);
}
{
  // Just outside the box at its furthest (front + 2 lunges + 28): never hit.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(front(e) + 2 * B.BASH_LUNGE + B.BASH_REACH + 0.01);
  e._startAttack('bash');
  runBash(e, level, p);
  assert(p.calls.length === 0 && p._stunTime === 0, `Hero just beyond the 28 px reach after both lunges: no hit (${p.calls.length})`);
  // Behind him: never hit by the shove.
  const level2 = flat();
  const e2 = enforcer(level2, 600, { facing: 1 });
  const q = hero(e2.x - 30);
  e2._startAttack('bash');
  runBash(e2, level2, q);
  assert(q.calls.length === 0, 'Hero behind him: the shove never hits');
}
{
  // Reached only by the second lunge: shove 0 misses, shove 1 hits once.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(front(e) + B.BASH_LUNGE + B.BASH_REACH + 4);
  e._startAttack('bash');
  const at = [];
  p.onHit = () => at.push(e.shove);
  runBash(e, level, p);
  assert(at.length === 1 && at[0] === 1, `Hero only in reach after the first lunge: hit once, by shove 1 (${JSON.stringify(at)})`);
}

// --- Results: dodged, blocked, perfect (Req 1.5, 3.1, 11.10) ----------------------
{
  // Dodged (Dash immunity): no cooldown, no stun, no bash event; the bash runs to recover.
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(front(e) + 4, { _immuneT: 99 });
  e._startAttack('bash');
  runBash(e, level, p);
  assert(p.calls.length > 0 && p.calls.every(c => c.r === 'dodged'), `immune Hero: every call is dodged (${p.calls.length} calls)`);
  assert(e._cooldown === 0 && p._stunTime === 0 && !e.events.some(v => v.name === 'enforcer-bash') && e.mode === 'recover',
    'dodged: no contact cooldown, no stun, no bash event, the bash ends in recover');
}
// Blocking Hero facing him (west): _blockPressT 0 = perfect, 0.5 = plain block. `seq` sets
// the press age before each shove's hit: [first, second].
function blockRun(seq) {
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  const p = hero(front(e) + 4, { blocking: true, _facingRight: false, _blockPerfectOk: true, _blockPressT: seq[0] });
  p.onHit = n => { if (n === 1) p._blockPressT = seq[1]; };
  e._startAttack('bash');
  runBash(e, level, p);
  return { e, p };
}
{
  const { e, p } = blockRun([0.5, 0.5]);
  assert(p.calls.length === 2 && p.calls.every(c => c.r === 'blocked') && p._stunTime === 0,
    `both shoves blocked: 2 calls, no stun (${JSON.stringify(p.calls.map(c => c.r))})`);
  assert(e.mode === 'recover' && e.attackCd === B.ATTACK_CD && e.lastAttack === 'bash', 'both blocked: recover, cooldown 0.8, lastAttack bash');
  assert(e.events.filter(v => v.name === 'enforcer-bash' && v.blocked).length === 2, 'both blocked: two blocked enforcer-bash events');
}
for (const [tag, seq] of [['first', [0, 0.5]], ['second', [0.5, 0]], ['both', [0, 0]]]) {
  const { e, p } = blockRun(seq);
  assert(p.calls.length === 2 && e.mode === 'stagger' && e.attackCd === B.ATTACK_CD && e.lastAttack === 'bash',
    `perfect on the ${tag} shove: the bash ends in stagger, cooldown 0.8, lastAttack bash (${JSON.stringify(p.calls.map(c => c.r))}, mode ${e.mode})`);
}
{
  // The stagger after a perfect bash ends in chase (guard down 1.2 s in between).
  const { e } = blockRun([0, 0]);
  const level = flat(); level.enemies = [e];
  assert(e.hit(level, { x: e.cx + 20, dirX: 0 }) === 'hit', 'stagger after a perfect bash: a front hit lands (guard down)');
}

// --- Checkpoint mid-bash (Req 12.4, 12.5) ------------------------------------------
{
  const level = flat();
  const e = enforcer(level, 600, { facing: 1 });
  e._startAttack('bash');
  for (let i = 0; i < 40; i++) e.update(H, level, null); // inside shove 0's active window
  const snap = level.snapshot();
  const trace = () => { const t = []; for (let i = 0; i < 120; i++) { e.update(H, level, null); t.push([e.x, e.mode, e.shove, e._bashStage, e._bashLunge, e.modeT]); } return t; };
  const a = trace();
  level.restore(snap);
  const b = trace();
  assert(JSON.stringify(a) === JSON.stringify(b), 'snapshot mid-shove, restore, replay: the bash resumes identically');
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
