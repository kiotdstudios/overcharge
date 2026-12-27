// charged_bolt.mjs - hold L to charge the bolt (Diel 2026-12-27: "allow player to charge projectile
// attack, can charge up to 1 full bar, attack animation needs to look different too, not just bigger
// but definitely more effects and stuff").
//   tap L       -> the normal bolt, exactly as before (fires on the press)
//   hold L      -> after BOLT_CHARGE.HOLD the bar drains into a charge, up to one full bar
//   release     -> a charged shot (>= MIN of a bar) that pierces, hits harder and detonates;
//                  less than MIN, a stun, a block or a K move refunds the charge
import { Player, held, step, flat } from './support/headless.mjs';
import { BOLT_CHARGE } from '../src_scroll/player.js';
import { ElectricBolt } from '../src_scroll/entities.js';
import { MiorEnemy } from '../src_scroll/mior-enemies.js';
import { pickHeroState } from '../src_scroll/hero-sprites.js';
import { MAX_CHARGE, PLAYER_SPEED } from '../src_scroll/constants.js';
import * as FX from '../src_scroll/projectile-fx.js';

let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log(`  \u2713 ${m}${d !== '' ? ' - ' + d : ''}`); } else { fail++; console.log(`  \u2717 ${m}${d !== '' ? ' - ' + d : ''}`); } };
const sec = t => console.log(`\n[ ${t} ]`);
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const DT = 1 / 60, FLOOR = 448, HAND = 46;
const frames = s => Math.round(s / DT);

function hero(charge = 25, pips = 0) {
  const level = flat(80);
  level.enemies = [];
  const p = new Player(level.playerStart?.x ?? 64, 418);
  p.setEnergyState(charge, pips);
  held([]); for (let i = 0; i < 20; i++) step(p, level);   // settle on the floor
  return { p, level };
}
function holdL(p, level, s, extra = []) { held(['KeyL', ...extra]); for (let i = 0; i < frames(s); i++) step(p, level); }
function release(p, level, extra = []) { held(extra); step(p, level); }

sec('TAP L IS THE NORMAL BOLT');
{
  const { p, level } = hero(20);
  holdL(p, level, DT); release(p, level);
  ok(p._bolts.length === 1 && p._bolts[0].charged === 0, 'one press fires one normal bolt', p._bolts.length);
  ok(near(p.usableEnergy, 19.75), 'it costs 0.25, as before', p.usableEnergy);
  ok(!p._boltCharging && p._boltHoldT < 0, 'no charge is left running');
  for (let i = 0; i < 30; i++) step(p, level);
  ok(near(p.usableEnergy, 19.75), 'nothing else drains after the tap', p.usableEnergy);
}
{
  const { p, level } = hero(20);
  holdL(p, level, BOLT_CHARGE.HOLD - 2 * DT);
  ok(!p._boltCharging && near(p.usableEnergy, 19.75), 'holding under HOLD does not start a charge', p.usableEnergy);
  release(p, level);
  ok(p._bolts.length === 1 && near(p.usableEnergy, 19.75), 'and releasing there fires nothing more');
}

sec('HOLD L CHARGES FROM THE BAR');
{
  const { p, level } = hero(25);
  holdL(p, level, BOLT_CHARGE.HOLD + 0.5);
  ok(p._boltCharging, 'past HOLD the hero is charging');
  const drained = 24.75 - p.usableEnergy;
  ok(near(drained, p._boltCharge, 1e-6) && drained > 8 && drained < 12, 'the bar drains into the charge at RATE', drained.toFixed(2));
  ok(p._bolts.length === 1, 'only the first press bolt is out while charging');
  const before = p.usableEnergy, f = p.boltChargeFraction;
  release(p, level);
  const b = p._bolts.find(x => x.charged > 0);
  ok(!!b && near(b.charged, f, 1e-6), 'release fires a charged shot carrying the charge', b && b.charged.toFixed(3));
  ok(near(p.usableEnergy, before), 'the charge is spent, not refunded', p.usableEnergy);
  ok(b && b.variant === 'overcharge' && b.w > 6 && b.damage >= 2, 'charged shot: own palette, bigger box, more damage', b && `${b.w}px dmg ${b.damage}`);
  ok(p._attackStarted || p._attackFx > 0, 'release plays the cast clip again');
}
{
  const { p, level } = hero(25, 1);
  holdL(p, level, BOLT_CHARGE.HOLD + 3);
  ok(p._boltChargeFull && near(p._boltCharge, MAX_CHARGE), 'charge caps at one full bar', p._boltCharge);
  ok(near(p.usableEnergy, 50 - 0.25 - 25), 'exactly one bar is drained, the pip feeds the rest', p.usableEnergy);
  release(p, level);
  const b = p._bolts.find(x => x.charged > 0);
  ok(b && b.charged === 1 && b.damage === 5 && b.w === 24, 'a full charge: 5 hits per enemy, 24 px box', b && `${b.damage} ${b.w}`);
  ok(Math.abs(b.vx) > 400, 'and it flies faster than the normal bolt', b && b.vx);
}
{
  const { p, level } = hero(6);
  holdL(p, level, BOLT_CHARGE.HOLD + 2);
  ok(near(p.usableEnergy, 0) && near(p._boltCharge, 5.75) && !p._boltChargeFull, 'with 6 energy the charge stops at what he has', p._boltCharge);
  release(p, level);
  const b = p._bolts.find(x => x.charged > 0);
  ok(b && near(b.charged, 5.75 / 25), 'and fires at that strength', b && b.charged);
}

