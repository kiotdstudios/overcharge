// enemy_hit_fx.mjs - the enemy hit reaction (Diel 2026-12-27: "also remove the red box when hit, needs to
// be a better more dynamic hit animation/vfx"). No HP bar over enemies any more; a landed hit plays
// knock / lean / squash, a white pop into a flickering cyan tint, chroma ghosts, glitch bands, arcs,
// a spark star, a shock ring and shards (src_scroll/enemy-hit-fx.js).
import { Level, Player, step, flat } from './support/headless.mjs';
import { HIT_REACT, HIT_COLOURS, tickHitReact, clearHitReact, hitPose, applyHitPose, drawReactSprite, drawHitBurst } from '../src_scroll/enemy-hit-fx.js';
import { tintSilhouette, HP_BAR } from '../src_scroll/hit-fx.js';
import { MiorEnemy } from '../src_scroll/mior-enemies.js';
import { DrainEnemy, PatrolEnemy, ElectricBolt } from '../src_scroll/entities.js';
import { Enforcer, ENFORCER } from '../src_scroll/enforcer.js';
import { EliteOperative } from '../src_scroll/elite-operative.js';
import { SkySentry, WheelDrone } from '../src_scroll/city-drones.js';
import { CHARGE_ACCENT } from '../src_scroll/projectile-fx.js';

let pass = 0, fail = 0;
const ok = (c, m, d = '') => { if (c) { pass++; console.log(`  \u2713 ${m}${d !== '' ? ' - ' + d : ''}`); } else { fail++; console.log(`  \u2717 ${m}${d !== '' ? ' - ' + d : ''}`); } };
const sec = t => console.log(`\n[ ${t} ]`);
const DT = 1 / 60, FLOOR = 448;

function fakeCtx() {
  const calls = [];
  const state = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  return new Proxy(state, {
    get(t, k) { if (k === 'calls') return calls; if (k in t) return t[k]; return (...args) => calls.push({ op: k, args, fill: t.fillStyle, alpha: t.globalAlpha, comp: t.globalCompositeOperation }); },
    set(t, k, v) { t[k] = v; calls.push({ op: 'set:' + String(k), args: [v] }); return true; },
  });
}
const ops = (c, op) => c.calls.filter(x => x.op === op);
// pink / magenta: hue 285..345 with real saturation (the colour rule)
function pink(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.2) return false;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
  return h >= 285 && h <= 345;
}
const fills = c => [...new Set(c.calls.filter(x => x.op === 'fillRect').map(x => x.fill))];
const hero = x => ({ x, y: 400, w: 20, h: 48, cx: x + 10 });
const box = (o = {}) => ({ x: 200, y: 380, w: 24, h: 40, hp: 3, maxHp: 3, alive: true, ...o });

sec('tickHitReact: starts on an HP drop, aims away from the hero, times out');
{
  const e = box();
  tickHitReact(e, DT, hero(100));
  ok(!e._hr, 'first tick only records hp, no reaction');
  e.hp = 2; tickHitReact(e, DT, hero(100));
  ok(e._hr && e._hr.t === 0 && e._hr.dir === 1 && e._hr.power === 1, 'hero on the left: reaction starts, knock dir +1, power 1');
  const f = hero(400); e.hp = 1; tickHitReact(e, DT, f);
  ok(e._hr.dir === -1, 'hero on the right: knock dir -1');
  let n = 0; while (e._hr && n < 200) { tickHitReact(e, DT, f); n++; }
  ok(Math.abs(n * DT - HIT_REACT.DUR) <= DT * 1.01, 'a 1-hp hit lasts HIT_REACT.DUR', (n * DT).toFixed(3));
  const g = box({ hp: 6, maxHp: 6 }); tickHitReact(g, DT, hero(100)); g.hp = 1; tickHitReact(g, DT, hero(100));
  ok(g._hr.power === 3, 'a 5-hp drop (full charged bolt) clamps to power 3');
  n = 0; while (g._hr && n < 200) { tickHitReact(g, DT); n++; }
  ok(n * DT > HIT_REACT.DUR * 1.3, 'a heavy hit lasts 1.35x longer', (n * DT).toFixed(3));
  const k = box({ hp: 1 }); tickHitReact(k, DT, hero(100)); k.hp = 0; k.alive = false; tickHitReact(k, DT, hero(100));
  ok(k._hr && k._hr.kill, 'the killing blow plays a reaction too (kill flag)');
  const rw = box(); tickHitReact(rw, DT, hero(100)); rw.hp = 2; tickHitReact(rw, DT, hero(100)); rw.hp = 3; tickHitReact(rw, DT, hero(100));
  ok(!rw._hr, 'hp going back up (rewind / heal) clears the reaction');
  clearHitReact(k); ok(!k._hr && k._hrPrev === undefined, 'clearHitReact resets it');
}

