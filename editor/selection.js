import { sourceBox } from '../src_scroll/source-visuals.js';
import { HERO_SIZE, HERO_FEET_Y } from '../src_scroll/hero-render.js';
import { npcGeometry } from '../src_scroll/npc-geometry.js';
import { ENFORCER_GEOMETRY } from './enforcer-geometry.js';
import { ELITE_GEOMETRY } from './elite-geometry.js';
import { MIOR_GEOMETRY, isMiorEditorType } from './mior-geometry.js';
// selection.js — tracks what is currently selected in the editor.
//
// Selection covers every kind of level content:
//   • decorations: Set<Object>   — identity references into level.decorations[]
//   • tiles:       Set<string>   — grid cells as "col,row" strings
//   • sources:     Set<Object>   — level.sources[]      (yellow "C" markers)
//   • gates:       Set<Object>   — level.gates[]        (cyan/magenta outlines)
//   • switches:    Set<Object>   — level.switches[]     (orange "S" markers)
//   • checkpoints: Set<Object>   — level.checkpoints[]  (green "CP" markers)
//   • enemies:     Set<Object>   — level.enemies[]      (red squares)
//   • playerStart: boolean       — the SPAWN triangle (0 or 1 instances per level)
//
// Rendering (renderer.js) reads this and draws yellow outlines on everything
// that's selected. Tools (select tool, delete, copy/paste) read and write it.
// Selection is transient (not saved with level). Cleared on level load.

import { state, notify, TILE_SIZE, levelRows, worldToScreen, assetVisualBox, isOpaqueAt, manifestItemById } from './state.js';

// Move-handle visual geometry (screen-space, constant across zoom).
export const MOVE_HANDLE_RADIUS = 6;   // dot radius in screen px (visual)
export const MOVE_HANDLE_HIT    = 10;  // click hit radius (visual + a little tolerance)
export const MOVE_HANDLE_OFFSET = 20;  // dot sits this far ABOVE the bbox top

// Extend state.selection lazily — state.js doesn't need to know these fields.
if (!state.selection) {
  state.selection = {
    decorations: new Set(),
    tiles:       new Set(),
    sources:     new Set(),
    gates:       new Set(),
    switches:    new Set(),
    checkpoints: new Set(),
    enemies:     new Set(),
    platforms:   new Set(),
    crates:      new Set(),   // was MISSING — selectByKind('crate') threw on s.crates.add
    chests:      new Set(),
    npcs:        new Set(),
    playerStart: false,
  };
  state.clipboard = null;
}

// Kinds that live in Sets (playerStart is a boolean, handled separately).
// 'crates' was missing here too, so clearSelection() silently left crates selected.
const SET_KINDS = ['decorations', 'sources', 'gates', 'switches', 'checkpoints', 'enemies', 'platforms', 'crates', 'chests', 'npcs'];

// ── Read helpers ─────────────────────────────────────────────────────────
export function selectedDecorations() { return [...state.selection.decorations]; }
export function selectedTiles()       { return [...state.selection.tiles].map(k => { const [c,r] = k.split(',').map(Number); return { col: c, row: r }; }); }
export function selectedSources()     { return [...state.selection.sources]; }
export function selectedGates()       { return [...state.selection.gates]; }
export function selectedSwitches()    { return [...state.selection.switches]; }
export function selectedCheckpoints() { return [...state.selection.checkpoints]; }
export function selectedEnemies()     { return [...state.selection.enemies]; }
export function selectedPlatforms()  { return [...state.selection.platforms]; }
export function selectedNpcs()        { return [...(state.selection.npcs || [])]; }
export function isPlayerStartSelected() { return state.selection.playerStart; }

export function isSelected(dec)       { return state.selection.decorations.has(dec); }
export function isTileSelected(c, r)  { return state.selection.tiles.has(c + ',' + r); }

export function hasSelection() {
  const s = state.selection;
  if (s.playerStart) return true;
  if (s.tiles.size > 0) return true;
  for (const k of SET_KINDS) if (s[k].size > 0) return true;
  return false;
}
export function selectionCount() {
  const s = state.selection;
  let n = s.tiles.size + (s.playerStart ? 1 : 0);
  for (const k of SET_KINDS) n += s[k].size;
  return n;
}

