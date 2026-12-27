// Canvas drawing utilities — pixel-art glow aesthetic

// ── Tile registry ────────────────────────────────────────────────────────
// TILE_ID_REGISTRY — PERMANENT binding of stored tile-value → asset filename.
// MUST match editor/state.js TILE_ID_REGISTRY exactly. New tile variants
// ALWAYS append a new value. Never renumber. Never derive from array position.
// Short name (basename without .png) keyed by tile ID integer.
const TILE_ID_REGISTRY = Object.freeze({
  // IDs 10-13 remapped to mid_a (Purple City retired, Chief 2026-09-19). Values
  // preserved so existing level JSON continues to decode without error.
  10: 'env_rt_tile_mid_a',
  11: 'env_rt_tile_mid_a',
  12: 'env_rt_tile_mid_a',
  13: 'env_rt_tile_mid_a',
  // Purple Rooftop tileset (IDs 16-23). IDs 14/15 never assigned; 20/21/22 retired.
  16: 'env_rt_tile_mid_a',
  17: 'env_rt_tile_mid_b',
  18: 'env_rt_tile_mid_c',
  19: 'env_rt_tile_purple_a',
  23: 'env_rt_tile_accent_a',
  // Purple Rooftop building sections (IDs 24-41) — Chief-chosen rooftop tiles.
  24: 'env_rt_bldg_r02_c01',
  25: 'env_rt_bldg_r02_c02',
  26: 'env_rt_bldg_r02_c03',
  27: 'env_rt_bldg_r03_c01',
  28: 'env_rt_bldg_r03_c02',
  29: 'env_rt_bldg_r03_c03',
  30: 'env_rt_bldg_r03_c04',
  31: 'env_rt_bldg_r03_c05',
  32: 'env_rt_bldg_r03_c06',
  33: 'env_rt_bldg_r04_c01',
  34: 'env_rt_bldg_r04_c02',
  35: 'env_rt_bldg_r04_c03',
  36: 'env_rt_bldg_r04_c04',
  37: 'env_rt_bldg_r04_c05',
  38: 'env_rt_bldg_r04_c06',
  39: 'env_rt_bldg_r04_c11',
  40: 'env_rt_bldg_r04_c12',
  41: 'env_rt_bldg_r04_c13',
  // Blue Rooftop tileset (IDs 42-59) ? CHIEF 2026-09-26. MUST stay identical to
  // editor/state.js TILE_ID_REGISTRY: the editor writes these VALUES into level JSON and
  // this map is the only thing that turns them back into art. If one side has an entry the
  // other lacks, a tile placed in the Builder renders as default purple in the game.
  // APPEND ONLY ? 41 was the previous highest, nothing reused.
  42: 'env_bt_bldg_r02_c01',
  43: 'env_bt_bldg_r02_c02',
  44: 'env_bt_bldg_r02_c03',
  45: 'env_bt_bldg_r03_c01',
  46: 'env_bt_bldg_r03_c02',
  47: 'env_bt_bldg_r03_c03',
  48: 'env_bt_bldg_r03_c04',
  49: 'env_bt_bldg_r03_c05',
  50: 'env_bt_bldg_r03_c06',
  51: 'env_bt_bldg_r04_c01',
  52: 'env_bt_bldg_r04_c02',
  53: 'env_bt_bldg_r04_c03',
  54: 'env_bt_bldg_r04_c04',
  55: 'env_bt_bldg_r04_c05',
  56: 'env_bt_bldg_r04_c06',
  57: 'env_bt_bldg_r04_c11',
  58: 'env_bt_bldg_r04_c12',
  59: 'env_bt_bldg_r04_c13',
  // Night City Wall (12-25): 32x32 1x-density rooftop cap / fill / thin-slab pieces that
  // share the filler-wall brick grid, so walls and walkable tiles meet without a seam.
  60: 'env_ncw_roof_l',
  61: 'env_ncw_roof_c',
  62: 'env_ncw_roof_r',
  63: 'env_ncw_roof_c_drip',
  64: 'env_ncw_fill_l',
  65: 'env_ncw_fill_c',
  66: 'env_ncw_fill_r',
  67: 'env_ncw_slab_l',
  68: 'env_ncw_slab_c',
  69: 'env_ncw_slab_r',
  // MIOR District (12-27): 32x32 street / sidewalk / ledge / catwalk / girder pieces drawn
  // for the MIOR level from Chief's mockups. Indigo night palette, no shared art with other sets.
  70: 'env_mior_street_top',
  71: 'env_mior_street_top_plain',
  72: 'env_mior_street_fill',
  73: 'env_mior_street_fill_b',
  74: 'env_mior_sidewalk_top',
  75: 'env_mior_sidewalk_fill',
  76: 'env_mior_curb_left',
  77: 'env_mior_curb_right',
  78: 'env_mior_ledge_left',
  79: 'env_mior_ledge_mid',
  80: 'env_mior_ledge_right',
  81: 'env_mior_ledge_fill',
  82: 'env_mior_slab_fill',
  83: 'env_mior_catwalk_left',
  84: 'env_mior_catwalk_mid',
  85: 'env_mior_catwalk_right',
  86: 'env_mior_girder_cross',
  87: 'env_mior_girder_fill',
});
const TILE_DEFAULT_KEY = 'env_rt_tile_mid_a';
// Explicit per-name path map — replaces the old `purple_city/tiles/${name}` string
// construction so tiles from multiple tilesets can coexist without a path collision.
const TILE_PATHS = Object.freeze({
  'env_rt_tile_mid_a':    'assets/tilesets/purple_rooftop/tiles/rt_tile_mid_a.png',
  'env_rt_tile_mid_b':    'assets/tilesets/purple_rooftop/tiles/rt_tile_mid_b.png',
  'env_rt_tile_mid_c':    'assets/tilesets/purple_rooftop/tiles/rt_tile_mid_c.png',
  'env_rt_tile_purple_a': 'assets/tilesets/purple_rooftop/tiles/rt_tile_purple_a.png',
  'env_rt_tile_accent_a': 'assets/tilesets/purple_rooftop/tiles/rt_tile_accent_a.png',
  'env_rt_bldg_r02_c01':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r02_c01.png',
  'env_rt_bldg_r02_c02':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r02_c02.png',
  'env_rt_bldg_r02_c03':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r02_c03.png',
  'env_rt_bldg_r03_c01':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r03_c01.png',
  'env_rt_bldg_r03_c02':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r03_c02.png',
  'env_rt_bldg_r03_c03':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r03_c03.png',
  'env_rt_bldg_r03_c04':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r03_c04.png',
  'env_rt_bldg_r03_c05':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r03_c05.png',
  'env_rt_bldg_r03_c06':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r03_c06.png',
  'env_rt_bldg_r04_c01':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c01.png',
  'env_rt_bldg_r04_c02':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c02.png',
  'env_rt_bldg_r04_c03':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c03.png',
  'env_rt_bldg_r04_c04':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c04.png',
  'env_rt_bldg_r04_c05':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c05.png',
  'env_rt_bldg_r04_c06':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c06.png',
  'env_rt_bldg_r04_c11':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c11.png',
  'env_rt_bldg_r04_c12':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c12.png',
  'env_rt_bldg_r04_c13':  'assets/tilesets/purple_rooftop/tiles/rt_bldg_r04_c13.png',
  // Blue Rooftop tile art. Separate tileset folder, which is exactly why this map exists
  // instead of constructing `purple_city/tiles/${name}` ? two tilesets would collide.
  'env_bt_bldg_r02_c01': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r02_c01.png',
  'env_bt_bldg_r02_c02': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r02_c02.png',
  'env_bt_bldg_r02_c03': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r02_c03.png',
  'env_bt_bldg_r03_c01': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r03_c01.png',
  'env_bt_bldg_r03_c02': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r03_c02.png',
  'env_bt_bldg_r03_c03': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r03_c03.png',
  'env_bt_bldg_r03_c04': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r03_c04.png',
  'env_bt_bldg_r03_c05': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r03_c05.png',
  'env_bt_bldg_r03_c06': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r03_c06.png',
  'env_bt_bldg_r04_c01': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c01.png',
  'env_bt_bldg_r04_c02': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c02.png',
  'env_bt_bldg_r04_c03': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c03.png',
  'env_bt_bldg_r04_c04': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c04.png',
  'env_bt_bldg_r04_c05': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c05.png',
  'env_bt_bldg_r04_c06': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c06.png',
  'env_bt_bldg_r04_c11': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c11.png',
  'env_bt_bldg_r04_c12': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c12.png',
  'env_bt_bldg_r04_c13': 'assets/tilesets/blue_rooftop/tiles/bt_bldg_r04_c13.png',
  'env_ncw_roof_l': 'assets/tilesets/night_city_wall/tiles/ncw_roof_l.png',
  'env_ncw_roof_c': 'assets/tilesets/night_city_wall/tiles/ncw_roof_c.png',
  'env_ncw_roof_r': 'assets/tilesets/night_city_wall/tiles/ncw_roof_r.png',
  'env_ncw_roof_c_drip': 'assets/tilesets/night_city_wall/tiles/ncw_roof_c_drip.png',
  'env_ncw_fill_l': 'assets/tilesets/night_city_wall/tiles/ncw_fill_l.png',
  'env_ncw_fill_c': 'assets/tilesets/night_city_wall/tiles/ncw_fill_c.png',
  'env_ncw_fill_r': 'assets/tilesets/night_city_wall/tiles/ncw_fill_r.png',
  'env_ncw_slab_l': 'assets/tilesets/night_city_wall/tiles/ncw_slab_l.png',
  'env_ncw_slab_c': 'assets/tilesets/night_city_wall/tiles/ncw_slab_c.png',
  'env_ncw_slab_r': 'assets/tilesets/night_city_wall/tiles/ncw_slab_r.png',
  'env_mior_street_top': 'assets/tilesets/mior_district/tiles/street_top.png',
  'env_mior_street_top_plain': 'assets/tilesets/mior_district/tiles/street_top_plain.png',
  'env_mior_street_fill': 'assets/tilesets/mior_district/tiles/street_fill.png',
  'env_mior_street_fill_b': 'assets/tilesets/mior_district/tiles/street_fill_b.png',
  'env_mior_sidewalk_top': 'assets/tilesets/mior_district/tiles/sidewalk_top.png',
  'env_mior_sidewalk_fill': 'assets/tilesets/mior_district/tiles/sidewalk_fill.png',
  'env_mior_curb_left': 'assets/tilesets/mior_district/tiles/curb_left.png',
  'env_mior_curb_right': 'assets/tilesets/mior_district/tiles/curb_right.png',
  'env_mior_ledge_left': 'assets/tilesets/mior_district/tiles/ledge_left.png',
  'env_mior_ledge_mid': 'assets/tilesets/mior_district/tiles/ledge_mid.png',
  'env_mior_ledge_right': 'assets/tilesets/mior_district/tiles/ledge_right.png',
  'env_mior_ledge_fill': 'assets/tilesets/mior_district/tiles/ledge_fill.png',
  'env_mior_slab_fill': 'assets/tilesets/mior_district/tiles/slab_fill.png',
  'env_mior_catwalk_left': 'assets/tilesets/mior_district/tiles/catwalk_left.png',
  'env_mior_catwalk_mid': 'assets/tilesets/mior_district/tiles/catwalk_mid.png',
  'env_mior_catwalk_right': 'assets/tilesets/mior_district/tiles/catwalk_right.png',
  'env_mior_girder_cross': 'assets/tilesets/mior_district/tiles/girder_cross.png',
  'env_mior_girder_fill': 'assets/tilesets/mior_district/tiles/girder_fill.png',
});
// Preload all registered tiles using the explicit path map.
const _pc = {};
Object.values(TILE_ID_REGISTRY).forEach(name => {
  const img = new Image();
  img.src = TILE_PATHS[name] || TILE_PATHS[TILE_DEFAULT_KEY]; // fallback: mid_a
  _pc[name] = img;
});

