// tools.js — modular tool implementations.
// Each tool is a plain object matching the ToolInterface:
//   {
//     name:   string,
//     cursor: string CSS cursor,
//     onMouseDown(evt, canvas),
//     onMouseMove(evt, canvas),
//     onMouseUp  (evt, canvas),
//     onWheel   (evt, canvas)    // optional
//   }
// Adding a new tool: define an object below, add it to TOOLS at the bottom,
// add a matching button in editor.html's toolbar.

import { defaultChargeFor } from './charge-defaults.js';
import { MIOR_GEOMETRY, isMiorEditorType } from './mior-geometry.js';
import {
  screenToWorld, worldToTile, TILE_SIZE,
  panCamera, zoomCamera, state, notify,
  snapPoint, snapDelta, snapForAsset, snapForRef, groupSnap,
  SNAP_DECORATION_DEFAULT, effectiveSnap,
  decoDimensions, getCachedImage,
  tileValueForAssetId, tileIsSolid, tileSupportsStanding, getTile, levelRows,
  flashPlacementReject,
} from './state.js';
import * as Actions from './actions.js';
import * as History from './history.js';
import * as Selection from './selection.js';
import { ENFORCER_GEOMETRY } from './enforcer-geometry.js';
import { ELITE_GEOMETRY } from './elite-geometry.js';

// Convert a mouse event into canvas-INTERNAL (backing-store) pixel coords.
//
// getBoundingClientRect() returns CSS pixels. evt.clientX/Y are CSS pixels.
// canvas.width/height are BACKING-STORE pixels. worldToScreen() and every
// drawImage call in renderer.js produce/consume BACKING-store coords. If
// the CSS box has been stretched or compressed relative to the backing
// store — which happens whenever the grid layout resizes the canvas box
// between fitCanvas() calls, or on HiDPI displays if we ever raise the
// backing resolution — a raw CSS-pixel mouse coord will hit-test at the
// wrong world position. Scale by (backing / CSS) so click coords land in
// the same coordinate space that render uses.
export function canvasCoords(evt, canvas) {
  const r = canvas.getBoundingClientRect();
  const scaleX = r.width  > 0 ? canvas.width  / r.width  : 1;
  const scaleY = r.height > 0 ? canvas.height / r.height : 1;
  return {
    sx: (evt.clientX - r.left) * scaleX,
    sy: (evt.clientY - r.top)  * scaleY,
  };
}
export function worldUnderMouse(evt, canvas) {
  const { sx, sy } = canvasCoords(evt, canvas);
  return screenToWorld(sx, sy);
}
// Exported so main.js's tile readout resolves the cell through the SAME conversion the
// tools use, including the canvas backing-store scale. A second copy of this maths in
// main.js could name a different tile than the one Place/Erase actually edits, which is
// worse than no readout at all.
export function tileUnderMouse(evt, canvas) {
  const w = worldUnderMouse(evt, canvas);
  return worldToTile(w.x, w.y);
}
function isTerrainCategory(cat) {
  return cat === 'tile' || cat === 'terrain' || cat === 'tileset';
}
// Legacy terrain-snap alias (32-only). Retained because paste-anchor code in
// clipboard.js used to import it. Prefer snapPoint() from state.js.
function snapToGrid(worldX, worldY) { return snapPoint(worldX, worldY, TILE_SIZE); }

// ── Magnetic edge snap ────────────────────────────────────────────────────
// Two-tier match:
//   TIER 1 (modular family): asset.family set. Only siblings carrying the
//     SAME dec.family are considered. When any horizontal abut candidate is
//     within threshold, we snap X (edge-to-edge, zero gap) AND lock Y to
//     that sibling's Y exactly, so pieces of any width tile perfectly.
//   TIER 2 (folder fallback): asset.family absent. Siblings match by
//     src-folder ≈ asset.category. Per-axis independent snap (abut or
//     column/row-align). Same behavior as before.
// Threshold is SCREEN-space pixels (10). Divided by camera.zoom so the
// magnetic grab feels the same at any zoom level.
const MAGNETIC_SCREEN_PX = 10;
let _snapIndicatorClearTimer = null;    // one-shot placement flash timer
function _folderFromSrc(src) {
  if (!src) return '';
  const parts = src.split('/');
  return parts.length >= 2 ? parts[parts.length - 2] : '';
}
function _folderFamilyMatch(decSrc, assetCat) {
  const f = _folderFromSrc(decSrc);
  if (!f || !assetCat) return false;
  return f === assetCat || f === assetCat + 's';
}
// Returns {pos, indicator}. exclude is an optional Set of decoration refs
// (used when dragging so a decoration doesn't snap to itself).
// indicator is null when no snap fired, or a payload describing the abut
// edge and row for the renderer to draw.
function _magneticEdgeSnap(pos, dims, asset, L, exclude) {
  if (!state.magneticSnap) return { pos, indicator: null };
  if (!L || !Array.isArray(L.decorations) || L.decorations.length === 0) return { pos, indicator: null };
  if (!asset) return { pos, indicator: null };
  const zoom = (state.camera && state.camera.zoom) ? state.camera.zoom : 1;
  const threshold = MAGNETIC_SCREEN_PX / zoom;                // world-space
  const myL = pos.x, myR = pos.x + dims.w, myT = pos.y, myB = pos.y + dims.h;

  // TIER 1 — Modular family: strict edge-abut + Y-lock to sibling.
  if (asset.family) {
    let bestDx = 0, bestDxAbs = threshold + 1, matchedSib = null, matchedKind = null;
    for (const s of L.decorations) {
      if (!s || (exclude && exclude.has(s))) continue;
      if (s.family !== asset.family) continue;
      if (typeof s.x !== 'number' || typeof s.y !== 'number') continue;
      const sL = s.x, sR = s.x + (s.w || 0);
      const candidates = [
        { d: sR - myL, kind: 'right-of-sib' },   // my.L = sib.R
        { d: sL - myR, kind: 'left-of-sib'  },   // my.R = sib.L
      ];
      for (const c of candidates) {
        const a = Math.abs(c.d);
        if (a <= threshold && a < bestDxAbs) {
          bestDx = c.d; bestDxAbs = a; matchedSib = s; matchedKind = c.kind;
        }
      }
    }
    if (matchedSib) {
      const newPos = { x: pos.x + bestDx, y: matchedSib.y };
      // Indicator: vertical line at the abut edge, spanning both bboxes.
      const edgeX = matchedKind === 'right-of-sib'
        ? (matchedSib.x + matchedSib.w)     // sib right edge
        : matchedSib.x;                      // sib left edge
      const y0 = Math.min(newPos.y, matchedSib.y);
      const y1 = Math.max(newPos.y + dims.h, matchedSib.y + (matchedSib.h || 0));
      return { pos: newPos, indicator: { edgeAxis: 'x', edgeVal: edgeX, y0, y1 } };
    }
    // Y-only row-align fallback.
    let bestDy = 0, bestDyAbs = threshold + 1, rowSib = null;
    for (const s of L.decorations) {
      if (!s || (exclude && exclude.has(s))) continue;
      if (s.family !== asset.family) continue;
      if (typeof s.y !== 'number') continue;
      const dy = s.y - pos.y;
      const a = Math.abs(dy);
      if (a <= threshold && a < bestDyAbs) { bestDy = dy; bestDyAbs = a; rowSib = s; }
    }
    if (rowSib) {
      const newPos = { x: pos.x, y: pos.y + bestDy };
      const x0 = Math.min(newPos.x, rowSib.x);
      const x1 = Math.max(newPos.x + dims.w, rowSib.x + (rowSib.w || 0));
      return { pos: newPos, indicator: { edgeAxis: 'y', edgeVal: rowSib.y, x0, x1 } };
    }
    return { pos, indicator: null };
  }

  // TIER 2 — Folder-fallback: per-axis independent (previous behavior).
  const cat = String(asset.category || '').toLowerCase();
  if (!cat) return { pos, indicator: null };
  let bestDx = 0, bestDxAbs = threshold + 1;
  let bestDy = 0, bestDyAbs = threshold + 1;
  for (const s of L.decorations) {
    if (!s || (exclude && exclude.has(s))) continue;
    if (typeof s.x !== 'number' || typeof s.y !== 'number') continue;
    if (!_folderFamilyMatch(s.src, cat)) continue;
    const sL = s.x, sR = s.x + (s.w || 0), sT = s.y, sB = s.y + (s.h || 0);
    const dxCandidates = [ sR - myL, sL - myR, sL - myL, sR - myR ];
    for (const d of dxCandidates) {
      const a = Math.abs(d);
      if (a <= threshold && a < bestDxAbs) { bestDx = d; bestDxAbs = a; }
    }
    const dyCandidates = [ sB - myT, sT - myB, sT - myT, sB - myB ];
    for (const d of dyCandidates) {
      const a = Math.abs(d);
      if (a <= threshold && a < bestDyAbs) { bestDy = d; bestDyAbs = a; }
    }
  }
  if (bestDx === 0 && bestDy === 0) return { pos, indicator: null };
  return { pos: { x: pos.x + bestDx, y: pos.y + bestDy }, indicator: null };
}