// Return every selected level object grouped by kind. Used by delete + move.
// Skips playerStart from the list (returned via .playerStart flag).
export function selectedObjectsByKind() {
  const s = state.selection;
  return {
    decorations: selectedDecorations(),
    sources:     selectedSources(),
    gates:       selectedGates(),
    switches:    selectedSwitches(),
    checkpoints: selectedCheckpoints(),
    enemies:     selectedEnemies(),
    platforms:   selectedPlatforms(),
    npcs:        selectedNpcs(),
    playerStart: s.playerStart ? state.level?.playerStart : null,
  };
}

// Flat list of every selectable {kind, ref} currently selected. Used by move.
export function selectedRefs() {
  const s = state.selection;
  const out = [];
  for (const d of s.decorations) out.push({ kind: 'decoration', ref: d });
  for (const o of s.sources)     out.push({ kind: 'source',     ref: o });
  for (const o of s.gates)       out.push({ kind: 'gate',       ref: o });
  for (const o of s.switches)    out.push({ kind: 'switch',     ref: o });
  for (const o of s.checkpoints) out.push({ kind: 'checkpoint', ref: o });
  for (const o of s.enemies)     out.push({ kind: 'enemy',      ref: o });
  for (const o of s.platforms)  out.push({ kind: 'platform',    ref: o });
  // Crates were omitted here, so a selected crate was never added to the move
  // tool's drag set — it highlighted but refused to move with the group.
  for (const o of (s.crates  || [])) out.push({ kind: 'crate',  ref: o });
  for (const o of (s.chests || [])) out.push({ kind: 'chest',  ref: o });
  for (const o of (s.npcs   || [])) out.push({ kind: 'npc',    ref: o });
  if (s.playerStart && state.level?.playerStart) out.push({ kind: 'playerStart', ref: state.level.playerStart });
  return out;
}

// ── Mutation ─────────────────────────────────────────────────────────────
export function clearSelection() {
  const s = state.selection;
  s.decorations.clear();
  s.tiles.clear();
  s.sources.clear();
  s.gates.clear();
  s.switches.clear();
  s.checkpoints.clear();
  s.enemies.clear();
  s.platforms.clear();
  if (s.crates) s.crates.clear();   // was missing — crates stayed selected forever
  if (s.chests) s.chests.clear();
  if (s.npcs) s.npcs.clear();
  s.playerStart = false;
  notify();
}

// Generic dispatcher: select an object of any kind. If additive is false,
// clears the whole selection first. If true, adds without disturbing others.
export function selectByKind(kind, ref, additive = false) {
  if (!additive) clearSelection();
  const s = state.selection;
  if (kind === 'playerStart') { s.playerStart = true; }
  else if (kind === 'decoration') s.decorations.add(ref);
  else if (kind === 'source')     s.sources.add(ref);
  else if (kind === 'gate')       s.gates.add(ref);
  else if (kind === 'switch')     s.switches.add(ref);
  else if (kind === 'checkpoint') s.checkpoints.add(ref);
  else if (kind === 'enemy')      s.enemies.add(ref);
  else if (kind === 'platform')   s.platforms.add(ref);
  else if (kind === 'crate')      s.crates.add(ref);
  else if (kind === 'chest')      s.chests.add(ref);
  else if (kind === 'npc')        s.npcs.add(ref);
  else if (kind === 'tile')       s.tiles.add(ref);   // ref is "col,row"
  else return;
  notify();
}

