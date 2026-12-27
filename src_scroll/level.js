// Level: tilemap + entity manager + update/draw
import { TILE, COLS, ROWS, MAX_ROWS, C, MAX_CHARGE } from './constants.js';
import { drawTile } from './render.js';
import { tileIsSolid } from './terrain-policy.js';
import { ElectricalSource, PowerGate, Switch, PipPickup } from './electricity.js';
import { SkySentry, WheelDrone } from './city-drones.js';
import { Enforcer } from './enforcer.js';
import { EliteOperative } from './elite-operative.js';
import { MiorEnemy, isMiorType } from './mior-enemies.js';
// hit-fx.js requests the hit effect frames at import, so they load with the level.
import { tickHpBar, tickWhiteFlash } from './hit-fx.js';
import { tickHitReact, clearHitReact } from './enemy-hit-fx.js';
import { DrainEnemy, PatrolEnemy, Checkpoint, MovingPlatform, Crate, Chest } from './entities.js';
import { animationFor, framesFor, phaseFor, frameAt } from './deco-anim.js';
import { isStripArt, drawStripArt } from './strip-art.js';
import { Npc, drawNpcBubbles } from './npc.js';
import { StreetLitter } from './street-litter.js';

export const CLIMBABLE_LADDER_SRC = 'assets/objects/night-city-props/ladder/ladder.png';
// Stair flights the Hero walks up without jumping. Like the ladder, the art's
// exact source path is the walkable volume; flipX makes it rise to the left.
export const WALKABLE_STAIR_SRCS = Object.freeze([
  'assets/tilesets/mior_district/platforms/stair_3.png',
  'assets/tilesets/mior_district/platforms/stair_5.png',
]);
export const GRAPPLE_ANCHOR_SRC = 'assets/objects/night-city-props/grapple-anchor/anchor.png';

