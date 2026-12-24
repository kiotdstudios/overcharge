// Body-feel suite (2026-12 L1 dynamism pass). Drives the REAL Player edge
// detector and bodyFeel() scale. Visual-only layer: asserts it never changes
// the hitbox, and that every effect returns to rest.
globalThis.window = { addEventListener(){}, removeEventListener(){}, innerWidth: 1920, innerHeight: 1080, location: { search: '' } };
globalThis.document = { getElementById: () => null, addEventListener(){}, removeEventListener(){},
  createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }), style: {} }),
  body: { style: {} } };
globalThis.Image = class { constructor(){ this.complete = true; this.naturalWidth = 64; this.naturalHeight = 64; }
  addEventListener(n, f){ if (n === 'load') setTimeout(f, 0); } };
globalThis.matchMedia = () => ({ matches: false });
const { Player } = await import('../src_scroll/player.js');

let passed = 0, failed = 0;
function assert(c, n) { if (c) { console.log(`  \u2713 ${n}`); passed++; } else { console.error(`  \u2717 FAIL: ${n}`); failed++; } }
function tick(p, dt) { for (const k of ['_landSquash','_jumpStretch','_turnSquash','_duckSquash']) p[k] = Math.max(0, p[k] - dt); }

const p = new Player(0, 0);
p.grounded = true; p.vx = 0; p.vy = 0; p._updateBodyFeel();
let [bx, by, lean] = p.bodyFeel();
assert(bx === 1 && by === 1 && lean === 0, 'standing still = rest pose');

const w = p.w, h = p.h;
p.grounded = false; p.vy = -430; p._updateBodyFeel();
assert(p._jumpStretch > 0, 'takeoff arms the jump stretch');
tick(p, 0.09); [bx, by] = p.bodyFeel();
assert(by > 1 && bx < 1, 'takeoff stretches tall and thin');
p.vy = 600; tick(p, 0.2); p._updateBodyFeel();
p.grounded = true; p._updateBodyFeel();
assert(p._landSquash > 0, 'hard landing arms the land squash');
tick(p, 0.08); [bx, by] = p.bodyFeel();
assert(bx > 1 && by < 1, 'landing squashes wide and short');
tick(p, 1); p.vx = 0; [bx, by, lean] = p.bodyFeel();
assert(bx === 1 && by === 1 && lean === 0, 'landing squash returns to rest');

p.grounded = false; p.vy = 100; p._updateBodyFeel(); p.grounded = true; p._updateBodyFeel();
assert(p._landSquash === 0, 'soft step-down does not squash');

p.vx = 75; p._facingRight = true; p._updateBodyFeel(); p._facingRight = false; p.vx = -75; p._updateBodyFeel();
assert(p._turnSquash > 0, 'turning while moving arms the turn squash');
tick(p, 1); [, , lean] = p.bodyFeel();
assert(lean < 0 && Math.abs(lean) <= 0.07, 'run lean tips toward facing, capped');

p.vx = 0; p.ducking = true; p._updateBodyFeel();
assert(p._duckSquash > 0, 'ducking arms the duck squash');
assert(p.w === w && p.h === h, 'body feel never touches the hitbox');

console.log(`\nRESULTS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