export function toggleByKind(kind, ref) {
  const s = state.selection;
  if (kind === 'playerStart') { s.playerStart = !s.playerStart; }
  else if (kind === 'decoration') s.decorations.has(ref) ? s.decorations.delete(ref) : s.decorations.add(ref);
  else if (kind === 'source')     s.sources.has(ref)     ? s.sources.delete(ref)     : s.sources.add(ref);
  else if (kind === 'gate')       s.gates.has(ref)       ? s.gates.delete(ref)       : s.gates.add(ref);
  else if (kind === 'switch')     s.switches.has(ref)    ? s.switches.delete(ref)    : s.switches.add(ref);
  else if (kind === 'checkpoint') s.checkpoints.has(ref) ? s.checkpoints.delete(ref) : s.checkpoints.add(ref);
  else if (kind === 'enemy')      s.enemies.has(ref)     ? s.enemies.delete(ref)     : s.enemies.add(ref);
  else if (kind === 'platform')   s.platforms.has(ref)   ? s.platforms.delete(ref)   : s.platforms.add(ref);
  else if (kind === 'crate')      s.crates.has(ref)      ? s.crates.delete(ref)      : s.crates.add(ref);
  else if (kind === 'chest')      s.chests.has(ref)      ? s.chests.delete(ref)      : s.chests.add(ref);
  else if (kind === 'npc')        s.npcs.has(ref)        ? s.npcs.delete(ref)        : s.npcs.add(ref);
  else if (kind === 'tile')       s.tiles.has(ref)       ? s.tiles.delete(ref)       : s.tiles.add(ref);
  else return;
  notify();
}

// Convenience: check membership by kind
export function isRefSelected(kind, ref) {
  const s = state.selection;
  if (kind === 'playerStart') return s.playerStart;
  if (kind === 'decoration') return s.decorations.has(ref);
  if (kind === 'source')     return s.sources.has(ref);
  if (kind === 'gate')       return s.gates.has(ref);
  if (kind === 'switch')     return s.switches.has(ref);
  if (kind === 'checkpoint') return s.checkpoints.has(ref);
  if (kind === 'enemy')      return s.enemies.has(ref);
  if (kind === 'platform')   return s.platforms.has(ref);
  if (kind === 'crate')      return s.crates.has(ref);
  if (kind === 'chest')      return s.chests.has(ref);
  if (kind === 'npc')        return s.npcs.has(ref);
  if (kind === 'tile')       return s.tiles.has(ref);
  return false;
}

// Legacy sugar (kept so tools.js's existing calls still work while callers
// migrate to selectByKind).
export function selectDecoration(dec, additive = false)  { selectByKind('decoration', dec, additive); }
export function toggleDecoration(dec)                    { toggleByKind('decoration', dec); }
export function deselectDecoration(dec)                  { state.selection.decorations.delete(dec); notify(); }
export function selectTile(col, row, additive = false)   { selectByKind('tile', col + ',' + row, additive); }
export function deselectTile(col, row)                   { state.selection.tiles.delete(col + ',' + row); notify(); }
export function toggleTile(col, row)                     { const k = col + ',' + row; state.selection.tiles.has(k) ? state.selection.tiles.delete(k) : state.selection.tiles.add(k); notify(); }
// ── Hit-testing ──────────────────────────────────────────────────────────
// TWO rects per object, deliberately distinct:
//
//   boundingRect(kind, ref)  → tight VISUAL bounds. Used to draw selection
//                              outlines, position the move handle, and
//                              compute selection bboxes for the group snap
//                              math. Matches exactly what the user sees.
//
//   hitRect(kind, ref)       → generous CLICK bounds. Used by objectAt so
//                              tiny gameplay markers (12–14 px in world
//                              space) are actually clickable without pixel
//                              precision. Decorations & gates use their full
//                              footprint (already generous). Never used for
//                              rendering.
//
// This is the "click anywhere on the object and move it" fix — decoupling
// visual size from clickable size so a 14 px source marker can be grabbed
// from a comfortable ~28 px world zone.

// Minimum world-space click target size for tiny gameplay markers. Gives a
// forgiving grab zone even at 100% zoom. Larger objects use their own bounds.
const MIN_CLICK_TARGET = 28;

