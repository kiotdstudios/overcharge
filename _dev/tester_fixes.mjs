// tester_fixes.mjs - playtest notes, 2026-12-27:
//   1. "The targeting system: it's hard to hit enemies who are in the air or closer to the ground."
//      -> soft aim assist (player.js BOLT_AIM) + a 3 px bolt hit pad (entities.js BOLT_HIT_PAD)
//   2. "The blocking animation: the lightning only covers the lower half of the player."
//      -> GUARD sized to the drawn hero (~60 px), not the 30 px hitbox
//   3. "At the end of the combo change the uppercut to a small lightning shock that adds a
//      knockback to give the player some space to attack."
//      -> the third combo move is a shock burst (hero-combat.js SHOCK): hits everything close,
//         knocks it COMBO.PUSH px back, plays the discharge pose, draws a lightning burst
import { Player, Level, Input, held, step, flat } from './support/headless.mjs';
import { BOLT_AIM, GUARD, drawShock } from '../src_scroll/player.js';
import { BOLT_HIT_PAD } from '../src_scroll/entities.js';
import { COMBO, SHOCK, knockEnemy, canKnock } from '../src_scroll/hero-combat.js';
import { MiorEnemy } from '../src_scroll/mior-enemies.js';
import { HERO_PACKS, PlayerSprites, folderOf } from '../src_scroll/hero-sprites.js';
import { TILE } from '../src_scroll/constants.js';

let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log(`  \u2713 ${m}${d !== '' ? ' - ' + d : ''}`); } else { fail++; console.log(`  \u2717 FAIL: ${m}${d !== '' ? ' - ' + d : ''}`); } };
const sec = t => console.log(`\n[ ${t} ]`);
const DT = 1 / 60, FLOOR = 448, HAND = 46;

