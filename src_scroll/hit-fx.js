// Hit VFX helpers (spec combat-movement-v2, Requirement 16, design "Hit VFX (Req 16)").
//
//   FX             the four electric hit effects in assets/fx/hit/<name>/frame_NNN.png
//                  (see the README there). Images are requested once, at import, so
//                  the first hit never waits for a decode.
//   fxFrame        the effect frame for a time since it started, or null when not
//                  loaded yet / finished.
//   drawFx         draws an effect centred on the contact point, or a code-drawn
//                  spark star while the art has not loaded (juice.playFx).
//   WHITE_FLASH    0.08 s white silhouette after a landed Hero hit; e._whiteT is
//                  set by the Enemy's hit() and counted down by tickWhiteFlash.
//   drawWhiteFlash a sprite frame drawn as a white silhouette (Req 16.3), cached per
//                  source image.
//   drawTintFlash  the same in any colour (tintSilhouette); the Hero's red hurt tint.
//   tickHpBar      cosmetic HP bar timers, advanced by Level.update for every enemy.
//   drawHpBar      the shared Enemy HP bar (Req 16.7): white lag segment draining
//                  over 0.3 s, fade-out 1.5 s after the last hit, hidden at full HP.
//
// Safe to import in Node: with no `Image` the effect frames are not built (fxFrame
// returns null) and with no canvas API drawWhiteFlash draws nothing; neither throws.

const FX_ROOT = 'assets/fx/hit';

// Frame counts, fps and canvas sizes match assets/fx/hit/README.md. The canvas
// centre is the hit point. clang/frame_007 is the intentional blank tail.
export const FX = Object.freeze({
  'impact-small': { frames: 9, fps: 18, size: 48, images: null },
  'impact-large': { frames: 9, fps: 18, size: 96, images: null },
  'clang':        { frames: 8, fps: 18, size: 64, images: null },
  'defeat':       { frames: 9, fps: 16, size: 128, images: null },
});

export function fxFramePath(name, i) {
  return `${FX_ROOT}/${name}/frame_${String(i).padStart(3, '0')}.png`;
}

// Builds every effect's Images once. Called at import; called again lazily by
// fxFrame in case a test (or an odd load order) defines Image only after import.
export function loadFx() {
  if (typeof Image !== 'function') return false;
  for (const [name, fx] of Object.entries(FX)) {
    if (fx.images) continue;
    fx.images = Array.from({ length: fx.frames }, (_, i) => {
      const img = new Image();
      img.src = fxFramePath(name, i);
      return img;
    });
  }
  return true;
}
loadFx();

const ready = img => !!img && img.complete !== false && img.naturalWidth > 0;

// Length of an effect in seconds (frames / fps).
export function fxDuration(name) {
  const fx = FX[name];
  return fx ? fx.frames / fx.fps : 0;
}

// The frame image for `t` seconds after the effect started, or null when the
// name is unknown, t is outside [0, duration), or that frame has not loaded.
export function fxFrame(name, t) {
  const fx = FX[name];
  if (!fx || !(t >= 0)) return null;
  const i = Math.floor(t * fx.fps + 1e-9);
  if (i >= fx.frames) return null;
  if (!fx.images) loadFx();
  const img = fx.images?.[i];
  return ready(img) ? img : null;
}

// Code-drawn fallback while the art is missing: a blue-white four-point spark
// star that grows then shrinks over `dur` seconds. Centred on (x, y).
export function drawSparkStar(ctx, x, y, t, size = 48, dur = 0.5) {
  const k = Math.max(0, Math.min(1, t / dur));
  if (k >= 1) return;
  const grow = k < 0.3 ? k / 0.3 : 1 - (k - 0.3) / 0.7;
  const r = Math.max(1, Math.round(size * 0.4 * grow));
  const cx = Math.round(x), cy = Math.round(y);
  const prev = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = prev * (1 - k * 0.6);
  ctx.fillStyle = '#38b6ff';
  ctx.fillRect(cx - r, cy - 1, r * 2, 3);
  ctx.fillRect(cx - 1, cy - r, 3, r * 2);
  ctx.fillStyle = '#9ff6ff';
  const d = Math.max(1, Math.round(r * 0.5));
  ctx.fillRect(cx - d, cy - d, 2, 2); ctx.fillRect(cx + d - 1, cy - d, 2, 2);
  ctx.fillRect(cx - d, cy + d - 1, 2, 2); ctx.fillRect(cx + d - 1, cy + d - 1, 2, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - 2, cy - 2, 5, 5);
  ctx.globalAlpha = prev;
}