// Returns tight VISUAL bounds. Do not use for click hit-testing.
export function boundingRect(kind, ref) {
  if (!ref) return null;
  // Decorations: many of these PNGs carry large transparent padding inside
  // their canvas (PixelLab draws art at inconsistent margins) â€” using the
  // full ref.w/ref.h here made the yellow selection box, and the click
  // target under objectAt(), balloon way past the visible sprite. Shrink to
  // the asset's precomputed trim box (see assetVisualBox in state.js) when
  // one exists; untrimmed assets (art already fills the canvas) fall back
  // to the full footprint unchanged.
  if (kind === 'decoration') {
    const box = assetVisualBox(ref.src, ref.w, ref.h);
    return { x: ref.x + box.x, y: ref.y + box.y, w: box.w, h: box.h };
  }
  if (kind === 'gate')       return { x: ref.x, y: ref.y, w: ref.w, h: ref.h };
  // Source: the runtime HITBOX is 28×28 at x,y, but the generator SPRITE is 64×64
  // drawn at (x-18, y-34) — see renderer.js::_drawSources. The box wraps what you
  // SEE, so clicking the visible generator selects it and the outline matches the
  // art (Chief's rule, 2026-09-12). Runtime collision is unaffected: this is an
  // editor-only selection rect.
  if (kind === 'source') {
    const b = sourceBox(ref);
    // Prop sources (streetlight, HVAC, camera, etc. - CHIEF 2026-09-26) draw
    // their own full-size art via sourceBox, same as decorations draw their
    // full placed footprint. Same trim fraction applies for the same reason:
    // the art has transparent padding (and, for the streetlight, a thin
    // pole under a wide head) that the selection box must not balloon to
    // cover. Frame 00 stands in for all frames - they share one canvas size.
    if (ref.kind === 'prop' && ref.sprite) {
      const box = assetVisualBox(ref.sprite + '00.png', b.dW, b.dH);
      return { x: b.dX + box.x, y: b.dY + box.y, w: box.w, h: box.h };
    }
    return { x: b.dX, y: b.dY, w: b.dW, h: b.dH };
  }
  // Switch: 56x56 art (wall_switch/switch_off.png or switch_on.png) drawn centred on
  // the hitbox cx and bottom-aligned to the hitbox bottom. Anchor from electricity.js
  // Switch._drawWall: dX = Math.round(cx - 56/2) = x-17, dY = (y+22)-56 = y-34.
  // Both switch styles use the same art size, so one bounding rect covers all.
  // Runtime hitbox (22x22) is untouched — this only affects selection and move handle.
  if (kind === 'switch')     return { x: ref.x - 17, y: ref.y - 34, w: 56, h: 56 };
  // Checkpoint: x = CENTRE, y = standing-ground line (documented in docs/reference/LEVEL_SCHEMA.md).
  // The box wraps the VISIBLE SIGN, not the old 22x22 trigger dot that used to sit
  // at its base (Chief 2026-09-12: "checkpoint box anchored to the bottom of the
  // sprite"). Derived from the same measured art bbox the renderer uses —
  // 17,10..103,117 inside a 128 frame at scale 56/108 — which yields a 44x56 box
  // standing ON the ground line. Clicking the sign now selects it.
  if (kind === 'checkpoint') return { x: ref.x - 22, y: ref.y - 56, w: 44, h: 56 };
  // Enemy: x,y = top-left. w/h NOT in JSON — derive from type to match runtime class.
  if (kind === 'enemy' && isMiorEditorType(ref.type)) {
    const g = MIOR_GEOMETRY[ref.type];
    return { x: ref.x, y: ref.y, w: g.W, h: g.H };
  }
  if (kind === 'enemy') {
    const ew = ref.type === 'patrol' ? 20 : ['drone', 'sky-sentry'].includes(ref.type) ? 40 : ref.type === 'wheel-drone' ? 38 : ref.type === 'enforcer' ? ENFORCER_GEOMETRY.W : ref.type === 'elite-operative' ? ELITE_GEOMETRY.W : 22;
    const eh = ref.type === 'patrol' ? 26 : ['drone', 'sky-sentry'].includes(ref.type) ? 36 : ref.type === 'wheel-drone' ? 34 : ref.type === 'enforcer' ? ENFORCER_GEOMETRY.H : ref.type === 'elite-operative' ? ELITE_GEOMETRY.H : 24;
    return { x: ref.x, y: ref.y, w: ew, h: eh };
  }
  // Platform: x,y = top-left. w/h explicit or defaulted to match MovingPlatform class.
  if (kind === 'platform') return { x: ref.x, y: ref.y, w: ref.w || 96, h: ref.h || 12 };
  // Crate: x,y = top-left. w/h explicit or defaulted to 32×32.
  if (kind === 'crate')    return { x: ref.x, y: ref.y, w: ref.w || 32, h: ref.h || 32 };
  // Chest: x,y = top-left of the runtime 32x32 hitbox.
  if (kind === 'chest')    return { x: ref.x, y: ref.y, w: 32, h: 32 };
  // NPC: x,y = FEET anchor (bottom-centre), not top-left — see docs/reference/LEVEL_SCHEMA.md
  // "NPC" section. ORDER 23: selection must hit the visible sprite silhouette,
  // not a generic placeholder box, so overlapping clicks resolve to whichever
  // NPC's actual art is on top. Resolve real size from the manifest entry
  // (width/height × ref.scale) and apply its trim fraction the same way
  // assetVisualBox() does for decorations. Falls back to the old generic
  // 64×128 box only when the manifest hasn't loaded yet or the assetId is
  // unknown — never shrinks to zero.
  if (kind === 'npc') {
    const item = manifestItemById(ref.assetId);
    if (item) {
      return npcGeometry(item, ref.x, ref.y, ref.scale, ref.facing).visible;
    }
    return { x: ref.x - 32, y: ref.y - 128, w: 64, h: 128 };
  }
  // SPAWN triangle points right — 14x14 rect from (x, y).
  // playerStart: 20×30 collision box, but the idle sprite is 92×92 drawn at
  // (x-36, y-48) — see renderer.js::_drawPlayerStart. Wrap the visible player.
  if (kind === 'playerStart') return { x: Math.round(ref.x + 10 - HERO_SIZE / 2), y: Math.round(ref.y + 30 - HERO_FEET_Y), w: HERO_SIZE, h: HERO_SIZE };
  return null;
}