sec('ABORTS REFUND THROUGH giveEnergy');
{
  const { p, level } = hero(20);
  holdL(p, level, BOLT_CHARGE.HOLD + 0.1);
  ok(p._boltCharging && p._boltCharge < BOLT_CHARGE.MIN * MAX_CHARGE, 'a short charge sits under MIN', p._boltCharge.toFixed(2));
  release(p, level);
  ok(!p._bolts.some(x => x.charged > 0) && near(p.usableEnergy, 19.75), 'releasing under MIN refunds it, no charged shot', p.usableEnergy);
}
{
  const { p, level } = hero(20);
  holdL(p, level, BOLT_CHARGE.HOLD + 0.5);
  p._stunTime = 0.5;
  holdL(p, level, DT);
  ok(!p._boltCharging && near(p.usableEnergy, 19.75), 'a stun cancels and refunds the charge', p.usableEnergy);
  p._stunTime = 0; holdL(p, level, 0.5); release(p, level);
  ok(!p._bolts.some(x => x.charged > 0), 'and keeping L down after the stun does not restart it');
}
{
  const { p, level } = hero(20);
  holdL(p, level, BOLT_CHARGE.HOLD + 0.5);
  p.levelAbilities = level.abilities = { ...(level.abilities || {}), bolt: false };
  holdL(p, level, DT);
  ok(!p._boltCharging && near(p.usableEnergy, 19.75), 'bolt switched off mid-charge refunds it');
}

sec('CHARGING SLOWS HIM');
{
  const { p, level } = hero(25);
  holdL(p, level, BOLT_CHARGE.HOLD + 0.2);
  holdL(p, level, 0.1, ['ArrowRight', 'ShiftLeft']);
  ok(near(Math.abs(p.vx), PLAYER_SPEED * BOLT_CHARGE.WALK, 1) && !p.running, 'he walks at WALK speed and cannot run', p.vx.toFixed(1));
  release(p, level);
  ok(p._facingRight, 'he still faces where he walks');
}

sec('HERO POSE');
ok(pickHeroState({ boltCharging: true }) === 'discharge', 'charging while standing shows the two-hand channel pose');
ok(pickHeroState({ boltCharging: true, moving: true }) === 'walk', 'charging while walking keeps the walk');
ok(pickHeroState({ boltCharging: true, airborne: true, vy: 100 }) === 'fall', 'charging in the air keeps the air pose');
ok(pickHeroState({ boltCharging: true, attackStart: true, projectile: true }) === 'projectile-cast', 'the release frame plays the cast');