function hero(level = flat(80)) {
  level.enemies = level.enemies || [];
  const p = new Player(200, 418);
  p.setEnergyState(25, 0);
  held([]); for (let i = 0; i < 20; i++) step(p, level);
  return { p, level };
}
// Player-only frame: the bolts and knockbacks advance, the enemies' own AI does not.
const pstep = (p, level) => { p.update(DT, level); Input.update(); };
const tapL = (p, level, extra = []) => { held(['KeyL', ...extra]); pstep(p, level); held(extra); pstep(p, level); held([]); };
const fly = (p, level, n = 90) => { for (let i = 0; i < n; i++) pstep(p, level); };
const centre = e => { const b = e.hurtBox ? e.hurtBox() : e; return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
const mior = (type, x, y, o = {}) => { const e = new MiorEnemy({ type, x, y, facing: -1, ...o }); if (o.hp) e.hp = e.maxHp = o.hp; return e; };

sec('1. AIM ASSIST');
{
  const { p, level } = hero();
  tapL(p, level);
  ok(p._bolts.length === 1 && p._bolts[0].vy === 0 && p._bolts[0].vx > 0, 'no enemy: a level shot the way he faces');
  ok(!p._aimLock, 'no enemy: no lock-on tick');
}
{
  // a scout drone up and ahead: the level shot would pass under it
  const { p, level } = hero();
  const handY = p.y + p.h - HAND;
  const d = mior('scout-drone', p.cx + 200, handY - 120, { hp: 3 });
  level.enemies.push(d);
  ok(d.hurtBox().y + d.hurtBox().h < handY, 'the drone floats above hand height (a level shot misses it)');
  tapL(p, level);
  const b = p._bolts[0], c = centre(d), hx = p.cx + 18;
  const want = Math.atan2(c.y - handY, c.x - hx), got = Math.atan2(b.vy, b.vx);
  ok(b.vy < 0 && Math.abs(want - got) < 0.02, 'the shot bends up at the middle of the drone', `${got.toFixed(3)} vs ${want.toFixed(3)}`);
  ok(p._aimLock && Math.abs(p._aimLock.x - c.x) < 1e-6, 'a lock-on tick marks the target');
  fly(p, level);
  ok(d.hp === 2, 'the bolt hits the drone', `hp ${d.hp}`);
}
{
  // a short Drain on the floor ahead: under the chest-height shot
  const lv = flat(80);
  lv.enemies = [];
  const { p, level } = hero(lv);
  const handY = p.y + p.h - HAND;
  const dr = mior('pulse-unit', p.cx + 170, FLOOR - 26, { hp: 3 });
  level.enemies.push(dr);
  ok(dr.hurtBox().y > handY + 3, 'a low unit sits below hand height (a level shot flies over it)');
  tapL(p, level);
  ok(p._bolts[0].vy > 0, 'the shot dips toward it', p._bolts[0].vy.toFixed(1));
  fly(p, level);
  ok(dr.hp === 2, 'the bolt hits the low unit', `hp ${dr.hp}`);
}
{
  const { p, level } = hero();
  const back = mior('security-grunt', p.cx - 160, FLOOR - 40, { hp: 5 });
  const above = mior('scout-drone', p.cx + 10, p.y - 160, { hp: 3 });
  level.enemies.push(back, above);
  tapL(p, level);
  ok(p._bolts[0].vy === 0 && p._bolts[0].vx > 0, 'enemies behind him or straight overhead are outside the cone: plain shot');
}
{
  const { p, level } = hero();
  const handY = p.y + p.h - HAND;
  const d = mior('scout-drone', p.cx + 200, handY - 110, { hp: 3 });
  d._cloak = 1;
  level.enemies.push(d);
  tapL(p, level);
  ok(p._bolts[0].vy === 0, 'a cloaked sniper/drone (_cloak > 0.5) is never auto-targeted');
}
{
  // a solid column between the hero and a drone: no lock through walls
  const cols = 80, tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);
  const { p, level } = hero(new Level({ cols, tiles, playerStart: { x: 64, y: 418 } }));
  const handY = p.y + p.h - HAND;
  const wx = Math.floor((p.cx + 90) / TILE), wy = Math.floor((handY - 60) / TILE);
  for (let r = wy - 2; r <= wy + 1; r++) level.tiles[r * cols + wx] = 16;
  ok(level.solidAt(wx, wy), 'test wall placed');
  const d = mior('scout-drone', p.cx + 220, handY - 130, { hp: 3 });
  level.enemies.push(d);
  tapL(p, level);
  ok(p._bolts[0].vy === 0, 'no line of sight: the assist does not pick it');
}
{
  // holding up-forward still aims, and the assist works around that direction too
  const { p, level } = hero();
  const handY = p.y + p.h - HAND;
  const d = mior('combat-drone', p.cx + 150, handY - 190, { hp: 3 });
  level.enemies.push(d);
  tapL(p, level, ['ArrowUp', 'ArrowRight']);
  const b = p._bolts[0], c = centre(d);
  ok(Math.abs(Math.atan2(b.vy, b.vx) - Math.atan2(c.y - handY, c.x - (p.cx + 18))) < 0.03, 'up-right held: the diagonal bends onto the drone');
}
{
  const { p, level } = hero();
  held(['ArrowUp']);
  const [dx, dy] = p._boltAim(level, p.cx + 18, p.y + p.h - HAND);
  held([]);
  ok(Math.abs(dx - 0.7071) < 1e-9 && Math.abs(dy + 0.7071) < 1e-9, 'manual 8-way unchanged: up with no enemy is the up-forward diagonal', `${dx}, ${dy}`);
}
{
  // charged shot gets the same assist
  const { p, level } = hero();
  const handY = p.y + p.h - HAND;
  const d = mior('scout-drone', p.cx + 220, handY - 120, { hp: 9 });
  level.enemies.push(d);
  held(['KeyL']); for (let i = 0; i < 40; i++) pstep(p, level);
  p._bolts.length = 0; d.hp = 9;
  held([]); pstep(p, level);
  const b = p._bolts.find(x => x.charged > 0);
  ok(b && b.vy < 0, 'the charged release bends onto the drone too', b ? b.vy.toFixed(1) : 'no shot');
}
ok(BOLT_HIT_PAD === BOLT_AIM.HIT_PAD && BOLT_HIT_PAD > 0 && BOLT_HIT_PAD <= 4, `bolt hit pad ${BOLT_HIT_PAD} px`);
ok(BOLT_AIM.CONE > 0.5 && BOLT_AIM.CONE < 0.8 && BOLT_AIM.RANGE >= 360, `cone ${(BOLT_AIM.CONE * 180 / Math.PI).toFixed(0)} deg, range ${BOLT_AIM.RANGE} px`);