// ── Drag magnetic helper ────────────────────────────────────────────────
// Applies modular-family magnetic snap during drag. Handles both single-
// piece and multi-piece drags:
//   • SINGLE family piece: snap that piece against sibling row.
//   • MULTI-PIECE drag: pick the "leader" (leftmost family piece in the
//     group) and compute the magnetic offset it would need against
//     siblings OUTSIDE the group. Apply that (dx, dy) to EVERY piece in
//     the group so relative spacing is preserved and the whole assembled
//     row locks onto the target row.
//   • No family piece in group: no-op (LCM behavior preserved).
// Excludes group members from candidate siblings so the group never snaps
// to itself.
// Also publishes state.snapIndicator when a snap fires (or clears it).
function _applyDragMagnetic(origPositions) {
  if (!origPositions) { state.snapIndicator = null; return null; }
  const L = state.level;
  if (!L) { state.snapIndicator = null; return null; }
  const groupRefs = [...origPositions.keys()];
  const familyRefs = groupRefs.filter(r => r && r.family);
  if (familyRefs.length === 0) { state.snapIndicator = null; return null; }
  // Leader = leftmost family piece (deterministic tie-break by top).
  familyRefs.sort((a, b) => (a.x - b.x) || (a.y - b.y));
  const leader = familyRefs[0];
  const exclude = new Set(groupRefs);   // don't snap to any group member
  const pseudo = { family: leader.family, category: '' };
  const dims = { w: leader.w || 0, h: leader.h || 0 };
  const before = { x: leader.x, y: leader.y };
  const { pos: snapped, indicator } = _magneticEdgeSnap(before, dims, pseudo, L, exclude);
  const dx = snapped.x - before.x;
  const dy = snapped.y - before.y;
  if (dx === 0 && dy === 0) { state.snapIndicator = null; return leader; }
  // Shift EVERY group member by the same delta so relative spacing is kept.
  for (const ref of groupRefs) {
    if (ref && typeof ref.x === 'number' && typeof ref.y === 'number') {
      ref.x += dx;
      ref.y += dy;
    }
  }
  state.snapIndicator = indicator;
  return leader;
}
// ── TILE DRAG (Chief bug 2026-09-19: "i have tiles selected and cant click hold
// and drag them to a new location") ─────────────────────────────────────────────
//
// ROOT CAUSE: terrain tiles are selectable but were never movable. Selection.objectAt
// returns { kind:'tile', ref:"col,row" } — a STRING key into the flat tiles array, not
// an object with numeric x/y. The move path assumed objects:
//     _origPositions = new Map([[hit.ref, { x: hit.ref.x, y: hit.ref.y }]])
// so for a tile that stored {x:undefined, y:undefined}, and onMouseMove then did
// `ref.x = orig.x + dx` on a string primitive — which in an ES module (always strict
// mode) THROWS TypeError. The handle path was worse: it filtered on
// `typeof ref.x === 'number'`, so tiles were silently dropped and the group drag moved
// nothing at all. That is exactly the reported symptom.
//
// Terrain is grid-authored, so a tile drag is always quantized to TILE_SIZE — the
// AUTO/1/16/32 snap override deliberately does NOT apply to terrain.
//
// Overlap safety: source values are ALL read before ANY write. Clearing sources first
// and writing after means a drag that overlaps its own origin (the common case — one
// tile to the right) cannot eat its own cells.
function captureTileDrag() {
  const L = state.level;
  if (!L || !Array.isArray(L.tiles)) return null;
  const cells = Selection.selectedTiles()
    .map(({ col, row }) => ({ col, row, val: L.tiles[row * L.cols + col] }))
    .filter(c => c.val !== undefined);
  if (cells.length === 0) return null;
  // Full snapshot of the terrain array: the live preview restores from this every
  // mousemove, so a moving drag never compounds its own edits.
  return { cells, base: Array.from(L.tiles) };
}

// Quantize a world-space drag delta into whole tile steps.
function tileDelta(dxRaw, dyRaw) {
  return { dCol: Math.round(dxRaw / TILE_SIZE), dRow: Math.round(dyRaw / TILE_SIZE) };
}

// Live preview — mutates the terrain array directly so the existing renderer shows it
// with no renderer change. Always rebuilt from `base`, never incrementally.
function previewTileDrag(td, dCol, dRow) {
  const L = state.level;
  if (!L || !td) return;
  const rows = levelRows();
  for (let i = 0; i < td.base.length; i++) L.tiles[i] = td.base[i];
  for (const c of td.cells) L.tiles[c.row * L.cols + c.col] = 0;          // lift
  for (const c of td.cells) {                                            // place
    const nc = c.col + dCol, nr = c.row + dRow;
    if (nc < 0 || nc >= L.cols || nr < 0 || nr >= rows) continue;        // off-grid: drop
    L.tiles[nr * L.cols + nc] = c.val;
  }
}

