// Enforcer drawing and feedback suite (spec .kiro/specs/enforcer-unit/, task 8.3).
//   Section 1  Animation choice per state (enforcerAnimFrame)       Req 8.5, 10.3, 10.8
//   Section 2  draw(ctx) on a fake 2D context: anchor, west mirror,
//              chosen frame, HP bar, glow, spark, save/restore      Req 7.8, 10.3
//   Section 3  Placeholder when the frames have not loaded          Req 10.6
//   Section 4  Real runs: stagger holds the last hit frame, death
//              plays once and then nothing is drawn                 Req 7.5, 10.8
//   Section 5  juice.observe emits the 4 Enforcer events once each
//              and clears them                                      Req 4.5, 5.3, 6.4
// The fake context records every call together with the fillStyle, globalAlpha and
// globalCompositeOperation in force at that moment.
import assert from 'node:assert/strict';
import { Level } from './support/headless.mjs';
import { Enforcer, ENFORCER, ENFORCER_ANIMS, enforcerAnimFrame, enforcerFrames } from '../src_scroll/enforcer.js';
import { createJuice } from '../src_scroll/juice.js';
import { TILE } from '../src_scroll/constants.js';
import { HP_BAR } from '../src_scroll/hit-fx.js';
import { mulberry32 } from './support/prng.mjs';
let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function fakeCtx() {
  const calls = [];
  const state = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k in t) return t[k];
      return (...args) => calls.push({ op: k, args, fill: t.fillStyle, alpha: t.globalAlpha, comp: t.globalCompositeOperation });
    },
    set(t, k, v) { t[k] = v; calls.push({ op: 'set:' + String(k), args: [v] }); return true; },
  });
  return ctx;
}
const ops = (c, op) => c.calls.filter(x => x.op === op);
const drawOf = e => { const c = fakeCtx(); e.draw(c); return c; };
// A bare Enforcer at x 100, y 200 (feet centre 115, 246), facing east, full HP, patrolling.
const mk = (o = {}) => Object.assign(new Enforcer({ x: 100, y: 200, patrolLeft: 0, patrolRight: 400 }), o);
const af = e => { const p = enforcerAnimFrame(e); return p && `${p.anim}:${p.frame}`; };

// A flat level (floor row 14) with a 2-tile wall at column 18 and an Enforcer at x 400 on
// the floor, facing east. The returned Player stands 35 px ahead of him, in sight.
const FLOOR_Y = 14 * TILE;
function rigWithWall() {
  const cols = 40;
  const tiles = Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0);
  tiles[12 * cols + 18] = 16; tiles[13 * cols + 18] = 16;
  const level = new Level({
    cols, tiles, playerStart: { x: 64, y: 418 },
    enemies: [{ type: 'enforcer', x: 400, y: FLOOR_Y - ENFORCER.H, patrolLeft: 300, patrolRight: 700 }],
  });
  const player = { x: 440, y: FLOOR_Y - 30, w: 20, h: 30, dead: false, get cx() { return this.x + this.w / 2; } };
  return { level, e: level.enemies[0], player };
}

