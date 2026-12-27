// Hit VFX, part 1 (spec combat-movement-v2, task 8.5): preload, FX table, HP bar, white flash.
//   Section 1  A new Level requests every Enforcer frame at construction       Req 16.1
//   Section 2  FX table matches assets/fx/hit/ on disk; fxFrame / drawFx       Req 16.1, 16.9
//   Section 3  tickHpBar / drawHpBar: lag segment, fade-out, full HP hidden    Req 16.7
//   Section 4  drawWhiteFlash: headless-safe, one silhouette per image        Req 16.3, 16.8
//   Section 5  tintSilhouette; the Hero's hurt: white, then red silhouette, no box (task 10.7)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Level, Player, step, flat } from './support/headless.mjs';
import { Enforcer, ENFORCER, ENFORCER_ANIMS, enforcerFramePath } from '../src_scroll/enforcer.js';
import { DrainEnemy, PatrolEnemy } from '../src_scroll/entities.js';
import { SkySentry, WheelDrone } from '../src_scroll/city-drones.js';
import { FX, fxFramePath, fxFrame, fxDuration, drawFx, HP_BAR, tickHpBar, hpBarAlpha, drawHpBar,
         drawWhiteFlash, whiteSilhouette, tintSilhouette, drawTintFlash, WHITE_FLASH } from '../src_scroll/hit-fx.js';
import { TILE } from '../src_scroll/constants.js';

let count = 0;
const check = (condition, label) => { assert.ok(condition, label); count++; };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

// Fake 2D context: records each call with the fillStyle and globalAlpha in force.
function fakeCtx() {
  const calls = [];
  const state = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  return new Proxy(state, {
    get(t, k) {
      if (k === 'calls') return calls;
      if (k in t) return t[k];
      return (...args) => calls.push({ op: k, args, fill: t.fillStyle, alpha: t.globalAlpha, comp: t.globalCompositeOperation });
    },
    set(t, k, v) { t[k] = v; calls.push({ op: 'set:' + String(k), args: [v] }); return true; },
  });
}
const ops = (c, op) => c.calls.filter(x => x.op === op);

// ---------------------------------------------------------------------------
// Section 1: preload (Req 16.1). Count every Image src assignment from here on.
// No Enforcer frame has been requested yet in this process (enforcerFrames is lazy).
// ---------------------------------------------------------------------------
const requested = [];
{
  const Base = globalThis.Image;
  globalThis.Image = class extends Base {
    set src(v) { this._src = v; requested.push(v); }
    get src() { return this._src; }
  };
  const FLOOR = 14 * TILE;
  const def = cols => ({ cols, tiles: Array.from({ length: cols * 18 }, (_, i) => Math.floor(i / cols) >= 14 ? 16 : 0), playerStart: { x: 64, y: 418 } });
  new Level(def(40));
  check(!requested.some(s => s.startsWith('assets/sprites/enforcer/')), 'a level without an Enforcer requests no Enforcer frame');
  new Level({ ...def(40), enemies: [{ type: 'enforcer', x: 400, y: FLOOR - ENFORCER.H, patrolLeft: 300, patrolRight: 700 }] });
  const want = Object.entries(ENFORCER_ANIMS).flatMap(([a, s]) => Array.from({ length: s.frames }, (_, i) => enforcerFramePath(a, i)));
  const got = requested.filter(s => s.startsWith('assets/sprites/enforcer/'));
  check(want.every(s => got.includes(s)), `new Level with an Enforcer requested all ${want.length} ENFORCER_ANIMS frames`);
  check(got.length === want.length && new Set(got).size === want.length, 'each Enforcer frame requested exactly once');
  check(want.includes(enforcerFramePath('hit', 0)) && got.includes(enforcerFramePath('hit', 0)), 'the hit frames are among them (the old first-hit placeholder)');
  const before = requested.length;
  new Level({ ...def(40), enemies: [{ type: 'enforcer', x: 400, y: FLOOR - ENFORCER.H, patrolLeft: 300, patrolRight: 700 },
                                     { type: 'enforcer', x: 800, y: FLOOR - ENFORCER.H, patrolLeft: 700, patrolRight: 1000 }] });
  check(requested.slice(before).filter(s => s.startsWith('assets/sprites/enforcer/')).length === 0, 'a second level (2 Enforcers) reuses the cached frames');
  // City drones load their frames in the constructor already.
  const n0 = requested.length;
  new Level({ ...def(40), enemies: [{ type: 'wheel-drone', x: 200, y: FLOOR - 34, patrolLeft: 100, patrolRight: 400 }] });
  const drone = requested.slice(n0).filter(s => s.startsWith('assets/sprites/city-drones/wheel-drone/'));
  check(drone.length === 8, `a Wheel Drone level requested its 8 frames at construction (${drone.length})`);
  globalThis.Image = Base;
  // No Image at all (plain Node): preload is a no-op, never a throw.
  const saved = globalThis.Image;
  globalThis.Image = undefined;
  try {
    let threw = false;
    try { new Enforcer({ x: 0, y: 0, patrolLeft: 0, patrolRight: 100 }).preload(); } catch { threw = true; }
    check(!threw, 'preload without Image does not throw');
  } finally { globalThis.Image = saved; }
}

