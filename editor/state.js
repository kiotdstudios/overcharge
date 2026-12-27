// state.js â€” single source of truth for the editor.
// Pure data + subscribe/notify. No DOM, no rendering, no fetch.
// Rendering/UI modules read state and subscribe to notify() to redraw.
// Tools mutate state via the setters below (or via direct level mutation).

export const TILE_SIZE = 32;

// â”€â”€ Snap resolution constants â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Terrain always snaps to TILE_SIZE (the game construction grid).
//
// Non-terrain decorations default to 1px so arbitrary-native-dimension art
// (e.g. a 26px brick) can sit flush against neighbors â€” a 16px snap CANNOT
// achieve edge-to-edge placement for widths that are not multiples of 16.
// Assets in the manifest may explicitly opt into a coarser grid via `snap`.
//
// Gameplay markers (sources, gates, switches, checkpoints, enemies,
// playerStart) use their own default â€” currently 16 â€” as a middle ground:
// finer than terrain, coarser than free-pixel decorations. Adjustable later.
export const SNAP_TERRAIN            = TILE_SIZE;   // 32 - do not change

// ── Vertical/horizontal section expansion (ORCHA_VERTICAL_V1_SEMANTICS) ────
// Default section size = one screen: DEFAULT_SECTION_ROWS matches src_scroll
// constants.js ROWS (18), DEFAULT_SECTION_COLS matches src_scroll's screen
// width in tiles (W/TILE = 800/32 = 25). MAX_ROWS mirrors src_scroll's
// MAX_ROWS (54, Chief ruling 2026-09-19 decision 6) — the Builder must not
// raise this silently; it is duplicated here (not imported) because the
// editor has no build-time link to src_scroll and does not want one.
export const DEFAULT_SECTION_ROWS    = 18;
export const DEFAULT_SECTION_COLS    = 25;
export const MAX_LEVEL_ROWS          = 54;