// Returns generous CLICK bounds. Always at least MIN_CLICK_TARGET square.
// Centered on the visual bounding rect. For decorations larger than the
// minimum, the rect matches the visual footprint (already easy to click).
export function hitRect(kind, ref) {
  const bb = boundingRect(kind, ref);
  if (!bb) return null;
  if (bb.w >= MIN_CLICK_TARGET && bb.h >= MIN_CLICK_TARGET) return bb;
  const cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
  const w = Math.max(bb.w, MIN_CLICK_TARGET);
  const h = Math.max(bb.h, MIN_CLICK_TARGET);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

// Find topmost selectable object at a world coord. Search order (top of
// z-stack first): playerStart → gameplay markers → decorations. Uses
// hitRect() throughout so small markers are forgiving to click. If two
// hit-rects overlap, the one drawn on top wins (playerStart > markers >
// last-placed decoration).
export function objectAt(worldX, worldY) {
  const L = state.level;
  if (!L) return null;

  // playerStart — highest priority (single object; don't fall through if hit)
  if (L.playerStart) {
    const psHit = hitRect('playerStart', L.playerStart);
    if (psHit && _hits(psHit, worldX, worldY)) return { kind: 'playerStart', ref: L.playerStart };
  }

  // Gameplay markers next
  for (const [kind, arr] of [
    ['source',     L.sources     || []],
    ['gate',       L.gates       || []],
    ['switch',     L.switches    || []],
    ['checkpoint', L.checkpoints || []],
    ['enemy',      L.enemies     || []],
    ['platform',   L.platforms   || []],
    ['crate',      L.crates      || []],
    ['chest',      L.chests      || []],
    ['npc',        L.npcs        || []],
  ]) {
    for (let i = arr.length - 1; i >= 0; i--) {
      const ref = arr[i];
      const rect = hitRect(kind, ref);
      if (rect && _hits(rect, worldX, worldY)) {
        // Prop sources share the decoration problem: a trimmed box is still
        // a rectangle, and a thin-pole/wide-head sprite leaves transparent
        // gaps inside it. Check the real pixel before claiming the click;
        // a miss falls through to the next source, then gates/switches/etc,
        // then decorations, then terrain - same chain as everything else.
        if (kind === 'source' && ref.kind === 'prop' && ref.sprite) {
          const b = sourceBox(ref);
          const u = b.dW ? (worldX - b.dX) / b.dW : 0.5;
          const v = b.dH ? (worldY - b.dY) / b.dH : 0.5;
          if (!isOpaqueAt(ref.sprite + '00.png', u, v)) continue;
        }
        return { kind, ref };
      }
    }
  }

  // Front/legacy decorations next (they sit on top of terrain visually). The trimmed
  // hitRect is still a rectangle, but non-convex art (e.g. a thin lamp
  // pole under a wide curved head) leaves genuinely transparent gaps
  // inside that rectangle. A click landing in one of those gaps must fall
  // through to whatever is drawn beneath (another decoration, then
  // terrain) rather than grabbing this decoration just because the click
  // was inside its bounding box (Chief: too easy to grab the lamp when
  // aiming for the wall behind it).
  if (Array.isArray(L.decorations)) {
    for (let i = L.decorations.length - 1; i >= 0; i--) {
      const d = L.decorations[i];
      if (d.tileLayer === 'back') continue;
      const rect = hitRect('decoration', d);
      if (rect && _hits(rect, worldX, worldY)) {
        const u = d.w ? (worldX - d.x) / d.w : 0.5;
        const v = d.h ? (worldY - d.y) / d.h : 0.5;
        if (isOpaqueAt(d.src, u, v)) return { kind: 'decoration', ref: d };
        // transparent pixel at this exact spot — keep searching lower z-order
      }
    }
  }

  // Terrain tiles before explicitly backed art, matching what is visible.
  if (Array.isArray(L.tiles) && L.cols) {
    const col = Math.floor(worldX / TILE_SIZE);
    const row = Math.floor(worldY / TILE_SIZE);
    if (col >= 0 && col < L.cols && row >= 0) {
      const idx = row * L.cols + col;
      const v = L.tiles[idx];
      if (v && v !== 0) {                       // solid OR platform
        return { kind: 'tile', ref: col + ',' + row };
      }
    }
  }
  // Backed decorations remain selectable where they protrude beyond tiles.
  if (Array.isArray(L.decorations)) {
    for (let i = L.decorations.length - 1; i >= 0; i--) {
      const d = L.decorations[i];
      if (d.tileLayer !== 'back') continue;
      const rect = hitRect('decoration', d);
      if (rect && _hits(rect, worldX, worldY)) {
        const u = d.w ? (worldX - d.x) / d.w : 0.5;
        const v = d.h ? (worldY - d.y) / d.h : 0.5;
        if (isOpaqueAt(d.src, u, v)) return { kind: 'decoration', ref: d };
      }
    }
  }
  return null;
}
function _hits(r, x, y) { return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; }

// Legacy: kept for backcompat with clipboard.js paste-select. Deprecated.
export function decorationAt(worldX, worldY) {
  const hit = objectAt(worldX, worldY);
  return hit && hit.kind === 'decoration' ? hit.ref : null;
}

// Return decorations whose bounding rect intersects the world-space rectangle.
export function decorationsInRect(x, y, w, h) {
  const L = state.level;
  if (!L || !Array.isArray(L.decorations)) return [];
  const x2 = x + w, y2 = y + h;
  const out = [];
  for (const d of L.decorations) {
    if (d.x + d.w > x && d.x < x2 && d.y + d.h > y && d.y < y2) out.push(d);
  }
  return out;
}

// Return tile cells whose 32x32 rect intersects the world rect (solid only).
export function tilesInRect(x, y, w, h) {
  const L = state.level;
  if (!L) return [];
  const rows = levelRows();
  const c0 = Math.max(0, Math.floor(x / TILE_SIZE));
  const r0 = Math.max(0, Math.floor(y / TILE_SIZE));
  const c1 = Math.min(L.cols - 1, Math.floor((x + w - 1) / TILE_SIZE));
  const r1 = Math.min(rows - 1,   Math.floor((y + h - 1) / TILE_SIZE));
  const out = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (L.tiles[r * L.cols + c] !== 0) out.push({ col: c, row: r });
    }
  }
  return out;
}