// ---------------------------------------------------------------------------
// Section 2: FX table vs the files on disk (frame counts, PNG canvas sizes).
// ---------------------------------------------------------------------------
{
  const pngSize = file => { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  check(JSON.stringify(Object.keys(FX).sort()) === JSON.stringify(['clang', 'defeat', 'impact-large', 'impact-small']), 'FX has the four effects');
  for (const [name, fx] of Object.entries(FX)) {
    const dir = path.join(ROOT, 'assets', 'fx', 'hit', name);
    const files = fs.readdirSync(dir).filter(f => /^frame_\d{3}\.png$/.test(f)).sort();
    check(files.length === fx.frames, `${name}: ${fx.frames} frames on disk (found ${files.length})`);
    check(files.every((f, i) => f === `frame_${String(i).padStart(3, '0')}.png`), `${name}: frames numbered from 000 with no gap`);
    check(files.every(f => JSON.stringify(pngSize(path.join(dir, f))) === JSON.stringify([fx.size, fx.size])), `${name}: every frame is ${fx.size}x${fx.size}`);
    check(fx.images?.length === fx.frames && fx.images.every((img, i) => img.src === fxFramePath(name, i)), `${name}: Images created at import with the right paths`);
  }
  check(fxDuration('impact-small') === 9 / 18 && fxDuration('defeat') === 9 / 16 && fxDuration('nope') === 0, 'fxDuration = frames / fps');
  check(fxFrame('impact-small', 0) === FX['impact-small'].images[0], 'fxFrame at t 0: first frame');
  check(fxFrame('impact-small', 0.49) === FX['impact-small'].images[8], 'fxFrame near the end: last frame');
  check(fxFrame('impact-small', 0.5) === null && fxFrame('impact-small', -0.01) === null, 'fxFrame outside [0, duration): null');
  const img = FX['impact-large'].images[0];
  img.naturalWidth = 0;
  try {
    check(fxFrame('impact-large', 0) === null, 'fxFrame of an unloaded frame: null');
    const c = fakeCtx();
    check(drawFx(c, 'impact-large', 50, 60, 0.01) === true, 'drawFx while unloaded still plays');
    check(ops(c, 'drawImage').length === 0 && ops(c, 'fillRect').length > 0, 'unloaded: code-drawn spark star, no image');
  } finally { img.naturalWidth = 64; }
  const c = fakeCtx();
  drawFx(c, 'clang', 50.4, 60.6, 0, { flip: true });
  check(ops(c, 'translate').some(t => t.args[0] === 50 && t.args[1] === 61), 'drawFx centred on the rounded contact point');
  check(ops(c, 'scale').some(s => s.args[0] === -1), 'drawFx flip mirrors it');
  check(JSON.stringify(ops(c, 'drawImage')[0].args.slice(1)) === JSON.stringify([-32, -32, 64, 64]), 'clang drawn 64x64 around the centre');
  check(c.calls.some(x => x.op === 'set:imageSmoothingEnabled' && x.args[0] === false), 'drawFx draws without smoothing');
  check(drawFx(fakeCtx(), 'clang', 0, 0, fxDuration('clang')) === false, 'drawFx reports finished after its last frame');
}

// ---------------------------------------------------------------------------
// Section 3: HP bar timers and drawing (Req 16.7).
// ---------------------------------------------------------------------------
{
  const DT = 1 / 60;
  const e = { x: 100, y: 200, w: 30, hp: 4, maxHp: 4, alive: true };
  tickHpBar(e, DT);
  check(e._hpShown === 4 && e._lastHitT === Infinity, 'first tick: lag at hp, never hit');
  check(drawHpBar(fakeCtx(), e) === false, 'full HP: no bar');
  e.hp = 3; tickHpBar(e, DT);
  check(e._lastHitT === 0 && e._hpShown === 4, 'hit detected from the HP drop: timer 0, lag still at the old hp');
  let c = fakeCtx(); drawHpBar(c, e);
  const r = ops(c, 'fillRect');
  check(r.length === 5 && r[4].fill === HP_BAR.LAG_FILL, 'just hit: five rectangles, the last is the white lag segment');
  check(JSON.stringify(r[4].args) === JSON.stringify([123, 190, 7, 3]), 'lag segment spans round(w*hp/max) .. round(w*shown/max)');
  for (let i = 0; i < 17; i++) tickHpBar(e, DT);
  check(e._hpShown > 3, `after 17 frames the lag is still draining (${e._hpShown.toFixed(3)})`);
  tickHpBar(e, DT);
  check(e._hpShown === 3, 'the lag segment reaches hp within 0.3 s (18 frames)');
  c = fakeCtx(); drawHpBar(c, e);
  check(ops(c, 'fillRect').length === 4 && !ops(c, 'fillRect').some(x => x.fill === HP_BAR.LAG_FILL), 'lag drained: no white segment');
  // Fade: alpha 1 up to 1.5 s after the hit, 0 by 1.8 s.
  const alphas = [];
  while (e._lastHitT < 1.9) { tickHpBar(e, DT); alphas.push([e._lastHitT, hpBarAlpha(e)]); }
  check(alphas.filter(([t]) => t <= 1.5).every(([, a]) => a === 1), 'bar alpha 1 until 1.5 s after the hit');
  check(alphas.filter(([t]) => t >= 1.8).every(([, a]) => a === 0), 'bar alpha 0 from 1.8 s');
  const mid = alphas.find(([t]) => t > 1.6 && t < 1.7);
  check(mid && mid[1] > 0 && mid[1] < 1, `bar fading at ${mid?.[0].toFixed(2)} s (alpha ${mid?.[1].toFixed(2)})`);
  check(alphas.every(([, a], i) => i === 0 || a <= alphas[i - 1][1]), 'alpha only falls');
  check(drawHpBar(fakeCtx(), e) === false, 'faded out: nothing drawn');
  c = fakeCtx(); e._lastHitT = 1.65; drawHpBar(c, e);
  check(ops(c, 'fillRect').every(x => Math.abs(x.alpha - 0.5) < 1e-9) && c.globalAlpha === 1, 'fading bar drawn at its alpha, ctx alpha restored');
  // A second hit shows the bar again; a rewind (hp up) clears the lag.
  e.hp = 2; tickHpBar(e, DT);
  check(hpBarAlpha(e) === 1 && e._hpShown === 3, 'second hit: bar back at full alpha, lag from the previous hp');
  e.hp = 4; tickHpBar(e, DT);
  check(e._hpShown === 4 && drawHpBar(fakeCtx(), e) === false, 'rewind to full HP: lag reset, no bar');
  e.hp = 0; e.alive = false; tickHpBar(e, DT);
  check(drawHpBar(fakeCtx(), e) === false, 'dead: no bar');
  // Pixel alignment: fractional positions round to whole pixels.
  c = fakeCtx(); drawHpBar(c, { x: 10.6, y: 50.4, w: 22, hp: 1, maxHp: 2, alive: true });
  check(ops(c, 'fillRect').every(x => x.args.every(Number.isInteger)), 'bar rectangles are pixel-aligned');

  // Real enemies: full HP draws no bar, damaged draws the shared bar 10 px above.
  const FLOOR = 14 * TILE;
  const mkAll = () => [
    new DrainEnemy({ x: 100, y: FLOOR - 24, patrolLeft: 0, patrolRight: 400 }),
    new PatrolEnemy({ x: 100, y: FLOOR - 26, patrolLeft: 0, patrolRight: 400 }),
    new SkySentry({ x: 100, y: 200, patrolLeft: 0, patrolRight: 400 }),
    new WheelDrone({ x: 100, y: FLOOR - 34, patrolLeft: 0, patrolRight: 400 }),
    new Enforcer({ x: 100, y: FLOOR - ENFORCER.H, patrolLeft: 0, patrolRight: 400 }),
  ];
  for (const en of mkAll()) {
    const name = en.constructor.name;
    c = fakeCtx(); en.draw(c);
    check(!ops(c, 'fillRect').some(x => x.fill === HP_BAR.BACK || x.fill === HP_BAR.BORDER), `${name} at full HP: no HP bar`);
    if (en.maxHp < 2) continue;
    en.hp = en.maxHp - 1;
    c = fakeCtx(); en.draw(c);
    const back = ops(c, 'fillRect').find(x => x.fill === HP_BAR.BACK);
    check(back && JSON.stringify(back.args) === JSON.stringify([Math.round(en.x), Math.round(en.y) - 10, Math.round(en.w), 3]), `${name} damaged: shared bar, width w, 3 px tall, 10 px above`);
  }

  // Through a real Level: Level.update ticks the bar; the timers stay out of snapshots.
  const level = new Level({ cols: 40, tiles: Array.from({ length: 40 * 18 }, (_, i) => Math.floor(i / 40) >= 14 ? 16 : 0), playerStart: { x: 64, y: 418 },
    enemies: [{ type: 'drain', x: 800, y: FLOOR - 24, patrolLeft: 760, patrolRight: 1000 }] });
  const p = new Player(64, 418);
  step(p, level);
  const d = level.enemies[0];
  check(d._hpShown === 2 && d._lastHitT === Infinity, 'Level.update ticks every enemy');
  d.hit(level);
  step(p, level);
  check(d.hp === 1 && d._lastHitT === 0 && d._hpShown === 2, 'hit seen by the next Level.update');
  const snap = level.snapshot().enemies[0];
  check(!Object.keys(snap).some(k => k.startsWith('_hp') || k === '_lastHitT'), 'HP bar timers are not in the checkpoint snapshot');
  for (let i = 0; i < 20; i++) step(p, level);
  level.restore(level.snapshot());
  check(d._hpShown === 1, 'restore leaves the cosmetic timers alone');
}

// ---------------------------------------------------------------------------
// Section 4: drawWhiteFlash (Req 16.3, 16.8).
// ---------------------------------------------------------------------------
{
  const mkImg = (w = 64) => { const i = new globalThis.Image(); i.naturalWidth = w; i.naturalHeight = w; return i; };
  // No canvas API at all: nothing drawn, nothing thrown.
  const savedDoc = globalThis.document;
  globalThis.document = undefined;
  try {
    let threw = false, drew;
    try { drew = drawWhiteFlash(fakeCtx(), mkImg(), 0, 0, 10, 10); } catch { threw = true; }
    check(!threw && drew === false, 'no canvas API: returns false, no throw');
  } finally { globalThis.document = savedDoc; }
  // Stubbed canvas API: count canvases and record the offscreen context.
  const made = [];
  const savedCreate = globalThis.document.createElement;
  globalThis.document.createElement = tag => {
    const g = fakeCtx();
    const canvas = { tag, width: 0, height: 0, getContext: () => g, g };
    made.push(canvas);
    return canvas;
  };
  try {
    const img = mkImg(128);
    const c = fakeCtx();
    check(drawWhiteFlash(c, img, -52, -100, 104, 104) === true, 'loaded image: drawn');
    check(made.length === 1 && made[0].tag === 'canvas' && made[0].width === 128 && made[0].height === 128, 'one offscreen canvas at the image size');
    const g = made[0].g;
    const di = ops(g, 'drawImage')[0], fr = ops(g, 'fillRect')[0];
    check(di.args[0] === img && fr.comp === 'source-in' && fr.fill === '#ffffff', 'silhouette: image, then a white fill with source-in');
    const out = ops(c, 'drawImage')[0];
    check(out.args[0] === made[0] && JSON.stringify(out.args.slice(1)) === JSON.stringify([-52, -100, 104, 104]), 'silhouette drawn at the caller rectangle in the caller transform');
    check(ops(c, 'save').length === 0 && ops(c, 'translate').length === 0 && ops(c, 'scale').length === 0, 'no transform of its own (works inside a mirrored context)');
    drawWhiteFlash(c, img, 0, 0, 10, 10, 0.5);
    check(made.length === 1 && whiteSilhouette(img) === made[0], 'cached: a second flash of the same image builds nothing');
    check(Math.abs(ops(c, 'drawImage')[1].alpha - 0.5) < 1e-9 && c.globalAlpha === 1, 'alpha applied, ctx alpha restored');
    const unloaded = mkImg(0);
    check(drawWhiteFlash(c, unloaded, 0, 0, 10, 10) === false && made.length === 1, 'unloaded image: nothing drawn, no cache built');
    unloaded.naturalWidth = 64; unloaded.naturalHeight = 64;
    check(drawWhiteFlash(c, unloaded, 0, 0, 10, 10) === true && made.length === 2, 'once it loads: its own silhouette is built');
    check(drawWhiteFlash(c, mkImg(), 0, 0, 10, 10, 0) === false, 'alpha 0: nothing drawn');
  } finally { globalThis.document.createElement = savedCreate; }
}

// ---------------------------------------------------------------------------
// Section 5 (task 10.7, Chief fix 1): tintSilhouette, and the Hero's hurt look.
// A landed hit draws the current frame as a white silhouette for WHITE_FLASH, then a
// red silhouette that flickers; no rectangle covers the sprite (the old 80x80 red box).
// ---------------------------------------------------------------------------
{
  const made = [];
  const savedCreate = globalThis.document.createElement;
  globalThis.document.createElement = tag => {
    const g = fakeCtx();
    const canvas = { tag, width: 0, height: 0, getContext: () => g, g };
    made.push(canvas);
    return canvas;
  };
  try {
    const img = new globalThis.Image(); img.naturalWidth = 128; img.naturalHeight = 128;
    const red = tintSilhouette(img, '#ff3344'), white = whiteSilhouette(img);
    check(red && white && red !== white && made.length === 2, 'tintSilhouette: one canvas per colour');
    check(tintSilhouette(img, '#ff3344') === red && whiteSilhouette(img) === white && made.length === 2, 'tintSilhouette: cached per (image, colour)');
    const fr = ops(red.g, 'fillRect')[0];
    check(fr.fill === '#ff3344' && fr.comp === 'source-in', 'tintSilhouette: the colour filled with source-in over the image');
    const c0 = fakeCtx();
    check(drawTintFlash(c0, img, 1, 2, 3, 4, '#ff3344', 0.5) === true && ops(c0, 'drawImage')[0].args[0] === red &&
      Math.abs(ops(c0, 'drawImage')[0].alpha - 0.5) < 1e-9 && c0.globalAlpha === 1, 'drawTintFlash: draws the cached silhouette at its alpha, alpha restored');

    const level = flat(40);
    const p = new Player(200, 418);
    p.giveEnergy(20);
    for (let i = 0; i < 10; i++) step(p, level, 1 / 60);
    const frameImg = p._sprites.currentFrame;
    const silOf = colour => made.find(m => m.g.calls.some(x => x.op === 'drawImage' && x.args[0] === frameImg) &&
      ops(m.g, 'fillRect').some(x => x.fill === colour));
    const covering = c => ops(c, 'fillRect').filter(x => x.args[2] >= 30 && x.args[3] >= 30);
    const r = p.receiveHit(level, { x: p.cx + 10, knockback: -300, kind: 'contact' });
    check(r === 'landed' && p._hurtWhiteT === WHITE_FLASH && WHITE_FLASH === 0.08, 'landed hit: 0.08 s opening flash armed');
    const c1 = fakeCtx();
    p.draw(c1);
    const w = silOf('#ffffff'), red0 = silOf('#ff3344');
    // Diel 2026-12-27: "the player itself should flash red" - the opening flash is red, not white.
    check(!!red0 && ops(c1, 'drawImage').some(x => x.args[0] === red0 && x.args[3] === 80 && x.args[4] === 80 && x.alpha >= 0.85),
      'first 0.08 s: the current frame is drawn as a strong red silhouette at the sprite rectangle');
    check(!w || !ops(c1, 'drawImage').some(x => x.args[0] === w), 'first 0.08 s: no white silhouette');
    check(covering(c1).length === 0, 'first 0.08 s: no rectangle covers the sprite');
    // After the white flash: the red tint, on for 1/30 s, off for 1/30 s.
    p._hurtWhiteT = 0;
    p._t = 0.001;
    const c2 = fakeCtx(); p.draw(c2);
    const rs = silOf('#ff3344');
    check(!!rs && ops(c2, 'drawImage').some(x => x.args[0] === rs), 'after the flash: a red-tinted silhouette of the frame');
    check(!w || !ops(c2, 'drawImage').some(x => x.args[0] === w), 'after the flash: no white silhouette');
    check(covering(c2).length === 0, 'after the flash: no rectangle covers the sprite');
    p._t = 1 / 30 + 0.001;
    const c3 = fakeCtx(); p.draw(c3);
    check(!ops(c3, 'drawImage').some(x => x.args[0] === rs) && covering(c3).length === 0, 'flicker off phase: sprite only');
    p._hurtFlash = 0;
    const c4 = fakeCtx(); p.draw(c4);
    check(ops(c4, 'drawImage').length >= 1 && !ops(c4, 'drawImage').some(x => x.args[0] === rs || (w && x.args[0] === w)), 'not hurt: no silhouette');
    check(p.events.some(e => e.name === 'hero-hurt'), 'the landed hit pushed hero-hurt for juice');
  } finally { globalThis.document.createElement = savedCreate; }
}

console.log(`RESULTS: ${count} passed, 0 failed`);