export class Level {
  constructor(def) {
    this.name    = def.name || 'LEVEL';
    this.number  = def.number || 1;
    this.abilities = { melee: def.abilities?.melee !== false, bolt: def.abilities?.bolt !== false,
      block: def.abilities?.block !== false, dash: def.abilities?.dash !== false };
    this.tiles          = def.tiles;
    // Parallel rotation array (0/90/180/270 degrees). Optional in the JSON —
    // missing / short array renders as all-zero rotation (backward-compatible).
    this.tileRotations  = Array.isArray(def.tileRotations) ? def.tileRotations : null;
    // Parallel horizontal-mirror array (1 = flipped). Optional, same contract as
    // tileRotations: missing or short array means nothing is flipped, so every level file
    // authored before the Flip button still loads unchanged.
    this.tileFlips      = Array.isArray(def.tileFlips) ? def.tileFlips : null;
    this.cols    = def.cols || COLS;
    // ── PER-LEVEL HEIGHT — CHIEF RULING 2026-09-19 18:30, decisions 1/5/6 ──────
    // Rows are now derived exactly the way COLS already worked and exactly the way the
    // Builder already derives them (editor/state.js levelRows()), so runtime and editor
    // agree by construction rather than by convention.
    //
    // Decision 1: per-level, DERIVED, no new JSON field. A level's height is
    //   tiles.length / cols. `def.rows` is honoured if a future Builder writes it, but
    //   nothing has to.
    // Decision 5: no migration. All five shipped levels are 1800/100 = 18, so they
    //   derive to exactly what they had. The global ROWS stays as the fallback for a
    //   malformed def, which is why nothing breaks.
    // Decision 6: capped at MAX_ROWS. Chief took the suggested 54 (3 screens) and will
    //   raise it on request, so the cap lives in ONE named constant, not inline.
    //
    // Chief's framing: add sections UP so the player traverses DOWN, and RIGHT so the
    // player traverses horizontally. RIGHT already worked — cols has always been
    // per-level. This makes UP work the same way. The y-shift that adding rows at the
    // TOP requires is the Builder's job per decision 2, not the runtime's: the runtime
    // just loads whatever height it is handed.
    const derivedRows = (this.cols > 0 && Array.isArray(this.tiles))
      ? Math.floor(this.tiles.length / this.cols)
      : 0;
    this.rows    = Math.max(1, Math.min(MAX_ROWS, def.rows || derivedRows || ROWS));
    this.pxW     = this.cols * TILE;
    this.pxH     = this.rows * TILE;
    this.depthShade = def.depthShade !== false;
    this._shadeCanvas = null;

    this.sources  = (def.sources  || []).map(d => new ElectricalSource(d));
    this.gates    = (def.gates    || []).map(d => new PowerGate(d));
    this.switches = (def.switches || []).map(d => new Switch(d));
    this.enemies  = (def.enemies  || []).map(d => {
      if (d.type === 'drain')  return new DrainEnemy(d);
      // Legacy authored drones use the replacement without rewriting level files.
      if (d.type === 'drone' || d.type === 'sky-sentry') return new SkySentry(d);
      if (d.type === 'wheel-drone') return new WheelDrone(d);
      if (d.type === 'enforcer') return new Enforcer(d);
      if (d.type === 'elite-operative') return new EliteOperative(d);
      if (isMiorType(d.type)) return new MiorEnemy(d);
      return new PatrolEnemy(d);
    });
    // Start loading every animation frame of every enemy now, so no frame is
    // first requested mid-fight (combat-movement-v2 Req 16.1). City drones and
    // the legacy drone already load theirs in the constructor; Drain and Patrol
    // are code-drawn; the Enforcer needs this call.
    for (const e of this.enemies) e.preload?.();
    // Hit FX events from bolts (combat-movement-v2 Req 16.2): an ElectricBolt has
    // no player, so it pushes its 'hero-hit' here; juice.observe drains it.
    // Cosmetic: cleared on restore, never in snapshot().
    this.fxEvents = [];
    this.checkpoints = (def.checkpoints || []).map(d => new Checkpoint(d));
    this.platforms   = (def.platforms   || []).map(d => new MovingPlatform(d));
    // ORDER CRATE_TIMED: an absent or empty `crates` array means ZERO behavioral
    // change to every level authored before this order.
    this.crates      = (def.crates      || []).map(d => new Crate(d));
    // ORCHA_CHEST_V1_SEMANTICS (ratified): an absent or empty chests array means
    // ZERO behavioural change for every existing level - same discipline as crates.
    this.chests      = (def.chests      || []).map(d => new Chest(d));
    for (const chest of this.chests) chest._level = this;
    // ORDER 22: an absent or empty npcs array means ZERO behavioural change for
    // every level authored before this order — same discipline as crates/chests.
    this.npcs        = (def.npcs        || []).map(d => new Npc(d));
    // Bubble rects this frame's drawNpcBubbles() actually placed — read by
    // main.js so drawWorldPrompts() can steer "[E] ABSORB" etc. clear of a
    // live NPC bubble instead of drawing over it (Chief screenshot: the
    // streetlamp woman's bubble and that same lamp's ABSORB prompt landed on
    // top of each other). Empty until the first draw() call.
    this._lastBubbleRects = [];
    this.pickups  = [];
    this.pipPickups = [];
    this.streetLitter = new StreetLitter();

    // Background decoration sprites (buildings, props) drawn behind tiles.
    //
    // ANIMATION: if the asset manifest records frame_count > 1 for this src's folder,
    // the decoration plays. Static assets take the identical path they always did —
    // one Image, no frames array — so every level authored before this is unchanged.
    // Explicit `frames`/`fps` on the decoration override the manifest for one-offs.
    this.decorations = (def.decorations || []).map(d => {
      const img = new Image();
      img.src = d.src;
      // Preserve rotation ({0,90,180,270} deg) so TEST mode renders
      // decorations exactly as authored in the editor.
      const dec = { img, x: d.x, y: d.y, w: d.w, h: d.h, rotation: d.rotation || 0, flipX: !!d.flipX, tileLayer: d.tileLayer === 'front' ? 'front' : 'back', isTileArt: /\/tiles\//.test(String(d.src || '')), src: String(d.src || '') };

      if (Array.isArray(d.frames) && d.frames.length > 1) {
        dec.frames = d.frames.map(src => { const i = new Image(); i.src = src; return i; });
        dec.fps    = Number(d.fps) > 0 ? Number(d.fps) : 8;
        dec.loop   = d.loop !== false;
      } else {
        const anim = animationFor(d.src);
        if (anim) {
          dec.frames = framesFor(anim);
          dec.fps    = Number(d.fps) > 0 ? Number(d.fps) : anim.fps;
          dec.loop   = d.loop !== undefined ? d.loop !== false : anim.loop;
        }
      }
      if (dec.frames) dec.phase = phaseFor(d.x, d.y, dec.frames.length);
      return dec;
    });
    // The Builder places this art as a resizable decoration. Its exact source
    // path is also the climbable volume, so art and interaction cannot drift.
    this.ladders = (def.decorations || []).filter(d => d.src === CLIMBABLE_LADDER_SRC &&
      (!d.rotation || d.rotation === 180) && d.w > 0 && d.h > 0)
      .map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h }));
    this.stairs = (def.decorations || []).filter(d => WALKABLE_STAIR_SRCS.includes(d.src) &&
      !d.rotation && d.w > 0 && d.h > 0)
      .map(d => ({ x: d.x, y: d.y, w: d.w, h: d.h, rises: d.flipX ? -1 : 1 }));
    this.grappleAnchors = (def.decorations || []).filter(d => d.src === GRAPPLE_ANCHOR_SRC && d.w > 0 && d.h > 0)
      .map(d => ({ x: d.x + d.w / 2, y: d.y + d.h / 2 }));

    this.playerStart = def.playerStart || { x: 48, y: 354 };
    this.complete    = false;
    this._completedGate = null;
  }

  tileAt(tx, ty) {
    if (tx < 0 || tx >= this.cols || ty < 0) return 1; // wall/ceiling
    if (ty >= this.rows) return 0;                      // below map = void
    return this.tiles[ty * this.cols + tx] || 0;
  }

  solidAt(tx, ty) {
    // Solid = legacy 1 OR any variant-encoded value >= 10.
    // Value 2 (one-way platform) is intentionally NOT solid.
    // Values 3-9 are RESERVED — treated as non-solid by design.
    const v = this.tileAt(tx, ty);
    return tileIsSolid(v);
  }

  // Terrain blocks on both axes. Non-colliding facade art belongs in decorations.
  tileBlocksX(tx, ty) {
    const v = this.tileAt(tx, ty);
    // Solid terrain must block both axes: side entry into vertically solid
    // building fill produces invisible floors inside the building.
    return tileIsSolid(v);
  }

  // True while the charged object with this id holds charge (it works both ways: charge it and it is on,
  // zap it out and it is off). Used by NPCs that react to a linked object. No switch is involved.
  isPowered(id) {
    if (!id) return false;
    const source = this.sources.find(s => s.id === id);
    return !!(source && source.powered);
  }

  isFailState(player) {
    const exit = this.gates.find(g => g.isExit && !g.open);
    if (!exit) return false;
    const needed = exit.required - exit.charged;
    if (needed <= 0) return false;

    // Let a final shot finish travelling before evaluating an exit shortfall.
    if (player._bolts?.some(b => b.alive)) return false;

    const sourcesLeft  = this.sources
      .filter(s => !s.drained)
      .reduce((sum, s) => sum + s.charge, 0);
    const platformCharge = this.platforms
      .filter(p => p.kind === 'charge-platform')
      .reduce((sum, p) => sum + p.charge, 0);
    const pickupsLeft  = this.pickups
      .filter(p => !p.done)
      .reduce((sum, p) => sum + p.value, 0);
    const enemyDrops   = this.enemies
      .filter(e => e.alive)
      .reduce((sum, e) => sum + (e.drops || [])
        .filter(d => d.type === 'charge')
        .reduce((s, d) => s + d.value, 0), 0);
    // CHIEF BUG 2026-09-18: "when spending the 2 to get the chest i die."
    // This check listed sources, pickups and enemy drops as future income and did
    // NOT know chests exist. So paying a chest's cost lowered `available` while its
    // reward stayed invisible, and the game declared the level unwinnable mid-purchase.
    // An unopened chest is future income exactly like an undrained source: its NET
    // contribution is the reward minus whatever cost is still outstanding (`charged`
    // is already banked in the chest, so it is not owed twice). Clamped at 0 so a
    // hypothetical cost-heavy chest can never count against the player.
    const chestNet = this.chests
      .filter(c => !c.opened)
      .reduce((sum, c) => sum + Math.max(0, (c.reward || 0) - Math.max(0, (c.cost || 0) - (c.charged || 0))), 0);

    const pipCharge = player.bankedPips * MAX_CHARGE;
    const available = player.charge + pipCharge + sourcesLeft + platformCharge + pickupsLeft + enemyDrops + chestNet;
    // Remaining energy counts even when it is held by an object or pickup.
    return available + 1e-9 < needed;
  }

  update(dt, player, viewWidth = 800) {
    if (player) this.streetLitter.update(dt, this, player, viewWidth);
    for (const src  of this.sources)  src.update(dt);
    for (const pl   of this.platforms) pl.update(dt);
    // Crates settle AFTER movers (so a crate resting on one sees its new y) and
    // BEFORE gates/switches, so a crate that just slid into contact conducts on
    // the same frame the player sees it touch.
    for (const cr   of this.crates)   cr.update(dt, this);
    for (const ch   of this.chests)   ch.update(dt);
    for (const gate of this.gates)    gate.update(dt, player);
    for (const sw   of this.switches) sw.update(dt);
    for (const p    of this.pickups)  p.update(dt, this);
    for (const p    of this.pipPickups) p.update(dt);
    for (const cp   of this.checkpoints) cp.update(dt);
    for (const npc  of this.npcs)      npc.update(dt, player, this);
    for (const e    of this.enemies)  {
      // DroneEnemy.update(dt, level, PLAYER) needs the player to sense at all — the
      // other enemy types take (dt) or (dt, level) and ignore the extra arg. This
      // call previously passed only (dt, this), so `player` was undefined on every
      // frame and the drone could never aggro, alert, chase or fire. Its unit suite
      // passed the whole time because it calls update() directly with a player;
      // nothing asserted that the LEVEL wires one through. Pass it to all of them —
      // extra arguments are harmless in JS and one call site cannot drift again.
      e.update(dt, this, player);
      if (e.tryContact) e.tryContact(player, this);
      // Cosmetic HP bar timers (lag segment, fade-out); never read by gameplay
      // and not in snapshot() (combat-movement-v2 Req 16.7).
      tickHpBar(e, dt);
      tickWhiteFlash(e, dt);   // the 0.08 s white silhouette (Req 16.3), cosmetic too
      tickHitReact(e, dt, player);   // knock, glitch, arcs, shards on an HP drop (enemy-hit-fx.js)
    }

    this.pickups = this.pickups.filter(p => !p.done);
    this.pipPickups = this.pipPickups.filter(p => !p.done);

    for (const sw of this.switches) {
      if (sw.on && sw.linkedId) {
        const gate = this.gates.find(g => g.id === sw.linkedId);
        if (gate && !gate.open) gate.open = true;
      }
    }

    for (const gate of this.gates) {
      // No player this frame (a one-frame sight break, headless rigs): nothing can
      // reach or charge an exit, so clear the per-frame flag and move on.
      if (!player) { gate._justOpenedByPlayer = false; continue; }
      const atExit = player.x + player.w > gate.x && player.x < gate.x + gate.w &&
        player.y + player.h > gate.y && player.y < gate.y + gate.h;
      const chargedHere = gate._justOpenedByPlayer === true && gate.inRange(player.cx, player.cy);
      gate._justOpenedByPlayer = false;
      if (gate.isExit && gate.open && gate.charged >= gate.required - 1e-9 && (atExit || chargedHere) && !this.complete) {
        this.complete = true;
        this._completedGate = gate;
      }
    }
  }

  // ── Checkpoint snapshot / restore ──────────────────────────────────
  // Captures the LEVEL side of the checkpoint reset model. main.js pairs
  // this with a player {charge, bankedPips, respawnX, respawnY} snapshot.
  //
  // What is snapshotted (per Chief's spec):
  //   sources      — charge remaining, drained flag
  //   gates        — accumulated charge, open flag, react/open timers
  //   switches     — accumulated charge, on flag
  //   checkpoints  — activated flag (so re-crossing doesn't fire again)
  //   enemies      — position, velocity, hp/alive, cooldown timers
  //   platforms    — x position + direction (vx sign)
  //   pickups      — cleared (any pickups dropped after the checkpoint
  //                  are transient and vanish on rewind)
  //   complete     — level completion flag
  //
  // What is NOT snapshotted (persistent across death; report):
  //   tiles / tileRotations / decorations — static level geometry.
  //   Image objects on entities — untouched (they carry loaded state).
  //   npcs — INTENTIONALLY excluded (Order 22). Cooldown timers and the
  //   oncePerLevel latch must keep counting through a death/respawn — the
  //   schema doc says oncePerLevel "does NOT reset on checkpoint respawn, only
  //   on a fresh level load", so NPC dialogue state is simply never touched by
  //   snapshot/restore and lives for the whole level session, same as `t`.
  snapshot() {
    return {
      sources:     this.sources.map(s => ({ charge: s.charge, drained: s.drained })),
      gates:       this.gates.map(g => ({
        charged: g.charged, open: g.open,
        _openAge: g._openAge || 0, _reactT: g._reactT || 0,
        _pipFlash: g._pipFlash || 0,
        // D9: a checkpoint taken mid-countdown must restore the remaining time,
        // not a full duration — otherwise rewinding hands the player free time.
        _timeLeft: g._timeLeft || 0,
      })),
      // F11: `_destroyT` is the wall-switch burn progress. Without it, a
      // checkpoint taken mid-burn would either replay the destruction or skip
      // straight to destroyed — same reasoning as `_timeLeft` for timed gates.
      switches:    this.switches.map(sw => ({ charged: sw.charged, on: sw.on, _destroyT: sw._destroyT || 0 })),
      checkpoints: this.checkpoints.map(cp => ({ activated: cp.activated })),
      enemies:     this.enemies.map(e => ({
        x: e.x, y: e.y, vx: e.vx, hp: e.hp, alive: e.alive,
        _cooldown: e._cooldown || 0, _hitFlash: e._hitFlash || 0, _t: e._t || 0,
        ...(e.snapshotCombat?.() || {}),
      })),
      platforms:   this.platforms.map(pl => ({ x: pl.x, vx: pl.vx, direction: pl.direction,
        charge: pl.charge, running: pl.running, drained: pl.drained })),
      // ORDER CRATE_TIMED D8 — MANDATORY, not optional. A crate's position is
      // mutable gameplay state. Without it, dying after pushing a crate rewinds
      // the player but leaves the crate moved, which is a silent soft-lock
      // generator: the level can become unsolvable with nothing on screen
      // looking wrong. Checkpoint restore is the ONLY recovery path from a
      // mis-pushed crate, which is why the parity guard also requires any level
      // containing crates to contain at least one checkpoint.
      crates:      this.crates.map(c => ({ x: c.x, y: c.y, vy: c.vy })),
      // D5, and it delivers Chief's rule exactly: "if chest is open and player dies
      // before checkpoint its able to be open again; if player opens hits checkpoint
      // and dies u cant open it again". Snapshotting `opened` gives both halves with
      // no special-casing. `charged` is included so a partial open is not banked
      // across a death either.
      chests:      this.chests.map(c => ({ opened: c.opened, charged: c.charged, _openT: c._openT })),
      npcs:        this.npcs.map(n => ({ _powered: n._powered, _reliefClock: n._reliefClock,
        _bubbleT: n._bubbleT, _bubbleText: n._bubbleText, _triggeredOnce: n._triggeredOnce })),
      pipPickups:  this.pipPickups.map(p => ({ x: p.x, y: p.y, id: p.id })),
      complete:    this.complete,
    };
  }

  restore(snap) {
    if (!snap) return;
    for (let i = 0; i < this.sources.length && i < snap.sources.length; i++) {
      Object.assign(this.sources[i], snap.sources[i]);
      // A restored streetlight should show the light for its restored charge,
      // rather than fading from the pre-death scene's transient glow level.
      this.sources[i]._lightLevel = this.sources[i].max > 0
        ? this.sources[i].charge / this.sources[i].max : 0;
      this.sources[i]._fanSpeed = this.sources[i].powered ? 1 : 0;
    }
    for (let i = 0; i < this.gates.length && i < snap.gates.length; i++) {
      Object.assign(this.gates[i], snap.gates[i]);
    }
    for (let i = 0; i < this.switches.length && i < snap.switches.length; i++) {
      Object.assign(this.switches[i], snap.switches[i]);
    }
    for (let i = 0; i < this.checkpoints.length && i < snap.checkpoints.length; i++) {
      Object.assign(this.checkpoints[i], snap.checkpoints[i]);
    }
    for (let i = 0; i < this.enemies.length && i < snap.enemies.length; i++) {
      const saved = snap.enemies[i];
      Object.assign(this.enemies[i], saved);
      // Queued sound/effect events (the Enforcer's) belong to the frames being
      // rewound; clear them so a rewind never replays a sound (Req 9.2).
      if (Array.isArray(this.enemies[i].events)) this.enemies[i].events = [];
      // Each rewind owns its combat objects; simulation must never mutate the snapshot.
      if ('_laser' in saved) this.enemies[i]._laser = saved._laser ? {...saved._laser} : null;
      // `waves` = the Enforcer's live Shockwaves (combat-movement-v2 Req 12.4).
      for (const key of ['_plasma', '_blasts', 'waves']) {
        if (saved[key]) this.enemies[i][key] = saved[key].map(shot => ({...shot}));
      }
      // Per-type fix-ups, e.g. the Enforcer resets his Hunt for a snapshot
      // taken before the Hunt existed (no `phase` key).
      this.enemies[i].restoreCombat?.(saved);
      this.enemies[i]._whiteT = 0;   // cosmetic hit flash of the rewound frames
      clearHitReact(this.enemies[i]);
    }
    // Bolt hit FX of the rewound frames must not play after the rewind.
    this.fxEvents = [];
    for (let i = 0; i < this.platforms.length && i < snap.platforms.length; i++) {
      Object.assign(this.platforms[i], snap.platforms[i]);
      if (this.platforms[i].kind === 'charge-platform') {
        this.platforms[i]._reactT = 0;
        this.platforms[i]._absorbT = 0;
      }
    }
    // D8: guarded with `snap.crates &&` so a snapshot taken by an older build
    // (or a level with no crates) restores without throwing.
    if (snap.crates) {
      for (let i = 0; i < this.crates.length && i < snap.crates.length; i++) {
        Object.assign(this.crates[i], snap.crates[i]);
      }
    }
    // Guarded the same way as crates (D8): a snapshot taken by an older build, or a
    // level with no chests, restores without throwing.
    if (snap.chests) {
      for (let i = 0; i < this.chests.length && i < snap.chests.length; i++) {
        Object.assign(this.chests[i], snap.chests[i]);
      }
    }
    if (snap.npcs) {
      for (let i = 0; i < this.npcs.length && i < snap.npcs.length; i++) {
        Object.assign(this.npcs[i], snap.npcs[i]);
        this.npcs[i]._justRelieved = false;
      }
    }
    this.pickups  = [];   // transient - any post-checkpoint drops vanish on rewind
    this.pipPickups = (snap.pipPickups || []).map(p => new PipPickup(p.x, p.y, p.id));
    this.complete = snap.complete;
  }

  // Front-most ambient layer. Drawn last by main.js, over lamps, NPCs, entities and the hero.
  drawLitter(ctx) { this.streetLitter.draw(ctx); }

  // Depth lighting (2026-12 L1 dynamism pass). The tile art is authored and
  // stays untouched; this is a light pass on top of it, like the juice layer.
  // Each solid tile darkens with how deep it sits below the nearest exposed
  // surface, so ground mass reads as volume instead of a flat brick wall, and
  // every exposed top edge bleeds a soft neon glow down into the mass. Tiles
  // never change at runtime, so the whole overlay is built once into a canvas.
  // A level can opt out with "depthShade": false.
  _buildDepthShade() {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const cv = document.createElement('canvas');
    if (!cv || !cv.getContext) return null;
    cv.width = this.pxW; cv.height = this.pxH;
    const g = cv.getContext('2d');
    if (!g || typeof g.createLinearGradient !== 'function') return null;
    const solid = (tx, ty) => { const v = this.tileAt(tx, ty); return v === 1 || v >= 10; };
    // Back-wall cells: grid-aligned 32px tile-art decorations on the back layer
    // (e.g. the brick under L1's Quik Mart). They sit BEHIND the playfield, so
    // they get a stronger base shade and recede; solid ground stays brightest.
    const wall = new Set();
    for (const d of this.decorations) {
      if (!d.isTileArt || d.tileLayer !== 'back' || d.w !== TILE || d.h !== TILE) continue;
      if (d.x % TILE || d.y % TILE) continue;
      wall.add((d.y / TILE) * this.cols + d.x / TILE);
    }
    const isWall = (tx, ty) => wall.has(ty * this.cols + tx);
    const shadeAt = (d, back) => back ? Math.min(0.46, 0.16 + d * 0.06)
                                      : (d <= 1 ? 0 : Math.min(0.34, (d - 1) * 0.07));
    for (let tx = 0; tx < this.cols; tx++) {
      let depth = 0;
      for (let ty = 0; ty < this.rows; ty++) {
        const isSolid = solid(tx, ty);
        const back = !isSolid && isWall(tx, ty);
        if (!isSolid && !back) { depth = 0; continue; }
        if (isSolid && ty > 0 && isWall(tx, ty - 1) && !solid(tx, ty - 1)) depth = 0;
        const x = tx * TILE, y = ty * TILE;
        const a0 = shadeAt(depth, back), a1 = shadeAt(depth + 1, back);
        if (a0 > 0 || a1 > 0) {
          const lg = g.createLinearGradient(0, y, 0, y + TILE);
          lg.addColorStop(0, `rgba(4,2,12,${a0.toFixed(3)})`);
          lg.addColorStop(1, `rgba(4,2,12,${a1.toFixed(3)})`);
          g.fillStyle = lg;
          g.fillRect(x, y, TILE, TILE);
        }
        if (depth === 0) {
          const glow = g.createLinearGradient(0, y + 4, 0, y + 4 + TILE * 1.4);
          glow.addColorStop(0, `rgba(170,90,255,${back ? 0.10 : 0.16})`);
          glow.addColorStop(1, 'rgba(170,90,255,0)');
          g.fillStyle = glow;
          g.fillRect(x, y + 4, TILE, TILE * 1.4);
        }
        depth++;
      }
    }
    return cv;
  }

  _drawDepthShade(ctx) {
    if (this._shadeCanvas === null) this._shadeCanvas = this._buildDepthShade() || false;
    if (this._shadeCanvas) ctx.drawImage(this._shadeCanvas, 0, 0);
  }

  draw(ctx, t, viewport) {
    // 1. Background decorations (buildings, props) - behind ground tiles.
    // Older levels have no tileLayer field and retain this drawing order.
    const drawDecorations = (layer) => {
      for (const dec of this.decorations) {
        if (dec.tileLayer !== layer) continue;
        // An animated decoration picks its frame from elapsed time; a static one is
        // exactly the image it always was. frameAt() returns dec.img when there are no
        // frames, so the static path is byte-identical to the previous behaviour.
        const img = dec.frames ? frameAt(dec, t) : dec.img;
        if (!(img && img.complete && img.naturalWidth > 0)) continue;
        const rot  = dec.rotation || 0;
        const flip = !!dec.flipX;
        if (rot === 0 && !flip && isStripArt(dec.src, img)) {
          drawStripArt(ctx, img, dec.x, dec.y, dec.w, dec.h);
        } else if (rot === 0 && !flip) {
          ctx.drawImage(img, dec.x, dec.y, dec.w, dec.h);
        } else {
          // Rotation swaps the visual bbox — source draw dims are h,w when
          // rotation is 90/270 (matches editor rotate action's bbox swap).
          // A horizontal mirror does NOT swap the bbox, so it leaves srcW/srcH alone and only
          // changes the transform. Same translate-scale-rotate order as tiles and as
          // editor/renderer.js — see the contract note in render.js drawTile.
          const isHoriz = (rot % 180) === 0;
          const srcW = isHoriz ? dec.w : dec.h;
          const srcH = isHoriz ? dec.h : dec.w;
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(dec.x + dec.w / 2, dec.y + dec.h / 2);
          if (flip) ctx.scale(-1, 1);
          ctx.rotate(rot * Math.PI / 180);
          ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
          ctx.restore();
        }
      }
    };
    drawDecorations('back');

    // 2. Tiles — pass topOpen so exposed surfaces get neon edge
    for (let ty = 0; ty < this.rows; ty++) {
      for (let tx = 0; tx < this.cols; tx++) {
        const tile = this.tileAt(tx, ty);
        if (tile !== 0) {
          const above = this.tileAt(tx, ty - 1);
          const topOpen = !(above === 1 || above >= 10);
          const idx = ty * this.cols + tx;
          const rot = this.tileRotations ? (this.tileRotations[idx] || 0) : 0;
          const flipX = this.tileFlips ? !!this.tileFlips[idx] : false;
          drawTile(ctx, tx, ty, TILE, tile, topOpen, rot, flipX);
        }
      }
    }

    // Depth lighting over the solid mass (runtime only, cached once).
    if (this.depthShade) this._drawDepthShade(ctx);

    // Art explicitly moved above the ground in Builder stays above it in TEST.
    drawDecorations('front');
    // Street litter is NOT drawn here: it is the front-most object, so main.js calls drawLitter() after the hero.

    // 3. Moving platforms
    for (const pl of this.platforms) pl.draw(ctx);
    // Crates draw after platforms and before the player, so a crate reads as a
    // world solid the player stands in front of / on top of.
    for (const cr of this.crates) cr.draw(ctx);
    for (const ch of this.chests) ch.draw(ctx);

    // 4. Entities
    for (const src  of this.sources)  src.draw(ctx);
    for (const gate of this.gates)    gate.draw(ctx);
    for (const sw   of this.switches) sw.draw(ctx);
    for (const cp   of this.checkpoints) cp.draw(ctx);
    for (const p    of this.pickups)  p.draw(ctx);
    for (const p    of this.pipPickups) p.draw(ctx);
    for (const e    of this.enemies)  e.draw(ctx);
    // NPCs draw last so their speech bubbles float above everything else
    // (platforms, crates, other entities) exactly like Chief would expect text
    // readability to work. Sprites first, then a second pass for bubbles —
    // drawNpcBubbles() needs every NPC's on-screen anchor already known so it
    // can stack any two bubbles that would otherwise land on top of each
    // other (e.g. the smoke-break pair, only 46px apart) instead of letting
    // the later one draw over the earlier one.
    for (const npc  of this.npcs)     npc.draw(ctx, viewport);
    this._lastBubbleRects = drawNpcBubbles(ctx, this.npcs, viewport);
  }
}
