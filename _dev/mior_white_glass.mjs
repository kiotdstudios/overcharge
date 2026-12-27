// MIOR 2088 white + glass quarter (Diel 12-27: "make the MIOR district more white buildings and glass
// buildings", year 2088). Walks the REAL level1_mior.json with the real Level/Player, Left/Right only.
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
for (const src of WALKABLE_STAIR_SRCS) ok(fs.existsSync(src), `${src} exists on disk`);
ok(stairSurfaceY({ x: 0, y: 0, w: 96, h: 96, rises: 1 }, 0) === 96 && stairSurfaceY({ x: 0, y: 0, w: 96, h: 96, rises: 1 }, 96) === 0,
  'a flight rises left-to-right by default');
ok(stairSurfaceY({ x: 0, y: 0, w: 96, h: 96, rises: -1 }, 0) === 0, 'flipX makes it rise to the left');

const p = new Player(0, 0); p.setEnergyState(0, 0);
const feet = () => p.y + p.h, cx = () => p.x + p.w / 2, T = 32;
let jumpedUp = false;
function hold(code, until, max = 900) {
  key(code, true); let n = 0;
  while (n++ < max && !until()) { p.update(1 / 60, level); if (p.vy < -1) jumpedUp = true; }
  key(code, false); for (let i = 0; i < 20; i++) p.update(1 / 60, level);
  return n < max;
}
function place(x, footY) { p.x = x - p.w / 2; p.y = footY - p.h; p.vx = 0; p.vy = 0; for (let i = 0; i < 10; i++) p.update(1 / 60, level); }
const at = (y, m) => ok(Math.abs(feet() - y) < 1, `${m} (feet ${feet().toFixed(1)})`);

// Art: the four 2088 buildings, sky bridges, skywalks and new props are in the level and on disk.
const decos = def.decorations;
for (const b of ['glass_tower', 'glass_office', 'white_research', 'white_civic'])
  ok(decos.some(d => d.src.includes(`/buildings/${b}/`)), `${b} is built in the district`);
ok(decos.filter(d => /skybridge_/.test(d.src)).every(d => d.tileLayer === 'front'), 'sky bridge glass draws in front of the hero');
ok(decos.some(d => /white_civic\/upper_identity/.test(d.src) && (d.frames || []).filter(f => /upper_identity_b/.test(f)).length === 1), 'civic center public screen has a brief glitch frame');
const exit = def.gates.find(g => g.isExit);
ok(exit.x >= 240 * T && def.cols === 250, `exit sits past the civic center at the end of the longer street (x ${exit.x}, ${def.cols} cols)`);
const boss = def.enemies.find(e => e.type === 'boss');
ok(boss.x > 222 * T && boss.x < 242 * T, 'boss fights in front of the MIOR Civic Center');

// Glass office: street -> three white balcony slabs -> roof, Left/Right only.
place(185 * T, 608); at(608, 'start on the street east of the glass office');
hold('ArrowLeft', () => cx() < 175 * T); at(448, 'flight A (street -> slab 1, 160 px) walked up');
hold('ArrowLeft', () => cx() < 173 * T - 12); at(448, 'ran along slab 1 under flight B');
hold('ArrowRight', () => cx() > 176 * T + 20); at(352, 'flight B walked up to slab 2');
hold('ArrowRight', () => cx() > 182 * T + 12); at(352, 'ran along slab 2 under flight C');
hold('ArrowLeft', () => cx() < 179 * T - 20); at(256, 'flight C walked up to slab 3');
hold('ArrowLeft', () => cx() < 173 * T - 12); at(256, 'ran along slab 3 under flight D');
hold('ArrowRight', () => cx() > 176 * T + 20); at(160, 'flight D walked up to the glass office roof');
ok(!jumpedUp, 'the whole climb used only Left/Right');
// Roof route east: sky bridge -> research campus roof -> stair -> skywalk -> MIOR Tower roof.
hold('ArrowRight', () => cx() > 190 * T); at(160, 'glass sky bridge carries him onto the research campus roof');
hold('ArrowRight', () => cx() > 206 * T); at(64, 'research roof stair + skywalk reach the MIOR Tower roof');
const ac = def.sources.filter(s => s.label === 'AC').find(s => s.x > 205 * T);
hold('ArrowRight', () => cx() > ac.x + 14);
{ const d = Math.hypot(cx() - (ac.x + 14), (p.y + p.h / 2) - (ac.y + 14)); ok(Math.abs(feet() - 64) < 1 && d <= ABSORB_RADIUS, `tower roof AC is drainable from the roof (${d.toFixed(0)} px)`); }
// West: sky bridge from the luxury highrise roof onto the glass office roof.
place(165 * T, 160); at(160, 'stand on the highrise roof');
hold('ArrowRight', () => cx() > 172 * T); at(160, 'glass sky bridge carries him from the highrise to the glass office roof');
// Running along the street under the glass office never lifts him onto a flight.
place(168 * T, 608); hold('ArrowRight', () => cx() > 186 * T); at(608, 'running right along the street passes under the office flights');
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