// Commit as ONE undoable composite. Restores the pristine array first so every
// setTile action records a truthful oldVal — otherwise undo would restore the
// preview state rather than the state before the drag.
function commitTileDrag(td, dCol, dRow) {
  const L = state.level;
  if (!L || !td) return false;
  if (dCol === 0 && dRow === 0) { previewTileDrag(td, 0, 0); return false; }
  const rows = levelRows();
  const inBounds = (c, r) => c >= 0 && c < L.cols && r >= 0 && r < rows;
  // Refuse a drag that would push any selected tile off the grid, rather than
  // silently deleting part of the player's selection.
  const offGrid = td.cells.some(c => !inBounds(c.col + dCol, c.row + dRow));
  if (offGrid) {
    previewTileDrag(td, 0, 0);
    if (typeof flashPlacementReject === 'function') flashPlacementReject();
    return false;
  }
  for (let i = 0; i < td.base.length; i++) L.tiles[i] = td.base[i];       // pristine
  const dest = new Set(td.cells.map(c => (c.row + dRow) + ',' + (c.col + dCol)));
  const actions = [];
  for (const c of td.cells) {                                            // lift
    if (dest.has(c.row + ',' + c.col)) continue;    // stays covered by the move
    const a = Actions.setTile(c.col, c.row, 0);
    if (a) actions.push(a);
  }
  for (const c of td.cells) {                                            // place
    const a = Actions.setTile(c.col + dCol, c.row + dRow, c.val);
    if (a) actions.push(a);
  }
  if (actions.length === 0) return false;
  for (const a of actions) a.forward();
  History.record(actions.length === 1 ? actions[0] : History.makeComposite(actions, 'move_tiles'));
  // Selection follows the tiles, so the highlight and a second drag both track.
  Selection.clearSelection();
  for (const c of td.cells) Selection.selectTile(c.col + dCol, c.row + dRow, true);
  return true;
}
// ── POINTER TOOL ────────────────────────────────────────────────────────
// Default everyday editing tool. Simpler than Select — no marquee, no shift-
// additive. Its whole job is: pick one thing, move it, done.
//
//   • Click on empty space         → clear selection
//   • Click on an object           → single-select that object (replaces any
//                                    prior selection — no shift-additive here)
//   • Click on already-selected    → begin drag-move (single object)
//   • Drag empty space             → nothing (NO marquee; that's Select's job)
//
// Works on every selectable kind: decorations, sources, gates, switches,
// checkpoints, enemies, and playerStart (SPAWN). Uses the same generic
// Selection.objectAt hit-test and Actions.moveObject that Select uses, so
// undo/redo goes through the exact same history path.
export const pointerTool = {
  name:   'pointer',
  cursor: 'default',
  _mode:  null,           // null | 'move' | 'idle'
  _startWorld: null,
  _origPositions: null,   // Map<ref, {x, y}> for move undo (single object)
  _tileDrag: null,        // terrain cells being dragged (see captureTileDrag)
  onMouseDown(evt, canvas) {
    if (evt.button !== 0) return;

    // ─ Handle-drag path ─ if the click landed on the move-handle dot,
    // begin a group drag of the current selection using LCM snap.
    const { sx, sy } = canvasCoords(evt, canvas);
    if (Selection.moveHandleContains(sx, sy)) {
      const refs = Selection.selectedRefs();
      // Tile-only selections have refs.length === 0 (selectedRefs omits tiles), so
      // gating on refs alone made the handle inert for terrain — the dot appeared and
      // did nothing, then fell through to objectAt() and CLEARED the selection.
      const tileCells = Selection.selectedTiles().length;
      if (refs.length > 0 || tileCells > 0) {
        const w = worldUnderMouse(evt, canvas);
        this._startWorld = w;
        this._mode = 'move';
        this._origPositions = new Map();
        for (const { ref } of refs) {
          if (ref && typeof ref.x === 'number' && typeof ref.y === 'number') {
            this._origPositions.set(ref, { x: ref.x, y: ref.y });
          }
        }
        // Terrain in the selection is carried by captureTileDrag, NOT by
        // _origPositions — tiles are "col,row" strings and have no x/y. Before this
        // they were silently filtered out by the typeof guard above, so a handle drag
        // on a tile selection moved nothing.
        this._tileDrag = captureTileDrag();
        this._snap = groupSnap(refs);
        state.dragMove = { active: true, startWX: w.x, startWY: w.y, curWX: w.x, curWY: w.y };
        return;
      }
    }

    const w = worldUnderMouse(evt, canvas);
    this._startWorld = w;

    const hit = Selection.objectAt(w.x, w.y);

    if (!hit) {
      // Empty canvas → clear selection. No marquee (that's Select).
      Selection.clearSelection();
      this._mode = null;
      return;
    }

    const alreadySelected = Selection.isRefSelected(hit.kind, hit.ref);
    if (!alreadySelected) {
      // Click a different object → replace selection (no shift-additive)
      Selection.selectByKind(hit.kind, hit.ref, false);
    }

    // TERRAIN: dragged as a cell set, because a tile has no x/y to offset. If the
    // clicked tile is part of an existing multi-tile selection the WHOLE selection
    // moves — dragging a 20-tile block one cell right should not silently reduce it
    // to the single tile under the cursor. A bare click on an unselected tile
    // selected it just above, so the set is never empty here.
    if (hit.kind === 'tile') {
      this._mode = 'move';
      this._origPositions = null;
      this._tileDrag = captureTileDrag();
      state.dragMove = { active: true, startWX: w.x, startWY: w.y, curWX: w.x, curWY: w.y };
      return;
    }

    // Direct-click drag still moves only the clicked object (Pointer's
    // "just this one" behavior). Users wanting group drag should marquee
    // with Select then use the handle for the group.
    this._mode = 'move';
    this._origPositions = new Map([[hit.ref, { x: hit.ref.x, y: hit.ref.y }]]);
    this._snap = snapForRef(hit.kind, hit.ref);
    state.dragMove = { active: true, startWX: w.x, startWY: w.y, curWX: w.x, curWY: w.y };
  },

  onMouseMove(evt, canvas) {
    if (this._mode !== 'move') return;
    const w = worldUnderMouse(evt, canvas);
    // Live-preview: quantize delta to the ref's snap resolution. For pointer
    // the "group" is always the single clicked object, so snap comes from
    // whichever kind was hit (decoration.snap, or 16 for gameplay markers).
    const dxRaw = w.x - this._startWorld.x;
    const dyRaw = w.y - this._startWorld.y;

    // Terrain preview. Quantized to TILE_SIZE regardless of the AUTO/1/16/32 snap
    // override, because terrain is grid-authored — a tile at x=17 is not a thing.
    if (this._tileDrag) {
      const { dCol, dRow } = tileDelta(dxRaw, dyRaw);
      previewTileDrag(this._tileDrag, dCol, dRow);
    }

    // Objects (decorations / gameplay markers). Null when the drag is terrain-only.
    if (this._origPositions) {
      const s = effectiveSnap(this._snap ?? SNAP_DECORATION_DEFAULT);
      const { dx, dy } = snapDelta(dxRaw, dyRaw, s);
      for (const [ref, orig] of this._origPositions.entries()) {
        ref.x = orig.x + dx;
        ref.y = orig.y + dy;
      }
      // Modular-family magnetic snap while dragging a single family piece.
      _applyDragMagnetic(this._origPositions);
      _reanchorGameplay(this._origPositions);
    }
    state.dragMove.curWX = w.x;
    state.dragMove.curWY = w.y;
    import('./state.js').then(m => m.notify());
  },

  onMouseUp(evt, canvas) {
    if (this._mode === 'move') {
      // Terrain commit FIRST, while _startWorld is still valid. Uses the same
      // quantized delta the preview used, so what you released is what you get.
      if (this._tileDrag && this._startWorld && evt && canvas) {
        const w = worldUnderMouse(evt, canvas);
        const { dCol, dRow } = tileDelta(w.x - this._startWorld.x, w.y - this._startWorld.y);
        commitTileDrag(this._tileDrag, dCol, dRow);
      } else if (this._tileDrag) {
        previewTileDrag(this._tileDrag, 0, 0);       // no coords: put terrain back
      }

      if (this._origPositions) {
        // Commit as a single moveObject action (or empty if user just clicked
        // without dragging — makeComposite of [] is a no-op via History guard).
        const actions = [];
        for (const [ref, orig] of this._origPositions.entries()) {
          const dx = ref.x - orig.x;
          const dy = ref.y - orig.y;
          if (dx !== 0 || dy !== 0) actions.push(Actions.moveObject(ref, dx, dy));
        }
        if (actions.length > 0) {
          History.record(actions.length === 1 ? actions[0] : History.makeComposite(actions, 'move'));
        }
      }
      state.dragMove = null;
      state.snapIndicator = null;   // clear magnetic overlay on drag end
      // notify() only fires when a real move/drag happened above (dragMove/
      // snapIndicator actually changed, or a terrain/object move was committed).
      // It used to run unconditionally on EVERY mouseup, including ones that
      // never touched the canvas at all - this handler is wired on `window`,
      // not `canvas` (main.js), so releasing a click on ANY input/button
      // anywhere in the UI while the Pointer tool was active triggered a full
      // notify()-driven inspector-panel rebuild, which destroyed whatever
      // input you'd just clicked into (focus silently reverted to <body>).
      // That's the "can't type into the dialogue box" bug: typing itself
      // wasn't broken, every mouseup anywhere was quietly nuking focus first.
      import('./state.js').then(m => m.notify());
    }
    this._mode = null;
    this._origPositions = null;
    this._tileDrag = null;
    this._startWorld = null;
    this._snap = null;
  },
};