// ---------------------------------------------------------------------------
// Section 1: animation choice per state (first match wins)
// ---------------------------------------------------------------------------
{
  check(af(mk()) === 'idle:0', 'patrol without moving: idle');
  check(af(mk({ _t: 0.5 })) === 'idle:3', 'idle loops on _t at 6 fps');
  check(af(mk({ _moved: true, _t: 0.26 })) === 'walk:2', 'patrol while moving: walk, 8 fps loop');
  check(af(mk({ _moved: true, _t: 0.76 })) === 'walk:0', 'walk wraps after 6 frames');
  check(af(mk({ mode: 'recover', _t: 0.5, _moved: true })) === 'idle:3', 'recover: idle even if _moved');
  check(af(mk({ mode: 'rush', _t: 1.0 })) === 'rush:6', 'rush: 14 fps loop on _t');
  check(af(mk({ mode: 'windup', modeT: 0.1 })) === 'windup:1', 'windup plays from modeT');
  check(af(mk({ mode: 'windup', modeT: 0.6 })) === 'windup:7', 'windup holds its last frame');
  check(af(mk({ mode: 'stagger', modeT: 0 })) === 'hit:0', 'stagger starts the hit clip');
  check(af(mk({ mode: 'stagger', modeT: 0.2 })) === 'hit:3', 'stagger plays the hit clip at 16 fps');
  check(af(mk({ mode: 'stagger', modeT: 1.19 })) === 'hit:5', 'stagger holds the last hit frame (Req 10.8)');
  check(af(mk({ _hitFlash: ENFORCER.HIT_FLASH })) === 'hit:0', 'hit flash starts the hit clip');
  check(af(mk({ mode: 'rush', _hitFlash: 0.1 })) === 'hit:2', 'hit flash beats rush');
  check(af(mk({ mode: 'stagger', modeT: 1.0, bashT: ENFORCER.BASH_TIME })) === 'bash:0', 'bash beats stagger (Req 8.5)');
  check(af(mk({ mode: 'rush', bashT: 0.01 })) === 'bash:7', 'bash ends on its last frame');
  check(af(mk({ alive: false, deathT: 0, bashT: 0.3 })) === 'death:0', 'dead beats bash');
  check(af(mk({ alive: false, deathT: 0.79 })) === 'death:7', 'death plays at 10 fps');
  const fading = enforcerAnimFrame(mk({ alive: false, deathT: 1.0 }));
  check(fading.anim === 'death' && fading.frame === 7 && Math.abs(fading.alpha - 0.5) < 1e-9, 'death holds frame 7 and fades over DEATH_HOLD');
  check(enforcerAnimFrame(mk({ alive: false, deathT: 0.5 })).alpha === 1, 'full alpha while the death clip plays');
  check(enforcerAnimFrame(mk({ alive: false, deathT: 1.25 })) === null, 'nothing chosen after the death hold');
  // Every choice names a real animation and a frame inside it.
  for (const st of [{}, { _moved: true }, { mode: 'rush' }, { mode: 'windup' }, { mode: 'stagger' }, { bashT: 0.2 }, { alive: false, deathT: 0.3 }]) {
    for (const t of [0, 0.37, 1.1, 7.9]) {
      const p = enforcerAnimFrame(mk({ ...st, _t: t, modeT: t }));
      assert.ok(ENFORCER_ANIMS[p.anim] && p.frame >= 0 && p.frame < ENFORCER_ANIMS[p.anim].frames, JSON.stringify({ st, t, p }));
    }
  }
  check(true, 'every chosen frame exists in ENFORCER_ANIMS');
}

