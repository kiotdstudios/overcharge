// renderer.js — draws the level onto a canvas. Reads state only, never mutates.
// Renders: level extents outline, terrain tiles, grid overlay, decorations,
// gameplay object markers (sources/gates/switches/enemies/checkpoints), playerStart,
// selection highlights, marquee rect.
//
// Any level JSON conforming to SCHEMA.md renders correctly. No Level-1 assumptions.

import { state, TILE_SIZE, levelRows, levelPixelWidth, levelPixelHeight,
         worldToScreen, tileIsSolid, tileAssetIdFor, getTileRotation, getTileFlip, manifestItemById } from './state.js';
import * as Selection from './selection.js';
import { drawHvac, sourceBox, drawStreetlightPool, isNightCityStreetlight } from '../src_scroll/source-visuals.js';
import { HERO_SIZE, HERO_FEET_Y } from '../src_scroll/hero-render.js';
import { drawSpeechBubble } from '../src_scroll/npc.js';
import { npcGeometry } from '../src_scroll/npc-geometry.js';
import { isStripArt, drawStripArt } from '../src_scroll/strip-art.js';
import { ENFORCER_GEOMETRY, enforcerFacing } from './enforcer-geometry.js';
import { ELITE_GEOMETRY } from './elite-geometry.js';
import { MIOR_GEOMETRY, isMiorEditorType, miorIdleFrame, miorDrawPlacement } from './mior-geometry.js';

const imgCache = new Map();  // path → HTMLImageElement (lazy loaded)
function getImage(path) {
  let img = imgCache.get(path);
  if (!img) {
    img = new Image();
    // Wire the repaint trigger BEFORE setting src so the load event is never missed,
    // even if the image is in the browser cache and fires synchronously.
    img.addEventListener('load', () => {
      window.dispatchEvent(new Event('_editorRepaint'));
    }, { once: true });
    img.src = path;
    imgCache.set(path, img);
  }
  return img;
}

// Marker colors for gameplay object types
const MARKER = {
  source:     '#ffee00',
  gate:       '#44ccff',
  exitGate:   '#ff44ff',
  barrier:    '#ff8800',
  switch:     '#ff8800',
  enemy:      '#ff2244',
  checkpoint: '#44ff88',
  platform:   '#44aadd',
  crate:      '#aa55ff',
  chest:      '#e8aa33',
  npc:        '#bbf6ff',
  playerStart:'#ffffff',
  selection:  '#ffee00',
};

// Checkpoint sprite anchor constants — copied verbatim from src_scroll/entities.js.
// Do not re-derive: any drift here breaks WYSIWYG.
const CP_SRC   = 128;  // source frame is 128×128
const CP_DEST  = 66;   // Math.round(128 * 56/108)
const CP_OFF_X = 31;   // Math.round(60  * 56/108)
const CP_OFF_Y = 61;   // Math.round(117 * 56/108)

// Player sprite anchor constants — from src_scroll/player.js.
const PLAYER_SPRITE_W    = HERO_SIZE;
const PLAYER_SPRITE_H    = HERO_SIZE;
const PLAYER_SPRITE_FEET = HERO_FEET_Y;
const PLAYER_HIT_W       = 20;  // collision box width (PLAYER_W in constants.js)
const PLAYER_HIT_H       = 30;  // collision box height

// Wall-switch and fence sprite anchor constants — copied from src_scroll/electricity.js.
// Do not re-derive: drift here makes the Builder disagree with the runtime.
//
// WALL_SW_CANVAS: switch art is 56x56, drawn centred on hitbox cx, bottom-aligned to hitbox bottom.
//   dX = Math.round(cx - 56/2)  = Math.round(x + 11 - 28) = x - 17
//   dY = (y + hitH) - 56        = y + 22 - 56             = y - 34
//
const WALL_SW_CANVAS = 56;   // matches WALL_SW_CANVAS in electricity.js

// Terrain tile PNG lookup — keyed by ASSET ID, not by array position, so a
// new manifest tile inserted at any position does not renumber saved cells.
// Missing images are looked up on demand each frame (getImage caches).
function terrainImageForId(id) {
  const m = state.manifest;
  if (!m || !Array.isArray(m.items) || !id) return null;
  const asset = m.items.find(it => it && it.id === id && it.category === 'tile');
  if (!asset) return null;
  return getImage(asset.path);
}
// (Hash-based tile variety removed per Chief. Every cell renders EXACTLY the
// asset bound to its stored tile value via TILE_ID_REGISTRY in state.js.)