// Draws effect `name` at time t centred on (x, y). Returns false once it has
// finished (the caller removes it). `flip` mirrors it horizontally (clang).
export function drawFx(ctx, name, x, y, t, { scale = 1, flip = false } = {}) {
  const fx = FX[name];
  if (!fx || !(t >= 0) || t >= fxDuration(name)) return false;
  const img = fxFrame(name, t);
  const s = Math.round(fx.size * scale);
  if (!img) { drawSparkStar(ctx, x, y, t, s, fxDuration(name)); return true; }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(x), Math.round(y));
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
  ctx.restore();
  return true;
}

// ── White flash (Req 16.3) ───────────────────────────────────────────────
// WHITE_FLASH: how long a sprite Enemy shows as a white silhouette after a
// Hero hit lands. The Enemy's own hit() sets e._whiteT (never on a blocked
// hit), so it works headless and with ?juice=off; Level.update counts it down
// with tickWhiteFlash for every enemy, dead or alive (so the killing blow
// flashes too). Cosmetic: not in Level.snapshot. During a hit-stop Level.update
// does not run, so the flash holds through the freeze.
export const WHITE_FLASH = 0.08;

// Contact point of a Hero hit on Enemy `e` (design "Hit VFX" table): the box
// edge on the attacker's side (`side` -1 = attacker on the left, +1 = right) at
// chest height, y + 0.35 h. Used for the impact and clang effects.
export const CHEST_K = 0.35;
export function contactPoint(e, side) {
  return { x: side > 0 ? e.x + e.w : e.x, y: e.y + e.h * CHEST_K };
}
export function tickWhiteFlash(e, dt) {
  if (e && e._whiteT > 0) e._whiteT = Math.max(0, e._whiteT - dt);
}

// One silhouette canvas per (source image, colour), built the first time that
// image is flashed in that colour after it has loaded. WeakMap keyed by image,
// so unloaded packs are freed; inside it a Map per colour.
const _tint = new WeakMap();

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas');
    if (!c) return null;
    c.width = w; c.height = h;
    return c;
  }
  return null;
}

// The cached silhouette of `img` filled with `colour` (source-in over its alpha),
// or null when the image has not loaded or there is no canvas API (headless).
export function tintSilhouette(img, colour = '#ffffff') {
  if (!ready(img)) return null;
  let byColour = _tint.get(img);
  if (!byColour) { byColour = new Map(); _tint.set(img, byColour); }
  if (byColour.has(colour)) return byColour.get(colour);
  const w = img.naturalWidth, h = img.naturalHeight || img.naturalWidth;
  let out = null;
  try {
    const c = makeCanvas(w, h);
    const g = c?.getContext?.('2d');
    if (g) {
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = colour;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
      out = c;
    }
  } catch { out = null; }
  byColour.set(colour, out);
  return out;
}

// The cached white silhouette of `img` (tintSilhouette in white; same API as before).
export function whiteSilhouette(img) { return tintSilhouette(img, '#ffffff'); }

// Draws `img` as a `colour` silhouette at (dx, dy, dw, dh) in the caller's current
// transform (so a mirrored context mirrors it too). Returns true when drawn.
export function drawTintFlash(ctx, img, dx, dy, dw, dh, colour = '#ffffff', alpha = 1) {
  if (!ctx || !(alpha > 0)) return false;
  const sil = tintSilhouette(img, colour);
  if (!sil) return false;
  const prev = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = prev * Math.min(1, alpha);
  ctx.drawImage(sil, dx, dy, dw, dh);
  ctx.globalAlpha = prev;
  return true;
}