// ── SELECT TOOL ─────────────────────────────────────────────────────────
// Default tool. Behavior:
//   • Click on empty space           → clear selection + start marquee
//   • Click on decoration            → select that decoration (Shift = additive/toggle)
//   • Click on selected decoration   → begin drag-move (single or group)
//   • Drag empty space (no click)    → marquee rectangle, adds to selection on release
//
// state.marquee = { active, startWX, startWY, curWX, curWY } — read by renderer.
// state.dragMove = { active, startWX, startWY, curWX, curWY } — snapped drag delta.
export const selectTool = {
  name:   'select',
  cursor: 'default',
  _mode:  null,           // null | 'marquee' | 'move' | 'idle'
  _shift: false,
  _startWorld: null,
  _origPositions: null,   // Map<ref, {x, y}> snapshot across ALL kinds for move undo
  _tileDrag: null,        // terrain cells in the drag (see captureTileDrag)

  onMouseDown(evt, canvas) {
    if (evt.button !== 0) return;
    this._shift = evt.shiftKey;

    // ─ Handle-drag path ─ same as Pointer: hitting the move-handle dot
    // begins a group drag of whatever's currently selected.
    const cc = canvasCoords(evt, canvas);
    if (Selection.moveHandleContains(cc.sx, cc.sy)) {
      const refs = Selection.selectedRefs();
      // Tile-only selections have refs.length === 0 (selectedRefs omits tiles), so
      // gating on refs alone made the handle inert for terrain — the dot appeared and
      // did nothing, then fell through to objectAt() and CLEARED the selection.
      const tileCells = Selection.selectedTiles().length;
      if (refs.length > 0 || tileCells > 0) {
        const w0 = worldUnderMouse(evt, canvas);
        this._startWorld = w0;
        this._mode = 'move';
        this._origPositions = new Map();
        for (const { ref } of refs) {
          if (ref && typeof ref.x === 'number' && typeof ref.y === 'number') {
            this._origPositions.set(ref, { x: ref.x, y: ref.y });
          }
        }
        this._tileDrag = captureTileDrag();   // terrain rides along (see pointerTool)
        this._groupSnap = groupSnap(refs);
        state.dragMove = { active: true, startWX: w0.x, startWY: w0.y, curWX: w0.x, curWY: w0.y };
        return;
      }
    }

    const w = worldUnderMouse(evt, canvas);
    this._startWorld = w;
    const hit = Selection.objectAt(w.x, w.y);
    const alreadySelected = hit && Selection.isRefSelected(hit.kind, hit.ref);

    if (hit) {
      if (this._shift) {
        Selection.toggleByKind(hit.kind, hit.ref);
        this._mode = 'idle';
      } else if (alreadySelected) {
        // Begin drag-move of the current selection (all kinds)
        this._mode = 'move';
        this._origPositions = new Map();
        const refs = Selection.selectedRefs();
        for (const { ref } of refs) {
          if (ref && typeof ref.x === 'number' && typeof ref.y === 'number') {
            this._origPositions.set(ref, { x: ref.x, y: ref.y });
          }
        }
        this._tileDrag = captureTileDrag();   // terrain rides along
        this._groupSnap = groupSnap(refs);
        state.dragMove = { active: true, startWX: w.x, startWY: w.y, curWX: w.x, curWY: w.y };
      } else {
        // Select just this one, prep for potential drag
        Selection.selectByKind(hit.kind, hit.ref, false);
        this._mode = 'move';
        // A bare tile click drags the CELL SET, not a phantom object (tiles have no x/y).
        if (hit.kind === 'tile') { this._origPositions = null; this._tileDrag = captureTileDrag(); }
        else this._origPositions = new Map([[hit.ref, { x: hit.ref.x, y: hit.ref.y }]]);
        this._groupSnap = snapForRef(hit.kind, hit.ref);
        state.dragMove = { active: true, startWX: w.x, startWY: w.y, curWX: w.x, curWY: w.y };
      }
    } else {
      // Empty space — start marquee, optionally clearing selection
      if (!this._shift) Selection.clearSelection();
      this._mode = 'marquee';
      state.marquee = { active: true, startWX: w.x, startWY: w.y, curWX: w.x, curWY: w.y };
    }
  },

  onMouseMove(evt, canvas) {
    if (!this._mode) return;
    const w = worldUnderMouse(evt, canvas);
    if (this._mode === 'marquee') {
      state.marquee.curWX = w.x;
      state.marquee.curWY = w.y;
      import('./state.js').then(m => m.notify());
    } else if (this._mode === 'move') {
      // Group-move: preserve relative spacing. Quantize the delta ONCE using
      // the finest snap in the selection, then apply that same delta to every
      // ref. 32 is a multiple of 16 so mixed groups still land on valid grids.
      const dxRaw = w.x - this._startWorld.x;
      const dyRaw = w.y - this._startWorld.y;

      // Terrain rides the same drag, quantized to whole tiles.
      if (this._tileDrag) {
        const { dCol, dRow } = tileDelta(dxRaw, dyRaw);
        previewTileDrag(this._tileDrag, dCol, dRow);
      }

      if (this._origPositions) {
        const { dx, dy } = snapDelta(dxRaw, dyRaw, effectiveSnap(this._groupSnap ?? SNAP_DECORATION_DEFAULT));
        for (const [ref, orig] of this._origPositions.entries()) {
          ref.x = orig.x + dx;
          ref.y = orig.y + dy;
        }
        // Modular-family magnetic snap while dragging a single family piece.
        _applyDragMagnetic(this._origPositions);
        // Gameplay objects snap to the grid and sit on ground tiles (Chief
        // 2026-09-12). Runs AFTER the delta and magnetic passes so it has the final
        // say, and runs during the drag so the preview equals the committed result —
        // onMouseUp derives its delta from these same refs.
        _reanchorGameplay(this._origPositions);
      }
      state.dragMove.curWX = w.x;
      state.dragMove.curWY = w.y;
      import('./state.js').then(m => m.notify());
    }
  },

  onMouseUp(evt, canvas) {
    if (this._mode === 'marquee' && state.marquee && state.marquee.active) {
      const m = state.marquee;
      const x = Math.min(m.startWX, m.curWX);
      const y = Math.min(m.startWY, m.curWY);
      const wRect = Math.abs(m.curWX - m.startWX);
      const hRect = Math.abs(m.curWY - m.startWY);
      if (wRect >= 2 && hRect >= 2) {
        const decs  = Selection.decorationsInRect(x, y, wRect, hRect);
        const tiles = Selection.tilesInRect(x, y, wRect, hRect);
        const gp    = Selection.objectsInRect(x, y, wRect, hRect);
        if (!this._shift) Selection.clearSelection();
        for (const d of decs)  Selection.selectByKind('decoration', d, true);
        for (const t of tiles) Selection.selectByKind('tile', t.col + ',' + t.row, true);
        for (const o of gp.sources)     Selection.selectByKind('source',     o, true);
        for (const o of gp.gates)       Selection.selectByKind('gate',       o, true);
        for (const o of gp.switches)    Selection.selectByKind('switch',     o, true);
        for (const o of gp.checkpoints) Selection.selectByKind('checkpoint', o, true);
        for (const o of gp.enemies)     Selection.selectByKind('enemy',      o, true);
        for (const o of (gp.platforms||[])) Selection.selectByKind('platform', o, true);
        // Crates were missing here: objectsInRect returns them, but the marquee
        // never consumed gp.crates, so box-selecting a crate silently skipped it.
        for (const o of (gp.crates||[]))    Selection.selectByKind('crate',    o, true);
        if (gp.playerStart) Selection.selectByKind('playerStart', null, true);
      }
      state.marquee = null;
    } else if (this._mode === 'move') {
      // Terrain first, while _startWorld is still live.
      if (this._tileDrag && this._startWorld && evt && canvas) {
        const wUp = worldUnderMouse(evt, canvas);
        const { dCol, dRow } = tileDelta(wUp.x - this._startWorld.x, wUp.y - this._startWorld.y);
        commitTileDrag(this._tileDrag, dCol, dRow);
      } else if (this._tileDrag) {
        previewTileDrag(this._tileDrag, 0, 0);
      }
      if (this._origPositions) {
        // Commit the move as a composite of moveObject actions (works for any kind).
        const actions = [];
        for (const [ref, orig] of this._origPositions.entries()) {
          const dx = ref.x - orig.x;
          const dy = ref.y - orig.y;
          if (dx !== 0 || dy !== 0) {
            actions.push(Actions.moveObject(ref, dx, dy));
          }
        }
        if (actions.length > 0) History.record(History.makeComposite(actions, 'move'));
      }
      state.dragMove = null;
      state.snapIndicator = null;   // clear magnetic overlay on drag end
    }
    this._mode = null;
    this._origPositions = null;
    this._tileDrag = null;
    this._startWorld = null;
    this._groupSnap = null;
    import('./state.js').then(m => m.notify());
  },
};

// ── Gate ground/grid anchoring (Chief QA §6) ─────────────────────────────
// A gate must never float. Rule:
//   • X snaps to the 32px construction grid.
//   • The gate's BOTTOM (feet) anchors to a 32px grid line — NOT its
//     top-left. Because the visual sprite is taller than the hitbox,
//     snapping the top-left is what produced hovering gates.
//   • If a solid floor/roof surface exists in the gate's columns at or
//     below the cursor, the feet land exactly ON that surface.
//   • Otherwise the feet fall back to the nearest 32px grid line.
// Collision dimensions (w/h) are never altered to achieve this.
// Generic bottom-anchor for standing objects: finds the first solid tile
// below the click point and returns the top-left position so the object's
// feet sit flush on that surface. Falls back to plain 16px grid snap when no
// tile is found below (e.g. placing in empty air is intentional).
function _anchorObjBottom(worldX, worldY, ow, oh) {
  const L = state.level;
  const rows = levelRows();
  const x = Math.round(worldX / TILE_SIZE) * TILE_SIZE;
  const fromRow = Math.max(0, Math.floor(worldY / TILE_SIZE));
  const footCol = Math.max(0, Math.min(Math.floor((x + ow / 2) / TILE_SIZE), (L?.cols ?? 1) - 1));
  let surfaceY = null;
  for (let r = fromRow; r < rows; r++) {
    // BUGFIX 2026-09-12: was `tileIsSolid(footCol, r)`. tileIsSolid takes a tile
    // VALUE, not (col,row) — so it evaluated `footCol >= 10` and reported "solid"
    // on the very first row scanned for any object past column 10, grounding it
    // into thin air. Must read the tile first.
    if (tileSupportsStanding(getTile(footCol, r))) { surfaceY = r * TILE_SIZE; break; }
  }
  if (surfaceY == null) {
    // No floor found below — snap top to 16px grid (place in air)
    return { x, y: Math.round(worldY / 16) * 16 };
  }
  return { x, y: surfaceY - oh };
}