export function render(ctx, canvas) {
  const w = canvas.width, h = canvas.height;
  const c = state.camera;

  ctx.fillStyle = '#0a0d14';
  ctx.fillRect(0, 0, w, h);

  if (!state.level) {
    ctx.fillStyle = '#556';
    ctx.font = '14px monospace';
    ctx.fillText('No level loaded', 12, 24);
    return;
  }

  ctx.imageSmoothingEnabled = false;

  // Level extents
  const lw = levelPixelWidth(), lh = levelPixelHeight();
  const originScreen = worldToScreen(0, 0);
  const extentScreen = worldToScreen(lw, lh);
  ctx.fillStyle = '#0e131e';
  ctx.fillRect(originScreen.x, originScreen.y, extentScreen.x - originScreen.x, extentScreen.y - originScreen.y);
  ctx.strokeStyle = '#1a2030';
  ctx.lineWidth = 1;
  ctx.strokeRect(originScreen.x, originScreen.y, extentScreen.x - originScreen.x, extentScreen.y - originScreen.y);

  // Objects may be authored partly past an edge, but only the part inside the
  // level is visible. Keep the outline above outside the clipped world art.
  ctx.save();
  ctx.beginPath();
  ctx.rect(originScreen.x, originScreen.y, extentScreen.x - originScreen.x, extentScreen.y - originScreen.y);
  ctx.clip();
  const L = state.level;

  // Explicitly backed scenery goes beneath rooftop ground. Legacy scenery
  // keeps its existing Builder appearance above tiles until the author chooses.
  _drawDecorations(ctx, d => d.tileLayer === 'back');

  // Terrain tiles - draw with actual tile PNG when available; fallback to
  // solid color. NOTE: the pink rooftop-edge highlight previously drawn here
  // was removed — it was misleading because it appeared on every top-of-stack
  // tile, not just intentional rooftops.
  const rows = levelRows();
  const tsz = TILE_SIZE * c.zoom;
  // Small per-frame cache: tile value → resolved Image. Avoids repeating
  // the manifest-scan for every cell when the level uses one tile mostly.
  const imgCache = new Map();
  const resolveTileImg = (v) => {
    if (imgCache.has(v)) return imgCache.get(v);
    const id = tileAssetIdFor(v);
    const img = id ? terrainImageForId(id) : null;
    imgCache.set(v, img);
    return img;
  };
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < L.cols; col++) {
      const v = L.tiles[r * L.cols + col];
      if (v === 0 || v === 2) continue; // Landable bars draw after facade art.
      const p = worldToScreen(col * TILE_SIZE, r * TILE_SIZE);
      if (p.x + tsz < 0 || p.x > w || p.y + tsz < 0 || p.y > h) continue;
      const img = tileIsSolid(v) ? resolveTileImg(v) : null;
      const rot  = getTileRotation(col, r);
      const flip = getTileFlip(col, r);
      if (img && img.complete && img.naturalWidth > 0) {
        if (rot === 0 && !flip) {
          ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, p.x, p.y, tsz, tsz);
        } else {
          // Rotate/mirror the tile around its center. 16×16 source keeps pixel
          // crispness on 90° turns.
          // TRANSFORM ORDER IS PART OF THE CONTRACT and must stay identical to
          // src_scroll/render.js drawTile: translate, then scale, then rotate.
          // Canvas applies the last-set transform to the geometry FIRST, so writing scale
          // before rotate means the mirror lands on the already-rotated tile — it mirrors
          // what Chief sees on screen. Swapping those two lines silently gives the opposite
          // result for every rotated tile, and then the Builder and the game disagree about
          // the same level file.
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(p.x + tsz / 2, p.y + tsz / 2);
          if (flip) ctx.scale(-1, 1);
          ctx.rotate(rot * Math.PI / 180);
          ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight, -tsz / 2, -tsz / 2, tsz, tsz);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = tileIsSolid(v) ? '#2a3448' : (v === 2 ? '#3a4d6a' : '#552');
        ctx.fillRect(p.x, p.y, tsz, v === 2 ? 7 * c.zoom : tsz);
      }
    }
  }

  // Decorations
  _drawDecorations(ctx, d => d.tileLayer !== 'back');

  function _drawDecorations(ctx, matchesLayer) {
    if (Array.isArray(L.decorations)) {
      for (const d of L.decorations) {
        if (!matchesLayer(d)) continue;
        const p = worldToScreen(d.x, d.y);
        const dw = d.w * c.zoom, dh = d.h * c.zoom;
        if (p.x + dw < 0 || p.x > w || p.y + dh < 0 || p.y > h) continue;
        const img = getImage(d.src);
        if (img.complete && img.naturalWidth > 0) {
          const rot  = d.rotation || 0;
          const flip = !!d.flipX;
          if (rot === 0 && !flip && isStripArt(d.src, img)) {
            drawStripArt(ctx, img, p.x, p.y, dw, dh);
          } else if (rot === 0 && !flip) {
            ctx.drawImage(img, p.x, p.y, dw, dh);
          } else {
            // Rotate/mirror around visual-bbox center. Source draw dims match the
            // sprite's NATIVE orientation: at 90/270 that's (bbox.h, bbox.w).
            // A horizontal mirror does NOT swap the bbox, so srcDW/srcDH are unaffected by
            // flip — only the transform changes. Same translate-scale-rotate order as tiles
            // and as src_scroll/level.js.
            const rad = rot * Math.PI / 180;
            const isHoriz = (rot % 180) === 0;   // 0 or 180
            const srcDW = (isHoriz ? d.w : d.h) * c.zoom;
            const srcDH = (isHoriz ? d.h : d.w) * c.zoom;
            ctx.save();
            ctx.imageSmoothingEnabled = false;   // preserve pixel-art crispness
            ctx.translate(p.x + dw / 2, p.y + dh / 2);
            if (flip) ctx.scale(-1, 1);
            ctx.rotate(rad);
            ctx.drawImage(img, -srcDW / 2, -srcDH / 2, srcDW, srcDH);
            ctx.restore();
          }
        } else {
          // A14: dangling decoration — image src did not resolve. Draw a labelled
          // placeholder so Chief can see the decoration exists (and its bounds)
          // without mistaking it for real tile content. A plain grey box is worse
          // than nothing because it blends with level content; a red dashed
          // outline with text is unambiguous. Do NOT strip the entry from the
          // level JSON — Kiro left dangling refs deliberately for archive restore.
          const labelH = Math.max(14, dh * 0.55);
          ctx.save();
          ctx.strokeStyle = 'rgba(255,80,80,0.7)';
          ctx.lineWidth   = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(p.x + 0.5, p.y + 0.5, Math.max(dw, 40) - 1, Math.max(dh, 16) - 1);
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255,80,80,0.85)';
          ctx.font      = Math.max(8, Math.min(10, labelH * 0.7)) + 'px monospace';
          ctx.fillText('⚠ MISSING', p.x + 3, p.y + Math.min(labelH, dh - 2));
          ctx.restore();
        }
      }
  }
  }

  // Keep one-way roof surfaces visible above the building art they support.
  // Collision remains at the authored tile row; this changes drawing order only.
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < L.cols; col++) {
      if (L.tiles[r * L.cols + col] !== 2) continue;
      const p = worldToScreen(col * TILE_SIZE, r * TILE_SIZE);
      if (p.x + tsz < 0 || p.x > w || p.y + 7 * c.zoom < 0 || p.y > h) continue;
      ctx.fillStyle = '#1a0830';
      ctx.fillRect(p.x, p.y, tsz, 7 * c.zoom);
      ctx.fillStyle = '#9922dd';
      ctx.fillRect(p.x, p.y, tsz, 2 * c.zoom);
    }
  }

  // Grid overlay (thin cyan lines)
  if (state.showGrid && c.zoom >= 0.4) {
    ctx.strokeStyle = 'rgba(120,140,180,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const startCol = Math.max(0, Math.floor((c.x) / TILE_SIZE));
    const endCol   = Math.min(L.cols, Math.ceil((c.x + w / c.zoom) / TILE_SIZE));
    const startRow = Math.max(0, Math.floor((c.y) / TILE_SIZE));
    const endRow   = Math.min(rows, Math.ceil((c.y + h / c.zoom) / TILE_SIZE));
    for (let col = startCol; col <= endCol; col++) {
      const p = worldToScreen(col * TILE_SIZE, 0);
      const p2 = worldToScreen(col * TILE_SIZE, rows * TILE_SIZE);
      ctx.moveTo(p.x + 0.5, p.y); ctx.lineTo(p2.x + 0.5, p2.y);
    }
    for (let r = startRow; r <= endRow; r++) {
      const p  = worldToScreen(0, r * TILE_SIZE);
      const p2 = worldToScreen(L.cols * TILE_SIZE, r * TILE_SIZE);
      ctx.moveTo(p.x, p.y + 0.5); ctx.lineTo(p2.x, p2.y + 0.5);
    }
    ctx.stroke();
  }

  // Gameplay object markers
  _drawMarkers(ctx, L.sources,     'source',     'C');
  _drawMarkers(ctx, L.switches,    'switch',     'S');
  _drawMarkers(ctx, L.checkpoints, 'checkpoint', 'CP');
  _drawGates(ctx, L.gates);
  _drawEnemies(ctx, L.enemies);
  _drawPlatforms(ctx, L.platforms);
  _drawCrates(ctx, L.crates);
  _drawChests(ctx, L.chests);
  _drawNpcs(ctx, L.npcs);
  _drawPlayerStart(ctx, L.playerStart);

  // Selection highlights — decorations, gameplay markers, tiles, playerStart.
  // Uses the same visual language (yellow dashed outline) for every kind so
  // the user knows immediately what's selected.
  if (state.selection) {
    const drawOutline = (rect) => {
      if (!rect) return;
      const p = worldToScreen(rect.x, rect.y);
      const rw = rect.w * c.zoom, rh = rect.h * c.zoom;
      ctx.strokeStyle = MARKER.selection;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 3]);
      ctx.strokeRect(p.x - 1, p.y - 1, rw + 2, rh + 2);
      ctx.setLineDash([]);
    };

    // Decorations â€” route through Selection.boundingRect so the outline
    // matches the trimmed hit box exactly (see selection.js). Used to draw
    // the raw full-canvas d.w/d.h, which is why the yellow box used to
    // balloon way past sprites with transparent padding baked in.
    for (const d of state.selection.decorations) drawOutline(Selection.boundingRect('decoration', d));

    // Gameplay markers — geometry comes from selection.js::boundingRect, which
    // is the SINGLE SOURCE OF TRUTH for what each object's box is.
    //
    // This block used to hard-code the rects inline while its own comment claimed
    // boundingRect was authoritative. The two drifted, and the checkpoint box ended
    // up drawn as a 22x22 dot at the sign's base instead of around the sign
    // (Chief 2026-09-12: "checkpoint box anchored to the bottom of the sprite").
    // Deriving it here means the outline you SEE and the area you can CLICK can
    // never disagree again — fix the box in one place and both follow.
    const outlineByKind = (kind, ref) => drawOutline(Selection.boundingRect(kind, ref));

    for (const o of state.selection.sources)            outlineByKind('source', o);
    for (const o of state.selection.switches)           outlineByKind('switch', o);
    for (const o of state.selection.checkpoints)        outlineByKind('checkpoint', o);
    for (const o of state.selection.enemies)            outlineByKind('enemy', o);
    for (const o of (state.selection.platforms || []))  outlineByKind('platform', o);
    for (const o of (state.selection.crates     || [])) outlineByKind('crate', o);
    for (const o of (state.selection.chests     || [])) outlineByKind('chest', o);
    for (const o of state.selection.gates)              outlineByKind('gate', o);
    for (const o of (state.selection.npcs       || [])) outlineByKind('npc', o);

    // NPC dialogue radius ring — Order 22. Visible only while the NPC is
    // selected (not permanent clutter, per the order's own UX rule). World-
    // space circle centred on the NPC's feet anchor, radius = dialogue.radiusPx,
    // scaled by camera zoom like everything else here.
    for (const o of (state.selection.npcs || [])) {
      if (!o.dialogue) continue;
      const p = worldToScreen(o.x, o.y);
      const r = (o.dialogue.radiusPx || 0) * c.zoom;
      ctx.save();
      ctx.strokeStyle = o.dialogue.enabled ? '#8fe3ff' : '#556';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (state.selection.playerStart && L.playerStart) {
      outlineByKind('playerStart', L.playerStart);
    }

    // Selected tiles — yellow fill overlay (not just outline, so they're
    // distinguishable from painted-but-unselected tiles)
    for (const key of state.selection.tiles) {
      const [col, row] = key.split(',').map(Number);
      const p = worldToScreen(col * TILE_SIZE, row * TILE_SIZE);
      ctx.fillStyle = 'rgba(255,238,0,0.30)';
      ctx.fillRect(p.x, p.y, tsz, tsz);
      ctx.strokeStyle = MARKER.selection;
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x + 0.5, p.y + 0.5, tsz - 1, tsz - 1);
    }
  }

  // Move handle — bright dot at top-center of selection bounding box.
  // Rendered in screen space so its size is constant across zoom. Not
  // saved to level JSON; game runtime never sees this.
  const handle = Selection.moveHandleScreen();
  if (handle) {
    // Thin connector line from bbox top down to handle so user sees the link
    const bb = Selection.selectedBoundingBox();
    if (bb) {
      const bboxTopMid = worldToScreen(bb.x + bb.w / 2, bb.y);
      ctx.strokeStyle = 'rgba(255,238,0,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(handle.sx, handle.sy + handle.r);
      ctx.lineTo(bboxTopMid.x, bboxTopMid.y - 1);
      ctx.stroke();
    }
    // The dot itself: bright yellow fill, dark outline for contrast on any background
    ctx.beginPath();
    ctx.arc(handle.sx, handle.sy, handle.r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffee00';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000';
    ctx.stroke();
  }
  // Marquee rect (during marquee drag)
  if (state.marquee && state.marquee.active) {
    const m = state.marquee;
    const x = Math.min(m.startWX, m.curWX);
    const y = Math.min(m.startWY, m.curWY);
    const wRect = Math.abs(m.curWX - m.startWX);
    const hRect = Math.abs(m.curWY - m.startWY);
    const p = worldToScreen(x, y);
    const pw = wRect * c.zoom, ph = hRect * c.zoom;
    ctx.fillStyle = 'rgba(255,238,0,0.08)';
    ctx.fillRect(p.x, p.y, pw, ph);
    ctx.strokeStyle = MARKER.selection;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, pw - 1, ph - 1);
    ctx.setLineDash([]);
  }

  // Rectangle paint preview (during Rect tool drag).
  if (state.paintRect && state.paintRect.active) {
    const r = state.paintRect;
    const cLo = Math.min(r.startCol, r.endCol);
    const rLo = Math.min(r.startRow, r.endRow);
    const cHi = Math.max(r.startCol, r.endCol);
    const rHi = Math.max(r.startRow, r.endRow);
    const p = worldToScreen(cLo * TILE_SIZE, rLo * TILE_SIZE);
    const pw = (cHi - cLo + 1) * TILE_SIZE * c.zoom;
    const ph = (rHi - rLo + 1) * TILE_SIZE * c.zoom;
    ctx.fillStyle = 'rgba(102,255,150,0.20)';
    ctx.fillRect(p.x, p.y, pw, ph);
    ctx.strokeStyle = '#66ff96';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, pw - 1, ph - 1);
    // Cell count badge
    const count = (cHi - cLo + 1) * (rHi - rLo + 1);
    ctx.fillStyle = '#66ff96';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(`${cHi - cLo + 1}×${rHi - rLo + 1} = ${count}`, p.x + 4, p.y - 4);
  }

  // Placement-rejected flash — a fading red X + reason at the cursor world
  // position. Set by state.flashPlacementReject; auto-clears after 700ms.
  if (state.rejectFlash) {
    const rf = state.rejectFlash;
    const age = Date.now() - rf.at;
    const life = 700;
    const alpha = Math.max(0, 1 - age / life);
    if (alpha > 0) {
      const p = worldToScreen(rf.x, rf.y);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ff3355';
      ctx.lineWidth = 3;
      const r = 14;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y - r); ctx.lineTo(p.x + r, p.y + r);
      ctx.moveTo(p.x + r, p.y - r); ctx.lineTo(p.x - r, p.y + r);
      ctx.stroke();
      ctx.fillStyle = '#ff3355';
      ctx.font = 'bold 12px monospace';
      const msg = String(rf.msg || 'blocked');
      const tw = ctx.measureText(msg).width;
      ctx.fillRect(p.x - tw/2 - 4, p.y + r + 4, tw + 8, 16);
      ctx.fillStyle = '#0a0d14';
      ctx.fillText(msg, p.x - tw/2, p.y + r + 16);
      ctx.restore();
    }
  }

  // Magnetic snap indicator — bright green edge line, drawn while a snap
  // is ACTIVE. Payload: { edgeAxis: 'x'|'y', edgeVal, y0/y1 for x-axis,
  // x0/x1 for y-axis }. Cleared by tools when snap disengages.
  if (state.snapIndicator) {
    const si = state.snapIndicator;
    ctx.save();
    ctx.strokeStyle = '#00ff88';
    ctx.shadowColor = '#00ff88';
    ctx.shadowBlur  = 6;
    ctx.lineWidth   = 2;
    if (si.edgeAxis === 'x') {
      const a = worldToScreen(si.edgeVal, si.y0);
      const b = worldToScreen(si.edgeVal, si.y1);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 4);
      ctx.lineTo(b.x, b.y + 4);
      ctx.stroke();
      // tiny arrow caps
      ctx.beginPath();
      ctx.moveTo(a.x - 5, a.y - 4); ctx.lineTo(a.x + 5, a.y - 4);
      ctx.moveTo(b.x - 5, b.y + 4); ctx.lineTo(b.x + 5, b.y + 4);
      ctx.stroke();
    } else if (si.edgeAxis === 'y') {
      const a = worldToScreen(si.x0, si.edgeVal);
      const b = worldToScreen(si.x1, si.edgeVal);
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x - 4, a.y);
      ctx.lineTo(b.x + 4, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

// ── Gameplay object renderers ─────────────────────────────────────────────

// Source (generator): render the 64×64 sprite matching the game's own draw call.
// o.x, o.y = TOP-LEFT of the 28×28 hitbox (confirmed from ElectricalSource runtime).
// Sprite: 64px wide, centered on hitbox centre-X; bottom aligned with hitbox bottom.
// Sprite TL in world: (o.x - 18, o.y - 36).
function _drawSources(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  for (const o of arr) {
    // HVAC uses its own art (sourceBox geometry, drawHvac renderer).
    if (o.kind === 'hvac') {
      ctx.save();
      ctx.scale(z, z);
      ctx.translate(-state.camera.x, -state.camera.y);
      drawHvac(ctx, o);
      ctx.restore();
      continue;
    }
    // Prop sources carry their own art and their own size, so geometry comes from
    // sourceBox() — the SAME helper the runtime uses — and the Builder shows the art exactly
    // where the game will draw it.
    // Chief 2026-09-26: "street light showing like a generator". Without this branch a prop
    // fell straight through to the generator sprite below, so a 192px street lamp rendered
    // as a 64px battery rack. The runtime was already correct; only the Builder was wrong.
    let spriteX, spriteY, sw, sh, img;
    if (o.kind === 'prop') {
      const b = sourceBox(o);
      spriteX = b.dX; spriteY = b.dY; sw = b.dW * z; sh = b.dH * z;
      if (isNightCityStreetlight(o)) {
        ctx.save();
        ctx.scale(z, z);
        ctx.translate(-state.camera.x, -state.camera.y);
        drawStreetlightPool(ctx, o);
        ctx.restore();
      }
      // Frame 00 is Aki's powered state. The Builder shows one static frame; the absorbing
      // and drained frames are runtime states and mean nothing while authoring.
      img = getImage(`${o.sprite || ''}00.png`);
    } else {
      // spriteY: -34 = -(62-28). 62 because sprite has 1px transparent bottom row;
      // visual feet at row 62, so dY+62 = o.y+h = o.y+28 → dY = o.y-34.
      spriteX = o.x - 18; spriteY = o.y - 34;
      sw = 64 * z; sh = 64 * z;
      img = getImage('assets/sprites/generator 1/frame_000.png');
    }
    const sp = worldToScreen(spriteX, spriteY);
    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, sp.x, sp.y, sw, sh);
    } else {
      // Fallback: yellow hitbox rect while sprite loads (triggers redraw next frame)
      const hp = worldToScreen(o.x, o.y);
      ctx.fillStyle = MARKER.source;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(hp.x, hp.y, 28 * z, 28 * z);
      ctx.globalAlpha = 1;
      // Trigger repaint once image loads
      img.onload = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('_editorRepaint')); };
    }
    // Label + charge count above sprite
    const lp = worldToScreen(o.x + 14, spriteY);
    const fontSize = Math.max(8, Math.round(10 * z));
    ctx.font = `bold ${fontSize}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#ffee00';
    ctx.fillText(o.label || 'GEN', lp.x, lp.y - 2);
    if (o.charge != null) {
      ctx.fillStyle = '#aa8800';
      ctx.font = `${Math.max(7, Math.round(9 * z))}px monospace`;
      ctx.fillText('\u26a1' + o.charge, lp.x, lp.y - 2 - fontSize - 1);
    }
  }
}

// Gate: render the SAME art the runtime uses — assets/objects/gate/rest.png,
// cropped to its measured content box (GEOMETRY.md: cols 17..110, rows 10..114,
// 94x105) and drawn 1:1, exactly like PowerGate.spriteBox()/draw() in
// src_scroll/electricity.js. The old gate_closed.png (64x128, uncropped, no
// relation to the re-cut pack) was replaced 2026-10-03: Chief flagged the
// Builder's exit gate as not matching the in-game sprite — it was drawing a
// pre-ORCHA-03 asset the runtime stopped using entirely.
// Sprite anchor: horizontally centred on hitbox, bottom aligned to hitbox bottom.
// Gate type is conveyed by the badge + label below the sprite, not by a colour
// wash on the art (removed 2026-09-12, see history above).
//   GATE    → cyan  (#44ccff)
//   EXIT    → magenta (#ff44ff) — the gate that ends the level
//   BARRIER → orange (#ff8800) — switch-only, player cannot charge directly
const GATE_SRC_X = 17, GATE_SRC_Y = 10, GATE_SRC_W = 94, GATE_SRC_H = 105;
function _drawGates(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  const SPRITE_W = GATE_SRC_W, SPRITE_H = GATE_SRC_H;   // 94x105, matches runtime spriteBox()
  for (const g of arr) {
    // Fence uses the same complete three-strand sprite and hitbox as gameplay.
    if (g.style === 'fence') {
      const fimg     = getImage('assets/objects/fence/night-city/frame_001.png');
      const FCOL     = '#66ccff';
      ctx.imageSmoothingEnabled = false;
      if (fimg.complete && fimg.naturalWidth > 0) {
        ctx.save();
        const tp = worldToScreen(g.x, g.y);
        ctx.drawImage(fimg, tp.x, tp.y, g.w * z, g.h * z);
        ctx.restore();
      } else {
        // Hatched fallback while image loads
        const hp = worldToScreen(g.x, g.y);
        const gw = g.w * z, gh = g.h * z;
        ctx.fillStyle = FCOL; ctx.globalAlpha = 0.15;
        ctx.fillRect(hp.x, hp.y, gw, gh);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.beginPath(); ctx.rect(hp.x, hp.y, gw, gh); ctx.clip();
        ctx.strokeStyle = FCOL; ctx.lineWidth = 1; ctx.globalAlpha = 0.3;
        const step = Math.max(8, 14 * z);
        for (let i = -gh; i < gw + gh; i += step) {
          ctx.beginPath(); ctx.moveTo(hp.x + i, hp.y); ctx.lineTo(hp.x + i + gh, hp.y + gh); ctx.stroke();
        }
        ctx.restore(); ctx.globalAlpha = 1;
        ctx.strokeStyle = FCOL; ctx.lineWidth = 2;
        ctx.strokeRect(hp.x, hp.y, gw, gh);
      }
      // Badge + label
      const flp = worldToScreen(g.x + g.w / 2, g.y + g.h);
      ctx.fillStyle = FCOL;
      ctx.font = `bold ${Math.max(9, Math.round(10 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText('FENCE' + (g.label && g.label !== 'FENCE' ? ' · ' + g.label : ''), flp.x, flp.y + 3);
      continue;
    }

    const gcx = g.x + g.w / 2;
    const spriteX = gcx - SPRITE_W / 2;
    const spriteY = (g.y + g.h) - SPRITE_H;   // bottom-aligned, no padding offset
    const sp = worldToScreen(spriteX, spriteY);
    const sw = SPRITE_W * z, sh = SPRITE_H * z;
    const color = g.isExit ? MARKER.exitGate : (g.blockOnly ? MARKER.barrier : MARKER.gate);

    // rest.png is the runtime's neutral/base pose — same file PowerGate falls
    // back to and the one it draws for the OPEN flash. The Builder is a static
    // preview, so there is no idle/charging animation to pick between; rest is
    // the correct single frame to show.
    const img = getImage('assets/objects/gate/rest.png');
    ctx.imageSmoothingEnabled = false;
    if (img.complete && img.naturalWidth > 0) {
      // Cropped draw, no colour wash (removed 2026-09-12, Chief: "gate on
      // builder has this purple film over it"). Gate TYPE is unambiguous from
      // the badge + label drawn below ("EXIT · GATE" / "GATE · BARRIER") and
      // from the selection outline.
      ctx.drawImage(img, GATE_SRC_X, GATE_SRC_Y, GATE_SRC_W, GATE_SRC_H, sp.x, sp.y, sw, sh);
    } else {
      // Hatched fallback (image is loading — getImage already wired the repaint)
      const hp = worldToScreen(g.x, g.y);
      const gw = g.w * z, gh = g.h * z;
      ctx.fillStyle = color; ctx.globalAlpha = 0.15;
      ctx.fillRect(hp.x, hp.y, gw, gh);
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.beginPath(); ctx.rect(hp.x, hp.y, gw, gh); ctx.clip();
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.globalAlpha = 0.3;
      const step = Math.max(8, 14 * z);
      for (let i = -gh; i < gw + gh; i += step) {
        ctx.beginPath(); ctx.moveTo(hp.x + i, hp.y); ctx.lineTo(hp.x + i + gh, hp.y + gh); ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color; ctx.lineWidth = 2;
      ctx.strokeRect(hp.x, hp.y, gw, gh);
    }
    // Type badge + label + required charge below sprite
    const lp = worldToScreen(gcx, g.y + g.h);
    const tag = g.isExit ? 'EXIT' : (g.blockOnly ? 'BARRIER' : 'GATE');
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.max(9, Math.round(10 * z))}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(tag + (g.label && g.label !== tag ? ' · ' + g.label : ''), lp.x, lp.y + 3);
    if (g.required != null) {
      ctx.font = `${Math.max(8, Math.round(9 * z))}px monospace`;
      ctx.fillText('\u26a1' + g.required, lp.x, lp.y + 3 + Math.max(11, 12 * z));
    }
  }
}

