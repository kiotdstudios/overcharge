// enemy-hit-fx.js - the enemy hit reaction (Diel 2026-12-27: "remove the red box when hit, needs to be
// a better more dynamic hit animation/vfx"). It replaced the enemy HP bars: damage now reads on the
// body itself.
//
//   tickHitReact(e, dt, player)  Level.update, every enemy, every frame. Starts a reaction the frame
//                                e.hp drops (any source: bolt, charged bolt, combo), so no enemy's
//                                hit() has to know about it. Cosmetic: not in Level.snapshot.
//   applyHitPose(ctx, e)         inside the enemy's draw, after the translate to its anchor and before
//                                the facing mirror: knock-back shove, rock-back lean, squash/stretch
//                                spring and a short jitter.
//   drawReactSprite(ctx, img, dx, dy, dw, dh, e)
//                                draws the frame in place of ctx.drawImage: cyan/orange chroma ghosts,
//                                the sprite torn into glitch bands, a 3-frame white pop, then a
//                                flickering cyan electric tint. No reaction: one plain drawImage (plus
//                                the legacy white silhouette while _whiteT > 0).
//   drawHitBurst(ctx, e)         world space, after the body: contact flash and spark star, arcs
//                                crawling over the body, scan-glitch bars, a shock ring and ballistic
//                                shards thrown away from the hero. Charged hits add gold.
// Colours: cyan family + KIOTD orange + charge gold. No pink, no red box.
import { hash01, jagged, discGlow, pixLine, CHARGE_ACCENT } from './projectile-fx.js';
import { tintSilhouette } from './hit-fx.js';

export const HIT_REACT = Object.freeze({
  DUR: 0.36,     // the whole reaction (x1.35 for a heavy hit)
  WHITE: 0.05,   // solid white pop
  TINT: 0.22,    // cyan electric tint + chroma split
  GLITCH: 0.13,  // sprite torn into offset bands
  KNOCK: 6,      // px shove away from the hero at power 1
  LEAN: 0.12,    // rock-back shear
  SQUASH: 0.2,   // squash/stretch spring amplitude
  SHAKE: 2,      // px jitter
  CHROMA: 3,     // px chroma ghost split
  SHARDS: 9,
  ARCS: 3,
});
export const HIT_COLOURS = Object.freeze({ core: '#ffffff', hot: '#e6fdff', mid: '#6ff0ff', deep: '#2f63ff', ember: '#ff6b00' });
const C = HIT_COLOURS, G = CHARGE_ACCENT;

const durOf = r => HIT_REACT.DUR * (r.power > 1 ? 1.35 : 1);

export function tickHitReact(e, dt, player) {
  if (!e || typeof e.hp !== 'number') return;
  if (e._hrPrev === undefined || e.hp > e._hrPrev) {   // first tick, or a rewind / heal: no reaction
    if (e._hrPrev !== undefined) e._hr = null;
    e._hrPrev = e.hp; return;
  }
  if (e.hp < e._hrPrev) {
    const drop = e._hrPrev - e.hp, ecx = e.x + (e.w || 0) / 2;
    const hx = player ? (Number.isFinite(player.cx) ? player.cx : player.x + (player.w || 0) / 2) : NaN;
    const dir = Number.isFinite(hx) ? (ecx >= hx ? 1 : -1) : (e.facing > 0 ? -1 : 1);
    e._hrN = ((e._hrN || 0) + 1) | 0;
    e._hr = { t: 0, dir, power: Math.min(3, drop), seed: (e._hrN * 7919 + Math.round(e.x)) | 0, kill: !e.alive };
  } else if (e._hr) {
    e._hr.t += dt;
    if (e._hr.t >= durOf(e._hr)) e._hr = null;
  }
  e._hrPrev = e.hp;
}
export function clearHitReact(e) { if (e) { e._hr = null; e._hrPrev = undefined; } }
export function hitReactActive(e) { return !!(e && e._hr); }

// Offsets for the body this frame, or null when there is no reaction.
export function hitPose(e) {
  const r = e && e._hr;
  if (!r) return null;
  const T = HIT_REACT, t = r.t, d = durOf(r), p = 0.75 + 0.3 * r.power;
  const out = t < 0.035 ? t / 0.035 : Math.max(0, 1 - (t - 0.035) / (d * 0.75)) ** 2;
  const sq = T.SQUASH * p * Math.exp(-t * 13) * Math.cos(t * 40);
  const sh = t < 0.15 ? T.SHAKE * p * (1 - t / 0.15) : 0, f = Math.floor(t * 60);
  return {
    ox: Math.round(r.dir * T.KNOCK * p * out + (sh ? (hash01(r.seed, f) - 0.5) * 2 * sh : 0)),
    oy: sh ? Math.round((hash01(r.seed + 5, f) - 0.5) * sh) : 0,
    lean: r.dir * T.LEAN * p * out,
    sx: 1 + sq, sy: 1 - sq,
  };
}
export function applyHitPose(ctx, e) {
  const q = hitPose(e);
  if (!q) return null;
  ctx.translate(q.ox, q.oy);
  if (q.lean) ctx.transform(1, 0, -q.lean, 1, 0, 0);   // top of the body rocks away from the hero
  ctx.scale(q.sx, q.sy);
  return q;
}