sec('PIERCE, DAMAGE AND BLAST');
const grunt = x => new MiorEnemy({ type: 'security-grunt', x, y: FLOOR - 40, facing: 1 });
{
  const level = flat(80);
  level.enemies = [grunt(400), grunt(480), grunt(560)];
  const b = new ElectricBolt(300, FLOOR - HAND, 416, 0, { charged: 1 });
  for (let i = 0; i < 200 && b.alive; i++) b.update(DT, level, level.enemies);
  ok(level.enemies.every(e => !e.alive), 'a full charge pierces a line of three grunts and drops all three',
    level.enemies.map(e => e.hp).join(','));
  ok(b.struck.length === 3 && b.hits === 6, 'each enemy is struck once, for its two HP', `${b.struck.length} struck, ${b.hits} hits`);
}
{
  const level = flat(80);
  const tank = new MiorEnemy({ type: 'power-suit', x: 450, y: FLOOR - 56, facing: 1 });
  level.enemies = [tank];
  const hp0 = tank.hp;
  const b = new ElectricBolt(300, FLOOR - HAND, 416, 0, { charged: 1 });
  for (let i = 0; i < 200 && b.alive; i++) b.update(DT, level, level.enemies);
  ok(hp0 - tank.hp === 5, 'a full charge takes 5 HP off a power suit in one pass', `${hp0} -> ${tank.hp}`);
}
{
  const level = flat(80);
  const wall = { ...level, solidAt: tx => tx >= 20, enemies: [] };
  const by = grunt(560);           // stands by the wall at x 640, well off the shot's line? same floor
  by.y = FLOOR - 40;
  const above = new MiorEnemy({ type: 'scout-drone', x: 590, y: FLOOR - HAND - 70, facing: 1 });
  wall.enemies = [above];
  const b = new ElectricBolt(300, FLOOR - HAND, 416, 0, { charged: 1 });
  FX.clearProjectileFx();
  for (let i = 0; i < 200 && b.alive; i++) b.update(DT, wall, wall.enemies);
  const ev = FX.drainProjectileEvents().map(e => e.name);
  ok(b.endedBy === 'wall' && ev.includes('bolt-charged-burst'), 'it detonates on the wall', b.endedBy);
  ok(!above.alive, 'the blast catches a drone it never touched', `hp ${above.hp}`);
}
{
  const level = flat(80);
  const g = new MiorEnemy({ type: 'riot-guard', x: 460, y: FLOOR - 40, facing: 1 });
  level.enemies = [g];
  const b = new ElectricBolt(300, FLOOR - HAND, 416, 0, { charged: 1 });
  for (let i = 0; i < 200 && b.alive; i++) b.update(DT, level, level.enemies);
  ok(!g.alive, 'from behind, a riot guard who turns on the first hit still takes the whole strike', `hp ${g.hp}`);
}
{
  const level = flat(80);
  const g = new MiorEnemy({ type: 'riot-guard', x: 460, y: FLOOR - 40, facing: -1 });
  level.enemies = [g];
  const hp0 = g.hp;
  const b = new ElectricBolt(300, FLOOR - HAND, 416, 0, { charged: 0.6 });
  for (let i = 0; i < 200 && b.alive; i++) b.update(DT, level, level.enemies);
  ok(b.endedBy === 'shield' && g.hp === hp0, 'a front block stops the shot on the shield', `${b.endedBy} hp ${g.hp}`);
}
{
  const level = flat(80);
  level.enemies = [grunt(400)];
  const b = new ElectricBolt(300, FLOOR - HAND, 320, 0);
  for (let i = 0; i < 200 && b.alive; i++) b.update(DT, level, level.enemies);
  ok(b.endedBy === 'enemy' && level.enemies[0].hp === 1, 'the normal bolt is unchanged: stops on the first enemy, 1 HP', b.endedBy);
}

sec('IT LOOKS DIFFERENT');
{
  const mk = () => { const t = { calls: 0, styles: new Set() }; return new Proxy(t, {
    get(o, k) { if (k in o) return o[k]; return () => { o.calls++; }; },
    set(o, k, v) { if (k === 'fillStyle') o.styles.add(v); o[k] = v; return true; } }); };
  const n = new ElectricBolt(100, 100, 320, 0), c = new ElectricBolt(100, 100, 416, 0, { charged: 1 });
  for (let i = 0; i < 6; i++) { n.update(DT, { solidAt: () => false }, []); c.update(DT, { solidAt: () => false }, []); }
  const a = mk(), z = mk(); n.draw(a); c.draw(z);
  ok(z.calls > a.calls * 3, 'the charged shot draws far more (orb, helix, bow shock, satellites, two ribbons)', `${a.calls} vs ${z.calls}`);
  ok([...FX.CHARGE_ACCENT ? Object.values(FX.CHARGE_ACCENT) : []].some(s => z.styles.has(s)) && !Object.values(FX.CHARGE_ACCENT).some(s => a.styles.has(s)),
    'it carries the gold accent the normal bolt never uses');
  const g = mk();
  FX.drawBoltCharge(g, 100, 100, 0.5, 1.2, { body: { x: 80, y: 60, w: 20, h: 70 }, dir: 1 });
  const g2 = mk();
  FX.drawBoltCharge(g2, 100, 100, 1, 1.2, { full: true, body: { x: 80, y: 60, w: 20, h: 70 }, dir: 1 });
  ok(g.calls > 200 && g2.calls > g.calls, 'the charge orb grows busier as it fills', `${g.calls} -> ${g2.calls}`);
  FX.clearProjectileFx();
  FX.chargeStart(0, 0); for (let i = 0; i < 30; i++) FX.chargeGather(0, 0, 0.8, DT, false);
  const cnt = FX.projectileFxCounts().sparks;
  FX.chargeFull(0, 0); FX.chargedMuzzle(0, 0, 0, 1);
  const ev = FX.drainProjectileEvents().map(e => e.name);
  ok(cnt >= 15, 'sparks are pulled into the orb while it charges', cnt);
  ok(['bolt-charge-start', 'bolt-charge-tick', 'bolt-charge-full', 'bolt-charged-fire'].every(x => ev.includes(x)), 'charge start, hum, full and fire all sound', [...new Set(ev)].join(' '));
  const pinkish = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); return r > 180 && b > 120 && g < 0.75 * b && b > g; };
  ok(![...Object.values(FX.BOLT_PALETTES.overcharge), ...Object.values(FX.CHARGE_ACCENT)].some(pinkish), 'no pink or magenta in the charged palettes');
}

console.log(`\ncharged_bolt: ${pass} passed, ${fail} failed`);
console.log(`RESULTS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