// Window light palette — warm amber, hot amber, cool blue-white, cyan accent
const WIN_COLORS = ['#ffcc55', '#ffaa33', '#aaddff', '#44ffdd'];

// Deterministic hash from tile position — same lit/dark result every frame.
// Uses a fast integer mix to avoid Math.random().
function tileHash(tx, ty) {
  return (((tx * 2654435761) ^ (ty * 2246822519)) >>> 0) % 1000;
}

export function clear(ctx, w, h, bgColor) {
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, w, h);
}

// topOpen: true when the tile directly above is not solid.
//   → rooftop surface with neon glow edge
//   → false = building facade interior → draw windows
export function drawTile(ctx, tx, ty, T, type, topOpen = false, rot = 0, flipX = false) {
  const x = tx * T, y = ty * T;

  if (type === 2) {
    // One-way landing is collision only. The facade art beneath it supplies
    // the visible rooftop; the Builder draws an editing bar separately.
    return;
  }

  // Solid tile: type === 1 (legacy default) OR type >= 10 (Chief-chosen variant)
  if (type !== 1 && type < 10) return;

  // ── Base tile texture — direct registry lookup ────────────────────────
  const texKey = (type === 1) ? TILE_DEFAULT_KEY
                              : (TILE_ID_REGISTRY[type] || TILE_DEFAULT_KEY);
  const img    = _pc[texKey];
  if (img.complete && img.naturalWidth > 0) {
    if (!rot && !flipX) {
      // Full source blit, no crop: 16×16 tiles draw at 2x, 32×32 (Night City Wall) at 1x.
      ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, x, y, T, T);
    } else {
      // Rotate/mirror around tile center. Editor stores rotation in degrees {0,90,180,270}
      // and the horizontal mirror as a 1 in the parallel tileFlips array.
      // TRANSFORM ORDER IS PART OF THE CONTRACT and must stay identical to
      // editor/renderer.js: translate, then scale, then rotate. Canvas applies the last-set
      // transform to the geometry first, so scale-before-rotate mirrors the ALREADY-ROTATED
      // tile, which is what the author sees in the Builder. Swap the two lines here and the
      // game silently renders every rotated-and-flipped tile mirrored the other way from the
      // Builder that authored it.
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + T / 2, y + T / 2);
      if (flipX) ctx.scale(-1, 1);
      ctx.rotate(rot * Math.PI / 180);
      ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, -T / 2, -T / 2, T, T);
      ctx.restore();
    }
  } else {
    ctx.fillStyle = '#0d1520';
    ctx.fillRect(x, y, T, T);
  }
}