// ── Drag re-anchoring for GAMEPLAY objects (Chief 2026-09-12) ─────────────
// Spawning already snapped to grid + ground, but DRAGGING did not: the move tool
// snapped the movement DELTA, so an object that started off-grid stayed off-grid
// forever, and nothing re-grounded it. That is how Chief's gate ended up at
// x=1200 sunk 16px into the terrain.
//
// Decorations are deliberately EXCLUDED — fine-grained snapping is correct for
// art. Hovering/floating things (drones, moving platforms) get grid alignment but
// are NOT pulled down to the floor, because floating is their whole point.
function _kindOfRef(ref) {
  const L = state.level;
  if (!L) return null;
  if ((L.sources     || []).includes(ref)) return 'source';
  if ((L.gates       || []).includes(ref)) return 'gate';
  if ((L.switches    || []).includes(ref)) return 'switch';
  if ((L.checkpoints || []).includes(ref)) return 'checkpoint';
  if ((L.crates      || []).includes(ref)) return 'crate';
  if ((L.platforms   || []).includes(ref)) return 'platform';
  if ((L.enemies     || []).includes(ref)) return 'enemy';
  if (L.playerStart === ref)               return 'playerStart';
  return null;   // decoration or unknown — leave untouched
}

function _reanchorGameplay(origPositions) {
  if (!origPositions) return;
  // SINGLE-object drags only. On a MULTI-select drag the group must move as a
  // rigid body — re-grounding each member independently would scatter a carefully
  // built cluster the moment it passed over uneven terrain. Grid alignment for
  // groups is already guaranteed by the LCM delta-snap in state.js::groupSnap,
  // which is why SNAP_GAMEPLAY_DEFAULT is a whole tile.
  if (origPositions.size !== 1) return;
  for (const ref of origPositions.keys()) {
    const kind = _kindOfRef(ref);
    if (!kind) continue;
    // Powered props are source objects for gameplay, but their scenery can be
    // positioned freely. Re-grounding here made upward drags jump back down.
    if (kind === 'source' && ref.kind === 'prop') continue;

    // Floating by design: align to grid, never drag down to the floor.
    const floats = kind === 'platform' || (kind === 'enemy' && (['drone', 'sky-sentry'].includes(ref.type)
      || (isMiorEditorType(ref.type) && MIOR_GEOMETRY[ref.type].KIND === 'air')));
    if (floats) {
      ref.x = Math.round(ref.x / TILE_SIZE) * TILE_SIZE;
      ref.y = Math.round(ref.y / TILE_SIZE) * TILE_SIZE;
      continue;
    }

    if (kind === 'gate') {
      const a = _anchorGateBottom(ref.x, ref.y, ref.w ?? 32, ref.h ?? 96);
      ref.x = a.x; ref.y = a.y;
      continue;
    }

    // Standing objects: grid-snap X, rest the bottom on the first surface below.
    // Checkpoint is the special case — its y IS the standing-ground line, so its
    // "height" for anchoring purposes is zero (see LEVEL_SCHEMA).
    const dims = {
      source:      { w: 28, h: 28 },
      switch:      { w: 22, h: 22 },
      checkpoint:  { w: 0,  h: 0  },
      crate:       { w: ref.w ?? 32, h: ref.h ?? 32 },
      enemy:       isMiorEditorType(ref.type)
                     ? { w: MIOR_GEOMETRY[ref.type].W, h: MIOR_GEOMETRY[ref.type].H }
                     : ref.type === 'enforcer'
                     ? { w: ENFORCER_GEOMETRY.W, h: ENFORCER_GEOMETRY.H }
                     : ref.type === 'elite-operative'
                     ? { w: ELITE_GEOMETRY.W, h: ELITE_GEOMETRY.H }
                     : { w: ref.type === 'wheel-drone' ? 38 : ref.type === 'patrol' ? 20 : 22, h: ref.type === 'wheel-drone' ? 34 : ref.type === 'patrol' ? 26 : 24 },
      playerStart: { w: 20, h: 30 },
    }[kind];
    if (!dims) continue;

    const a = _anchorObjBottom(ref.x, ref.y, dims.w, dims.h);
    ref.x = a.x; ref.y = a.y;
  }
}

// Test seam: lets the QA probe exercise the re-anchor pass directly instead of
// synthesising a full mouse-drag gesture. Not used by the editor itself.
export function __testReanchor(origPositions) { _reanchorGameplay(origPositions); }

function _anchorGateBottom(worldX, worldY, gw, gh) {
  const L = state.level;
  const x = Math.round(worldX / TILE_SIZE) * TILE_SIZE;

  // Candidate feet line from plain grid snap of the cursor's implied bottom.
  let bottom = Math.round((worldY + gh) / TILE_SIZE) * TILE_SIZE;

  // Look for a real supporting surface under the gate's footprint.
  const rows     = levelRows();
  const startCol = Math.max(0, Math.floor(x / TILE_SIZE));
  const endCol   = Math.min((L?.cols ?? 1) - 1, Math.floor((x + Math.max(1, gw) - 1) / TILE_SIZE));
  const fromRow  = Math.max(0, Math.floor(worldY / TILE_SIZE));

  let surfaceRow = null;
  for (let r = fromRow; r < rows; r++) {
    let solid = false;
    for (let c = startCol; c <= endCol; c++) {
    if (tileSupportsStanding(getTile(c, r))) { solid = true; break; }
    }
    if (solid) { surfaceRow = r; break; }
  }
  if (surfaceRow !== null) bottom = surfaceRow * TILE_SIZE;   // feet rest on the surface top

  return { x, y: bottom - gh };
}

// Adds a source / gate / switch / enemy / exit / checkpoint to the level's
// typed collection, or REPLACES playerStart. Snaps to 16px (gates use the
// bottom/grid anchor above). Wraps in an action so undo works.
function _placeGameplayMarker(asset, worldX, worldY) {
  const L = state.level;
  if (!L) return false;
  const pos    = snapPoint(worldX, worldY, 16);
  const idBase = String(asset.id || '').toLowerCase();
  const cat    = String(asset.category || '').toLowerCase();

  // playerStart is a single object per level; dragging player_* MOVES it.
  if (cat === 'player') {
    const oldStart = L.playerStart || null;
    const newStart = _anchorObjBottom(worldX, worldY, 20, 30);
    const action = {
      type: 'set_player_start',
      forward: () => { L.playerStart = newStart; notify(); },
      inverse: () => { L.playerStart = oldStart; notify(); },
    };
    History.apply(action);
    return true;
  }

  // Every other marker gets its own typed array.
  let arr, ref;
  if (/exit/.test(idBase)) {
    arr = L.gates = L.gates || [];
    // Gates anchor by their FEET to the grid/floor — never by top-left.
    const gp = _anchorGateBottom(worldX, worldY, 32, 64);
    ref = { id: `exit_${arr.length + 1}`, x: gp.x, y: gp.y, w: 32, h: 64, isExit: true, label: 'EXIT' };
  } else if (/gate/.test(idBase)) {
    arr = L.gates = L.gates || [];
    const gp = _anchorGateBottom(worldX, worldY, 32, 64);
    ref = { id: `gate_${arr.length + 1}`, x: gp.x, y: gp.y, w: 32, h: 64, label: 'GATE' };
  } else if (/switch/.test(idBase)) {
    arr = L.switches = L.switches || [];
    ref = { id: `sw_${arr.length + 1}`, x: pos.x, y: pos.y, label: 'SW' };
  } else if (/check/.test(idBase)) {
    arr = L.checkpoints = L.checkpoints || [];
    ref = { id: `cp_${arr.length + 1}`, x: pos.x, y: pos.y, label: 'CP' };
  } else if (cat === 'enemy') {
    arr = L.enemies = L.enemies || [];
    const kind = /drone/.test(idBase) ? 'drone' : 'drain';
    // Bottom-anchor: enemy y is TOP-LEFT. Without anchoring, clicks near a floor
    // land the enemy floating above it. Standard enemy height is ~26px.
    const ep = _anchorObjBottom(worldX, worldY, 20, 26);
    ref = { id: `en_${arr.length + 1}`, x: ep.x, y: ep.y, type: kind, patrolLeft: ep.x - 64, patrolRight: ep.x + 64 };
  } else {
    // Electrical source / generator. x,y stored as TOP-LEFT of the 28×28 hitbox,
    // matching the runtime (ElectricalSource uses x,y as top-left, not center).
    // Bottom-anchor so the hitbox feet land flush on the nearest solid tile surface.
    const sp = _anchorObjBottom(worldX, worldY, 28, 28);
    arr = L.sources = L.sources || [];
    ref = { id: `src_${arr.length + 1}`, x: sp.x, y: sp.y, charge: defaultChargeFor('generator'), label: 'GEN' };
  }

  const action = {
    type:    'add_gameplay_marker',
    forward: () => { arr.push(ref); notify(); },
    inverse: () => { const i = arr.indexOf(ref); if (i >= 0) arr.splice(i, 1); notify(); },
  };
  History.apply(action);
  return true;
}