// ---------------------------------------------------------------------------
// Section 2: draw(ctx) with loaded frames (the headless Image stub is complete, 64 wide)
// ---------------------------------------------------------------------------
const DEST = [-ENFORCER.DRAW_SIZE / 2 + ENFORCER.ART_OFFSET_X, -ENFORCER.DRAW_SIZE * ENFORCER.FEET_ANCHOR, ENFORCER.DRAW_SIZE, ENFORCER.DRAW_SIZE];
{
  let c = drawOf(mk());
  const di = ops(c, 'drawImage');
  check(di.length === 1 && di[0].args[0] === enforcerFrames('idle')[0], 'draws exactly the chosen frame image');
  check(JSON.stringify(di[0].args.slice(1)) === JSON.stringify(DEST), 'frame drawn at -52+ART_OFFSET_X, -DRAW_SIZE*FEET_ANCHOR, 104x104');
  check(ops(c, 'translate').some(x => x.args[0] === 115 && x.args[1] === 246), 'origin at his feet centre (round(cx), round(y+h))');
  check(ops(c, 'scale').length === 0, 'east: no mirror');
  check(c.calls.some(x => x.op === 'set:imageSmoothingEnabled' && x.args[0] === false), 'pixel art drawn without smoothing');
  check(ops(c, 'fillRect').length === 0, 'full HP: no HP bar');
  check(ops(c, 'save').length === ops(c, 'restore').length, 'save/restore balanced');

  // Sub-pixel position rounds to whole pixels.
  c = drawOf(mk({ x: 100.4, y: 200.6 }));
  check(ops(c, 'translate').some(x => x.args[0] === 115 && x.args[1] === 247), 'origin rounded to whole pixels');

  // West mirror: scale(-1,1) after the translate, before the image; same local rectangle.
  c = drawOf(mk({ facing: -1 }));
  const iT = c.calls.findIndex(x => x.op === 'translate'), iS = c.calls.findIndex(x => x.op === 'scale'), iD = c.calls.findIndex(x => x.op === 'drawImage');
  check(iS >= 0 && c.calls[iS].args[0] === -1 && c.calls[iS].args[1] === 1, 'west: scale(-1, 1)');
  check(iT < iS && iS < iD, 'west: mirror applied after the translate and before the image');
  check(JSON.stringify(c.calls[iD].args.slice(1)) === JSON.stringify(DEST), 'west: same local rectangle as east');
  check(ops(c, 'save').length === 1 && ops(c, 'restore').length === 1, 'west: the mirror is undone by restore');

  // The draw follows the chosen animation for each state.
  for (const [st, anim, frame] of [
    [{ mode: 'rush', _t: 1.0 }, 'rush', 6], [{ mode: 'windup', modeT: 0.6 }, 'windup', 7],
    [{ mode: 'stagger', modeT: 1.0 }, 'hit', 5], [{ bashT: 0.3 }, 'bash', 0], [{ _moved: true, _t: 0.26 }, 'walk', 2],
    [{ alive: false, deathT: 0.45, hp: 0 }, 'death', 4],
  ]) {
    const d = ops(drawOf(mk(st)), 'drawImage');
    assert.ok(d.length === 1 && d[0].args[0] === enforcerFrames(anim)[frame], `${anim}:${frame} drawn for ${JSON.stringify(st)}`);
  }
  check(true, 'draw uses the chosen animation frame for rush, windup, stagger, bash, walk and death');

  // HP bar only while alive and below max (Req 7.8). Since combat-movement-v2 task 8.5 it
  // is the shared drawHpBar (hit-fx.js): 1 px border, dark back, fill, 1 px highlight,
  // 10 px above the box, pixel-aligned (no lag segment here: the bar was never ticked).
  c = drawOf(mk({ hp: 2 }));
  const bars = ops(c, 'fillRect');
  check(bars.length === 4, 'below max HP: four bar rectangles (border, back, fill, highlight)');
  check(JSON.stringify(bars.map(b => b.args)) === JSON.stringify([[99, 189, 32, 5], [100, 190, 30, 3], [100, 190, 15, 3], [100, 190, 15, 1]]), 'bar at (x, y-10), width w, fill round(w*hp/maxHp), 1 px border');
  check(bars.map(b => b.fill).join() === [HP_BAR.BORDER, HP_BAR.BACK, HP_BAR.FILL, HP_BAR.SHINE].join(), 'bar colours are the shared HP_BAR colours');
  check(c.calls.lastIndexOf(c.calls.find(x => x.op === 'restore')) < c.calls.indexOf(bars[0]), 'bar drawn in world space, after restore');
  check(ops(drawOf(mk({ hp: 1 })), 'fillRect')[2].args[2] === 8, '1 HP: fill is a quarter of the width, rounded to whole pixels');
  check(ops(drawOf(mk({ hp: 4 })), 'fillRect').length === 0, '4 HP: no bar');
  check(ops(drawOf(mk({ alive: false, deathT: 0.1, hp: 0 })), 'fillRect').length === 0, 'dead: no bar');

  // Wind-up glow: two additive ellipses, composite restored.
  c = drawOf(mk({ mode: 'windup', modeT: 0.2, _t: 0.05 }));
  const ell = ops(c, 'ellipse');
  check(ell.length === 2 && ops(c, 'fill').every(f => f.comp === 'lighter'), 'wind-up: two additive glow ellipses');
  check(c.calls.filter(x => x.op === 'set:globalCompositeOperation').at(-1).args[0] === 'source-over', 'wind-up: composite reset to source-over');
  check(ops(drawOf(mk()), 'ellipse').length === 0, 'no glow outside wind-up');

  // Hit flash (combat-movement-v2 task 8.6, Req 16.3): no alpha flicker any more. The frame is
  // drawn at full alpha, then again as a white silhouette (same rectangle) while _whiteT > 0.
  // Was: 'hit flash: image drawn at reduced alpha' (flash.alpha < 1).
  const noFlicker = ops(drawOf(mk({ _hitFlash: 0.2, _t: 0.1 })), 'drawImage');
  check(noFlicker.length === 1 && noFlicker[0].alpha === 1, 'hit clip without _whiteT: one image at full alpha, no flicker');
  const white = ops(drawOf(mk({ _hitFlash: 0.2, _whiteT: 0.05, _t: 0.1 })), 'drawImage');
  check(white.length === 2 && white[0].alpha === 1 && white[1].args[0] !== white[0].args[0] &&
    JSON.stringify(white[1].args.slice(1)) === JSON.stringify(DEST), 'hit flash: frame then its white silhouette in the same rectangle');
  // Death fade: the held last frame is drawn at the fade alpha.
  const fade = ops(drawOf(mk({ alive: false, deathT: 1.0, hp: 0 })), 'drawImage')[0];
  check(fade.args[0] === enforcerFrames('death')[7] && Math.abs(fade.alpha - 0.5) < 1e-9, 'death hold: last frame drawn fading');

  // Block spark while blockFxT > 0: three rectangles inside the save/restore.
  c = drawOf(mk({ blockFxT: ENFORCER.BLOCK_FX_TIME }));
  check(ops(c, 'fillRect').length === 3, 'block spark: three rectangles while blockFxT > 0');
  check(ops(drawOf(mk({ blockFxT: 0 })), 'fillRect').length === 0, 'no spark once blockFxT is 0');

  // Past the death hold nothing is drawn at all.
  check(drawOf(mk({ alive: false, deathT: 2, hp: 0 })).calls.length === 0, 'after the death hold: no draw calls');
}

