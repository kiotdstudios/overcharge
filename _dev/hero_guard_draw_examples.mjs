// combat-movement-v2 task 8.2: the block guard drawn by Player.draw (Req 2.4), on a recording
// fake 2D context (pattern from _dev/enforcer_draw.mjs, plus a real save/restore state stack).
//   1  not blocking: no guard (no additive strokes)
//   2  blocking (real I hold): 2 additive cyan lines on the facing side, about 60 px tall (the drawn hero),
//      whole-pixel vertices, drawn after the sprite; facing left mirrors it
//   3  the crackle changes with t
//   4  just blocked a hit (blockHitT > 0): 3 lines (white core) and higher alpha
//   5  the context is restored afterwards (composite, alpha, save/restore balanced)
//   6  reduced motion: lower alpha and smaller crackle
import { Player, flat, held, step } from './support/headless.mjs';
import { GUARD } from '../src_scroll/player.js';
let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }

function fakeCtx() {
  const calls = [], paths = [], stack = [];
  let path = null;
  const state = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  const fns = {
    save: () => stack.push({ ...state }),
    restore: () => { const s = stack.pop(); if (s) Object.assign(state, s); },
    beginPath: () => { path = []; },
    moveTo: (x, y) => path && path.push([x, y]),
    lineTo: (x, y) => path && path.push([x, y]),
    stroke: () => paths.push({ pts: path || [], comp: state.globalCompositeOperation, alpha: state.globalAlpha,
      color: state.strokeStyle, i: calls.length - 1 }),
  };
  return new Proxy(state, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k === 'paths') return paths;
      if (k === 'depth') return stack.length;
      if (k in t) return t[k];
      return (...args) => { calls.push({ op: k, args }); fns[k]?.(...args); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
const drawOf = p => { const c = fakeCtx(); p.draw(c); return c; };
const guard = c => c.paths.filter(s => s.comp === 'lighter');
const pts = c => guard(c).flatMap(s => s.pts);

// A Hero standing on a flat floor, I held for a few frames.
function blocker(facingRight = true) {
  const level = flat();
  const p = new Player(200, 418);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level);
  held(['KeyI', facingRight ? 'ArrowRight' : 'ArrowLeft']);
  for (let i = 0; i < 3; i++) step(p, level);
  p._t = 1.234;
  return { p, level };
}

// 1. Not blocking: no guard
{
  const level = flat();
  const p = new Player(200, 418);
  held([]);
  for (let i = 0; i < 20; i++) step(p, level);
  const c = drawOf(p);
  assert(!p.blocking && guard(c).length === 0, 'not blocking: no guard strokes');
  assert(c.calls.every(o => o.op !== 'stroke'), 'not blocking: nothing stroked at all');
}

// 2. Blocking: facing side, size, pixels, order
for (const right of [true, false]) {
  const { p } = blocker(right);
  const side = right ? 'right' : 'left';
  assert(p.blocking && p._facingRight === right, `real hold I + ${right ? 'right' : 'left'}: blocking, facing ${side}`);
  const c = drawOf(p);
  const g = guard(c), xs = pts(c).map(q => q[0]), ys = pts(c).map(q => q[1]);
  assert(g.length === 2 && g.every(s => s.pts.length === GUARD.SEGMENTS + 1), `facing ${side}: 2 guard lines of ${GUARD.SEGMENTS + 1} points`);
  assert(g.map(s => s.color).join() === '#38B6FF,#9FF6FF', `facing ${side}: cyan and pale cyan`);
  const front = p.cx + (right ? 1 : -1) * p.w / 2;
  assert(right ? xs.every(x => x >= front) : xs.every(x => x <= front), `facing ${side}: every point in front of the hitbox ${side} edge`);
  const reach = Math.max(...xs.map(x => Math.abs(x - p.cx)));
  assert(reach > p.w / 2 + GUARD.GAP + 4 && reach <= p.w / 2 + GUARD.GAP + GUARD.RX + 4, `facing ${side}: bulges ${reach.toFixed(0)} px from centre`);
  // Sized to the drawn hero (playtest 2026-12-27), not the 30 px hitbox: 2 * RY tall, centred LIFT px over the feet.
  const tall = Math.max(...ys) - Math.min(...ys), mid = p.y + p.h - GUARD.LIFT;
  assert(tall >= 2 * GUARD.RY - 2 && tall <= 2 * GUARD.RY + 2 && Math.abs((Math.max(...ys) + Math.min(...ys)) / 2 - mid) <= 1, `facing ${side}: ${tall} px tall, centred ${GUARD.LIFT} px over the feet`);
  assert(Math.min(...ys) <= p.y + p.h - 58 && Math.max(...ys) >= p.y + p.h - 4, `facing ${side}: covers the drawn hero from head (feet-${p.y + p.h - Math.min(...ys)}) to ankles (feet-${p.y + p.h - Math.max(...ys)})`);
  assert(pts(c).every(q => Number.isInteger(q[0]) && Number.isInteger(q[1])), `facing ${side}: whole-pixel vertices`);
  const img = c.calls.findIndex(o => o.op === 'drawImage');
  assert(img >= 0 && g.every(s => s.i > img), `facing ${side}: guard drawn after the sprite`);
}

// 3. The crackle changes with t
{
  const { p } = blocker();
  const shape = t => { p._t = t; return JSON.stringify(pts(drawOf(p))); };
  const shapes = new Set([0, 0.05, 0.1, 0.15, 0.2, 0.25].map(shape));
  assert(shapes.size >= 5, `crackle re-rolls with t (${shapes.size} shapes over 6 frames)`);
  assert(shape(0.3) === shape(0.3), 'crackle is deterministic for one t');
}

// 4. Just blocked a hit: brighter
{
  const { p, level } = blocker();
  const calm = drawOf(p);
  const res = p.receiveHit(level, { x: p.cx + 30, knockback: 300, kind: 'contact' });
  assert((res === 'blocked' || res === 'perfect') && p.blockHitT > 0 && p.blocking, `front hit while blocking: ${res}, blockHitT ${p.blockHitT}`);
  const hot = drawOf(p);
  assert(guard(hot).length === 3 && guard(hot)[2].color === '#FFFFFF', 'blockHitT > 0: a third, white core line');
  const maxA = c => Math.max(...guard(c).map(s => s.alpha)), minA = c => Math.min(...guard(c).map(s => s.alpha));
  assert(minA(hot) > maxA(calm), `blockHitT > 0: alpha ${minA(hot).toFixed(2)} > ${maxA(calm).toFixed(2)}`);
  p.blockHitT = 0.01;
  assert(maxA(drawOf(p)) > maxA(calm), 'nearly spent blockHitT is still brighter than calm');
}

// 5. Context restored
{
  const { p } = blocker(false);
  p.blockHitT = 0.1;
  const c = drawOf(p);
  assert(guard(c).length === 3, 'drawn (flash)');
  assert(c.globalCompositeOperation === 'source-over' && c.globalAlpha === 1 && c.depth === 0,
    'after draw: composite source-over, alpha 1, save/restore balanced');
}

// 6. Reduced motion
{
  const { p } = blocker();
  const ts = Array.from({ length: 40 }, (_, i) => i * 0.037);
  const run = () => ts.map(t => { p._t = t; return drawOf(p); });
  const normal = run();
  globalThis.matchMedia = q => ({ matches: q.includes('reduce') });
  let reduced;
  try { reduced = run(); } finally { delete globalThis.matchMedia; }
  const maxOf = cs => Math.max(...cs.flatMap(c => guard(c).map(s => s.alpha)));
  const minOf = cs => Math.min(...cs.flatMap(c => guard(c).map(s => s.alpha)));
  assert(maxOf(reduced) < minOf(normal), `reduced motion: alpha at most ${maxOf(reduced).toFixed(2)} < ${minOf(normal).toFixed(2)}`);
  const spread = cs => Math.max(...cs.map(c => { const xs = pts(c).map(q => Math.abs(q[0] - p.cx)); return Math.max(...xs); })) -
    Math.min(...cs.map(c => { const xs = pts(c).map(q => Math.abs(q[0] - p.cx)); return Math.max(...xs); }));
  assert(spread(reduced) < spread(normal), `reduced motion: smaller crackle (${spread(reduced)} vs ${spread(normal)} px reach swing)`);
  const distinct = cs => new Set(cs.map(c => JSON.stringify(pts(c)))).size;
  assert(distinct(reduced) < distinct(normal), `reduced motion: fewer shape changes (${distinct(reduced)} vs ${distinct(normal)})`);
}

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