// ── Asset placement primitive ────────────────────────────────────────────
// Shared single-point placement used by BOTH the Place tool click path AND
// the drag-and-drop drop handler. Keeps their behavior identical.
//
//   terrain-category asset (or null): paint a single tile-1 at (wx, wy)
//   non-terrain static asset:         create a decoration at (wx, wy) with
//                                     asset-defined snap + native dims
//   animation asset:                  skipped (Phase 5 territory)
//
// Every mutation goes through History.apply so undo works.
// Returns true if a placement action was applied, false otherwise.
export function placeAssetAt(asset, worldX, worldY) {
  // Reference atlases are for lookup, not placement.
  if (asset && asset.category === 'tileset') {
    console.warn('[editor] tileset atlas is not placeable:', asset.id);
    flashPlacementReject(worldX, worldY, 'atlas not placeable');
    return false;
  }
  if (isTerrainCategory(asset?.category) || !asset) {
    const t = { col: Math.floor(worldX / TILE_SIZE), row: Math.floor(worldY / TILE_SIZE) };
    // Determine tile value based on selected asset. When Chief selects a
    // specific tile art (env_tile_purple_a etc.) the cell records that
    // exact variant so it will render EXACTLY that art forever, not a
    let val = 1;                                // legacy default = art[0]
    if (asset && asset.id) {
      const registered = tileValueForAssetId(asset.id);
      if (registered >= 0) val = registered;    // registry-stable tile id
    }
    const a = Actions.setTile(t.col, t.row, val);
    if (a) { History.apply(a); return true; }
    return false;
  }
  // ── Gameplay marker assets ──────────────────────────────────────────
  // Categories 'electrical', 'enemy', 'player', 'gameplay' — and IDs
  // matching generator/source/gate/switch/exit/checkpoint — route to
  // typed level collections (sources/gates/switches/enemies/checkpoints)
  // or playerStart, not level.decorations. Placement snaps to 16.
  const cat = String(asset.category || '').toLowerCase();
  if (cat === 'electrical' || cat === 'enemy' || cat === 'player' || cat === 'gameplay' ||
      /generator|source|gate|switch|exit|checkpoint/i.test(asset.id || '')) {
    return _placeGameplayMarker(asset, worldX, worldY);
  }
  // Animated decoration that isn't a recognized gameplay marker: skip.
  if (asset.isAnimation) {
    console.warn('[editor] animation asset not placeable:', asset.id);
    flashPlacementReject(worldX, worldY, 'animation not placeable');
    return false;
  }
  // ── Static non-terrain decoration ─────────────────────────────────────
  // Special-case: 'wall' category acts as a tile-sized building block. Walls
  // snap to the 32 grid, render at exactly 32×32 (stretched from native ~26),
  // and cannot overlap another wall in the same cell. This makes brick walls
  // stackable into structures like normal terrain tiles.
  const isWall = asset.category === 'wall';
  const autoSnap = isWall ? TILE_SIZE : snapForAsset(asset);
  const snap     = effectiveSnap(autoSnap);            // Chief override wins
  // Walls are tile-sized and meant to behave exactly like terrain paint (see
  // comment above): clicking anywhere inside a cell should fill THAT cell.
  // snapPoint() rounds the raw click point to the NEAREST grid line, which for
  // a click past a cell's midpoint snaps to the far edge — i.e. the NEXT cell
  // over, not the one under the cursor. That's "wall tiles land far from
  // where the mouse places them". Terrain's own paint tool never had this bug
  // because it floors to the containing cell (tileUnderMouse / Math.floor);
  // walls need the same floor semantics, not the round-to-nearest one that
  // freeform decorations use (round is correct there — see snapPoint's own
  // comment — this is scoped to walls only).
  let   pos      = isWall
    ? { x: Math.floor(worldX / snap) * snap, y: Math.floor(worldY / snap) * snap }
    : snapPoint(worldX, worldY, snap);
  const img      = getCachedImage(asset.path);
  const nativeDims = decoDimensions(asset, img);
  const dims   = isWall ? { w: TILE_SIZE, h: TILE_SIZE } : nativeDims;

  const L = state.level;

  // ── Magnetic edge snap ───────────────────────────────────────────────
  // If enabled, nudge pos so we abut / align with same-family sibling
  // decorations within ±12px on each axis. Runs BEFORE guards so guards
  // evaluate the FINAL landing position, not the pre-magnetic one.
  {
    const r = _magneticEdgeSnap(pos, dims, asset, L);
    pos = r.pos;
    // Placement flashes the indicator briefly instead of holding it — a
    // click is a one-shot, not a live drag. Renderer's snapIndicator path
    // handles both. Cleared after 500ms so it doesn't linger forever.
    if (r.indicator) {
      state.snapIndicator = r.indicator;
      if (_snapIndicatorClearTimer) clearTimeout(_snapIndicatorClearTimer);
      _snapIndicatorClearTimer = setTimeout(() => {
        state.snapIndicator = null;
        notify();
      }, 500);
    }
  }

  const guardsOn = state.guardsOn !== false;   // default ON

  // ── Wall overlap guard ───────────────────────────────────────────────
  // Reject placing a wall on top of another wall in the same 32×32 cell.
  // Skipped entirely when Chief has toggled guards OFF.
  if (guardsOn && isWall && L && Array.isArray(L.decorations)) {
    const cellCol = Math.floor(pos.x / TILE_SIZE);
    const cellRow = Math.floor(pos.y / TILE_SIZE);
    const clash = L.decorations.some(d => {
      if (!d || typeof d.x !== 'number' || typeof d.y !== 'number') return false;
      if (!/\/walls\//.test(d.src || '')) return false;
      return Math.floor(d.x / TILE_SIZE) === cellCol
          && Math.floor(d.y / TILE_SIZE) === cellRow;
    });
    if (clash) {
      console.info('[editor] wall overlap rejected — already a wall in this cell', asset.id, cellCol, cellRow);
      flashPlacementReject(worldX, worldY, 'wall already here');
      return false;
    }
  }

  // ── Floating-placement guard ─────────────────────────────────────────
  // Reject decorations floating in mid-air. Skipped when guards are OFF.
  if (guardsOn && L) {
    const MAX_FALL_TILES = isWall ? 1 : 3;
    const rows = Math.floor(L.tiles.length / L.cols);
    const bottomRow = Math.floor((pos.y + dims.h) / TILE_SIZE);
    const startCol  = Math.max(0, Math.floor(pos.x / TILE_SIZE));
    const endCol    = Math.min(L.cols - 1, Math.floor((pos.x + Math.max(1, dims.w) - 1) / TILE_SIZE));
    let hasGround = false;
    for (let r = bottomRow; r <= Math.min(bottomRow + MAX_FALL_TILES, rows - 1) && !hasGround; r++) {
      if (r < 0) continue;
      for (let c = startCol; c <= endCol; c++) {
        if (tileSupportsStanding(L.tiles[r * L.cols + c])) { hasGround = true; break; }
      }
    }
    // Walls also treat other walls as ground so vertical stacking works.
    if (!hasGround && isWall && Array.isArray(L.decorations)) {
      const bRow = bottomRow;
      hasGround = L.decorations.some(d => {
        if (!d || !/\/walls\//.test(d.src || '')) return false;
        const dRow = Math.floor(d.y / TILE_SIZE);
        const dCol = Math.floor(d.x / TILE_SIZE);
        return dRow === bRow && dCol >= startCol && dCol <= endCol;
      });
    }
    if (!hasGround) {
      console.info('[editor] floating placement rejected — need solid ground below', asset.id, pos);
      flashPlacementReject(worldX, worldY, 'no ground below');
      return false;
    }
  }

  const dec = {
    src:  asset.path,
    x:    pos.x,
    y:    pos.y,
    w:    dims.w,
    h:    dims.h,
    snap,
    // Wall pieces are a backdrop the tiles sit on, so they start behind the tiles; everything
    // else matches the Builder preview until the author sends it behind tiles.
    tileLayer: isWall ? 'back' : 'front',
  };
  // Persist modular-family tag so future placements and drag-moves can find
  // this piece's siblings without re-resolving the manifest.
  if (asset.family) dec.family = asset.family;
  // MIOR animated props (12-27): the manifest lists the exact frame files, and level.js
  // plays an explicit frames/fps pair, which is how level1_mior authors them.
  const deco = asset.raw || asset;
  if (Array.isArray(deco.decoFrames) && deco.decoFrames.length > 1) {
    dec.frames = deco.decoFrames.slice();
    if (Number(deco.decoFps) > 0) dec.fps = Number(deco.decoFps);
  }
  const a = Actions.addDecoration(dec);
  if (a) { History.apply(a); return true; }
  return false;
}

// ── Asset drag from sidebar ──────────────────────────────────────────────
// Uses plain mousedown / mousemove / mouseup (NOT pointer events, NOT
// setPointerCapture, NOT HTML5 DnD). Mouse events are the oldest, most
// broadly-compatible interaction API and don't get hijacked by scroll
// containers or browser drag heuristics. Document-level move/up listeners
// so cursor movement anywhere on the page reaches us.
//
// Debug logs at each stage — if Chief reports drag still not working, the
// console tells us EXACTLY where it stops.
//
// UX:
//   mousedown on thumbnail   → arm potential drag, select asset
//   move past 4px threshold  → dragging=true, cursor: grabbing
//   mouseup over canvas      → placeAssetAt at cursor (or gameplay marker)
//   mouseup elsewhere        → no-op (asset stays selected)

// ── Paste-anchor magnetic snap ──────────────────────────────────────────
// clipboard.paste uses this to nudge the paste anchor so modular-family
// pieces land flush against their siblings. `leader` is the pasted piece
// that will end up leftmost after the paste; `excludeSrcs` is a set of
// decoration src strings the paste will replace/create (so paste doesn't
// snap to its own soon-to-exist clones). Uses the same threshold + rules
// as placeAssetAt. Returns { pos, indicator }.
export function magneticPasteAnchor(anchor, leaderOffX, leaderOffY, leaderW, leaderH, leaderFamily) {
  const L = state.level;
  if (!L || !leaderFamily) return { pos: anchor, indicator: null };
  const pseudo = { family: leaderFamily, category: '' };
  const dims = { w: leaderW, h: leaderH };
  const leaderPos = { x: anchor.x + leaderOffX, y: anchor.y + leaderOffY };
  const { pos: snappedLeader, indicator } = _magneticEdgeSnap(leaderPos, dims, pseudo, L, null);
  const dx = snappedLeader.x - leaderPos.x;
  const dy = snappedLeader.y - leaderPos.y;
  if (dx === 0 && dy === 0) return { pos: anchor, indicator: null };
  return { pos: { x: anchor.x + dx, y: anchor.y + dy }, indicator };
}

// Test-only: expose _applyDragMagnetic so the drag path can be exercised
// without spinning up DOM. Not part of the public UI contract.
export const __test = { applyDragMagnetic: _applyDragMagnetic };
export function startAssetDrag(asset, initialEvt) {
  if (!asset) { console.info('[drag] no asset'); return; }
  const DRAG_THRESHOLD_PX = 4;
  const startClientX = initialEvt.clientX;
  const startClientY = initialEvt.clientY;
  let dragging = false;
  const prevBodyCursor = document.body.style.cursor;

  const onMove = (e) => {
    if (!dragging) {
      const dx = e.clientX - startClientX;
      const dy = e.clientY - startClientY;
      if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
      dragging = true;
      document.body.style.cursor = 'grabbing';
      console.info('[drag] entered drag mode');
    }
  };
  const cleanup = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup',   onUp);
    document.body.style.cursor = prevBodyCursor;
  };
  const onUp = (e) => {
    const wasDragging = dragging;
    cleanup();
    console.info('[drag] mouseup (dragging=' + wasDragging + ')');
    if (!wasDragging) return;                                 // click, not drag
    const canvas = document.getElementById('editor-canvas');
    if (!canvas) { console.info('[drag] canvas not found'); return; }
    const r = canvas.getBoundingClientRect();
    const inCanvas = e.clientX >= r.left && e.clientX < r.right
                  && e.clientY >= r.top  && e.clientY < r.bottom;
    if (!inCanvas) { console.info('[drag] released outside canvas'); return; }
    // Spawn assets must use the same entity creation/undo path as click placement.
    if (asset.raw?.spawnsKind) {
      canvas.dispatchEvent(new CustomEvent('asset-spawn', {
        detail: { asset: asset.raw, clientX: e.clientX, clientY: e.clientY },
      }));
      return;
    }
    const scaleX = r.width  > 0 ? canvas.width  / r.width  : 1;
    const scaleY = r.height > 0 ? canvas.height / r.height : 1;
    const sx = (e.clientX - r.left) * scaleX;
    const sy = (e.clientY - r.top)  * scaleY;
    const w  = screenToWorld(sx, sy);
    const ok = placeAssetAt(asset, w.x, w.y);
    console.info('[drag] placeAssetAt →', ok ? 'PLACED' : 'REJECTED');
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup',   onUp);
}
// ── TILE GRAMMAR AUTO-PROMOTE: DELETED — CHIEF RULING 2026-09-19 04:37 ───────
// _applyGrammarAt() used to run after every tile write and rewrite the painted cell
// (fill-on-top -> hash-chosen edge) plus demote the cell above it. Chief: "rule of
// top must cary purple wasnt interpreted correctly remove that rule". The hash made
// a painted row come out 12,13,12,13; his own level1 is 87x purple_a to 8x purple_b
// placed by hand. Gone entirely, not gated — nothing rewrites a placed tile now.
// The three call sites (place / erase / rect) are removed with it.

// ── PLACE TOOL ───────────────────────────────────────────────────────────
// Behavior:
//   • Terrain-category asset (or none): paint tile-1 into grid (drag OK)
//   • Non-terrain static asset: single decoration at cursor snapped to 32×32
//   • Animation asset: skipped (Phase 5)
// Every mutation goes through History.apply so undo works.
// A drag paints multiple tiles — recorded as one composite for one-press undo.
export const placeTool = {
  name:   'place',
  cursor: 'crosshair',
  _painting: false,
  _dragActions: null,    // collected while dragging; flushed on mouseUp
  _paintedThisDrag: null,// Set<"c,r"> to avoid re-recording same cell in a single drag

  onMouseDown(evt, canvas) {
    if (evt.button !== 0) return;
    const asset = state.selectedAsset;
    const terrain = !asset || isTerrainCategory(asset.category);
    if (terrain) {
      this._painting = true;
      this._dragActions = [];
      this._paintedThisDrag = new Set();
      const t = tileUnderMouse(evt, canvas);
      this._paintCell(t.col, t.row);
    } else {
      // Non-terrain single-shot placement via shared primitive so click-place
      // and drop-place behave identically.
      const wPt = worldUnderMouse(evt, canvas);
      placeAssetAt(asset, wPt.x, wPt.y);
    }
  },

  onMouseMove(evt, canvas) {
    if (!this._painting) return;
    const t = tileUnderMouse(evt, canvas);
    this._paintCell(t.col, t.row);
  },

  onMouseUp() {
    if (this._painting && this._dragActions && this._dragActions.length > 0) {
      History.record(History.makeComposite(this._dragActions, 'paint'));
    }
    this._painting = false;
    this._dragActions = null;
    this._paintedThisDrag = null;
  },

  _paintCell(col, row) {
    const key = col + ',' + row;
    if (this._paintedThisDrag.has(key)) return;
    this._paintedThisDrag.add(key);
    // Compute the correct tile value from the currently selected asset. When
    // a specific tile art is selected (env_tile_purple_a etc.) we look it up
    // in the permanent registry so the painted cell stores exactly that
    // variant. Empty selection or non-terrain selection falls back to
    // state.selectedTile (10=env_tile_dark_a, never the legacy placeholder 1).
    const asset = state.selectedAsset;
    let val = state.selectedTile;
    if (asset && isTerrainCategory(asset.category)) {
      const registered = tileValueForAssetId(asset.id);
      if (registered >= 0) val = registered;
    }
    const a = Actions.setTile(col, row, val);
    if (a) { a.forward(); this._dragActions.push(a); }   // apply live, batch record
  },
};

// ── ERASE TOOL ───────────────────────────────────────────────────────────
// Removes tiles AND removes decorations under the cursor. Drag OK for tiles.
// Decorations are removed on first click (single click per decoration).
export const eraseTool = {
  name:   'erase',
  cursor: 'cell',
  _erasing: false,
  _dragActions: null,
  _erasedThisDrag: null,
  _decorationsErasedThisPress: null,

  onMouseDown(evt, canvas) {
    if (evt.button !== 0) return;
    this._erasing = true;
    this._dragActions = [];
    this._erasedThisDrag = new Set();
    this._decorationsErasedThisPress = new Set();

    // Erase any decoration under cursor (single click).
    const w = worldUnderMouse(evt, canvas);
    const dec = Selection.decorationAt(w.x, w.y);
    if (dec && !this._decorationsErasedThisPress.has(dec)) {
      const a = Actions.removeDecoration(dec);
      if (a) { a.forward(); this._dragActions.push(a); this._decorationsErasedThisPress.add(dec); }
    }
    // Erase tile at cursor.
    const t = tileUnderMouse(evt, canvas);
    this._eraseCell(t.col, t.row);
  },

  onMouseMove(evt, canvas) {
    if (!this._erasing) return;
    const t = tileUnderMouse(evt, canvas);
    this._eraseCell(t.col, t.row);
    // Drag also erases decorations you drag over (but each only once per press).
    const w = worldUnderMouse(evt, canvas);
    const dec = Selection.decorationAt(w.x, w.y);
    if (dec && !this._decorationsErasedThisPress.has(dec)) {
      const a = Actions.removeDecoration(dec);
      if (a) { a.forward(); this._dragActions.push(a); this._decorationsErasedThisPress.add(dec); }
    }
  },

  onMouseUp() {
    if (this._erasing && this._dragActions && this._dragActions.length > 0) {
      History.record(History.makeComposite(this._dragActions, 'erase'));
    }
    this._erasing = false;
    this._dragActions = null;
    this._erasedThisDrag = null;
    this._decorationsErasedThisPress = null;
  },

  _eraseCell(col, row) {
    const key = col + ',' + row;
    if (this._erasedThisDrag.has(key)) return;
    this._erasedThisDrag.add(key);
    const a = Actions.setTile(col, row, 0);
    if (a) { a.forward(); this._dragActions.push(a); }
  },
};

// ── RECTANGLE TOOL ───────────────────────────────────────────────────────
// Drag a rectangle → fill every cell in the rectangle with the currently-
// selected terrain variant. One release = one composite action, one Undo.
// Live preview drawn by renderer.js reading state.paintRect while dragging.
//
// Behavior:
//   • Selected asset must be a terrain-category tile (env_tile_*). Otherwise
//     the tool no-ops on mousedown (guards Chief against accidentally
//     rectangle-placing decoration assets which don't make sense here).
//   • Empty selection = paints legacy value 1 (art[0] default).
//   • Only cells that CHANGE value are recorded, so a rect over
//     already-matching cells is a no-op undo entry.
export const rectTool = {
  name:   'rect',
  cursor: 'crosshair',
  _startCell: null,   // {col, row}
  _endCell:   null,

  onMouseDown(evt, canvas) {
    if (evt.button !== 0) return;
    // Only accept terrain OR empty selection. Non-terrain selection: no-op.
    const asset = state.selectedAsset;
    if (asset && !isTerrainCategory(asset.category)) return;
    const t = tileUnderMouse(evt, canvas);
    this._startCell = { col: t.col, row: t.row };
    this._endCell   = { col: t.col, row: t.row };
    // Publish preview for renderer.
    state.paintRect = {
      active: true,
      startCol: t.col, startRow: t.row,
      endCol:   t.col, endRow:   t.row,
    };
    notify();
  },

  onMouseMove(evt, canvas) {
    if (!this._startCell) return;
    const t = tileUnderMouse(evt, canvas);
    if (this._endCell.col === t.col && this._endCell.row === t.row) return;
    this._endCell = { col: t.col, row: t.row };
    state.paintRect.endCol = t.col;
    state.paintRect.endRow = t.row;
    notify();
  },

  onMouseUp(_evt, _canvas) {
    if (!this._startCell || !this._endCell) return;
    const L = state.level;
    if (!L) { this._reset(); return; }
    // Resolve the tile value from the selected asset (same rule as _paintCell).
    const asset = state.selectedAsset;
    let val = state.selectedTile;  // defaults to 10 (env_tile_dark_a)
    if (asset && isTerrainCategory(asset.category)) {
      const registered = tileValueForAssetId(asset.id);
      if (registered >= 0) val = registered;
    } else if (typeof state.selectedTile === 'number') {
      val = state.selectedTile;
    }
    // Rectangle bounds inclusive, clipped to level grid.
    const rows = Math.floor(L.tiles.length / L.cols);
    const c0 = Math.max(0, Math.min(L.cols - 1, Math.min(this._startCell.col, this._endCell.col)));
    const c1 = Math.max(0, Math.min(L.cols - 1, Math.max(this._startCell.col, this._endCell.col)));
    const r0 = Math.max(0, Math.min(rows   - 1, Math.min(this._startCell.row, this._endCell.row)));
    const r1 = Math.max(0, Math.min(rows   - 1, Math.max(this._startCell.row, this._endCell.row)));
    const actions = [];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const a = Actions.setTile(c, r, val);
        if (a) { a.forward(); actions.push(a); }
      }
    }
    // (the grammar pass that used to run over the rectangle here is deleted)
    if (actions.length > 0) {
      History.record(actions.length === 1 ? actions[0] : History.makeComposite(actions, 'rect-paint'));
    }
    this._reset();
  },

  _reset() {
    this._startCell = null;
    this._endCell   = null;
    state.paintRect = null;
    notify();
  },
};

