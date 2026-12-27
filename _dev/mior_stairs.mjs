// MIOR stairs (Diel 12-27: "need to build a staircase player can run to ... to get to
// this and to the hvac unit; right now aint no way to get to it"). Walks the REAL
// level1_mior.json with the real Level/Player, holding only Left/Right (never jump):
// street -> balcony -> balcony -> roof (AC) -> corner store roof (billboard).
const listeners = {};
globalThis.window = { addEventListener(name, fn) { listeners[name] = fn; }, removeEventListener(){}, innerWidth:1920, innerHeight:1080 };
globalThis.document = { addEventListener(){}, getElementById:()=>null,
  createElement:()=>({ getContext:()=>({}), style:{} }), body:{style:{}} };
globalThis.Image = class { constructor(){ this.complete=true; this.naturalWidth=32; this.naturalHeight=32; this.src=''; } addEventListener(){} };
const fs = await import('node:fs');
const { Level, WALKABLE_STAIR_SRCS } = await import('../src_scroll/level.js');
const { Player } = await import('../src_scroll/player.js');
const { PLAYER_H, ABSORB_RADIUS } = await import('../src_scroll/constants.js');
const { stairSurfaceY } = await import('../src_scroll/terrain-policy.js');
let pass = 0, fail = 0;
function ok(c, m) { (c ? pass++ : fail++); console.log(`${c ? '\u2713' : '\u2717'} ${m}`); }
const key = (code, down) => listeners[down ? 'keydown' : 'keyup']({ code, preventDefault(){} });
const def = JSON.parse(fs.readFileSync('src_scroll/levels/level1_mior.json', 'utf8').replace(/^\uFEFF/, ''));
const level = new Level(def);
level.enemies = [];
ok(level.stairs.length === 9, `level extracts 9 walkable stair flights: 4 residential, 4 glass office, 1 research -> tower (got ${level.stairs.length})`);
for (const src of WALKABLE_STAIR_SRCS) ok(fs.existsSync(src), `${src} exists on disk`);
ok(stairSurfaceY({ x: 0, y: 0, w: 96, h: 96, rises: 1 }, 0) === 96 && stairSurfaceY({ x: 0, y: 0, w: 96, h: 96, rises: 1 }, 96) === 0,
  'a flight rises left-to-right by default');
ok(stairSurfaceY({ x: 0, y: 0, w: 96, h: 96, rises: -1 }, 0) === 0, 'flipX makes it rise to the left');

const p = new Player(0, 0); p.setEnergyState(0, 0);
const feet = () => p.y + p.h, cx = () => p.x + p.w / 2;
let jumpedUp = false;
function hold(code, until, max = 900) {
  key(code, true); let n = 0;
  while (n++ < max && !until()) { const y0 = p.y; p.update(1 / 60, level); if (p.vy < -1) jumpedUp = true; }
  key(code, false); for (let i = 0; i < 20; i++) p.update(1 / 60, level);
  return n < max;
}
function place(x, footY) { p.x = x - p.w / 2; p.y = footY - p.h; p.vx = 0; p.vy = 0; for (let i = 0; i < 10; i++) p.update(1 / 60, level); }

// Walking right along the street passes UNDER the first flight (it rises to the left).
place(150, 608);
ok(Math.abs(feet() - 608) < 1, 'start on the street');
ok(hold('ArrowRight', () => cx() > 440), 'reached the far side of the flight');
ok(Math.abs(feet() - 608) < 1, 'running right on the street passes under the fire escape, not lifted onto it');

// Turn back: the low end catches the feet and he runs up to balcony 1.
hold('ArrowLeft', () => cx() < 112);
ok(Math.abs(feet() - 448) < 1, `flight 1 (street -> balcony, 160 px) walked up without a jump (feet ${feet().toFixed(1)})`);
hold('ArrowRight', () => cx() > 372);
ok(Math.abs(feet() - 352) < 1, `flight 2 (balcony -> balcony) walked up (feet ${feet().toFixed(1)})`);
hold('ArrowLeft', () => cx() < 236);
ok(Math.abs(feet() - 256) < 1, `flight 3 (balcony -> roof) walked up to the residential roof (feet ${feet().toFixed(1)})`);
ok(!jumpedUp, 'the whole climb used only Left/Right: no upward velocity ever');

const srcCenter = label => { const s = level.sources.find(x => x.label === label); return { x: s.x + s.w / 2, y: s.y + s.h / 2, s }; };
hold('ArrowRight', () => cx() > srcCenter('AC').x - 10);
{ const c = srcCenter('AC'); const d = Math.hypot(cx() - c.x, (p.y + p.h / 2) - c.y);
  ok(Math.abs(feet() - 256) < 1 && d <= ABSORB_RADIUS, `rooftop AC is in absorb range from the roof (${d.toFixed(0)} px <= ${ABSORB_RADIUS})`); }

// Off the roof's right edge onto flight 4 and down to the corner store roof.
hold('ArrowRight', () => cx() > srcCenter('BOARD').x - 10);
{ const c = srcCenter('BOARD'); const d = Math.hypot(cx() - c.x, (p.y + p.h / 2) - c.y);
  ok(Math.abs(feet() - 352) < 1, `flight 4 carries him down to the corner store roof (feet ${feet().toFixed(1)})`);
  ok(d <= ABSORB_RADIUS, `LED billboard is in absorb range on the corner store roof (${d.toFixed(0)} px)`); }
// And back up flight 4 to the residential roof.
jumpedUp = false;
hold('ArrowLeft', () => cx() < 500);
ok(Math.abs(feet() - 256) < 1 && !jumpedUp, `flight 4 walks back up to the residential roof (feet ${feet().toFixed(1)})`);

// Walking along balcony 1 over flight 1 keeps him on the balcony (a floor wins over the slope below it).
place(236, 448);
ok(hold('ArrowRight', () => cx() > 440), 'ran the length of balcony 1');
ok(Math.abs(feet() - 448) < 1, 'running along balcony 1 over the flight below stays on the balcony');

// Every new MIOR source stands where the hero can drain it.
for (const label of ['LAMP', 'VAN', 'BEACON', 'BOARD', 'AC']) ok(level.sources.some(s => s.label === label), `level has a ${label} source`);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