// ---------------------------------------------------------------------------
// Section 3: placeholder when the frames have not loaded (Req 10.6)
// The frame Images are cached in a module Map, so mark them unloaded here and put them
// back afterwards; other sections keep seeing loaded frames.
// ---------------------------------------------------------------------------
{
  const imgs = enforcerFrames('idle');
  const saved = imgs.map(i => [i.complete, i.naturalWidth]);
  for (const img of imgs) { img.complete = false; img.naturalWidth = 0; }
  try {
    let c = drawOf(mk());
    const ph = ops(c, 'fillRect');
    check(ops(c, 'drawImage').length === 0, 'unloaded frame: no drawImage');
    check(JSON.stringify(ph.map(x => x.args)) === JSON.stringify([[-15, -46, 30, 46], [10, -46, 5, 46]]), 'placeholder box 30x46 on his feet plus a 5 px stripe on the +x side');
    check(ph[0].fill === '#3b3a44' && ph[1].fill === '#e0303a', 'placeholder dark grey, stripe red');
    check(ops(c, 'scale').length === 0, 'east placeholder: stripe on the east side, no mirror');
    c = drawOf(mk({ facing: -1 }));
    const iS = c.calls.findIndex(x => x.op === 'scale'), iF = c.calls.findIndex(x => x.op === 'fillRect');
    check(iS >= 0 && iS < iF && c.calls[iS].args[0] === -1, 'west placeholder: drawn mirrored, so the stripe is on the west side');
    check(ops(c, 'save').length === ops(c, 'restore').length, 'placeholder: save/restore balanced');
    // naturalWidth 0 alone (a broken image that reports complete) also gives the placeholder.
    for (const img of imgs) img.complete = true;
    check(ops(drawOf(mk()), 'drawImage').length === 0, 'complete but 0 wide: placeholder');
  } finally {
    imgs.forEach((img, i) => { [img.complete, img.naturalWidth] = saved[i]; });
  }
  check(ops(drawOf(mk()), 'drawImage').length === 1, 'loaded again: the frame is drawn');
}

