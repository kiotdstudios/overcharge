// projectile_fx.mjs - projectiles have a life (Chief, 2026-12-25: "projectiles have no life no dynamics they
// shoot and then disappear nothing happens on collision and they all look the same no variation").
import { readFileSync } from 'node:fs';
import { Player, Level, held, step } from './support/headless.mjs';
import { ElectricBolt, DroneEnemy } from '../src_scroll/entities.js';
import { updatePlasma } from '../src_scroll/drone-weapons.js';
import { chargeBand } from '../src_scroll/energy-hud.js';
import * as FX from '../src_scroll/projectile-fx.js';

let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log(`  \u2713 ${m}${d ? ' - ' + d : ''}`); } else { fail++; console.log(`  \u2717 ${m}${d ? ' - ' + d : ''}`); } };
const sec = t => console.log(`\n[ ${t} ]`);
const names = evs => evs.map(e => e.name);
const open = { solidAt: () => false };
const tick = (fn, s, dt = 1 / 60) => { for (let i = 0; i < Math.round(s / dt); i++) fn(dt); };

sec('VARIATION');
for (const f of [0, 0.2, 0.31, 0.45, 0.61, 0.9, 1])
  ok(FX.boltVariant(f * 25, 25) === chargeBand(f), `bolt colour band at ${Math.round(f * 100)}% matches the HUD bar`, FX.boltVariant(f * 25, 25));
ok(FX.boltVariant(3, 25, 1) === 'banked', 'a full bank cell fires the violet banked bolt');
const looks = Array.from({ length: 12 }, () => FX.shotLook(FX.nextShotSeed()));
const uniq = k => new Set(looks.map(l => l[k].toFixed(3))).size;
ok(uniq('scale') >= 10 && uniq('wobAmp') >= 10 && uniq('phase') >= 10, 'twelve shots, twelve different looks', `scales ${uniq('scale')}`);
ok(looks.every(l => l.scale >= 0.9 && l.scale <= 1.18), 'size varies within 0.9x to 1.18x');
ok(new Set(looks.map(l => l.arcs)).size >= 2, 'crackle arc count varies shot to shot');
const allPal = [...Object.values(FX.BOLT_PALETTES), ...Object.values(FX.HOSTILE_PALETTES)].flatMap(p => Object.values(p));
const pinkish = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return r > 180 && b > 120 && g < 0.75 * b && b > g; };
ok(!allPal.some(pinkish), 'no pink or magenta in any projectile palette');
ok(!/#fa397b|#ab286b|#ff5369|#ff6a88/i.test(readFileSync('src_scroll/drone-weapons.js', 'utf8') + readFileSync('src_scroll/city-drones.js', 'utf8')),
  'the old pink plasma colours are gone');

sec('HERO BOLT HITS A WALL');
FX.clearProjectileFx();
{
  const wall = { solidAt: tx => tx >= 5 };                 // wall face at x = 160
  const b = new ElectricBolt(100, 100, 320, 0);
  tick(dt => b.update(dt, wall, []), 0.5);
  const ev = FX.drainProjectileEvents(), c = FX.projectileFxCounts();
  ok(!b.alive && b.endedBy === 'wall', 'the bolt is spent on the wall', b.endedBy);
  ok(names(ev).includes('bolt-wall'), 'a wall-impact sound event fires');
  ok(c.sparks >= 8 && c.rings >= 1 && c.flashes >= 1 && c.arcs >= 2, 'impact: flash, ring, sparks and crawling arcs', JSON.stringify(c));
  ok(c.decals === 1, 'and a scorch mark on the wall');
  const hit = ev.find(e => e.name === 'bolt-wall');
  ok(Math.abs(hit.x - 160) < 0.01, 'impact sits on the wall face, not inside the tile', `x ${hit.x}`);
  FX.updateProjectileFx(1 / 60);
  ok(FX.projectileFxCounts().sparks > 0, 'sparks survive the first frame');
}

sec('HERO BOLT HITS THE FLOOR');
FX.clearProjectileFx();
{
  const floor = { solidAt: (tx, ty) => ty >= 5 };
  const b = new ElectricBolt(100, 100, 0, 320);
  tick(dt => b.update(dt, floor, []), 0.5);
  const hit = FX.drainProjectileEvents().find(e => e.name === 'bolt-wall');
  ok(b.endedBy === 'wall' && hit && Math.abs(hit.y - 160) < 0.01, 'downward shot lands on the floor surface', hit && `y ${hit.y}`);
}

sec('CRATES AND CLOSED GATES STOP IT');
FX.clearProjectileFx();
{
  const lv = { solidAt: () => false, crates: [{ x: 150, y: 80, w: 32, h: 32 }], gates: [{ x: 300, y: 0, w: 32, h: 200, open: true }] };
  const b = new ElectricBolt(100, 100, 320, 0);
  tick(dt => b.update(dt, lv, []), 0.5);
  ok(!b.alive && b.endedBy === 'wall' && b.cx < 160, 'a crate stops the bolt with an impact', `cx ${b.cx.toFixed(1)}`);
  const b2 = new ElectricBolt(200, 100, 320, 0);
  tick(dt => b2.update(dt, { solidAt: () => false, gates: lv.gates }, []), 0.6);
  ok(b2.endedBy !== 'wall' || b2.cx > 340, 'an OPEN gate lets it through');
}