// Return all gameplay-marker refs whose bounding rect intersects the world rect.
// Grouped by kind for use by marquee.
export function objectsInRect(x, y, w, h) {
  const L = state.level;
  if (!L) return {};
  const out = { sources: [], gates: [], switches: [], checkpoints: [], enemies: [], platforms: [], crates: [], chests: [], npcs: [], playerStart: false };
  const check = (kind, ref) => {
    const r = boundingRect(kind, ref);
    return r && r.x + r.w > x && r.x < x + w && r.y + r.h > y && r.y < y + h;
  };
  for (const o of L.sources     || []) if (check('source',     o)) out.sources.push(o);
  for (const o of L.gates       || []) if (check('gate',       o)) out.gates.push(o);
  for (const o of L.switches    || []) if (check('switch',     o)) out.switches.push(o);
  for (const o of L.checkpoints || []) if (check('checkpoint', o)) out.checkpoints.push(o);
  for (const o of L.enemies     || []) if (check('enemy',      o)) out.enemies.push(o);
  for (const o of L.platforms   || []) if (check('platform',   o)) out.platforms.push(o);
  for (const o of L.crates      || []) if (check('crate',      o)) out.crates.push(o);
  for (const o of L.chests      || []) if (check('chest',      o)) out.chests.push(o);
  for (const o of L.npcs        || []) if (check('npc',        o)) out.npcs.push(o);
  if (L.playerStart && check('playerStart', L.playerStart)) out.playerStart = true;
  return out;
}