// NOTE: The old procedural overlay (parapet band + neon line for rooftops,
// amber/teal/cyan window grid for facades) has been removed. Aki's real
// 16×16 pixel-art tile PNGs already contain the visual detail those overlays
// used to simulate. Let the tile art render as-is.

export function drawGlowRect(ctx, x, y, w, h, fill, shadow, blur = 14) {
  ctx.save();
  ctx.shadowBlur  = blur;
  ctx.shadowColor = shadow;
  ctx.fillStyle   = fill;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

export function drawGlowLine(ctx, x1, y1, x2, y2, color, lineW = 2, blur = 8) {
  ctx.save();
  ctx.shadowBlur  = blur;
  ctx.shadowColor = color;
  ctx.strokeStyle = color;
  ctx.lineWidth   = lineW;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

export function drawText(ctx, text, x, y, {
  size = 14, color = '#c8d8f0', align = 'left', glow = null, bold = false
} = {}) {
  ctx.save();
  ctx.font      = `${bold ? 'bold ' : ''}${size}px 'Courier New', monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  if (glow) { ctx.shadowBlur = 14; ctx.shadowColor = glow; }
  ctx.fillText(text, x, y);
  ctx.restore();
}

// Animated spark burst at (cx, cy)
export function drawSparks(ctx, cx, cy, t, color, count = 6, radius = 8) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth   = 1.5;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + t * 4;
    const r     = radius * (0.6 + 0.4 * Math.sin(t * 7 + i * 1.3));
    const alpha = 0.5 + 0.5 * Math.sin(t * 9 + i);
    ctx.globalAlpha = alpha;
    ctx.shadowBlur  = 6;
    ctx.shadowColor = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
    ctx.stroke();
  }
  ctx.restore();
}

// Arc-style lightning bolt between two points
export function drawLightningArc(ctx, x1, y1, x2, y2, color, t, segments = 6) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth   = 1.5;
  ctx.shadowBlur  = 10;
  ctx.shadowColor = color;
  ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t * 12);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segments; i++) {
    const t2     = i / segments;
    const mx     = x1 + (x2 - x1) * t2;
    const my     = y1 + (y2 - y1) * t2;
    const jitter = (Math.sin(t * 15 + i * 2.1) * 6);
    ctx.lineTo(mx + jitter, my + jitter);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}