// The sprite (or one of its silhouettes, same size) torn into horizontal bands.
function blitBands(ctx, src, img, dx, dy, dw, dh, bands) {
  if (!bands) { ctx.drawImage(src, dx, dy, dw, dh); return; }
  const sw = img.naturalWidth, sh = img.naturalHeight || sw;
  for (const b of bands) ctx.drawImage(src, 0, b.sy, sw, b.sh, dx + b.off, dy + b.sy * dh / sh, dw, b.sh * dh / sh);
}
function bandsOf(r, img) {
  const sh = img.naturalHeight || img.naturalWidth;
  if (!(sh > 0)) return null;
  const tick = Math.floor(r.t * 36), n = 6 + r.power, out = [];
  let y = 0;
  for (let i = 0; i < n && y < sh; i++) {
    const h = i === n - 1 ? sh - y : Math.max(1, Math.round(sh * (0.06 + 0.22 * hash01(r.seed + i, tick))));
    const torn = hash01(r.seed + i * 3, tick + 11) > 0.55;
    const off = torn ? Math.round((hash01(r.seed + i * 7, tick) - 0.5) * 2 * (3 + 2 * r.power)) : 0;
    out.push({ sy: y, sh: Math.min(h, sh - y), off });
    y += h;
  }
  return out;
}
function tint(ctx, img, colour, a, fn) {
  if (!(a > 0)) return;
  const sil = tintSilhouette(img, colour);
  if (!sil) return;
  const prev = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = prev * Math.min(1, a);
  fn(sil);
  ctx.globalAlpha = prev;
}

export function drawReactSprite(ctx, img, dx, dy, dw, dh, e) {
  const r = e && e._hr;
  if (!r) {
    ctx.drawImage(img, dx, dy, dw, dh);
    if (e && e._whiteT > 0) tint(ctx, img, '#ffffff', 1, s => ctx.drawImage(s, dx, dy, dw, dh));
    return false;
  }
  const T = HIT_REACT, t = r.t, heavy = r.power > 1;
  const bands = t < T.GLITCH * (heavy ? 1.4 : 1) ? bandsOf(r, img) : null;
  const tintEnd = T.TINT * (heavy ? 1.4 : 1);
  if (t < tintEnd) {
    const k = 1 - t / tintEnd, off = Math.max(1, Math.round(T.CHROMA * (0.7 + 0.3 * r.power) * k));
    tint(ctx, img, C.mid, 0.7 * k, s => blitBands(ctx, s, img, dx - off, dy, dw, dh, bands));
    tint(ctx, img, heavy ? G.mid : C.ember, 0.55 * k, s => blitBands(ctx, s, img, dx + off, dy, dw, dh, bands));
  }
  blitBands(ctx, img, img, dx, dy, dw, dh, bands);
  if (t < T.WHITE * (heavy ? 1.6 : 1)) {
    tint(ctx, img, '#ffffff', 1, s => blitBands(ctx, s, img, dx, dy, dw, dh, bands));
  } else if (t < tintEnd) {
    const on = Math.floor(t * 30) % 2 === 0, k = 1 - (t - T.WHITE) / (tintEnd - T.WHITE);
    tint(ctx, img, on ? C.hot : C.mid, (on ? 0.8 : 0.35) * k, s => blitBands(ctx, s, img, dx, dy, dw, dh, bands));
  }
  return true;
}