// ── PAN TOOL ─────────────────────────────────────────────────────────────
export const panTool = {
  name:   'pan',
  cursor: 'grab',
  _panning: false,
  _lastX: 0, _lastY: 0,
  onMouseDown(evt, canvas) {
    if (evt.button !== 0) return;
    this._panning = true;
    const c = canvasCoords(evt, canvas);
    this._lastX = c.sx; this._lastY = c.sy;
    canvas.style.cursor = 'grabbing';
  },
  onMouseMove(evt, canvas) {
    if (!this._panning) return;
    const c = canvasCoords(evt, canvas);
    panCamera(c.sx - this._lastX, c.sy - this._lastY);
    this._lastX = c.sx; this._lastY = c.sy;
  },
  onMouseUp(evt, canvas) {
    this._panning = false;
    canvas.style.cursor = this.cursor;
  },
};

// Registry — main.js reads this to build the toolbar and dispatch events.
export const TOOLS = {
  pointer: pointerTool,
  select:  selectTool,
  place:   placeTool,
  rect:    rectTool,
  erase:   eraseTool,
  pan:     panTool,
};

// Middle-mouse pan is a global handler wired in main.js.
export function middleMousePan(canvas) {
  let panning = false, lastX = 0, lastY = 0;
  canvas.addEventListener('mousedown', (evt) => {
    if (evt.button !== 1) return;
    evt.preventDefault();
    panning = true;
    const c = canvasCoords(evt, canvas);
    lastX = c.sx; lastY = c.sy;
    canvas.style.cursor = 'grabbing';
  });
  window.addEventListener('mousemove', (evt) => {
    if (!panning) return;
    const c = canvasCoords(evt, canvas);
    panCamera(c.sx - lastX, c.sy - lastY);
    lastX = c.sx; lastY = c.sy;
  });
  window.addEventListener('mouseup', (evt) => {
    if (evt.button !== 1) return;
    panning = false;
    canvas.style.cursor = TOOLS[state.tool]?.cursor || 'default';
  });
  canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
}

// Wheel zoom — global, not tool-specific.
export function wheelZoom(canvas) {
  canvas.addEventListener('wheel', (evt) => {
    evt.preventDefault();
    const c = canvasCoords(evt, canvas);
    const factor = evt.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomCamera(factor, c.sx, c.sy);
  }, { passive: false });
}