// Switches: real wall_switch art (switch_off.png / switch_on.png, 56x56).
// Anchors copied verbatim from src_scroll/electricity.js Switch._drawWall — see
// WALL_SW_CANVAS constant block near the top of this file.
//   style:"wall"    → switch_on.png  (resting/powering state — wall switch starts lit)
//   unstyled/default → switch_off.png (uncharged, not yet fired)
// Charge fill bar drawn at 0% fill so authors can see the mechanic exists.
// Schematic fallback while art loads.
function _drawSwitches(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  for (const o of arr) {
    const hitW = 22, hitH = 22;
    const ocx  = o.x + hitW / 2;
    // Runtime anchor from electricity.js Switch._drawWall:
    //   dX = Math.round(cx - WALL_SW_CANVAS/2)
    //   dY = (y + h) - WALL_SW_CANVAS
    const artWorldX = Math.round(ocx - WALL_SW_CANVAS / 2);
    const artWorldY = (o.y + hitH) - WALL_SW_CANVAS;
    const sp   = worldToScreen(artWorldX, artWorldY);
    const artW = WALL_SW_CANVAS * z, artH = WALL_SW_CANVAS * z;

    // Wall switch rests powered (switch_on); default switch is uncharged (switch_off)
    const imgPath = (o.style === 'wall')
      ? 'assets/objects/wall_switch/switch_on.png'
      : 'assets/objects/wall_switch/switch_off.png';
    const img = getImage(imgPath);
    ctx.imageSmoothingEnabled = false;

    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, sp.x, sp.y, artW, artH);
    } else {
      // Schematic fallback while art loads
      const fp = worldToScreen(o.x, o.y);
      const fw = hitW * z, fh = hitH * z;
      ctx.save();
      ctx.strokeStyle = MARKER.switch; ctx.lineWidth = Math.max(1.5, 2 * z);
      ctx.shadowBlur  = Math.max(6, 8 * z); ctx.shadowColor = MARKER.switch;
      ctx.strokeRect(fp.x, fp.y, fw, fh);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,140,0,0.55)';
      ctx.fillRect(fp.x + 2, fp.y + 2, fw - 4, fh - 4);
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('SW', fp.x + fw / 2, fp.y + fh / 2);
      ctx.restore();
    }

    // Charge fill bar — positioned above the SPRITE, not the hitbox.
    // Runtime: sbX = x - 4, sbY = artWorldY - 8 (electricity.js Switch._drawWall).
    // Dark background NOT drawn at 0% fill — unconditional background reads as a
    // dark line across the art. Faint outline only at 0% so authors see the mechanic.
    {
      const barW = (hitW + 8) * z, barH = 5 * z;
      // artWorldY = (o.y + hitH) - WALL_SW_CANVAS = o.y - 34; bar sits 8px above that
      const sbY = (o.y + hitH) - WALL_SW_CANVAS - 8;  // = o.y - 42
      const bp  = worldToScreen(o.x - 4, sbY);
      const charged = o.charged || 0;
      const req     = o.required || 1;
      if (charged > 0) {
        // Background only when there is actual fill to show
        ctx.fillStyle = '#1a0a00';
        ctx.fillRect(bp.x, bp.y, barW, barH);
        const fillW = Math.round(barW * Math.min(1, charged / req));
        ctx.fillStyle = '#ff8800';
        ctx.fillRect(bp.x, bp.y, fillW, barH);
      } else {
        // 0% — faint outline so the mechanic is discoverable, no dark fill
        ctx.strokeStyle = 'rgba(255,136,0,0.35)';
        ctx.lineWidth = Math.max(1, z);
        ctx.strokeRect(bp.x + 0.5, bp.y + 0.5, barW - 1, barH - 1);
      }
    }

    // Label and required charge below sprite
    const lp = worldToScreen(ocx, o.y + hitH);
    if (o.label || o.id) {
      ctx.fillStyle = MARKER.switch;
      ctx.font = `${Math.max(7, Math.round(9 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(o.label || o.id, lp.x, lp.y + 2);
    }
    if (o.required != null) {
      ctx.fillStyle = '#aa5500';
      ctx.font = `${Math.max(7, Math.round(8 * z))}px monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('\u26a1' + o.required, lp.x, lp.y + 2 + Math.max(10, 11 * z));
    }
  }
}