export function drawHitBurst(ctx, e) {
  const r = e && e._hr;
  if (!r) return false;
  const T = HIT_REACT, t = r.t, p = r.power, heavy = p > 1, d = durOf(r), k = t / d, fade = 1 - k;
  const w = e.w || 16, h = e.h || 16, bx = e.x, by = e.y;
  const hx = Math.round(r.dir > 0 ? bx : bx + w), hy = Math.round(by + h * 0.35), away = r.dir > 0 ? 0 : Math.PI;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'lighter';

  // contact flash + spark star (grows for 2 frames, then collapses)
  if (t < 0.12) discGlow(ctx, hx, hy, (8 + 5 * p) * (1 - t / 0.12) + 3, heavy ? G.mid : C.mid, 0.2);   // round, never a box
  if (t < 0.15) {
    const g = t < 0.03 ? t / 0.03 : 1 - (t - 0.03) / 0.12, L = Math.max(1, Math.round((9 + 6 * p) * g)), D = Math.round(L * 0.6);
    ctx.globalAlpha = 1;
    ctx.fillStyle = heavy ? G.mid : C.mid;
    ctx.fillRect(hx - L, hy - 1, L * 2 + 1, 3); ctx.fillRect(hx - 1, hy - L, 3, L * 2 + 1);
    pixLine(ctx, hx - D, hy - D, hx + D, hy + D, 1); pixLine(ctx, hx - D, hy + D, hx + D, hy - D, 1);
    ctx.fillStyle = C.core;
    ctx.fillRect(hx - L, hy, L * 2 + 1, 1); ctx.fillRect(hx, hy - L, 1, L * 2 + 1);
    ctx.fillRect(hx - 2, hy - 2, 5, 5);
  }

  // shock ring off the contact point
  if (t < 0.22) {
    const rr = 4 + 70 * t * (0.8 + 0.2 * p), n = 16;
    ctx.globalAlpha = 0.9 * (1 - t / 0.22);
    ctx.fillStyle = heavy ? G.hot : C.hot;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      ctx.fillRect(Math.round(hx + Math.cos(a) * rr) - 1, Math.round(hy + Math.sin(a) * rr * 0.8) - 1, 2, 2);
    }
  }

  // arcs crawling over the body
  const arcs = T.ARCS + Math.round(p) + (r.kill ? 2 : 0);
  for (let i = 0; i < arcs; i++) {
    if (hash01(r.seed + i * 13, Math.floor(t * 24)) < 0.25 * k) continue;   // thins out as it fades
    const sx = bx + w * (0.15 + 0.7 * hash01(r.seed + i, Math.floor(t * 12)));
    const sy = by + h * (0.1 + 0.8 * hash01(r.seed + i + 40, Math.floor(t * 12)));
    const a = hash01(r.seed + i + 80, Math.floor(t * 12)) * Math.PI * 2, len = 6 + (w + h) * 0.18 * hash01(r.seed + i + 9, 3);
    ctx.globalAlpha = 0.9 * fade;
    ctx.fillStyle = C.deep; jagged(ctx, sx, sy, a, len, r.seed + i * 5, t, { segs: 4, amp: 3, rate: 40, w: 2 });
    ctx.fillStyle = i % 3 === 2 && heavy ? G.core : C.core; jagged(ctx, sx, sy, a, len, r.seed + i * 5, t, { segs: 4, amp: 3, rate: 40, w: 1 });
  }
  // a bolt from the contact point into the body
  if (t < 0.16) {
    ctx.globalAlpha = 1 - t / 0.16;
    ctx.fillStyle = C.mid; jagged(ctx, hx, hy, away, w * 0.7, r.seed + 99, t, { segs: 5, amp: 4, rate: 50, w: 2 });
    ctx.fillStyle = C.core; jagged(ctx, hx, hy, away, w * 0.7, r.seed + 99, t, { segs: 5, amp: 4, rate: 50, w: 1 });
  }

  // scan-glitch bars across the body
  if (t < 0.12) {
    const tick = Math.floor(t * 40);
    for (let i = 0; i < 2 + p; i++) {
      const yy = Math.round(by + h * hash01(r.seed + i * 17, tick)), ext = Math.round(4 + 10 * hash01(r.seed + i, tick + 3));
      ctx.globalAlpha = 0.65 * (1 - t / 0.12);
      ctx.fillStyle = i % 2 ? C.ember : C.hot;
      ctx.fillRect(Math.round(bx - ext + r.dir * 3), yy, Math.round(w + ext * 2), 1);
    }
  }

  // shards: ballistic, deterministic from the seed, thrown away from the hero
  const n = Math.round(T.SHARDS * (0.6 + 0.4 * p)) + (r.kill ? 6 : 0);
  for (let i = 0; i < n; i++) {
    const life = 0.18 + 0.2 * hash01(r.seed + i, 1);
    if (t > life) continue;
    const a = away + (hash01(r.seed + i, 2) - 0.5) * 1.9 - 0.35 * (r.dir > 0 ? 1 : -1) * hash01(r.seed + i, 6);
    const v = 80 + 170 * hash01(r.seed + i, 3) * (0.8 + 0.2 * p);
    const x = hx + Math.cos(a) * v * t, y = hy + Math.sin(a) * v * t - 60 * t + 0.5 * 700 * t * t;
    const sz = hash01(r.seed + i, 4) > 0.6 ? 2 : 1;
    const pick = hash01(r.seed + i, 5);
    ctx.globalAlpha = 1 - t / life;
    ctx.fillStyle = heavy && pick > 0.7 ? G.mid : pick > 0.82 ? C.ember : pick > 0.4 ? C.mid : C.core;
    ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
    if (sz === 2) { ctx.globalAlpha *= 0.5; ctx.fillRect(Math.round(x - Math.cos(a) * 3), Math.round(y - Math.sin(a) * 3), 1, 1); }
  }

  // heavy (charged) hit: gold overload columns up through the body
  if (heavy && t < 0.25) {
    ctx.globalAlpha = 0.8 * (1 - t / 0.25);
    for (let i = 0; i < p + 1; i++) {
      const xx = bx + w * (0.2 + 0.6 * hash01(r.seed + i * 31, Math.floor(t * 20)));
      ctx.fillStyle = G.mid; jagged(ctx, xx, by + h, -Math.PI / 2, h * 1.2, r.seed + i * 3, t, { segs: 5, amp: 3, rate: 30, w: 2 });
      ctx.fillStyle = G.core; jagged(ctx, xx, by + h, -Math.PI / 2, h * 1.2, r.seed + i * 3, t, { segs: 5, amp: 3, rate: 30, w: 1 });
    }
  }
  ctx.restore();
  return true;
}