sec('hitPose / applyHitPose: shove, lean, squash, jitter');
{
  const e = box(); tickHitReact(e, DT, hero(100)); e.hp = 2; tickHitReact(e, DT, hero(100));
  e._hr.t = 0.04; const q = hitPose(e);
  ok(q.ox > 0 && q.lean > 0, 'shoved and leaning away from the hero', `ox ${q.ox} lean ${q.lean.toFixed(3)}`);
  e._hr.t = 0.0; const q0 = hitPose(e);
  ok(q0.sx !== 1 && q0.sy !== 1 && Math.sign(q0.sx - 1) === -Math.sign(q0.sy - 1), 'squash/stretch: x and y move opposite ways', `${q0.sx.toFixed(2)} x ${q0.sy.toFixed(2)}`);
  e._hr.t = HIT_REACT.DUR * 0.95; const q1 = hitPose(e);
  ok(Math.abs(q1.ox) <= 1 && Math.abs(q1.sx - 1) < 0.02, 'settles back by the end', `ox ${q1.ox}`);
  e._hr.dir = -1; e._hr.t = 0.04; ok(hitPose(e).ox < 0, 'mirrors for a hit from the right');
  const c = fakeCtx(); ok(applyHitPose(c, e) && ops(c, 'translate').length === 1 && ops(c, 'transform').length === 1 && ops(c, 'scale').length === 1, 'applyHitPose: translate + shear + scale');
  const c2 = fakeCtx(); ok(applyHitPose(c2, box()) === null && c2.calls.length === 0, 'no reaction: touches nothing');
}

sec('drawReactSprite: plain when idle; white pop, chroma ghosts, glitch bands, cyan flicker when hit');
{
  const img = new Image(), e = box();
  let c = fakeCtx(); drawReactSprite(c, img, 1, 2, 64, 64, e);
  ok(ops(c, 'drawImage').length === 1 && ops(c, 'drawImage')[0].args[0] === img, 'no reaction: exactly one drawImage of the frame');
  e._whiteT = 0.05; c = fakeCtx(); drawReactSprite(c, img, 1, 2, 64, 64, e);
  ok(ops(c, 'drawImage').length === 2 && ops(c, 'drawImage')[1].args[0] === tintSilhouette(img, '#ffffff'), 'legacy _whiteT (no Level tick): white silhouette on top');
  e._whiteT = 0;
  tickHitReact(e, DT, hero(100)); e.hp = 2; tickHitReact(e, DT, hero(100));
  e._hr.t = 0.01; c = fakeCtx(); drawReactSprite(c, img, 1, 2, 64, 64, e);
  const di = ops(c, 'drawImage'), src = x => x.args[0];
  const W = tintSilhouette(img, '#ffffff'), CY = tintSilhouette(img, HIT_COLOURS.mid), OR = tintSilhouette(img, HIT_COLOURS.ember);
  ok(di.some(x => src(x) === CY) && di.some(x => src(x) === OR), 'chroma ghosts: cyan and orange silhouettes');
  const body = di.filter(x => src(x) === img);
  ok(body.length >= 6 && body.every(x => x.args.length === 9), 'sprite torn into source-rect bands', `${body.length} bands`);
  ok(body.some(x => x.args[5] !== 1), 'at least one band is shoved sideways');
  ok(di.filter(x => src(x) === W).length === body.length, 'white pop over every band');
  e._hr.t = 0.08; c = fakeCtx(); drawReactSprite(c, img, 1, 2, 64, 64, e);
  ok(!ops(c, 'drawImage').some(x => src(x) === W) && ops(c, 'drawImage').some(x => src(x) === tintSilhouette(img, HIT_COLOURS.hot) || src(x) === CY), 'after the pop: electric cyan tint');
  e._hr.t = 0.3; c = fakeCtx(); drawReactSprite(c, img, 1, 2, 64, 64, e);
  ok(ops(c, 'drawImage').length === 1, 'tail of the reaction: plain sprite again (pose and burst still run)');
  const h = box({ hp: 6, maxHp: 6 }); tickHitReact(h, DT, hero(100)); h.hp = 1; tickHitReact(h, DT, hero(100)); h._hr.t = 0.02;
  c = fakeCtx(); drawReactSprite(c, img, 0, 0, 64, 64, h);
  ok(ops(c, 'drawImage').some(x => src(x) === tintSilhouette(img, CHARGE_ACCENT.mid)), 'heavy hit: the warm ghost is charge gold');
  ok(ops(c, 'set:globalAlpha').length === 0 || c.globalAlpha === 1, 'alpha restored');
}