sec('OUT OF RANGE: FIZZLE, NOT BLINK');
FX.clearProjectileFx();
{
  const b = new ElectricBolt(100, 100, 320, 0);
  tick(dt => b.update(dt, open, []), 1.7);
  ok(!b.alive && b.endedBy === 'range', 'the bolt expires at the end of its range');
  ok(names(FX.drainProjectileEvents()).includes('bolt-fizzle') && FX.projectileFxCounts().sparks > 0, 'and breaks up into a fizzle');
}

sec('ENEMY HITS, KILLS AND SHIELD');
FX.clearProjectileFx();
{
  const mk = (hp, res) => ({ alive: true, x: 140, y: 80, w: 30, h: 40, hp,
    hit() { if (res) return res; this.hp--; if (this.hp <= 0) this.alive = false; return this.alive ? 'hit' : 'killed'; } });
  let b = new ElectricBolt(100, 100, 320, 0); const e1 = mk(3);
  tick(dt => b.update(dt, open, [e1]), 0.3);
  let ev = FX.drainProjectileEvents().find(e => e.name === 'bolt-hit');
  ok(b.endedBy === 'enemy' && ev && ev.shake > 0 && ev.stop > 0, 'a hit shakes the screen and holds a few frames', ev && `shake ${ev.shake}, stop ${ev.stop}`);
  b = new ElectricBolt(100, 100, 320, 0); const e2 = mk(1);
  tick(dt => b.update(dt, open, [e2]), 0.3);
  ev = FX.drainProjectileEvents().find(e => e.name === 'bolt-kill');
  ok(b.endedBy === 'kill' && ev && ev.shake > 2, 'a kill is a bigger burst', ev && `shake ${ev.shake}`);
  b = new ElectricBolt(100, 100, 320, 0); const e3 = mk(3, 'blocked');
  tick(dt => b.update(dt, open, [e3]), 0.3);
  ok(b.endedBy === 'shield', 'a shield block deflects with its own impact');
}

sec('FIRING FROM LEVEL 1');
FX.clearProjectileFx();
{
  const def = JSON.parse(readFileSync('src_scroll/levels/level1.json', 'utf8'));
  const level = new Level(def), player = new Player(def.playerStart.x, def.playerStart.y);
  player.setEnergyState(8, 0);                               // 8 / 25 = 32%: amber band
  held([]); step(player, level); held(['KeyL']); step(player, level); held([]);
  ok(player._bolts.length === 1 && player._bolts[0].variant === 'medium', 'an amber-band hero fires an amber bolt', player._bolts[0]?.variant);
  ok(names(FX.drainProjectileEvents()).includes('bolt-fire'), 'a muzzle flash and fire sound at the hand');
  step(player, level); player.setEnergyState(25, 0); player._attackCooldown = 0;
  held(['KeyL']); step(player, level); held([]);
  ok(player._bolts.at(-1).variant === 'high', 'a full meter fires the cyan bolt');
}

sec('HOSTILE SHOTS');
FX.clearProjectileFx();
{
  const wall = { solidAt: tx => tx >= 5 };
  const e = { _plasma: [{ x: 100, y: 100, vx: 280, vy: 0, life: 1.8 }], _cooldown: 0 };
  tick(dt => updatePlasma(e, dt, wall, null), 0.5);
  ok(e._plasma.length === 0 && names(FX.drainProjectileEvents()).includes('blast-wall'), 'wheel-drone plasma bursts on the wall');
  const d = Object.create(DroneEnemy.prototype);
  d._cooldown = 0; d._blasts = [{ x: 100, y: 100, vx: 260, vy: 0, life: 1.6, dir: 1, seed: 7 }];
  tick(dt => d._updateBlasts(dt, wall, null), 0.5);
  ok(d._blasts.length === 0, 'patrol-drone blasts stop at walls now instead of flying through');
  ok(names(FX.drainProjectileEvents()).includes('blast-wall'), 'with an impact');
}

sec('EVERYTHING RETURNS TO REST');
tick(dt => FX.updateProjectileFx(dt), 5);
const rest = FX.projectileFxCounts();
ok(rest.sparks + rest.rings + rest.flashes + rest.arcs + rest.decals === 0, 'all sparks, rings, arcs and scorch marks are gone within 5 s', JSON.stringify(rest));
{
  const sparkLife = readFileSync('src_scroll/projectile-fx.js', 'utf8');
  ok(!/drawStreetlightMotes|ambient/i.test(sparkLife.replace(/Nothing ambient/g, '')), 'no ambient or falling-particle layer (the snow ruling)');
}

console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
if (fail) { console.log('NEEDS ATTENTION'); process.exit(1); } else console.log('ALL TESTS PASS \u2713');