// ---------------------------------------------------------------------------
// Section 4: real runs through update()
// ---------------------------------------------------------------------------
{
  // Stagger: rush into the wall, then the hit clip plays 0..5 and holds 5 until patrol.
  const { level, e, player } = rigWithWall();
  let frames = 0;
  while (e.mode !== 'stagger' && frames++ < 300) e.update(1 / 60, level, player);
  check(e.mode === 'stagger', `real run: rush into the wall ends in stagger (${frames} frames)`);
  const seen = [];
  while (e.mode === 'stagger' && frames++ < 600) {
    const p = enforcerAnimFrame(e);
    assert.equal(p.anim, 'hit', 'stagger draws the hit clip');
    seen.push(p.frame);
    e.update(1 / 60, level, player);
  }
  check(seen.every((f, i) => i === 0 || f >= seen[i - 1]), 'stagger: hit frames never go backwards');
  check([0, 1, 2, 3, 4, 5].every(f => seen.includes(f)), 'stagger: all 6 hit frames shown');
  const held = seen.filter(f => f === 5).length / 60;
  check(held > 0.8 && seen.at(-1) === 5, `stagger: last hit frame held to the end (${held.toFixed(2)} s)`);
  check(e.mode === 'patrol', 'stagger ends in patrol');
}
{
  // Death: four no-source hits kill him; the clip plays once, fades, then nothing is drawn.
  const { level, e } = rigWithWall();
  for (let i = 0; i < 4; i++) e.hit(level, null);
  check(!e.alive && e.deathT === 0, 'four hits kill him (deathT 0)');
  const picks = [], callCounts = [];
  for (let i = 0; i < 120; i++) {
    picks.push(enforcerAnimFrame(e));
    callCounts.push(drawOf(e).calls.length);
    e.update(1 / 60, level, null);
  }
  const firstNull = picks.findIndex(p => p === null);
  check(firstNull > 0, 'death: drawing stops');
  const live = picks.slice(0, firstNull);
  check(live.every(p => p.anim === 'death'), 'death: only the death clip before it stops');
  check(live.every((p, i) => i === 0 || p.frame >= live[i - 1].frame), 'death: frames never go backwards (plays once)');
  check(Array.from({ length: 8 }, (_, f) => f).every(f => live.some(p => p.frame === f)), 'death: all 8 frames shown');
  check(live.every((p, i) => i === 0 || p.alpha <= live[i - 1].alpha), 'death: alpha only falls');
  const stopT = firstNull / 60, wantT = ENFORCER_ANIMS.death.frames / ENFORCER_ANIMS.death.fps + ENFORCER.DEATH_HOLD;
  check(Math.abs(stopT - wantT) <= 2 / 60, `death: stops after the clip plus DEATH_HOLD (${stopT.toFixed(3)} s, want ${wantT} s)`);
  check(picks.slice(firstNull).every(p => p === null) && callCounts.slice(firstNull).every(n => n === 0), 'death: no draw calls on any later frame');
  check(callCounts.slice(0, firstNull).every(n => n > 0), 'death: drawn on every frame until it stops');
}