// Checkpoints: real checkpoint_flag art (x = CENTRE, y = standing-ground line).
//
// ANCHORS ARE COPIED FROM THE RUNTIME, NOT RE-DERIVED. src_scroll/entities.js
// measures the art's opaque bbox as 17,10..103,117 inside a 128x128 frame and
// derives: scale = 56/108, dest = 128*scale, offX = 60*scale, offY = 117*scale.
// If these two ever disagree, Chief authors to a lie — the Builder must show
// exactly what the game draws.
// NOTE: the CP_* anchor constants live at the top of this file alongside the
// other sprite-anchor constants. They were duplicated here during a merge, which
// made this module throw "Identifier 'CP_SRC' has already been declared" and took
// the whole Builder down. One declaration only — see the block near line 42.
function _drawCheckpoints(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  for (const o of arr) {
    // Frame 0 = the DARK/inactive panel. The Builder always shows the resting
    // state; the "GAME SAVED" frames only mean anything once a player triggers it.
    const img = getImage('assets/objects/checkpoint_flag/frame_000.png');
    if (img.complete && img.naturalWidth > 0) {
      const sp = worldToScreen(o.x - CP_OFF_X, o.y - CP_OFF_Y);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, CP_SRC, CP_SRC, sp.x, sp.y, CP_DEST * z, CP_DEST * z);
      // Authoring info stays ON TOP of the art: id label under the ground line.
      if (o.label || o.id) {
        const lp = worldToScreen(o.x, o.y);
        ctx.fillStyle = MARKER.checkpoint;
        ctx.font = `${Math.max(7, Math.round(9 * z))}px monospace`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(o.label || o.id, lp.x, lp.y + 3);
      }
      continue;
    }

    // Fallback: the original CP box while the sprite loads (getImage wires the
    // repaint). Never leave an object invisible.
    const p  = worldToScreen(o.x - 11, o.y - 11);
    const sw = 22 * z, sh = 22 * z;
    ctx.fillStyle = MARKER.checkpoint; ctx.globalAlpha = 0.3;
    ctx.fillRect(p.x, p.y, sw, sh);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = MARKER.checkpoint; ctx.lineWidth = 2;
    ctx.strokeRect(p.x, p.y, sw, sh);
    ctx.fillStyle = MARKER.checkpoint;
    ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CP', p.x + sw / 2, p.y + sh / 2);
    if (o.label || o.id) {
      // Was `spriteY + CP_DEST` — spriteY is not in scope in this fallback branch,
      // so this threw a ReferenceError whenever the art had not loaded. Use the
      // CP box coords that ARE in scope: label sits just under the box.
      const lp = { x: p.x + sw / 2, y: p.y + sh };
      ctx.fillStyle = MARKER.checkpoint;
      ctx.font = `${Math.max(7, Math.round(9 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(o.label || o.id, lp.x, lp.y + 2);
    }
  }
}

// Generic marker renderer — delegates to type-specific draws.
// Switch: x,y = top-left, 22×22.
// Checkpoint: x,y = CENTRE (runtime inconsistency, see docs/reference/LEVEL_SCHEMA.md §Checkpoint).
function _drawMarkers(ctx, arr, kind, glyph) {
  if (!Array.isArray(arr)) return;
  if (kind === 'source')     { _drawSources(ctx, arr);     return; }
  if (kind === 'switch')     { _drawSwitches(ctx, arr);    return; }
  if (kind === 'checkpoint') { _drawCheckpoints(ctx, arr); return; }
  // Fallback for any future kinds
  const z     = state.camera.zoom;
  const color = MARKER[kind] || '#888';
  const bw = 22, bh = 22;
  for (const o of arr) {
    const p = worldToScreen(o.x, o.y);
    const sw = bw * z, sh = bh * z;
    ctx.fillStyle = color; ctx.globalAlpha = 0.3;
    ctx.fillRect(p.x, p.y, sw, sh);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.strokeRect(p.x, p.y, sw, sh);
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.max(9, Math.round(10 * z))}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(glyph, p.x + sw / 2, p.y + sh / 2);
  }
}

// Overlay drawn on top of an enemy sprite: glow outline of the collision box,
// dashed patrol range line with end ticks, and the type label. Same look as the
// city drone sprite branch in _drawEnemies.
function _drawEnemyOverlay(ctx, e, p, ew, eh, z, stroke, label) {
  ctx.save();
  ctx.shadowBlur = Math.max(4, 6 * z); ctx.shadowColor = stroke;
  ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1, 1.5 * z); ctx.globalAlpha = 0.55;
  ctx.strokeRect(p.x, p.y, ew, eh);
  ctx.shadowBlur = 0;
  ctx.restore();
  if (e.patrolLeft != null && e.patrolRight != null) {
    const lineY = p.y + eh + 2;
    const pl = worldToScreen(e.patrolLeft,  0).x;
    const pr = worldToScreen(e.patrolRight, 0).x;
    ctx.strokeStyle = stroke; ctx.globalAlpha = 0.5;
    ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pl, lineY); ctx.lineTo(pr, lineY); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pl, lineY - 4); ctx.lineTo(pl, lineY + 4);
    ctx.moveTo(pr, lineY - 4); ctx.lineTo(pr, lineY + 4);
    ctx.stroke();
  }
  ctx.fillStyle = stroke;
  ctx.font = `${Math.max(7, Math.round(8 * z))}px monospace`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText(label, p.x + ew + 2, p.y);
}

// Enemy: type-specific glow rect + patrol range line.
// Colors and dimensions match the runtime draw calls in entities.js.
function _drawEnemies(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  for (const e of arr) {
    const type = e.type === 'drone' ? 'sky-sentry' : (e.type || 'patrol');
    const cityDrone = type === 'sky-sentry' || type === 'wheel-drone';
    // Derive dimensions from type — w/h NOT stored in JSON (match runtime class).
    const enforcer = type === 'enforcer';
    const elite = type === 'elite-operative';
    const mior = isMiorEditorType(type) ? MIOR_GEOMETRY[type] : null;
    const eW = mior ? mior.W : type === 'drain' ? 22 : type === 'sky-sentry' ? 40 : type === 'wheel-drone' ? 38 : enforcer ? ENFORCER_GEOMETRY.W : elite ? ELITE_GEOMETRY.W : 20;
    const eH = mior ? mior.H : type === 'drain' ? 24 : type === 'sky-sentry' ? 36 : type === 'wheel-drone' ? 34 : enforcer ? ENFORCER_GEOMETRY.H : elite ? ELITE_GEOMETRY.H : 26;
    const ew = eW * z, eh = eH * z;
    const p  = worldToScreen(e.x, e.y);

    // Colour per type — mirrors runtime glow colours (enforcer matches the
    // inspector swatch in main.js)
    const stroke = type === 'drain'  ? '#ff3355'
                 : mior             ? '#ff5a3c'
                 : enforcer || elite ? '#ff4466'
                 : cityDrone        ? '#ff5577'
                 :                     '#ff7733'; // patrol

    // Enforcer (spec enforcer-unit Req 11.5): idle frame 000 placed exactly as
    // Enforcer.draw in src_scroll/enforcer.js does it: feet centre of the box is
    // the origin, mirrored for west, art offset in facing-relative space.
    // MIOR roster (12-27): idle frame 000 at the runtime's scale and anchor (MiorEnemy
    // _anchor / _drawBody), mirrored for west. Box and patrol line come from the overlay.
    if (mior) {
      const img = getImage(miorIdleFrame(type));
      if (img.complete && img.naturalWidth > 0) {
        const d = miorDrawPlacement(type, e.x, e.y), a = worldToScreen(d.wx, d.wy), S = d.size * z;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(a.x, a.y);
        if (Number(e.facing) < 0) ctx.scale(-1, 1);
        ctx.drawImage(img, -d.ax * d.s * z, -d.ay * d.s * z, S, S);
        ctx.restore();
      }
      _drawEnemyOverlay(ctx, e, p, ew, eh, z, stroke, mior.LABEL);
      continue;
    }

    if (enforcer || elite) {
      const geometry = elite ? ELITE_GEOMETRY : ENFORCER_GEOMETRY;
      const img = getImage(geometry.IDLE_FRAME);
      if (img.complete && img.naturalWidth > 0) {
        const S = geometry.DRAW_SIZE * z;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(p.x + ew / 2, p.y + eh);
        if (enforcerFacing(e.facing) < 0) ctx.scale(-1, 1);
        ctx.drawImage(img, -S / 2 + (geometry.ART_OFFSET_X || 0) * z, -S * geometry.FEET_ANCHOR, S, S);
        ctx.restore();
        _drawEnemyOverlay(ctx, e, p, ew, eh, z, stroke, elite ? 'ELITE OPERATIVE' : 'ENFORCER');
        continue;
      }
    }

    // City drones use the same sprite size and feet anchor as the runtime.
    if (cityDrone) {
      const droneImg = getImage(`assets/sprites/city-drones/${type}/frame_000.png`);
      ctx.imageSmoothingEnabled = false;
      if (droneImg.complete && droneImg.naturalWidth > 0) {
        ctx.save();
        // Same 64px art and feet anchor as city-drones.js.
        ctx.drawImage(droneImg, p.x + ew / 2 - 32 * z, p.y + eh - 60 * z, 64 * z, 64 * z);
        ctx.restore();
        // Glow outline on top so it reads as selected-friendly
        ctx.save();
        ctx.shadowBlur = Math.max(4, 6 * z); ctx.shadowColor = stroke;
        ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1, 1.5 * z); ctx.globalAlpha = 0.55;
        ctx.strokeRect(p.x, p.y, ew, eh);
        ctx.shadowBlur = 0;
        ctx.restore();
        // Patrol range line + label (drawn below after this block)
        if (e.patrolLeft != null && e.patrolRight != null) {
          const lineY = p.y + eh + 2;
          const pl2 = worldToScreen(e.patrolLeft,  0).x;
          const pr2 = worldToScreen(e.patrolRight, 0).x;
          ctx.strokeStyle = stroke; ctx.globalAlpha = 0.5;
          ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(pl2, lineY); ctx.lineTo(pr2, lineY); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
          ctx.strokeStyle = stroke; ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(pl2, lineY - 4); ctx.lineTo(pl2, lineY + 4);
          ctx.moveTo(pr2, lineY - 4); ctx.lineTo(pr2, lineY + 4);
          ctx.stroke();
        }
        ctx.fillStyle = stroke;
        ctx.font = `${Math.max(7, Math.round(8 * z))}px monospace`;
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(type === 'sky-sentry' ? 'SKY SENTRY' : 'WHEEL DRONE', p.x + ew + 2, p.y);
        continue;
      }
    }

    // Schematic fallback (drain/patrol always; drone/enforcer while image loads)
    // Glow border
    ctx.save();
    ctx.shadowBlur  = Math.max(6, 8 * z); ctx.shadowColor = stroke;
    ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(1.5, 2 * z);
    ctx.strokeRect(p.x, p.y, ew, eh);
    ctx.shadowBlur = 0;
    ctx.restore();

    // Inner fill
    const fillAlpha = type === 'drain' ? 'rgba(80,0,20,0.45)' : type === 'drone' ? 'rgba(30,50,0,0.45)' : 'rgba(60,25,0,0.45)';
    ctx.fillStyle = fillAlpha;
    ctx.fillRect(p.x, p.y, ew, eh);

    // Type glyph
    const glyph = type === 'drain' ? 'DR' : type === 'drone' ? 'DN' : enforcer ? 'EN' : elite ? 'EL' : 'PT';
    ctx.fillStyle = stroke;
    ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(glyph, p.x + ew / 2, p.y + eh / 2);

    // Drain: two antenna nubs (matching runtime)
    if (type === 'drain') {
      ctx.fillStyle = '#ff88aa';
      ctx.fillRect(p.x + 4 * z,      p.y - 4 * z, 3 * z, 5 * z);
      ctx.fillRect(p.x + (eW - 7) * z, p.y - 4 * z, 3 * z, 5 * z);
    }

    // Patrol range line at bottom of hitbox
    if (e.patrolLeft != null && e.patrolRight != null) {
      const lineY = p.y + eh + 2;
      const pl    = worldToScreen(e.patrolLeft,  0).x;
      const pr    = worldToScreen(e.patrolRight, 0).x;
      ctx.strokeStyle = stroke; ctx.globalAlpha = 0.5;
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pl, lineY); ctx.lineTo(pr, lineY); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      // Endpoint ticks
      ctx.strokeStyle = stroke; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pl, lineY - 4); ctx.lineTo(pl, lineY + 4);
      ctx.moveTo(pr, lineY - 4); ctx.lineTo(pr, lineY + 4);
      ctx.stroke();
    }

    // Type label to the right
    ctx.fillStyle = stroke;
    ctx.font = `${Math.max(7, Math.round(8 * z))}px monospace`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(type.toUpperCase(), p.x + ew + 2, p.y);
  }
}

// Moving platform: horizontal teal rect + dashed patrol path + endpoint ticks.
// Matches runtime MovingPlatform draw style from entities.js.
// AKI_26 1.3: draw a platform's path as a polyline through its waypoints
// (world coords, converted via worldToScreen so it tracks pan/zoom like
// everything else) with numbered dots at each point. Used for both the
// standard and charge-platform render branches. Points are drawn BRIGHTER
// and bigger while this platform is the active path-edit target, so Chief
// can tell at a glance which platform's path he's currently editing.
function _drawPlatformPath(ctx, pl, color) {
  const editing = state.pathEditTarget === pl;
  const pts = pl.path.map(w => worldToScreen(w.x, w.y));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = editing ? 0.85 : 0.4;
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = editing ? 2 : 1;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (pl.pathMode === 'loop') ctx.lineTo(pts[0].x, pts[0].y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  const r = editing ? 6 : 4;
  for (let i = 0; i < pts.length; i++) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, r, 0, Math.PI * 2);
    ctx.fillStyle = editing ? '#ffee00' : color;
    ctx.fill();
    ctx.strokeStyle = '#0a0a0a'; ctx.lineWidth = 1; ctx.stroke();
    if (editing) {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(String(i), pts[i].x, pts[i].y - r - 2);
    }
  }
  ctx.restore();
}

function _drawPlatforms(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  const COLOR = '#44aadd';
  for (const pl of arr) {
    const pw = (pl.w || 96) * z, ph = (pl.h || 12) * z;
    const p  = worldToScreen(pl.x, pl.y);

    if (pl.kind === 'charge-platform') {
      const img = getImage('assets/objects/night-city-props/charge-platform/base.png');
      ctx.imageSmoothingEnabled = false;
      if (img.complete && img.naturalWidth > 0) ctx.drawImage(img, p.x, p.y, pw, ph);
      else { ctx.fillStyle = '#18243e'; ctx.fillRect(p.x, p.y, pw, ph); }
      // The route and endpoint ticks remain Builder-only placement guides.
      ctx.strokeStyle = '#00dfff'; ctx.lineWidth = 1;
      ctx.strokeRect(p.x, p.y, pw, ph);
      // AKI_26 1.3: a path (>=2 waypoints) replaces the old x1/x2 dashed
      // line entirely -- a platform is in EITHER mode, never both.
      if (Array.isArray(pl.path) && pl.path.length >= 2) {
        _drawPlatformPath(ctx, pl, '#00dfff');
      } else if (pl.x1 != null && pl.x2 != null) {
        const y = p.y + ph / 2;
        const left = worldToScreen(pl.x1, 0).x;
        const right = worldToScreen(pl.x2, 0).x;
        ctx.save(); ctx.setLineDash([5, 4]); ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
        ctx.restore();
      }
      continue;
    }

    // Dark body
    ctx.fillStyle = '#2a3a4a'; ctx.globalAlpha = 0.85;
    ctx.fillRect(p.x, p.y, pw, ph);
    ctx.globalAlpha = 1;
    // Bright top edge (matches runtime)
    ctx.fillStyle = COLOR;
    ctx.fillRect(p.x, p.y, pw, Math.max(2, 3 * z));

    // Glow outline
    ctx.save();
    ctx.shadowBlur = Math.max(6, 8 * z); ctx.shadowColor = COLOR;
    ctx.strokeStyle = COLOR; ctx.lineWidth = 1.5;
    ctx.strokeRect(p.x, p.y, pw, ph);
    ctx.shadowBlur = 0;
    ctx.restore();

    // AKI_26 1.3: a path (>=2 waypoints) replaces the old x1/x2 dashed
    // line entirely -- a platform is in EITHER mode, never both.
    if (Array.isArray(pl.path) && pl.path.length >= 2) {
      _drawPlatformPath(ctx, pl, COLOR);
    } else if (pl.x1 != null && pl.x2 != null) {
      const pathY = p.y + ph / 2;
      const px1   = worldToScreen(pl.x1, 0).x;
      const px2   = worldToScreen(pl.x2, 0).x;
      ctx.strokeStyle = COLOR; ctx.globalAlpha = 0.4;
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px1, pathY); ctx.lineTo(px2, pathY); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      // Endpoint ticks
      ctx.strokeStyle = COLOR; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px1, pathY - 6); ctx.lineTo(px1, pathY + 6);
      ctx.moveTo(px2, pathY - 6); ctx.lineTo(px2, pathY + 6);
      ctx.stroke();
    }

    // PLT label above
    ctx.fillStyle = COLOR;
    ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('PLT', p.x + pw / 2, p.y - 2);
  }
}

// Conductive crate: draws crate_conductive.png (straight blit at o.x, o.y, w×h).
// Falls back to the schematic while the image loads.
function _drawCrates(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  const COLOR = MARKER.crate;
  const CRATE_PATH = 'assets/tilesets/purple_city/containers/crate_conductive.png';
  for (const cr of arr) {
    const cw = (cr.w || 32) * z, ch = (cr.h || 32) * z;
    const p  = worldToScreen(cr.x, cr.y);
    const img = getImage(CRATE_PATH);
    ctx.imageSmoothingEnabled = false;
    if (img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, p.x, p.y, cw, ch);
      // Faint outline so it's easy to see at zoom-out
      ctx.save();
      ctx.strokeStyle = COLOR; ctx.lineWidth = Math.max(1, 1.5 * z); ctx.globalAlpha = 0.45;
      ctx.strokeRect(p.x, p.y, cw, ch);
      ctx.restore();
    } else {
      // Schematic fallback while loading
      ctx.fillStyle = 'rgba(50,20,90,0.75)';
      ctx.fillRect(p.x, p.y, cw, ch);
      ctx.save();
      ctx.shadowBlur = Math.max(5, 7 * z); ctx.shadowColor = COLOR;
      ctx.strokeStyle = COLOR; ctx.lineWidth = Math.max(1.5, 2 * z);
      ctx.strokeRect(p.x, p.y, cw, ch);
      ctx.shadowBlur = 0;
      ctx.restore();
      ctx.strokeStyle = COLOR; ctx.globalAlpha = 0.4; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x + 4, p.y + 4); ctx.lineTo(p.x + cw - 4, p.y + ch - 4);
      ctx.moveTo(p.x + cw - 4, p.y + 4); ctx.lineTo(p.x + 4, p.y + ch - 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLOR;
      ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('CR', p.x + cw / 2, p.y + ch / 2);
    }
    // ID label always shown below crate
    if (cr.id) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLOR;
      ctx.font = `${Math.max(7, Math.round(8 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(cr.id, p.x + cw / 2, p.y + ch + 2);
    }
  }
}


// Chest: crop the 104x104 source content and display at runtime size 36x36.
// x,y = runtime 32x32 hitbox top-left. Art is centered and bottom-aligned.
// GEOMETRY.md is the contract — do not re-derive. frame_000 IS a real frame in this pack
// (hash-verified different from closed.png); only closed.png is placeable.
const CHEST_CANVAS  = 36; // Legacy runtime display size.
const CHEST_CONTENT = 32; // Runtime hitbox, not the source art content size.
const CHEST_BOT_PAD = 12;  // botPad = 12 uniform across all 11 files (GEOMETRY.md)

function _drawChests(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  const COLOR = MARKER.chest;
  for (const ch of arr) {
    const variant = ['street-cache','relay-case','capacitor-vault'].includes(ch.variant) ? ch.variant : null;
    const drawSize = variant ? 48 : CHEST_CANVAS;
    const imgPath = variant ? `assets/objects/chest/night-city/${variant}/closed.png` : 'assets/objects/chest/closed.png';
    const artWorldX = Math.round(ch.x + CHEST_CONTENT / 2 - drawSize / 2);
    const artWorldY = ch.y + CHEST_CONTENT - drawSize;
    const p  = worldToScreen(artWorldX, artWorldY);
    const artW = drawSize * z, artH = drawSize * z;
    const img = getImage(imgPath);
    ctx.imageSmoothingEnabled = false;
    if (img.complete && img.naturalWidth > 0) {
      if (variant) ctx.drawImage(img, p.x, p.y, artW, artH);
      else ctx.drawImage(img, CHEST_BOT_PAD, CHEST_BOT_PAD, 104, 104, p.x, p.y, artW, artH);
      // Faint outline over content box so the hitbox is legible
      const cp = worldToScreen(ch.x, ch.y);
      const cw = CHEST_CONTENT * z, cch = CHEST_CONTENT * z;
      ctx.save();
      ctx.strokeStyle = COLOR; ctx.lineWidth = Math.max(1, 1.5 * z); ctx.globalAlpha = 0.35;
      ctx.strokeRect(cp.x, cp.y, cw, cch);
      ctx.restore();
    } else {
      // Schematic fallback while loading
      const cp = worldToScreen(ch.x, ch.y);
      const cw = CHEST_CONTENT * z, cch = CHEST_CONTENT * z;
      ctx.fillStyle = 'rgba(80,50,10,0.75)';
      ctx.fillRect(cp.x, cp.y, cw, cch);
      ctx.save();
      ctx.shadowBlur = Math.max(5, 7 * z); ctx.shadowColor = COLOR;
      ctx.strokeStyle = COLOR; ctx.lineWidth = Math.max(1.5, 2 * z);
      ctx.strokeRect(cp.x, cp.y, cw, cch);
      ctx.shadowBlur = 0;
      ctx.restore();
      ctx.fillStyle = COLOR;
      ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('CH', cp.x + cw / 2, cp.y + cch / 2);
    }
    // ID + cost/reward label below
    if (ch.id) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLOR;
      ctx.font = `${Math.max(7, Math.round(8 * z))}px monospace`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const lx = worldToScreen(ch.x + CHEST_CONTENT / 2, ch.y + CHEST_CONTENT).x;
      const ly = worldToScreen(ch.x, ch.y + CHEST_CONTENT).y;
      ctx.fillText(ch.id + (ch.cost != null ? ' ⚡' + ch.cost : ''), lx, ly + 2);
    }
  }
}


// Player start: draws idle east frame_000 at the exact same anchor the runtime uses.
// Runtime: sx = cx - SPRITE_W/2, sy = y + h - SPRITE_FEET_Y
//   => sx = ps.x + PLAYER_HIT_W/2 - PLAYER_SPRITE_W/2 = ps.x - 36
//      sy = ps.y + PLAYER_HIT_H - PLAYER_SPRITE_FEET   = ps.y - 48
// NPCs — Order 22. Draws the manifest-resolved first frame of the NPC's
// assetId, anchored bottom-centre at (x, y) exactly like the runtime (see
// src_scroll/npc.js). This is the editor's OWN resolution path (manifestItemById,
// not deco-anim's assetById) because the Builder never awaits the runtime's
// manifest loader. Schematic fallback (a labeled box) while the image loads or
// if assetId does not resolve, so a broken reference is visible, not invisible.
function _drawNpcs(ctx, arr) {
  if (!Array.isArray(arr)) return;
  const z = state.camera.zoom;
  const COLOR = MARKER.npc;
  for (const npc of arr) {
    const item = manifestItemById(npc.assetId);
    const p = worldToScreen(npc.x, npc.y);
    let topY = p.y - 96 * z; // default (schematic height) — overwritten below if sprite draws
    if (item && item.path) {
      const img = getImage(item.path);
      const fw = item.frame_width  || img.naturalWidth  || 64;
      const fh = item.frame_height || img.naturalHeight || 64;
      ctx.imageSmoothingEnabled = false;
      if (img.complete && img.naturalWidth > 0) {
        const g = npcGeometry(item, npc.x, npc.y, npc.scale, npc.facing, item.raw?.footYByFrame?.[0]);
        const a = worldToScreen(g.drawX, g.drawY);
        const v = worldToScreen(g.visible.x, g.visible.y);
        const drawW = g.drawW * z, drawH = g.drawH * z;
        topY = v.y;
        ctx.save();
        if (npc.facing === 'left') {
          ctx.translate(p.x, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(img, 0, 0, fw, fh, a.x - p.x, a.y, drawW, drawH);
        } else {
          ctx.drawImage(img, 0, 0, fw, fh, a.x, a.y, drawW, drawH);
        }
        ctx.restore();
      } else {
        _npcSchematic(ctx, p, COLOR, z);
      }
    } else {
      _npcSchematic(ctx, p, COLOR, z);
    }
    // Builder "Preview Bubble" overlay — set by the NPC inspector, cleared
    // by expiry (no cleanup timer; render loop just stops drawing once
    // Date.now() passes `until`). Screen-space bubble font is NOT zoom-scaled
    // Bubble text stays readable at any zoom.
    if (state.npcPreview && state.npcPreview.ref === npc && Date.now() < state.npcPreview.until) {
      drawSpeechBubble(ctx, p.x, topY, state.npcPreview.text);
    }
  }
}

function _npcSchematic(ctx, p, color, z) {
  const w = 48 * z, h = 96 * z;
  ctx.save();
  ctx.fillStyle = 'rgba(80,80,160,0.5)';
  ctx.fillRect(p.x - w / 2, p.y - h, w, h);
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, 2 * z);
  ctx.strokeRect(p.x - w / 2, p.y - h, w, h);
  ctx.fillStyle = color;
  ctx.font = `bold ${Math.max(8, Math.round(9 * z))}px monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('NPC', p.x, p.y - h / 2);
  ctx.restore();
}

function _drawPlayerStart(ctx, ps) {
  if (!ps) return;
  const z = state.camera.zoom;
  const spriteX = Math.round(ps.x + PLAYER_HIT_W / 2 - PLAYER_SPRITE_W / 2);
  const spriteY = Math.round(ps.y + PLAYER_HIT_H - PLAYER_SPRITE_FEET);
  const sp = worldToScreen(spriteX, spriteY);
  const sw = PLAYER_SPRITE_W * z, sh = PLAYER_SPRITE_H * z;
  const img = getImage('assets/sprites/hero-v3/idle/east/frame_000.png');
  ctx.imageSmoothingEnabled = false;
  if (img.complete && img.naturalWidth > 0) {
    ctx.drawImage(img, sp.x, sp.y, sw, sh);
  } else {
    // Fallback triangle while loading
    const p = worldToScreen(ps.x, ps.y);
    ctx.fillStyle = MARKER.playerStart;
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 14, p.y + 7);
    ctx.lineTo(p.x, p.y + 14);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  // "SPAWN" label always shown
  const lp = worldToScreen(ps.x, ps.y);
  ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.max(8, Math.round(10 * z))}px monospace`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('SPAWN', lp.x + 4, lp.y + 2);
}