sec('2. BLOCK GUARD COVERS THE DRAWN HERO');
{
  // v7 block frames: opaque rows 26..125 of 128, drawn at 80 px with feet at row 124
  const scale = 80 / 128, top = (124 - 26) * scale;
  ok(GUARD.LIFT + GUARD.RY >= top - 3, `guard top ${GUARD.LIFT + GUARD.RY} px over the feet reaches the head (${top.toFixed(0)})`);
  ok(GUARD.LIFT - GUARD.RY <= 4, `guard bottom ${GUARD.LIFT - GUARD.RY} px over the feet reaches the ankles`);
  ok(GUARD.RY * 2 >= 56, `guard ${GUARD.RY * 2} px tall (was 34 on a 30 px hitbox)`);
}

sec('3. COMBO FINISHER SHOCK');
function comboRig(enemies) {
  const { p, level } = hero();
  level.enemies.push(...enemies);
  return { p, level };
}
function combo(p, level, frames = 120) {
  const evs = [];
  for (let f = 0; f < frames; f++) {
    p.events.length = 0;
    held([0, 20, 40].includes(f) ? ['KeyK'] : []); pstep(p, level);
    for (const e of p.events) evs.push({ f, ...e });
  }
  held([]);
  return evs;
}
{
  const g1 = mior('security-grunt', 222, FLOOR - 40, { hp: 20 });
  const g2 = mior('security-grunt', 262, FLOOR - 40, { hp: 20 });
  const { p, level } = comboRig([g1, g2]);
  const x1 = g1.x, x2 = g2.x;
  const evs = combo(p, level);
  const hits = evs.filter(e => e.name === 'hero-hit').map(e => e.move);
  ok(hits.join() === 'jab,cross,uppercut', 'K K K still fires jab, cross, finisher (id uppercut)', hits.join());
  const shock = evs.find(e => e.name === 'hero-shock');
  ok(shock && shock.hits === 2, 'hero-shock fired and struck both grunts', shock && shock.hits);
  ok(g1.hp === 17 && g2.hp === 19, 'jab and cross hit only the nearest; the shock hits both', `${g1.hp}, ${g2.hp}`);
  ok(g1.x - x1 === COMBO.PUSH && g2.x - x2 === COMBO.PUSH, `both knocked back ${COMBO.PUSH} px (MIOR units, which the old push ignored)`, `${g1.x - x1}, ${g2.x - x2}`);
  ok(g2.patrolRight >= g2.x + g2.w, 'patrol range grows so a knocked unit is never stuck outside its leash');
  ok(COMBO.PUSH >= 90, `knockback ${COMBO.PUSH} px (was 40)`);
}
{
  // knockback is spread over frames (a shove, not a teleport)
  const g = mior('security-grunt', 222, FLOOR - 40, { hp: 20 });
  const { p, level } = comboRig([g]);
  const xs = [];
  for (let f = 0; f < 80; f++) { held([0, 20, 40].includes(f) ? ['KeyK'] : []); pstep(p, level); xs.push(g.x); }
  held([]);
  const moves = xs.slice(1).map((x, i) => x - xs[i]).filter(d => d > 0);
  ok(moves.length >= 8 && Math.max(...moves) <= Math.ceil(SHOCK.KNOCK_SPEED * DT), `knocked over ${moves.length} frames, at most ${Math.max(...moves)} px a frame`);
  ok(xs.every(x => Number.isInteger(x)), 'every step lands on a whole px');
}
{
  // a drone hovering in front of his chest is struck too
  const d = mior('scout-drone', 222, FLOOR - 70, { hp: 20 });
  const { p, level } = comboRig([d]);
  const x0 = d.x;
  combo(p, level);
  ok(d.hp < 20 && d.x > x0, 'a drone in reach is shocked and knocked back', `hp ${d.hp}, dx ${d.x - x0}`);
}
{
  const t = mior('turret', 224, FLOOR - 36, { hp: 20 });
  const { p, level } = comboRig([t]);
  const x0 = t.x;
  combo(p, level);
  ok(t.hp < 20 && t.x === x0, 'a turret takes the shock but is bolted down', `hp ${t.hp}`);
  ok(!canKnock(mior('boss', 300, FLOOR - 104)), 'the boss is never knocked back');
}
{
  // a wall stops the knockback
  const cols = 80, tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);
  const level = new Level({ cols, tiles, playerStart: { x: 64, y: 418 } });
  for (let r = 10; r < 14; r++) level.tiles[r * cols + 9] = 16;   // x 288..320
  level.enemies = [];
  const g = mior('security-grunt', 240, FLOOR - 40, { hp: 20 });
  const moved = knockEnemy(g, 1, COMBO.PUSH, level);
  ok(moved < COMBO.PUSH && g.x + g.w <= 288, `knockEnemy stops at a wall (moved ${moved}, right edge ${g.x + g.w})`);
}
{
  // a ground unit is not knocked off a ledge
  const cols = 80, tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 && (i % cols) < 10 ? 16 : 0);
  const level = new Level({ cols, tiles, playerStart: { x: 64, y: 418 } });
  level.enemies = [];
  const g = mior('security-grunt', 260, FLOOR - 40, { hp: 20 });
  knockEnemy(g, 1, COMBO.PUSH, level);
  ok(g.x + g.w <= 320, `knockEnemy stops at the ledge (right edge ${g.x + g.w})`);
}
{
  // FX: drawn additive in cyan / white only, then gone after FX_TIME
  const calls = [], strokes = [];
  const state = { globalCompositeOperation: 'source-over', strokeStyle: '#000', globalAlpha: 1 };
  const ctx = new Proxy(state, {
    get(t, k) { if (k in t) return t[k]; return (...a) => { calls.push(k); if (k === 'stroke') strokes.push({ c: t.strokeStyle, comp: t.globalCompositeOperation }); }; },
    set(t, k, v) { t[k] = v; return true; },
  });
  const fx = { x: 240, y: 414, dir: 1, age: 0.05, seed: 3, targets: [{ x: 300, y: 414 }] };
  drawShock(ctx, fx);
  ok(strokes.length >= 3 && strokes.every(s => s.comp === 'lighter'), `shock draws ${strokes.length} additive strokes`);
  ok(strokes.every(s => ['#38B6FF', '#9FF6FF', '#FFFFFF'].includes(s.c)), 'hero lightning palette only (cyan, pale cyan, white)');
  strokes.length = 0; drawShock(ctx, { ...fx, age: SHOCK.FX_TIME }); ok(strokes.length === 0, 'nothing drawn after FX_TIME');
}
{
  // the finisher plays the two-handed discharge pose, inside its recovery
  const v7 = HERO_PACKS['hero-v7'];
  ok(folderOf(v7, 'uppercut') === 'discharge', 'v7 finisher reads the discharge folder');
  const sp = new PlayerSprites({ pack: 'hero-v7' });
  const a = sp.get('uppercut', 'east');
  ok(a.frames.length === 6 && a.frames[0].src.includes('/hero-v7/discharge/east/frame_000.png'), 'six discharge frames', a.frames[0].src);
  ok(a.frames.length / a.fps <= COMBO.RECOVERY.uppercut, `plays ${(a.frames.length / a.fps).toFixed(3)} s, within the ${COMBO.RECOVERY.uppercut} s recovery`);
  ok(sp.get('discharge', 'east').fps === v7.fps.discharge, 'SPACE discharge keeps its own fps');
  ok(folderOf(v7, 'jab') === 'jab' && folderOf(v7, 'cross') === 'cross', 'jab and cross art unchanged');
}

console.log(`\nRESULTS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