// ---------------------------------------------------------------------------
// Section 5: juice.observe drains the Enforcer's events (Req 4.5, 5.3, 6.4)
// The four events come from the real paths: a blocked front hit, a wind-up on sight,
// a rush into a wall, and a contact bash.
// ---------------------------------------------------------------------------
const NAMES = ['enforcer-block', 'enforcer-windup', 'enforcer-impact', 'enforcer-bash'];
function fourEvents() {
  const { level, e, player } = rigWithWall();
  e.update(1 / 60, level, null); // land on the floor, nobody in sight
  e.events.length = 0;
  check(e.hit(level, { x: e.cx + 40, dirX: 0 }) === 'blocked', 'front melee in patrol is blocked');
  let n = 0;
  while (e.mode !== 'stagger' && n++ < 300) e.update(1 / 60, level, player);
  const bashed = { x: e.x + 5, y: e.y + 10, w: 20, h: 30, stuns: 0, get cx() { return this.x + this.w / 2; }, stun() { this.stuns++; }, scatter() {} };
  e.tryContact(bashed, level);
  check(bashed.stuns === 1, 'contact stuns the Player once');
  return { level, e };
}
// A plain Player for observe(): on the ground, nothing else going on.
const calmPlayer = { x: 64, y: 418, w: 20, h: 30, grounded: true, vy: 0, vx: 0, _hurtFlash: 0 };
function observeOnce(juice, level) {
  const got = [];
  const off = juice.on((name, data) => got.push({ name, data }));
  juice.observe(calmPlayer, level, 1 / 60);
  off();
  return got;
}
for (const enabled of [true, false]) {
  const tag = enabled ? 'juice on' : 'juice off';
  const { level, e } = fourEvents();
  check(JSON.stringify(e.events.map(ev => ev.name)) === JSON.stringify(NAMES), `${tag}: the real paths queue block, windup, impact, bash`);
  const queued = e.events.map(ev => ({ ...ev }));
  const juice = createJuice({ rng: mulberry32(7), enabled });
  const got = observeOnce(juice, level);
  for (const name of NAMES) check(got.filter(g => g.name === name).length === 1, `${tag}: ${name} emitted exactly once`);
  check(got.length === 4, `${tag}: nothing else emitted (${got.map(g => g.name).join(', ')})`);
  check(got.every((g, i) => g.data.x === queued[i].x && g.data.y === queued[i].y), `${tag}: event data passed through (x, y)`);
  check(Array.isArray(e.events) && e.events.length === 0, `${tag}: events cleared after observe`);
  check(observeOnce(juice, level).length === 0, `${tag}: a second observe emits nothing`);
  if (enabled) check(juice.particleCount > 0 && juice.shakeAmplitude > 0, 'juice on: sparks/dust added and the camera shakes');
  else check(juice.particleCount === 0 && juice.shakeAmplitude === 0, 'juice off: no particles and no shake');
}
{
  // Each event's own effect, one event at a time (juice on).
  const { level, e } = fourEvents();
  const queued = e.events.splice(0);
  const effect = name => {
    const juice = createJuice({ rng: mulberry32(11) });
    juice.observe(calmPlayer, level, 1 / 60); // first observe sets up its memory, no events yet
    e.events.push({ ...queued.find(ev => ev.name === name) });
    const got = observeOnce(juice, level);
    return { got: got.map(g => g.name), particles: juice.particleCount, shake: juice.shakeAmplitude };
  };
  const block = effect('enforcer-block'), impact = effect('enforcer-impact'), bash = effect('enforcer-bash'), windup = effect('enforcer-windup');
  check(block.got.join() === 'enforcer-block' && block.particles > 0 && block.shake === 0, 'block: sparks, no shake');
  check(impact.got.join() === 'enforcer-impact' && impact.particles > 0 && Math.abs(impact.shake - 1.5) < 1e-9, 'impact: sparks and shake 1.5');
  check(bash.got.join() === 'enforcer-bash' && bash.particles > 0 && bash.shake === 0, 'bash: dust, no shake');
  check(windup.got.join() === 'enforcer-windup' && windup.particles === 0 && windup.shake === 0, 'windup: sound event only');
  check(e.events.length === 0, 'single-event observes clear the list too');
}

console.log(`RESULTS: ${count} passed, 0 failed`);