// ── Move handle ──────────────────────────────────────────────────────────
// A visible dot-handle sits above the top-center of the current selection's
// bounding box. Only rendered when at least one MOVABLE ref is selected
// (tiles alone don't get a handle — tiles aren't currently movable). Multi-
// selection produces ONE handle at the union bbox. Constant screen size
// across zoom because computed in screen space at render time.

// World-space bounding box of every currently-selected movable ref. Returns
// { x, y, w, h } in world coords or null when there's nothing movable selected.
//
// CHIEF BUG 2026-09-19: tiles used to be excluded here, with the comment "tiles
// aren't currently movable". That is no longer true — tile drag landed with
// captureTileDrag/commitTileDrag in tools.js — and the exclusion meant a TILE-ONLY
// selection produced NO move handle, so there was literally no dot to grab. Two drag
// mutations passed a 19-assertion suite because nothing ever clicked the handle;
// adding a handle test is what surfaced this. Tiles are included now, so terrain gets
// the same handle affordance as every other selectable thing.
export function selectedBoundingBox() {
  const refs = selectedRefs();
  const tiles = selectedTiles();
  // NOT `refs.length === 0` — selectedRefs() deliberately omits tiles (they are a
  // Set of "col,row" keys, not object refs), so bailing on refs alone returned null
  // for a tile-only selection and killed the handle before the tile loop ran.
  if (refs.length === 0 && tiles.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  // Terrain cells: "col,row" keys, so the rect comes from grid math, not ref.x/y.
  for (const { col, row } of tiles) {
    const x = col * TILE_SIZE, y = row * TILE_SIZE;
    if (x             < minX) minX = x;
    if (y             < minY) minY = y;
    if (x + TILE_SIZE > maxX) maxX = x + TILE_SIZE;
    if (y + TILE_SIZE > maxY) maxY = y + TILE_SIZE;
  }
  for (const { kind, ref } of refs) {
    const r = boundingRect(kind, ref);
    if (!r) continue;
    if (r.x         < minX) minX = r.x;
    if (r.y         < minY) minY = r.y;
    if (r.x + r.w   > maxX) maxX = r.x + r.w;
    if (r.y + r.h   > maxY) maxY = r.y + r.h;
  }
  if (!isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

// Screen-space position of the move handle dot. Returns { sx, sy, r } or null.
// The `r` returned is the VISUAL radius; use MOVE_HANDLE_HIT for click testing.
// Because everything is computed in screen space, the handle size does not
// scale with camera zoom — which is exactly what Chief asked for.
export function moveHandleScreen() {
  const bb = selectedBoundingBox();
  if (!bb) return null;
  const topCenterWorldX = bb.x + bb.w / 2;
  const topCenterWorldY = bb.y;
  const p = worldToScreen(topCenterWorldX, topCenterWorldY);
  return { sx: p.x, sy: p.y - MOVE_HANDLE_OFFSET, r: MOVE_HANDLE_RADIUS };
}

// Test whether a canvas-local (sx, sy) hits the current move handle.
export function moveHandleContains(sx, sy) {
  const h = moveHandleScreen();
  if (!h) return false;
  const dx = sx - h.sx, dy = sy - h.sy;
  return (dx * dx + dy * dy) <= (MOVE_HANDLE_HIT * MOVE_HANDLE_HIT);
}