// â”€â”€ Terrain tile encoding â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The tile grid stores an integer per cell. Values:
//   0                       empty (non-solid)
//   1                       LEGACY solid â€” renders as TILE_ID_REGISTRY[10] (default)
//   2                       one-way platform (not solid for regular collision)
//   3-9                     RESERVED â€” Builder must not emit. Not solid, not rendered.
//   >= 10                   solid, ID looks up TILE_ID_REGISTRY (Chief-chosen)
//
// TILE ID REGISTRY (PERMANENT BINDING â€” CHIEF-LOCKED):
//   Once an ID is assigned to an asset, it is stable FOREVER. New tile
//   variants ALWAYS append a NEW ID. Never renumber. Never derive from
//   manifest sort order or array position. Old saved levels remain valid
//   even if a new alphabetically-earlier tile asset is added later.
export const TILE_ID_REGISTRY = Object.freeze({
  // IDs 10-13 were Purple City dark/purple tiles â€” remapped to mid_a (Chief 2026-09-19).
  // Values kept in registry so existing level files continue to decode without error.
  10: 'env_rt_tile_mid_a',
  11: 'env_rt_tile_mid_a',
  12: 'env_rt_tile_mid_a',
  13: 'env_rt_tile_mid_a',
  // Purple Rooftop tileset (IDs 16-23). IDs 20/21/22 retired â€” fall back to default.
  16: 'env_rt_tile_mid_a',
  17: 'env_rt_tile_mid_b',
  18: 'env_rt_tile_mid_c',
  19: 'env_rt_tile_purple_a',
  23: 'env_rt_tile_accent_a',
  // Purple Rooftop building sections (IDs 24-41) â€” from Chief's rooftop tiles sheet.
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
  // Blue Rooftop tileset, IDs forty-two through fifty-nine.
  // Chief reported that placing blue rooftop tiles did nothing new. They had NO registry
  // entries, so tileValueForAssetId returned minus one and placement fell back to stamping
  // the default purple mid_a tile wherever he clicked. A tile WAS placed every time, just the
  // wrong one, which on a purple level looks exactly like nothing happening.
  // A tile absent from this registry cannot be represented in level JSON at all: levels store
  // VALUES, and a value is the only thing the runtime can decode back into art.
  // APPEND ONLY. Forty-one was the previous highest; nothing is reused or reassigned, so every
  // existing level file decodes exactly as before.
  // CAREFUL WHEN EDITING THIS COMMENT: parity_regression parses this literal by regex and does
  // not skip comments, so any number followed by a colon and a quote in prose is read as a
  // registry entry. Two drafts of this comment silently corrupted a real tile that way. Spell
  // numbers out in words inside this block.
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
// Reverse map (asset id â†’ tile value). Computed once at module load.
const _TILE_REV_REGISTRY = Object.freeze(
  Object.fromEntries(Object.entries(TILE_ID_REGISTRY).map(([v, id]) => [id, Number(v)]))
);
// Ordered list of {value, id} in registry order â€” for UI iteration only,
// NEVER for save decoding.
export const TILE_REGISTRY_ORDER = Object.freeze(
  Object.entries(TILE_ID_REGISTRY)
    .map(([v, id]) => ({ value: Number(v), id }))
    .sort((a, b) => a.value - b.value)
);
// The default tile ID for legacy value 1 and for unregistered fallbacks.
export const TILE_DEFAULT_ID = 'env_rt_tile_mid_a';

export const TILE_VARIANT_BASE = 10;
export { tileIsSolid, tileSupportsStanding } from '../src_scroll/terrain-policy.js';

// Returns the asset id for a stored tile value, or null if not solid.
// Value 1 â†’ default id. Value >= 10 â†’ registry lookup. Unknown registry
// value falls back to default id so a corrupt/unknown value still renders.
export function tileAssetIdFor(v) {
  if (v === 1) return TILE_DEFAULT_ID;
  if (v >= TILE_VARIANT_BASE) return TILE_ID_REGISTRY[v] || TILE_DEFAULT_ID;
  return null;
}
// Returns the stored tile value for a given asset id, or -1 if unknown.
export function tileValueForAssetId(id) {
  if (!id) return -1;
  const v = _TILE_REV_REGISTRY[id];
  return v === undefined ? -1 : v;
}
// Legacy compat: some call sites still expect a 0-based art index. Keep it
// working by mapping registry value â†’ position in TILE_REGISTRY_ORDER.
export function tileArtIndex(v) {
  const id = tileAssetIdFor(v);
  if (!id) return -1;
  const idx = TILE_REGISTRY_ORDER.findIndex(e => e.id === id);
  return idx < 0 ? 0 : idx;
}
export function tileValueForVariant(idx) {
  const e = TILE_REGISTRY_ORDER[idx];
  return e ? e.value : TILE_VARIANT_BASE;
}
// Manifest-derived listing kept only for editor UI (asset browser filter etc.);
// NOT used for save-value decoding. Returns manifest tile assets in registry
// order, unregistered tiles append at the end.
export function terrainArtOrder() {
  const m = state.manifest;
  if (!m || !Array.isArray(m.items)) return [];
  const byId = new Map();
  for (const it of m.items) {
    if (it && it.category === 'tile' && !it.isAnimation) byId.set(it.id, it);
  }
  const ordered = [];
  for (const e of TILE_REGISTRY_ORDER) if (byId.has(e.id)) { ordered.push(byId.get(e.id)); byId.delete(e.id); }
  for (const it of byId.values()) ordered.push(it);
  return ordered;
}
// Editor's Place tool uses this: asset id â†’ stored tile value.
export function tileVariantForAssetId(id) {
  const v = tileValueForAssetId(id);
  return v < 0 ? -1 : v - TILE_VARIANT_BASE;   // return the OFFSET, caller adds BASE
}
// â”€â”€ TILE GRAMMAR: REMOVED â€” CHIEF RULING 2026-09-19 04:37 â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// "rule of top must cary purple wasnt interpreted correctly remove that rule
//  and hopefully it goes back to being able to click the tiles down correctly"
//
// AKI 12 encoded the rule as: fill tiles (10/11/16/17/18) may never be the topmost
// solid in a column, and any that was got rewritten to an edge tile (12/13/19/20)
// chosen by a POSITION HASH. That made placing env_tile_dark_a along a row yield
// 12,13,12,13,12,13 â€” Chief's "it randomizes placed tiles".
//
// The interpretation was wrong, not just the implementation. Measured against
// level1.json, the hand-authored reference: 95 top tiles = 87x purple_a, 8x
// purple_b, with only 8 variant changes across 94 adjacent columns. Chief places a
// dominant edge with occasional variation BY HAND. The hash alternated every
// column, which is not a pattern he ever authored.
//
// So the whole mechanism is gone: GRAMMAR_FILL, GRAMMAR_EDGE, grammarEdgeFor,
// grammarFillFor, countGrammarViolations, the auto-promote hook, the FIX ALL
// action and its UI. Nothing rewrites a placed tile now. What is clicked is what
// is stored.
//
// Do NOT reintroduce an automatic tile-rewrite rule without an explicit ruling.
// _dev/tile_grammar.mjs (Kiro's suite asserting the old rule) is kept for history
// and marked RETIRED; it is not part of the gate.
export const SNAP_DECORATION_DEFAULT = 1;           // freeform pixel placement
// Chief 2026-09-12: gameplay objects must land on WHOLE tiles. This was 16 (half
// a tile), which is exactly why a dragged gate came to rest at x=1200 â€” a legal
// 16px step, but off the 32px grid. Group moves use the LCM of members' snaps, so
// setting this to TILE_SIZE keeps single AND multi-object drags on the grid.
export const SNAP_GAMEPLAY_DEFAULT   = TILE_SIZE;   // 32 - spawn/source/gate/switch/checkpoint/crate/enemy

// Quantize a single world coordinate down to the nearest `snap`-aligned point.
// Used at placement time. round-to-nearest so a click lands at the CLOSEST
// snapped point rather than always toward the top-left â€” much more intuitive
// for Chief when placing large decorations (was floor, felt like the click
// jumped away from the cursor).
export function snapPoint(x, y, snap) {
  if (snap <= 1) return { x: Math.round(x), y: Math.round(y) };
  return {
    x: Math.round(x / snap) * snap,
    y: Math.round(y / snap) * snap,
  };
}

// Quantize a movement DELTA (dx, dy). Used during drag-move so relative
// spacing across a group is preserved (one delta, applied to everyone).
export function snapDelta(dx, dy, snap) {
  return {
    dx: Math.round(dx / snap) * snap,
    dy: Math.round(dy / snap) * snap,
  };
}

// Determine snap resolution for a given ref (a level object). Kind is one of:
// 'decoration' | 'source' | 'gate' | 'switch' | 'checkpoint' | 'enemy' |
// 'playerStart' | 'tile'. Decorations may carry an explicit `snap` field
// stored at placement time; older decorations without it fall through to
// SNAP_DECORATION_DEFAULT.
export function snapForRef(kind, ref) {
  if (kind === 'tile') return SNAP_TERRAIN;
  if (kind === 'decoration' && ref && typeof ref.snap === 'number') return ref.snap;
  if (kind === 'decoration') return SNAP_DECORATION_DEFAULT;
  // Powered Night City props live in sources for absorption, but are scenery
  // to position. They need the same fine movement as ordinary decorations.
  if (kind === 'source' && ref?.kind === 'prop') return SNAP_DECORATION_DEFAULT;
  // sources, gates, switches, checkpoints, enemies, playerStart
  return SNAP_GAMEPLAY_DEFAULT;
}

// â”€â”€ Group-move delta snap â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// A group-move delta is valid only if it is a valid delta for EVERY member.
// The set of valid deltas for one member with snap S is {nÂ·S : n âˆˆ Z}.
// The intersection of {nÂ·A} and {nÂ·B} is {nÂ·LCM(A,B)}. So the group's
// required delta increment is the LCM of all members' snaps.
//
// In our value space this reduces to the MAX when the finer snap divides the
// coarser (16 divides 32; 1 divides everything), which is the common case:
//   â€¢ terrain(32) + deco(16)  â†’ LCM(32,16) = 32
//   â€¢ terrain(32) + deco(1)   â†’ LCM(32, 1) = 32
//   â€¢ deco(16)   + deco(1)   â†’ LCM(16, 1) = 16
//   â€¢ deco(1)    + deco(1)   â†’ LCM( 1, 1) =  1   (freeform)
// This is Chief's "most restrictive compatible movement increment".
function _gcd(a, b) { a = Math.abs(a|0); b = Math.abs(b|0); while (b) { [a, b] = [b, a % b]; } return a || 1; }
function _lcm(a, b) { return Math.abs((a * b) / _gcd(a, b)); }
export function groupSnap(refs) {
  if (!refs || refs.length === 0) return SNAP_DECORATION_DEFAULT;
  let acc = 1;
  for (const { kind, ref } of refs) acc = _lcm(acc, snapForRef(kind, ref));
  return acc || SNAP_DECORATION_DEFAULT;
}

// LCM of a numeric list. Callers that already have snap values (e.g. clipboard
// enumerating clipped items' preserved snaps) use this directly.
export function lcmSnap(values) {
  if (!values || values.length === 0) return SNAP_DECORATION_DEFAULT;
  let acc = 1;
  for (const v of values) if (v > 0) acc = _lcm(acc, v);
  return acc || SNAP_DECORATION_DEFAULT;
}

// Snap resolution to USE at placement time for a manifest asset. Terrain
// categories always 32; anything else takes asset.snap or the decoration
// default. Kept alongside the other helpers so callers only import one place.
//
// Per-category snap rules (default when the asset doesn't override with a
// numeric asset.snap):
//   â€¢ tile/terrain/tileset:              32 (tile grid)
//   â€¢ platform, edge:                    16 (gameplay-adjacent: need tiling
//                                            so pieces line up horizontally
//                                            AND share the same row Y)
//   â€¢ rooftop, structure, facade,
//     building, container, wall:         16 (structural â€” sits on the
//                                            half-tile grid so pieces align
//                                            against terrain and each other)
//   â€¢ sign, prop, background, other:      1 (ornamental â€” pixel freeform so
//                                            Chief can micro-place)
// Asset manifest can still override any of the above by setting asset.snap
// to an integer â€” used first if present.
const _SNAP_CATEGORY_16 = new Set([
  'platform', 'edge', 'rooftop', 'structure', 'facade',
  'building', 'container', 'wall',
]);
export function snapForAsset(asset) {
  if (!asset) return SNAP_DECORATION_DEFAULT;
  if (typeof asset.snap === 'number') return asset.snap;
  // Modular-family assets use native pixel placement â€” magnetic edge snap
  // does all the alignment work, so we don't want a coarse grid interfering.
  if (asset.family) return SNAP_DECORATION_DEFAULT;
  const cat = asset.category;
  if (cat === 'tile' || cat === 'terrain' || cat === 'tileset') return SNAP_TERRAIN;
  if (_SNAP_CATEGORY_16.has(cat)) return 16;
  return SNAP_DECORATION_DEFAULT;
}

// Resolve the pixel dimensions a decoration should occupy when placed.
// Priority: manifest width/height â†’ cached image.naturalWidth/Height â†’ TILE_SIZE.
// `cachedImg` is the shared preloaded HTMLImageElement (see imgCache below).
export function decoDimensions(asset, cachedImg) {
  const w = (asset && typeof asset.width  === 'number' && asset.width  > 0) ? asset.width
          : (cachedImg && cachedImg.complete && cachedImg.naturalWidth  > 0) ? cachedImg.naturalWidth
          : TILE_SIZE;
  const h = (asset && typeof asset.height === 'number' && asset.height > 0) ? asset.height
          : (cachedImg && cachedImg.complete && cachedImg.naturalHeight > 0) ? cachedImg.naturalHeight
          : TILE_SIZE;
  return { w, h };
}

// â”€â”€ Shared image cache â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Both placeTool (dimension resolution) and renderer.js (drawing) share this
// so a decoration's natural dimensions are known at placement even when the
// user has never seen its thumbnail â€” provided we preloaded at manifest load.
const _imgCache = new Map();
export function getCachedImage(path) {
  let img = _imgCache.get(path);
  if (!img) {
    img = new Image();
    img.src = path;
    _imgCache.set(path, img);
  }
  return img;
}
// Preload every non-animated asset path from the manifest. Returns a promise
// that resolves when all images have finished loading (success or error).
// Called from bootstrap right after loadManifest so placement is deterministic.
export function preloadManifestImages() {
  if (!state.manifest || !Array.isArray(state.manifest.items)) return Promise.resolve();
  const paths = state.manifest.items
    .filter(it => it && it.path && !it.isAnimation)
    .map(it => it.path);
  return Promise.all(paths.map(p => new Promise(resolve => {
    const img = getCachedImage(p);
    if (img.complete && img.naturalWidth > 0) return resolve();
    img.addEventListener('load',  () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  })));
}

// ── Pixel-perfect decoration hit-testing ─────────────────────────────────
// The trim box (assetVisualBox above) tightens the CLICK/SELECTION rect to
// the sprite's content bounding box, but a non-convex sprite (e.g. a thin
// lamp pole under a wide curved head) still has genuinely transparent gaps
// INSIDE that rectangle, to the left/right of the pole, where whatever is
// drawn behind it (another decoration, a wall) should win the click instead.
// A rectangle can never fix this â€” only reading the actual pixel can.
// Lazy per-path cache: draw the already-loading <img> to an offscreen
// canvas once, read its alpha channel, keep it around. Fails OPEN (treats
// the pixel as opaque) whenever alpha data isn't available â€” image not
// loaded yet, headless test runner (document.createElement('canvas') has
// no real getContext), or a CORS-tainted canvas â€” so this can only make
// clicking MORE accurate, never break clicking outright.
const _alphaCache = new Map();
function _alphaDataFor(path) {
  if (_alphaCache.has(path)) return _alphaCache.get(path);
  let result = null;
  try {
    const img = getCachedImage(path);
    if (img && img.complete && img.naturalWidth > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext && canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        result = { data, w: canvas.width, h: canvas.height };
      }
    }
  } catch { /* CORS-tainted canvas, or asset not actually an image â€” fail open */ }
  _alphaCache.set(path, result);
  return result;
}

// `u`,`v` are fractional (0..1) coords within the decoration's full PLACED
// box (ref.w/ref.h â€” same space hitRect/assetVisualBox work in, NOT the
// trimmed sub-box). Returns false only when alpha data is available AND the
// pixel there is transparent; true otherwise (opaque, or data unavailable).
export function isOpaqueAt(path, u, v) {
  const info = _alphaDataFor(path);
  if (!info) return true;
  const px = Math.floor(u * info.w), py = Math.floor(v * info.h);
  if (px < 0 || py < 0 || px >= info.w || py >= info.h) return false;
  return info.data[(py * info.w + px) * 4 + 3] > 24;
}

export const state = {
  // Loaded data
  manifest:     null,   // full asset manifest json (see MANIFEST.md)
  level:        null,   // active level json (see SCHEMA.md)
  levelPath:    null,   // where the current level came from (for save-later)

  // Transient (never persisted — not part of state.level): Builder "Preview
  // Bubble" action for NPC inspector. { ref, text, until } — until is a
  // Date.now()+durationMs timestamp; renderer draws the bubble over the
  // matching npc ref while now() < until, then it quietly expires (no timer
  // to clean up, no leak if the npc is deleted mid-preview).
  npcPreview:   null,

  // Selection / current tool
  selectedAsset: null,  // manifest item currently chosen for placement
  selectedTile:  10,    // integer tile-type to place with terrain brush (10=env_tile_dark_a; not legacy 1)
  tool:          'place', // 'place' | 'erase' | 'pan'
  pathEditTarget: null,  // AKI_26 1.3: platform ref currently in path-edit mode, or null

  // Viewport
  camera: { x: 0, y: 0, zoom: 1 },   // worldâ†’screen offset & scale

  // Filters
  // Chief 2026-10-03: "i dont see check box filters for warehouse, coffee bar, apartment,
  // and mart; in asset library on builder". The art was all on disk and in the manifest —
  // only the quick-filter chips were missing, so the four packs were reachable solely by
  // typing in the search box or by eyeballing the 20 entries under Buildings.
  filter: { category: 'all', search: '', purpleCityOnly: false, purpleRooftopOnly: false, blueRooftopOnly: false, hvacOnly: false, nightCityRailOnly: false, electricOnly: false, neonRiseOnly: false, pipeOnly: false, traversalOnly: false, buildingOnly: false, warehouseOnly: false, coffeeBarOnly: false, apartmentOnly: false, martOnly: false, libraryOnly: false, electronicsOnly: false, nightCityWallOnly: false, checkpointOnly: false, chestOnly: false, npcOnly: false, litterOnly: false, miorOnly: false },

  // UI toggles
  showGrid: true,
  guardsOn: false,      // authoring-time placement guards. DEFAULT OFF so
                        // Chief can freely place decorations anywhere. Toggle
                        // ON to reject floating placements + wall overlaps
                        // (runtime collision is always unaffected).
  // (no autoGrammar flag â€” the tile grammar rule was REMOVED per Chief's ruling,
  //  not made optional. See the TILE GRAMMAR: REMOVED note above.)
  snapOverride: 'auto', // 'auto' | 1 | 16 | 32. Chief-controlled override for
                        // placement snap and drag delta. 'auto' preserves the
                        // per-ref default behavior (terrain=32, gameplay=16,
                        // decoration=1 or asset-defined).
  magneticSnap: true,   // when true, decoration placement magnetically snaps
                        // to same-family sibling edges/rows within Â±12px so
                        // pieces abut and rows align without pixel-perfect
                        // cursor precision. Toggle in toolbar.
  // â”€â”€ Level workflow / persistence â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  dirty:           false,   // true when unsaved changes exist since load/save
  lastSavedAt:     null,    // Date.now() timestamp of last successful save
  availableLevels: [],      // populated by persistence.discoverLevels() at boot
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function notify() { for (const fn of listeners) fn(); }

// â”€â”€ Data loading â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The editor consumes the CURATED semantic manifest at assets/ASSET_MANIFEST.json
// (owned by Aki). The raw filesystem index at assets/asset_index.json exists
// for discovery/tooling but is NOT the level-building browser source.
//
// ASSET_MANIFEST.json shape:  { _schema, _note, assets: [ { id, path, category,
// tags, frame_width, frame_height, frame_count?, fps?, directions?, loop?, notes? } ] }
//
// We normalize each entry into a common { path, name, category, width, height,
// tags, isAnimation, raw } shape so downstream UI/tools use one field set.
// Cache-bust both manifest fetches with the deployed build SHA. GitHub Pages
// serves with ~10-minute max-age; without this, an editor opened right after a
// push kept showing deleted/renamed palette entries as broken tiles until the
// HTTP cache expired (bit Chief after the 2026-09-12 asset purge).
import { BUILD } from './buildinfo.js';
// The import-map version changes with every Builder module update. buildinfo.js
// can lag behind on shared branches, so it must not key the asset HTTP cache.
const _bust = '?v=' + (new URL(import.meta.url).searchParams.get('v') || BUILD?.shaShort || Date.now());

export async function loadManifest(url = 'assets/ASSET_MANIFEST.json') {
  const res = await fetch(url + _bust, { cache: 'no-store' });
  if (!res.ok) throw new Error('manifest fetch failed: ' + res.status);
  const raw = await res.json();
  const source = Array.isArray(raw.assets) ? raw.assets : (Array.isArray(raw.items) ? raw.items : []);
  const items = source.map(a => _normalizeManifestEntry(a));

  // â”€â”€ Purple City disk-index merge â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Aki curates ASSET_MANIFEST.json manually; art files that exist on disk
  // but haven't been added to the manifest yet are invisible to the editor.
  // We fetch a static disk-index (PURPLE_CITY_INDEX.json â€” generated from
  // the actual filesystem contents) and append any un-manifested entry
  // as a FALLBACK. If Aki later adds the same file, her metadata wins on
  // next reload because it's normalized first and we skip by path here.
  try {
    const idxRes = await fetch('assets/PURPLE_CITY_INDEX.json' + _bust);
    if (idxRes.ok) {
      const idx = await idxRes.json();
      const known = new Set(items.map(it => it.path));
      const added = [];
      for (const raw of (idx.assets || [])) {
        if (!raw.path || known.has(raw.path)) continue;
        const entry = _normalizeManifestEntry(raw);
        // Mark provenance so the sidebar can badge these as "disk-only".
        entry.source = 'disk-index';
        added.push(entry);
      }
      items.push(...added);
      if (added.length > 0) console.info('[editor] purple_city index added', added.length, 'un-manifested asset(s)');
    }
  } catch { /* index optional â€” silent */ }

  state.manifest = { source: raw, items, count: items.length };
  notify();
  return state.manifest;
}

// Extracted so both the main manifest and the disk-index use the same shape.
function _normalizeManifestEntry(a) {
  const path = a.path || '';
  const isAnimation = path.indexOf('{') >= 0;
  return {
    id:          a.id || path,
    path:        path,
    name:        a.name || a.id || path.split('/').pop().replace(/\.png$/i, ''),
    category:    a.category || 'other',
    // Modular-family tag: Aki-authored assets that magnetically join
    // edge-to-edge with peers sharing the same family string. Optional â€”
    // absence means the asset uses normal (folder-fallback) magnetic behavior.
    family:      a.family || null,
    width:       a.frame_width  || a.width  || 32,
    height:      a.frame_height || a.height || 32,
    tags:        a.tags || [],
    isAnimation: isAnimation,
    // Fractional (0..1) alpha-content box relative to the source PNG's own
    // pixel dimensions â€” see assetVisualBox() below. Absent on assets whose
    // art already fills its canvas edge-to-edge (no trim needed).
    trim:        a.trim || null,
    raw:         a,
  };
}

// Resolve a decoration's TIGHT visual box in world units, from its manifest
// trim fraction. Falls back to the full placed w/h when the asset has no
// trim (already tight) or isn't found (unknown src â€” never shrink to zero).
// `src` is the decoration's stored asset path; w/h are its PLACED dims
// (what decoDimensions resolved at placement time, i.e. ref.w/ref.h).
export function assetVisualBox(src, w, h) {
  const item = state.manifest && Array.isArray(state.manifest.items)
    ? state.manifest.items.find(it => it.path === src)
    : null;
  const t = item && item.trim;
  if (!t) return { x: 0, y: 0, w, h };
  return { x: t.x * w, y: t.y * h, w: t.w * w, h: t.h * h };
}

// Resolve a manifest entry by its `id` field — used by NPC rendering/placement,
// which refers to its sprite via `assetId`, not a decoration `src` path.
export function manifestItemById(id) {
  if (!state.manifest || !Array.isArray(state.manifest.items) || !id) return null;
  return state.manifest.items.find(it => it.id === id) || null;
}

export async function loadLevel(url) {
  // A refresh must not reload a browser/CDN-cached authored level.
  const freshUrl = new URL(url, window.location.href);
  freshUrl.searchParams.set('_level', String(Date.now()));
  const res = await fetch(freshUrl.href, { cache: 'no-store' });
  if (!res.ok) throw new Error('level fetch failed: ' + url + ' â†’ ' + res.status);
  state.level = await res.json();
  state.levelPath = url;
  // Reset camera to level origin, clear dirty flag (fresh load = clean)
  state.camera.x = 0;
  state.camera.y = 0;
  state.dirty = false;
  notify();
  return state.level;
}

// â”€â”€ Derived helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Row count is inferred from tiles.length / cols. Keeps level flexible.
export function levelRows() {
  const L = state.level;
  return L ? Math.floor(L.tiles.length / L.cols) : 0;
}
export function levelPixelWidth()  { return state.level ? state.level.cols * TILE_SIZE : 0; }
export function levelPixelHeight() { return levelRows() * TILE_SIZE; }

// Extract unique categories from the loaded manifest â€” DO NOT hard-code.
export function manifestCategories() {
  if (!state.manifest) return [];
  const set = new Set();
  for (const it of state.manifest.items) set.add(it.category);
  return [...set].sort();
}

// Filter manifest by current filter state.
// Background-category assets are excluded here â€” they appear in filteredBackgroundItems().
export function filteredManifestItems() {
  if (!state.manifest) return [];
  const { category, search, purpleCityOnly, purpleRooftopOnly, blueRooftopOnly, hvacOnly, nightCityRailOnly, electricOnly, neonRiseOnly, pipeOnly, traversalOnly, buildingOnly, warehouseOnly, coffeeBarOnly, apartmentOnly, martOnly, libraryOnly, electronicsOnly, nightCityWallOnly, checkpointOnly, chestOnly, npcOnly, litterOnly, miorOnly } = state.filter;
  const q = search.trim().toLowerCase();
  return state.manifest.items.filter(it => {
    // Hand-authored spawn assets stay available even when random generation
    // excludes them. Explicit pack filters still restrict their paths below.
    const isSpawnAsset = it.category === 'player' || !!(it.raw && it.raw.spawnsKind);
    // CHIEF 2026-09-26: "the new electric HVAC unit and the other electric props need to be
    // filtered together". They were not, because source_hvac never appeared in the palette
    // AT ALL: it carries generation.eligible:false and the rule below read that as "retired".
    //
    // eligible:false means "the AUTO GENERATE level builder must not place this at random"
    // — source_hvac's own note says "Puzzle-critical electrical object — requires scripted
    // placement by level designer". It was never meant to mean "hide from the designer".
    // Its note even ends "Appears under the HVAC quick-filter in the asset browser", which
    // it did not. There is also no + HVAC button in the SPAWN OBJECTS panel, so the HVAC
    // source was unplaceable by ANY route.
    //
    // The contradiction was already in this function: isSpawnAsset exists precisely so spawn
    // assets "always show", and the line below was overruling it two lines earlier. Scoped
    // to spawn assets only — ineligible TILES stay hidden, so Aki's palette is unchanged
    // apart from the four spawn entries that were always meant to be visible.
    if (it.raw && it.raw.generation && it.raw.generation.eligible === false && !isSpawnAsset) return false;
    // Genuinely retired art stays hidden no matter what it declares.
    if (it.tags && it.tags.indexOf('retired') >= 0) return false;
    // An NPC's walk/greeting clips are internal states of the placeable character.
    if (it.category === 'npc' && it.raw?.spawnsKind !== 'npc') return false;
    // Background assets live in their own section — exclude from tile/object grid.
    if (it.category === 'background') return false;
    if (category !== 'all' && it.category !== category) return false;
    if (purpleCityOnly    && !/\/purple_city\//.test(it.path || '')) return false;
    // Rooftop filters are tile palettes. HVAC art shares the purple pack's
    // folder but belongs under HVAC/Electric, rather than the terrain filter.
    if (purpleRooftopOnly && (it.category !== 'tile' || !/\/purple_rooftop\/tiles\//.test(it.path || ''))) return false;
    if (blueRooftopOnly   && (it.category !== 'tile' || !/\/blue_rooftop\/tiles\//.test(it.path || ''))) return false;
    // Night City Wall: the walkable cap/fill/slab tiles AND the back-wall pieces in one palette.
    if (nightCityWallOnly && !/\/night_city_wall\/(tiles|walls)\//.test(it.path || '')) return false;
    if (hvacOnly          && !(it.tags && it.tags.indexOf('hvac') >= 0)) return false;
    if (nightCityRailOnly && !isSpawnAsset && !/\/night-city-rail\//.test(it.path || '')) return false;
    // Electric groups the HVAC source WITH the 5 props (Chief's ruling above). It is a tag
    // test, not an isSpawnAsset exemption — an explicit filter must still filter, otherwise
    // every spawn asset would leak into every pack filter.
    if (electricOnly     && !(it.tags && it.tags.indexOf('electric') >= 0))     return false;
    if (neonRiseOnly     && !(it.tags && it.tags.indexOf('neon_rise_dressing') >= 0)) return false;
    // AKI_19: tag-driven, not a hard-coded name list — any future asset
    // tagged 'pipe' in ASSET_MANIFEST.json joins this filter automatically.
    if (traversalOnly && !(it.tags && it.tags.includes('traversal'))) return false;
    if (pipeOnly        && !(it.tags && it.tags.indexOf('pipe') >= 0))             return false;
    // Same tag-driven pattern as AKI_19: any asset tagged 'building' joins
    // this filter automatically, no hard-coded id list to maintain.
    if (buildingOnly    && !(it.tags && it.tags.indexOf('building') >= 0))        return false;
    // CHIEF 2026-10-03: the four night-city building packs each get their own chip. Buildings
    // (above) shows all 20 at once, which is not much better than scrolling.
    //
    // TWO OF THESE LABELS DO NOT MATCH THEIR TAG, and that is the whole reason this was easy
    // to get wrong: Chief says "apartment" and "mart", but Aki tagged them 'abandoned'
    // (folder abandoned_apartment) and 'convenience_store' (folder convenience_store). There
    // is no 'apartment' tag and no 'mart' tag anywhere in the manifest. Searching for one
    // finds nothing, so anyone adding these later would reasonably conclude the art is
    // missing. The chip label follows Chief's vocabulary; the predicate follows Aki's tag.
    //
    // Tag-driven like AKI_19, so new art joins a pack automatically with no id list here.
    if (warehouseOnly   && !(it.tags && it.tags.indexOf('warehouse') >= 0))          return false;
    if (coffeeBarOnly   && !(it.tags && it.tags.indexOf('coffee_bar') >= 0))         return false;
    if (apartmentOnly   && !(it.tags && it.tags.indexOf('abandoned') >= 0))          return false;
    if (martOnly        && !(it.tags && it.tags.indexOf('convenience_store') >= 0))  return false;
    if (libraryOnly     && !(it.tags && it.tags.indexOf('library') >= 0))            return false;
    if (electronicsOnly && !(it.tags && it.tags.indexOf('garrys_electronics') >= 0)) return false;
    // Tag-driven, same pattern as traversal/building — any asset tagged 'checkpoint' joins automatically.
    if (checkpointOnly  && !(it.tags && it.tags.indexOf('checkpoint') >= 0))        return false;
    // Tag-driven, same pattern — any asset tagged 'chest' joins automatically (all 4 chest variants already carry it).
    if (chestOnly       && !(it.tags && it.tags.indexOf('chest') >= 0))             return false;
    // Tag-driven, same pattern — any asset tagged 'npc' joins automatically (ambient background NPCs like the smoke-break pair).
    if (npcOnly          && !(it.tags && it.tags.indexOf('npc') >= 0))               return false;
    // Tag-driven, same pattern -- any asset tagged 'litter' joins automatically (newspaper/receipt/cup/can street debris).
    if (litterOnly       && !(it.tags && it.tags.indexOf('litter') >= 0))            return false;
    // MIOR District (12-27): every MIOR tile, building, prop, power source and enemy carries
    // the 'mior_district' tag, so one chip shows the whole district kit.
    if (miorOnly         && !(it.tags && it.tags.indexOf('mior_district') >= 0))     return false;
    if (q && it.name.toLowerCase().indexOf(q) < 0 && it.path.toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
}

// Return only background-category manifest items, optionally filtered by tag.
export function filteredBackgroundItems(packTag = null) {
  if (!state.manifest) return [];
  return state.manifest.items.filter(it => {
    if (it.category !== 'background') return false;
    if (packTag && !(it.tags && it.tags.indexOf(packTag) >= 0)) return false;
    return true;
  });
}

// Returns the active level's background pack key, or null.
export function currentLevelBackground() {
  return (state.level && state.level.background) || null;
}

// AKI_18: named background parallax layers that accept a vertical pixel
// offset, matching the layer keys in src_scroll/background.js. Label text
// shown in the Builder's Background section; order here is bottom-to-top
// (matches the DOM stacking order background.js builds).
export const BG_OFFSET_LAYERS = [
  { key: 'sky',   label: 'Distant skyline' },
  { key: 'mid',   label: 'Midground skyline' },
  { key: 'track', label: 'Elevated track / train' },
  { key: 'front', label: 'Front skyline' },
];

// Returns the active level's background offsets, one entry per
// BG_OFFSET_LAYERS key, defaulting missing/absent keys to 0 so levels saved
// before this feature existed render identically to before.
export function currentBackgroundOffsets() {
  const o = (state.level && state.level.backgroundOffsets) || {};
  const out = {};
  for (const { key } of BG_OFFSET_LAYERS) out[key] = o[key] || 0;
  return out;
}

// Returns the active level's per-layer hide flags, one entry per
// BG_OFFSET_LAYERS key, defaulting missing/absent keys to false (visible)
// so levels saved before this feature existed show every layer as before.
export function currentBackgroundLayersHidden() {
  const o = (state.level && state.level.backgroundLayersHidden) || {};
  const out = {};
  for (const { key } of BG_OFFSET_LAYERS) out[key] = !!o[key];
  return out;
}

// â”€â”€ Setters (call notify() automatically) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export function setTool(t)              { state.tool = t; notify(); }
export function setSelectedAsset(item)  { state.selectedAsset = item; notify(); }
export function setSelectedTile(n)      { state.selectedTile = n; notify(); }
export function setFilterCategory(c)    { state.filter.category = c; notify(); }
export function setFilterSearch(s)      { state.filter.search = s; notify(); }
export function setPurpleCityOnly(v)     { state.filter.purpleCityOnly = !!v; notify(); }
export function setPurpleRooftopOnly(v)  { state.filter.purpleRooftopOnly = !!v; notify(); }
export function setBlueRooftopOnly(v)      { state.filter.blueRooftopOnly = !!v; notify(); }
export function setHvacOnly(v)             { state.filter.hvacOnly = !!v; notify(); }
export function setNightCityRailOnly(v)    { state.filter.nightCityRailOnly = !!v; notify(); }
export function setElectricOnly(v)       { state.filter.electricOnly = !!v; notify(); }
export function setMiorOnly(v)           { state.filter.miorOnly = !!v; notify(); }
export function setNeonRiseOnly(v)       { state.filter.neonRiseOnly = !!v; notify(); }
export function setNightCityWallOnly(v)  { state.filter.nightCityWallOnly = !!v; notify(); }
export function setPipeOnly(v)           { state.filter.pipeOnly = !!v; notify(); }
export function setBuildingOnly(v)       { state.filter.buildingOnly = !!v; notify(); }
// Chief 2026-10-03 — the four night-city building packs.
export function setWarehouseOnly(v)      { state.filter.warehouseOnly = !!v; notify(); }
export function setCoffeeBarOnly(v)      { state.filter.coffeeBarOnly = !!v; notify(); }
export function setApartmentOnly(v)      { state.filter.apartmentOnly = !!v; notify(); }
export function setMartOnly(v)           { state.filter.martOnly = !!v; notify(); }
export function setLibraryOnly(v)        { state.filter.libraryOnly = !!v; notify(); }
export function setElectronicsOnly(v)    { state.filter.electronicsOnly = !!v; notify(); }
// Set the level's background pack key (null = no background).
// Marks the level dirty so save picks up the change.
export function setLevelBackground(packKey) {
  if (!state.level) return;
  if (packKey) {
    state.level.background = packKey;
  } else {
    delete state.level.background;
  }
  state.dirty = true;
  notify();
}
// Absent abilities means legacy play: both attacks enabled.
export function setLevelAbility(name, enabled) {
  if (!state.level || !['melee', 'bolt'].includes(name)) return;
  const abilities = { ...state.level.abilities, [name]: !!enabled };
  if (abilities.melee !== false && abilities.bolt !== false) delete state.level.abilities;
  else state.level.abilities = abilities;
  state.dirty = true;
  notify();
}
export function setShowGrid(v)          { state.showGrid = v; notify(); }
export function setGuardsOn(v)           { state.guardsOn = !!v; notify(); }
export function setMagneticSnap(v)       { state.magneticSnap = !!v; notify(); }
export function setSnapOverride(v) {
  // Accept 'auto' | 1 | 16 | 32. Anything else falls back to 'auto'.
  if (v === 'auto' || v === 1 || v === 16 || v === 32) state.snapOverride = v;
  else state.snapOverride = 'auto';
  notify();
}
// Effective snap for a placement/drag: Chief's override wins over the per-ref
// default. Terrain always stays at TILE_SIZE regardless of override â€” the game
// grid is inviolable.
export function effectiveSnap(fallback) {
  if (fallback === SNAP_TERRAIN) return SNAP_TERRAIN;
  const o = state.snapOverride;
  if (o === 1 || o === 16 || o === 32) return o;
  return fallback;
}

// Flash a red rejection marker at world (x,y). Renderer picks up
// state.rejectFlash and draws a fading red X. Auto-clears after 700ms so
// Chief always sees WHY his click "did nothing" â€” no more silent rejects.
let _flashTimer = null;
export function flashPlacementReject(worldX, worldY, msg = 'blocked') {
  state.rejectFlash = { x: worldX, y: worldY, msg, at: Date.now() };
  if (_flashTimer) clearTimeout(_flashTimer);
  _flashTimer = setTimeout(() => { state.rejectFlash = null; notify(); }, 700);
  notify();
}

// Snap indicator overlay â€” set every time magnetic edge snap FIRES, cleared
// when the snap goes away. Renderer picks up state.snapIndicator and draws
// a bright green edge-line at the abut edge plus row-align tick marks.
//   { edgeAxis: 'x'|'y', edgeVal, y0, y1, x0, x1 }  in world coords
// Cleared by tools whenever no snap is active (drag ends OR mouse moves
// out of magnetic range). Not time-based â€” reflects the CURRENT snap.
export function setSnapIndicator(payload) {
  state.snapIndicator = payload || null;
  notify();
}

// Camera helpers
export function panCamera(dxScreen, dyScreen) {
  state.camera.x -= dxScreen / state.camera.zoom;
  state.camera.y -= dyScreen / state.camera.zoom;
  notify();
}
export function zoomCamera(factor, anchorScreenX, anchorScreenY) {
  // Zoom toward the mouse position: world point under cursor stays under cursor.
  const c = state.camera;
  const worldX = c.x + anchorScreenX / c.zoom;
  const worldY = c.y + anchorScreenY / c.zoom;
  // Max was 4; Chief needs two more 1.25x steps in (4 * 1.25^2 = 6.25).
  c.zoom = Math.max(0.25, Math.min(6.25, c.zoom * factor));
  c.x = worldX - anchorScreenX / c.zoom;
  c.y = worldY - anchorScreenY / c.zoom;
  notify();
}
export function resetZoom() { state.camera.zoom = 1; notify(); }

// Coordinate conversion â€” the ONLY place these live.
export function screenToWorld(sx, sy) {
  const c = state.camera;
  return { x: c.x + sx / c.zoom, y: c.y + sy / c.zoom };
}
export function worldToScreen(wx, wy) {
  const c = state.camera;
  return { x: (wx - c.x) * c.zoom, y: (wy - c.y) * c.zoom };
}

// Snap a world coordinate to the tile grid. Returns tile column/row.
export function worldToTile(wx, wy) {
  return { col: Math.floor(wx / TILE_SIZE), row: Math.floor(wy / TILE_SIZE) };
}

// Get / set a tile in the loaded level. Silent no-op if out of bounds.
export function getTile(col, row) {
  const L = state.level;
  if (!L) return 0;
  if (col < 0 || col >= L.cols || row < 0 || row >= levelRows()) return 0;
  return L.tiles[row * L.cols + col];
}
export function setTile(col, row, value) {
  const L = state.level;
  if (!L) return false;
  if (col < 0 || col >= L.cols || row < 0 || row >= levelRows()) return false;
  const idx = row * L.cols + col;
  if (L.tiles[idx] === value) return false;
  L.tiles[idx] = value;
  notify();
  return true;
}

// â”€â”€ Tile rotation â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Rotation is stored in a parallel array L.tileRotations, one entry per
// L.tiles cell. Values are DEGREES in {0, 90, 180, 270}. Missing array or
// short array = all zeros (rotation defaults off). Rotation is a purely
// visual attribute â€” collision still uses tileIsSolid on L.tiles unchanged.
export function getTileRotation(col, row) {
  const L = state.level;
  if (!L) return 0;
  if (col < 0 || col >= L.cols || row < 0 || row >= levelRows()) return 0;
  const arr = L.tileRotations;
  if (!Array.isArray(arr)) return 0;
  const idx = row * L.cols + col;
  return arr[idx] || 0;
}
export function setTileRotation(col, row, degrees) {
  const L = state.level;
  if (!L) return false;
  if (col < 0 || col >= L.cols || row < 0 || row >= levelRows()) return false;
  const norm = (((Number(degrees) || 0) % 360) + 360) % 360;
  if (norm !== 0 && norm !== 90 && norm !== 180 && norm !== 270) return false;
  if (!Array.isArray(L.tileRotations) || L.tileRotations.length !== L.tiles.length) {
    L.tileRotations = new Array(L.tiles.length).fill(0);
  }
  const idx = row * L.cols + col;
  if (L.tileRotations[idx] === norm) return false;
  L.tileRotations[idx] = norm;
  notify();
  return true;
}

// ── Tile flip ─────────────────────────────────────────────────────────────────
// Chief 2026-09-26: "add a flip button next to rotate on the level editor; i wanna fllip
// the orientation of the tile".
// Stored in a parallel array L.tileFlips, one entry per L.tiles cell, 1 = mirrored
// horizontally, 0 / missing / short array = not flipped. Exactly the same shape as
// tileRotations, so it round-trips through save/load for free and old level files stay valid.
//
// WHY HORIZONTAL ONLY IS THE COMPLETE ANSWER, not a shortcut:
// a horizontal mirror combined with the four rotations already available generates all EIGHT
// orientations of a square tile (the dihedral group). A separate vertical-flip button would
// add no reachable orientation — vertical flip is H-flip plus a 180 rotate. So one button.
//
// Purely visual, like rotation: collision still reads tileIsSolid on L.tiles untouched.
export function getTileFlip(col, row) {
  const L = state.level;
  if (!L) return false;
  if (col < 0 || col >= L.cols || row < 0 || row >= levelRows()) return false;
  const arr = L.tileFlips;
  if (!Array.isArray(arr)) return false;
  return !!arr[row * L.cols + col];
}
export function setTileFlip(col, row, flipped) {
  const L = state.level;
  if (!L) return false;
  if (col < 0 || col >= L.cols || row < 0 || row >= levelRows()) return false;
  if (!Array.isArray(L.tileFlips) || L.tileFlips.length !== L.tiles.length) {
    L.tileFlips = new Array(L.tiles.length).fill(0);
  }
  const idx = row * L.cols + col;
  const next = flipped ? 1 : 0;
  if (L.tileFlips[idx] === next) return false;
  L.tileFlips[idx] = next;
  notify();
  return true;
}

// Append a decoration to the current level. Silently no-ops if level has no
// decorations array or nothing loaded. Returns the appended entry.
export function addDecoration(entry) {
  const L = state.level;
  if (!L) return null;
  if (!Array.isArray(L.decorations)) L.decorations = [];
  L.decorations.push(entry);
  notify();
  return entry;
}

export function setTraversalOnly(v) { state.filter.traversalOnly = !!v; notify(); }
export function setCheckpointOnly(v) { state.filter.checkpointOnly = !!v; notify(); }
export function setChestOnly(v) { state.filter.chestOnly = !!v; notify(); }
export function setNpcOnly(v) { state.filter.npcOnly = !!v; notify(); }
export function setLitterOnly(v) { state.filter.litterOnly = !!v; notify(); }