// Draws `img` as a white silhouette (Req 16.3). Returns true when drawn.
export function drawWhiteFlash(ctx, img, dx, dy, dw, dh, alpha = 1) {
  return drawTintFlash(ctx, img, dx, dy, dw, dh, '#ffffff', alpha);
}

// ── HP bar (Req 16.7) ────────────────────────────────────────────────────
export const HP_BAR = Object.freeze({
  LAG: 0.3,      // white segment drains to the new HP over this many seconds
  HOLD: 1.5,     // bar stays fully visible this long after the last hit
  FADE: 0.3,     // then fades out over this long
  H: 3, GAP: 10, // 3 px tall, top 10 px above the enemy box
  BORDER: '#0a0510', BACK: '#24162f', FILL: '#e8305f', SHINE: '#ff8fb0', LAG_FILL: '#ffffff',
});

// Cosmetic timers on the enemy, advanced once per frame by Level.update (never
// by draw). They are not in Level.snapshot: a rewind only moves hp up, which
// resets the lag segment here. Fields: _hpPrev (hp at the last tick),
// _hpShown (lagging hp), _hpLagRate (hp per second), _lastHitT (seconds since
// the last HP loss; Infinity when never hit).
export function tickHpBar(e, dt) {
  if (!e || typeof e.hp !== 'number') return;
  if (e._hpPrev === undefined) {
    e._hpPrev = e.hp; e._hpShown = e.hp; e._hpLagRate = 0; e._lastHitT = Infinity;
    return;
  }
  if (e.hp < e._hpPrev) {
    e._hpShown = Math.max(e._hpShown, e._hpPrev);
    e._hpLagRate = (e._hpShown - e.hp) / HP_BAR.LAG;
    e._lastHitT = 0;
  } else {
    if (e.hp > e._hpPrev) e._hpShown = e.hp; // rewind or heal: no lag segment
    e._lastHitT += dt;
    if (e._hpShown > e.hp) {
      e._hpShown -= e._hpLagRate * dt;
      if (e._hpShown - e.hp < 1e-6) e._hpShown = e.hp;
    }
  }
  if (e._hpShown < e.hp) e._hpShown = e.hp;
  e._hpPrev = e.hp;
}

// Bar opacity: 1 until HOLD after the last hit, then linear to 0 over FADE.
// An enemy that was never ticked (direct draw in a test) shows at 1.
export function hpBarAlpha(e) {
  const t = e._lastHitT;
  if (typeof t !== 'number') return 1;
  if (t <= HP_BAR.HOLD) return 1;
  return Math.max(0, Math.min(1, 1 - (t - HP_BAR.HOLD) / HP_BAR.FADE));
}

// Shared Enemy HP bar, world space. Drawn only while alive and below max HP and
// not faded out. Rectangles, in order: 1 px border, dark backing, fill, 1 px
// highlight on the fill's top row, white lag segment (hp .. _hpShown).
// Returns true when anything was drawn.
export function drawHpBar(ctx, e) {
  if (!e || !e.alive || !(e.maxHp > 0) || !(e.hp < e.maxHp)) return false;
  const a = hpBarAlpha(e);
  if (!(a > 0)) return false;
  const x = Math.round(e.x), y = Math.round(e.y) - HP_BAR.GAP, w = Math.round(e.w), h = HP_BAR.H;
  const hp = Math.max(0, e.hp);
  const shown = Math.max(hp, Math.min(e.maxHp, typeof e._hpShown === 'number' ? e._hpShown : hp));
  const fillW = Math.round(w * hp / e.maxHp);
  const lagW = Math.round(w * shown / e.maxHp) - fillW;
  const prev = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = prev * a;
  ctx.fillStyle = HP_BAR.BORDER;   ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = HP_BAR.BACK;     ctx.fillRect(x, y, w, h);
  if (fillW > 0) {
    ctx.fillStyle = HP_BAR.FILL;   ctx.fillRect(x, y, fillW, h);
    ctx.fillStyle = HP_BAR.SHINE;  ctx.fillRect(x, y, fillW, 1);
  }
  if (lagW > 0) { ctx.fillStyle = HP_BAR.LAG_FILL; ctx.fillRect(x + fillW, y, lagW, h); }
  ctx.globalAlpha = prev;
  return true;
}