sec('drawHitBurst: spark star, ring, arcs, shards; no pink, no box');
{
  const e = box(); tickHitReact(e, DT, hero(100)); e.hp = 2; tickHitReact(e, DT, hero(100));
  let all = new Set(), n0 = 0;
  for (const t of [0, 0.02, 0.05, 0.1, 0.2, 0.3]) {
    e._hr.t = t; const c = fakeCtx(); drawHitBurst(c, e); fills(c).forEach(f => all.add(f));
    if (t === 0.02) n0 = ops(c, 'fillRect').length;
  }
  ok(n0 > 60, 'early frame is busy (star + ring + arcs + shards)', `${n0} rects`);
  ok(![...all].some(pink), 'no pink or magenta anywhere', [...all].join(' '));
  ok(![...all].includes(HP_BAR.BACK) && ![...all].includes(HP_BAR.FILL), 'no HP bar colours');
  e._hr.t = 0.02; let c = fakeCtx(); drawHitBurst(c, e);
  const star = ops(c, 'fillRect').filter(x => x.args[2] > 10 && x.args[3] <= 3);
  ok(star.length && star.every(x => x.args[0] < e.x && x.args[0] + x.args[2] > e.x), 'spark star sits on the hero-side edge');
  const late = fakeCtx(); e._hr.t = 0.33; drawHitBurst(late, e);
  ok(ops(late, 'fillRect').length < n0 / 3, 'it thins out toward the end');
  const h = box({ hp: 6, maxHp: 6 }); tickHitReact(h, DT, hero(100)); h.hp = 1; tickHitReact(h, DT, hero(100)); h._hr.t = 0.05;
  c = fakeCtx(); drawHitBurst(c, h);
  ok(fills(c).includes(CHARGE_ACCENT.mid), 'heavy hit adds gold overload arcs');
  ok(drawHitBurst(fakeCtx(), box()) === false, 'no reaction: draws nothing');
}

sec('Real enemies: damaged ones draw no bar; a hit plays the reaction through the Level');
{
  const mk = () => [
    new MiorEnemy({ type: 'security-grunt', x: 300, y: FLOOR - 40, facing: 1 }),
    new DrainEnemy({ x: 300, y: FLOOR - 24, patrolLeft: 0, patrolRight: 600 }),
    new PatrolEnemy({ x: 300, y: FLOOR - 26, patrolLeft: 0, patrolRight: 600 }),
    new SkySentry({ x: 300, y: 200, patrolLeft: 0, patrolRight: 600 }),
    new WheelDrone({ x: 300, y: FLOOR - 34, patrolLeft: 0, patrolRight: 600 }),
    new Enforcer({ x: 300, y: FLOOR - ENFORCER.H, patrolLeft: 0, patrolRight: 600 }),
    new EliteOperative({ x: 300, y: FLOOR - 48, patrolLeft: 0, patrolRight: 600 }),
  ];
  for (const en of mk()) {
    const name = en.constructor.name + (en.type ? ':' + en.type : '');
    if (!(en.maxHp > 1)) en.maxHp = en.hp = 3;
    tickHitReact(en, DT, hero(100));
    en.hp = en.maxHp - 1;
    let c = fakeCtx(); en.draw(c);
    const f = fills(c);
    ok(!f.some(x => x === HP_BAR.BACK || x === HP_BAR.FILL || x === '#1a0d0d' || x === '#e05d93' || x === '#24162f'), `${name}: damaged, no HP bar`);
    tickHitReact(en, DT, hero(100)); en._hr.t = 0.02;
    c = fakeCtx(); en.draw(c);
    ok(ops(c, 'transform').length >= 1 && ops(c, 'fillRect').length > 40, `${name}: hit reaction drawn (pose + burst)`);
    ok(!fills(c).filter(x => !f.includes(x)).some(pink), `${name}: the reaction adds no pink (enemy art aside)`);
  }
  const level = flat(60); const p = new Player(64, 418);
  level.enemies = [new MiorEnemy({ type: 'security-grunt', x: 400, y: FLOOR - 40, facing: -1 })];
  step(p, level);
  const g = level.enemies[0], snap = level.snapshot();
  g.hit(level, { x: p.cx }); step(p, level);
  ok(g._hr && g._hr.dir === 1 && g._hr.t === 0, 'Level.update starts the reaction the frame hp drops');
  ok(!Object.keys(level.snapshot().enemies[0]).some(k => k.startsWith('_hr')), 'reaction is cosmetic, not in snapshot');
  level.restore(snap);
  ok(!g._hr, 'restore clears it');
  const line = [400, 470].map(x => new MiorEnemy({ type: 'security-grunt', x, y: FLOOR - 40, facing: 1 }));
  level.enemies = line; step(p, level);
  const b = new ElectricBolt(320, FLOOR - 30, 416, 0, { charged: 1 });
  for (let i = 0; i < 60 && b.alive; i++) { b.update(DT, level, level.enemies); level.update(DT, p); }
  ok(line.every(e => e._hrN >= 1), 'a charged bolt through a line triggers a reaction on each enemy', line.map(e => e._hrN).join(','));
}

console.log(`\nenemy_hit_fx: ${pass} passed, ${fail} failed`);
console.log(`RESULTS: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
