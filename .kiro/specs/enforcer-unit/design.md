# Design Document: Enforcer Unit

## Overview

The Enforcer is a new ground enemy (MIOR sheet entry 12). He walks a patrol range with a riot shield on his facing side. When he sees the Player on his floor, he winds up and rushes. A rush that ends on a wall, ledge edge, crate or closed gate leaves him staggered with his guard down. Front hits are blocked unless he is staggered; back hits always land. He has 4 HP and drops 3 Charge pickups when defeated.

The work touches three areas:

1. **Game runtime** (`src_scroll/`): a new `enforcer.js` module. It plugs into the enemy list `Level.enemies` through the same interface the existing enemies use (`update`, `tryContact`, `hit`, `draw`, `snapshotCombat`).
2. **Art** (`assets/sprites/enforcer/`): PixelLab frames generated from the sheet, east-facing only, mirrored at draw time.
3. **Builder** (`editor/`): a Manifest palette entry, a "+ Enforcer" button, placement, preview drawing, selection size and inspector fields.

### Key decisions

| Decision | Choice | Why |
|---|---|---|
| Where the code lives | New `src_scroll/enforcer.js`. No edits to `DrainEnemy`, `PatrolEnemy`, `SkySentry` or `WheelDrone`. | Requirement 12.2. The Enforcer's state machine shares nothing useful with the drones beyond ground physics. |
| Ground physics | Copy the Wheel Drone's 1/120 s sub-step fall-and-land loop into the Enforcer. Do not refactor the shared code. | Sharing it would mean editing `WheelDrone`, which Requirement 12.2 rules out. The copy is about 15 lines. |
| How a hit knows its direction | `hit(level, source)` gains an optional second argument `{ x, dirX }`. Melee passes `{ x: player.cx, dirX: 0 }`. Bolts pass `{ x: bolt.cx, dirX: Math.sign(bolt.vx) }`. | The existing `hit(level)` has no attacker information. Extra arguments are ignored by the other enemies (the same JS rule the `e.update(dt, this, player)` call in `level.js` already relies on). |
| Missing source | Treated as a Back hit (it lands). | Requirement 6.7. Any future caller that does not pass a source keeps the old behaviour, which is "the hit lands". |
| Sounds and effects | The Enforcer pushes events (`enforcer-windup`, `enforcer-block`, `enforcer-impact`, `enforcer-bash`) onto its own `events` list. `juice.observe()` drains that list and emits them, and the audio bus plays them by name. | This is how juice and audio already talk (`juice.on(sfx.handle)`). The enemy stays free of audio and canvas-effect code, and headless tests can read the events directly. |
| Tuning | One frozen `ENFORCER` object exported from `enforcer.js`. | All the numbers Chief approved sit in one place, and tests import the same values. |
| Back-hit turn (Req 6.5) | Built, but behind `ENFORCER.TURN_ON_BACK_HIT = true`. Setting it to `false` turns the rule off. | The rule is RECOMMENDED, not approved. Chief can switch it off with a one-line change if he says no. |
| Art | PixelLab, east-facing only, mirrored for west. Target 40-70 generations, with a hard stop at 100 to ask Chief. | Approved by Chief. Mirroring halves the cost. |
| Facing field | A number field: `-1` is west, `1` is east. The Game turns any other value into `-1` (negative) or `+1`. | The inspector's `sel` control stores strings. A number field keeps the JSON value numeric, and the runtime guards against bad values. |

## Architecture

```mermaid
flowchart LR
  subgraph Builder[editor/]
    M[ASSET_MANIFEST.json<br/>enforcer entry] --> P[Palette / + Enforcer button]
    P --> S[_doSpawn 'enforcer']
    S --> L[level.enemies entry<br/>type: enforcer]
    R[renderer.js preview] --- L
    I[inspector enemy fields + facing] --- L
  end
  L -- save / test path --> J[level JSON]
  subgraph Game[src_scroll/]
    J --> LV[Level constructor<br/>type enforcer -> new Enforcer]
    LV --> U[Level.update<br/>e.update(dt, level, player)<br/>e.tryContact(player, level)]
    PL[player.js K melee] -- hit(level,{x,dirX:0}) --> E[Enforcer]
    B[ElectricBolt] -- hit(level,{x,dirX}) --> E
    U --> E
    E -- events --> JU[juice.observe] --> AU[audio SOUNDS]
    E -- snapshotCombat --> CP[Level.snapshot / restore]
  end
```

### State machine

```mermaid
stateDiagram-v2
  [*] --> patrol
  patrol --> windup: sees Player and rushCd == 0<br/>(face Player)
  windup --> rush: 0.6 s
  rush --> stagger: next step meets an Obstacle
  rush --> recover: touches Player / 256 px covered / patrol edge
  stagger --> patrol: 1.2 s (rushCd = 1.0)
  recover --> patrol: 0.5 s (rushCd = 1.0)
  patrol --> dead: HP 0
  windup --> dead: HP 0
  rush --> dead: HP 0
  stagger --> dead: HP 0
  recover --> dead: HP 0
```

`dead` is not stored as a `mode` value. It is `alive === false` plus a running `deathT`.

## Components and Interfaces

### `src_scroll/enforcer.js` (new)

```js
export const ENFORCER = Object.freeze({
  W: 30, H: 46, HP: 4, DROPS: 3,
  WALK_SPEED: 45, RUSH_SPEED: 260, RUSH_MAX: 256,
  SIGHT_X: 192, SIGHT_FEET_Y: 16,
  WINDUP: 0.6, STAGGER: 1.2, RECOVER: 0.5, RUSH_COOLDOWN: 1.0,
  KNOCKBACK: 420, HIT_FLASH: 0.25,
  TURN_ON_BACK_HIT: true, TURN_DELAY: 0.3,
  CHEST_Y: 18,            // px below the top of the box used for the sight line
  DRAW_SIZE: 104,         // px square the art is drawn into (tuned in task 7)
  FEET_ANCHOR: 0.9,       // fraction of DRAW_SIZE where the feet sit (measured from frames)
  EVENTS_MAX: 8,
});

export function normaliseFacing(v)            // -> -1 | 1   (Req 1.3, 1.4, 1.7)
export function isFrontHit(e, source)         // -> boolean  (Req 6.x; glossary Front hit)
export function obstacleAhead(level, box, dir, step)
  // -> 'solid' | 'crate' | 'gate' | 'ledge' | null for the box moved `step` px in `dir`
export function seesPlayer(e, player, level)  // -> boolean  (Req 3.x)

export class Enforcer {
  constructor(def)                 // type 'enforcer', fields from def, defaults applied
  get cx(); get cy();
  overlaps(px, py, pw, ph)
  update(dt, level, player)        // timers, state machine, physics; dt capped at 0.25, sub-steps of 1/120
  hit(level, source)               // shield rule, HP, flash, drops, death, back-hit turn
  tryContact(player, level)        // stun + 420 knockback + scatter + cooldown; ends a rush in recover
  draw(ctx)                        // frame choice, mirror, flash, wind-up glow, HP bar, placeholder, death anim
  snapshotCombat()                 // extra checkpoint fields (Req 9.1)
}
```

**Instance fields:** `type`, `x`, `y`, `w`, `h`, `vx` (signed walk speed, kept for the shared snapshot), `vy`, `speed`, `patrolLeft`, `patrolRight`, `facing`, `alive`, `hp`, `maxHp`, `_t`, `_cooldown` (contact), `_hitFlash`, `mode` (`'patrol' | 'windup' | 'rush' | 'stagger' | 'recover'`), `modeT`, `rushDist`, `rushCd`, `turnT` (seconds until a pending turn, or 0), `turnDir`, `deathT` (seconds since death, `-1` while alive), `bashT`, `blockFxT`, `drops: [{ type: 'charge', value: 3 }]`, `events: []`.

**`isFrontHit(e, source)`** (pure):
- If `source` is missing, return `false` (Req 6.7).
- If `source.dirX !== 0`, return `source.dirX === -e.facing`. The bolt is travelling into his face.
- Otherwise return `Math.sign(source.x - e.cx) === e.facing || source.x === e.cx`.

**`hit(level, source)`:**
1. If not alive, return (Req 7.6).
2. If `mode !== 'stagger'` and `isFrontHit`, the hit is blocked. Push event `enforcer-block` at the shield's front edge, set `blockFxT = 0.15`, and return. The bolt removes itself after calling `hit`, which already happens in `ElectricBolt.update` (Req 6.6).
3. Otherwise `hp = max(0, hp - 1)` and `_hitFlash = 0.25`.
4. If `hp === 0`: set `alive = false` and `deathT = 0`, and push exactly `DROPS` 1-unit `ChargePickup`s at `(cx, cy)`, using the same spread as `_resolveDrops` in `entities.js`.
5. Else, if `TURN_ON_BACK_HIT` is on, the hit was a back hit and `mode === 'patrol'`: set `turnT = 0.3` and `turnDir` to the side the hit came from (Req 6.5).

**`seesPlayer(e, player, level)`** (pure apart from reading the level):
- `false` if the Player is missing or `player.dead`.
- `ahead = (player.cx - e.cx) * e.facing`. Return `false` unless `0 <= ahead <= 192`.
- Return `false` unless `|(player.y + player.h) - (e.y + e.h)| <= 16`.
- Return `true` only if the line between the chest points `(e.cx, e.y + 18)` and `(player.cx, player.y + 18)` is clear. It reuses `ray()` from `drone-weapons.js`, whose `blocked()` already checks solid tiles, crates and closed gates.

**`obstacleAhead(level, box, dir, step)`:** this looks at the box moved by `step`, using the same probes as `WheelDrone._step`:
- a solid tile at the leading edge, 2 px from the top and 2 px from the bottom;
- a crate or closed gate overlapping the moved box;
- a ledge, meaning the Enforcer is grounded and there is no solid tile 2 px below the leading foot.

It returns the first match it finds, or `null`. Patrol range is checked separately, because the patrol edge is not an Obstacle (Req 5.6 versus 5.2).

**`update(dt, level, player)`** runs `remaining = min(dt, 0.25)` in sub-steps `h <= 1/120`. Each sub-step does the following:
1. **Timers:** `_t`, `_cooldown`, `_hitFlash`, `bashT` and `blockFxT` count down to 0. If the Enforcer is dead, only `deathT` advances, and the step ends there.
2. **Gravity and landing:** this is a copy of the Wheel Drone's fall-and-land loop.
3. **Pending turn:** if `turnT > 0`, count it down. When it reaches 0, set `facing = turnDir`, but only while still in patrol.
4. **State machine:**
   - **patrol:** `rushCd = max(0, rushCd - h)`. If `rushCd === 0` and `seesPlayer`, enter windup, face the Player (`facing = sign(player.cx - cx) || facing`) and push `enforcer-windup`. Otherwise try a step of `facing * speed * h`. If the step would leave the patrol range or `obstacleAhead` is not null, flip `facing` instead of moving.
   - **windup:** no movement. When `modeT >= 0.6`, enter rush with `rushDist = 0`.
   - **rush:** the step is `min(RUSH_SPEED * h, RUSH_MAX - rushDist)`.
     - If `obstacleAhead` is not null, enter stagger, push `enforcer-impact` and do not move.
     - Else if the step would leave the patrol range, clamp to the edge and enter recover.
     - Else move and add the step to `rushDist`. Once `rushDist >= 256`, enter recover.
   - **stagger** and **recover:** no movement. When `modeT` reaches 1.2 s for stagger or 0.5 s for recover, return to patrol with `rushCd = 1.0`.
5. **Keep `vx` in step with the state:** `vx = facing * (mode === 'rush' ? RUSH_SPEED : mode === 'patrol' ? speed : 0)`. Other code (the Builder preview, the generic snapshot) reads `vx`.

Every state change sets `modeT = 0`. `modeT` increases by `h` on each sub-step.

**`tryContact(player, level)`:**
- Return if not alive, `_cooldown > 0`, or there is no overlap (Req 7.6, 8.1).
- `dir = player.cx <= cx ? -1 : 1`, then `player.stun(STUN_DURATION, dir * 420)` and `player.scatter(level)`.
- Set `_cooldown = STUN_COOLDOWN` and `bashT = 0.3`, and push `enforcer-bash`.
- If `mode === 'rush'`, enter recover (Req 5.4).

**`draw(ctx)`:**

Animation for each state:

| State | Animation |
|---|---|
| dead | `death`, until its last frame has played. After that, draw nothing (Req 7.5). |
| `bashT > 0` | `bash` |
| stagger | `hit`, held on its last frame (Req 10.8) |
| `_hitFlash > 0` | `hit` |
| windup | `windup` |
| rush | `rush` |
| patrol | `walk` |
| recover | `idle` |

How it draws:
- Translate to `(round(cx), round(y + h))`. When `facing < 0`, apply `scale(-1, 1)` (Req 10.3).
- Draw the frame at `-DRAW_SIZE/2, -DRAW_SIZE*FEET_ANCHOR` so his feet land on the bottom of the box (Req 10.5).
- Wind-up: a red additive pulse, drawn over the frame with `globalAlpha = 0.35 + 0.35*sin(_t*30)` (Req 4.4).
- Hit flash: same alpha flicker as `drawBody` in `city-drones.js` (Req 7.2).
- HP bar: the same 3 px bar as the drones, while `alive && hp < maxHp` (Req 7.8).
- Missing frames: if a frame is not loaded, draw a dark grey box at the collision box, with a red stripe on the facing side (Req 10.6).

Frames are loaded once per animation into a module-level `Map`, the same way as `frames()` in `city-drones.js`. The frame count for each animation comes from a small `ENFORCER_ANIMS` table, `{ idle: { frames, fps, loop }, ... }`, written when the art lands (task 7).

### Changes to existing runtime files

| File | Change | Requirement |
|---|---|---|
| `src_scroll/level.js` | Import `Enforcer`. In the `enemies` map, add `if (d.type === 'enforcer') return new Enforcer(d);` before the `PatrolEnemy` fallback. In `restore`, after `Object.assign`, set `events = []` for an Enforcer so a rewind never replays a sound. | 1.1, 9.2 |
| `src_scroll/player.js` | `_updateAttack`: `this.nearEnemy.hit(level, { x: this.cx, dirX: 0 })`. | 6.1-6.3 |
| `src_scroll/entities.js` | `ElectricBolt.update`: `e.hit(level, { x: this.cx, dirX: Math.sign(this.vx) })`. | 6.1-6.3, 6.6 |
| `src_scroll/juice.js` | In `observe`, for each enemy with an `events` array: emit each event by name, call `sparks` for block and impact and a small `shake(1.5, 0.12)` for impact, then clear the array. | 4.5, 5.3, 6.4 |
| `src_scroll/audio.js` | Add `SOUNDS['enforcer-windup']` (rising saw, 0.6 s), `['enforcer-block']` (short metallic noise and square tone), `['enforcer-impact']` (low thud and noise), and `['enforcer-bash']` (mid thud). | 4.5, 5.3, 6.4 |

Other enemies ignore the new `source` argument. `juice.observe` only reads `events` when the field exists, so the other enemies see no change (Req 12.2).

### Builder (`editor/`)

| File | Change | Requirement |
|---|---|---|
| `assets/ASSET_MANIFEST.json` | New item: `id: "enforcer"`, `name: "Enforcer"`, `category: "enemy"`, `tags: ["enemy","mior","enforcer","spawn"]`, `path: "assets/sprites/enforcer/idle/frame_000.png"`, frame size from the art, `spawnsKind: "enforcer"`, `boundingRect: { w: 30, h: 46 }`, `generation.eligible: false`, and `notes` describing the anchor. | 11.1 |
| `editor/editor.html` | `<button class="tp-btn" id="spawn-enforcer" title="Place Enforcer (grounded, 4 HP, shield + rush)">+ Enforcer</button>`, placed after `spawn-wheel-drone`. | 11.2 |
| `editor/main.js` | `_doSpawn` branch for `'enforcer'`: `w=30, h=46, px=_snapGrid(wx), py=_groundAt(wx, wy, 46)`, giving `{ type:'enforcer', x, y, patrolLeft: px-64, patrolRight: px+64+30, speed: 45, facing: 1 }`. Add it to `kindMap` and to the spawn button list. Enemy inspector: add the colour for `enforcer`, and when `type === 'enforcer'` add `{ label:'facing (-1 W, 1 E)', key:'facing', num:true }`. Update the spawn-kind comment. | 11.3, 11.4, 11.9, 11.10 |
| `editor/renderer.js` | `_drawEnemies`: size 30x46 for `enforcer`. A sprite branch draws `assets/sprites/enforcer/idle/frame_000.png` with the runtime's `DRAW_SIZE` and `FEET_ANCHOR`, mirrors it when `facing < 0`, and adds the patrol line and the label `ENFORCER`. | 11.5 |
| `editor/selection.js`, `editor/tools.js` | Width and height lookups return 30x46 for `enforcer`. | 11.6 |
| `scripts/version_editor.mjs` | Run it after the editor JS changes, as usual. | Repo rule |

The Builder reads `ENFORCER.W`, `ENFORCER.H`, `DRAW_SIZE` and `FEET_ANCHOR` by importing them from `src_scroll/enforcer.js`, the same way `editor/` already imports runtime modules in tests. If the editor cannot import runtime modules in the browser, the numbers are duplicated, and a test asserts that both copies are equal.

## Data Models

**Level JSON enemy entry (new type):**

```json
{ "type": "enforcer", "x": 640, "y": 562, "patrolLeft": 576, "patrolRight": 734, "speed": 45, "facing": 1 }
```

- `x`, `y`: the top-left of the 30x46 box, in world px.
- `patrolLeft`, `patrolRight`: absolute world x. The Builder's existing drag code moves them with the enemy.
- `speed`: optional, default 45.
- `facing`: optional, default 1. Normalised with `normaliseFacing`.

No other level-format change is needed. No file in `src_scroll/levels/` is edited (Req 12.1).

**Checkpoint snapshot:** the shared enemy snapshot already stores `x, y, vx, hp, alive, _cooldown, _hitFlash, _t`. `Enforcer.snapshotCombat()` adds:

```js
{ vy, facing, mode, modeT, rushDist, rushCd, turnT, turnDir, deathT, bashT, blockFxT }
```

`restore` copies these back with `Object.assign` and resets `events` to `[]` (Req 9.1, 9.2).

**Art layout:**

```
assets/sprites/enforcer/
  idle/frame_000.png ...
  walk/...
  windup/...
  rush/...
  bash/...
  hit/...
  death/...
  reference.png         (the approved key pose)
  README.md             (source, PixelLab job ids, frame counts, fps, anchor)
```

Every frame has one canvas size, chosen when the key pose is made (a 128 px square is expected). Frames face east only.

## Error Handling

| Situation | Behaviour |
|---|---|
| Missing `speed` or `facing` in JSON | Defaults of 45 and +1 (Req 1.2, 1.3). |
| `facing` is 0, a string or junk | `normaliseFacing`: negative numbers become -1, anything else becomes +1 (Req 1.7). |
| `patrolLeft > patrolRight - w` (range too small) | Treated as zero room: he stands still and turns in place, and no step is taken. A test covers it, and nothing throws. |
| Spawned in the air | Falls and lands (Req 2.4). If there is no floor below at all, he falls out of the level and is never drawn again, the same as the Wheel Drone today. |
| Frame images not loaded or 404 | Placeholder box (Req 10.6), and nothing throws. |
| `player` missing on a frame (headless rigs) | `seesPlayer` returns false and `tryContact` returns early. |
| `hit` with no `source` | Back hit (Req 6.7). |
| Very large `dt` (tab stalls) | Capped at 0.25 s and sub-stepped, the same as the Wheel Drone. |
| `events` never drained (headless) | The list is capped at `EVENTS_MAX`, oldest dropped first. |
| Old snapshot without Enforcer fields | `Object.assign` leaves the current values in place, and nothing throws. |
| PixelLab stalls or the budget passes 100 | Stop the art work and ask Chief. The code still ships with the placeholder box. |

## Testing Strategy

There is no npm in the repo, so tests are plain Node `assert` suites in `_dev/`, run by `node _dev/run_all.mjs`.

**Seeded generator:** `_dev/support/prng.mjs`. Create it if it is missing; the `level1-finish` spec plans the same file, so if it already exists, reuse it. It provides `mulberry32(seed)`, `int(a,b)`, `pick(arr)`, `float(a,b)`, and `forAll(name, runs, gen, check)`. `forAll` prints the seed and the failing case on a failure. Every property runs 200 cases and takes a fixed seed by default, overridable with `SEED=`.

**Suites:**

| Suite | Kind | Covers |
|---|---|---|
| `_dev/enforcer_core.mjs` | Load examples, properties 1 and 4 | Req 1, 3 |
| `_dev/enforcer_motion.mjs` | Movement examples, properties 2, 3, 5, 6 and 7 on headless levels (`_dev/support/headless.mjs` `flat()` plus generated tiles, crates and gates) | Req 2, 4, 5 |
| `_dev/enforcer_combat.mjs` | Combat examples (real `ElectricBolt` and K melee), properties 8, 9 and 10 | Req 6, 7, 8 |
| `_dev/enforcer_checkpoint.mjs` | Property 11 | Req 9 |
| `_dev/enforcer_draw.mjs` | Fake-context drawing examples and the juice event drain | Req 4.4, 4.5, 5.3, 6.4, 7.5, 7.8, 8.5, 10.3, 10.6, 10.8 |
| `_dev/enforcer_builder.mjs` | Manifest, button, spawn object, undo and redo, selection size, inspector fields, property 12 | Req 11 |
| `_dev/enemy_builder.mjs` (existing) | Updated: the enemy category now has 3 placeable entries, and the Enforcer frames exist at the declared size | Req 11.1 |
| `_dev/enforcer_assets.mjs` | Every animation folder exists, frame sizes match, frames are not empty, and the lowest opaque row matches `FEET_ANCHOR` within 2 px | Req 10.2, 10.4, 10.5 |
| Existing `city_drones.mjs`, `drone_weapons.mjs`, all others | Regression | Req 1.6, 12.2, 12.3 |
| Browser proof (manual, outside the repo in `_kiro_tools`) | Builder test path with a Test level stored in localStorage. Screenshots of: patrol, wind-up glow, rush into a wall and stagger, blocked spark, back hit, defeat drops, Builder preview and label. Chief opens them. | Req 4.4, 10.1, 11.5, 11.8 |
| Git check before each commit | `git diff --name-only` contains nothing under `src_scroll/levels/`, `hero-mechanics.json` or `assets.zip` | Req 12.1, 12.4 |

The examples cover the single-value rules (defaults, constants, sounds and effects, the bash animation, the death animation, mirroring, the placeholder, the HP bar, and the 0.3 s turn). Visual quality is judged by Chief on the screenshots, not by tests.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Load keeps the authored fields

*For any* enemy entry with `type: "enforcer"`, integer `x`, `y`, `patrolLeft <= patrolRight`, an optional positive `speed` and an optional `facing` drawn from {-1, 1, 0, 2, "x", missing}, the loaded Enforcer has the same `x`, `y`, `patrolLeft` and `patrolRight`. Its `speed` equals the given speed or 45, its `facing` equals `normaliseFacing(facing)` or 1, and its box is 30x46.

**Validates: Requirements 1.1, 1.4, 1.5, 1.7**

### Property 2: Patrol stays inside the patrol range

*For any* flat floor, patrol range at least 30 px wide, start position inside the range, walk speed in 10..120 and sequence of 1..600 frame times in (0, 0.05], with no Player present, the Enforcer's box stays within `[patrolLeft, patrolRight]` after every frame.

**Validates: Requirements 2.1, 2.2**

### Property 3: Never inside an Obstacle, never off a ledge

*For any* generated strip of floor with random solid columns, crates, closed gates and gaps, and any Player position and frame-time sequence, the Enforcer's box never overlaps a solid tile, crate or closed gate after a frame. While he is grounded at the start of a frame, he is still standing on the same floor height at the end of it, in both patrol and rush.

**Validates: Requirements 2.3, 2.5, 5.2**

### Property 4: Sight matches the reference model

*For any* Enforcer position and facing, Player position, Player dead flag and set of blocking tiles, crates and closed gates, `seesPlayer` returns true exactly when all of these hold: the Player is alive, `0 <= (player.cx - cx) * facing <= 192`, the feet are within 16 px vertically, and a 1 px stepped walk of the chest-to-chest line finds no blocking cell.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4**

### Property 5: State changes follow the transition table

*For any* sequence of frames with a Player who is randomly placed (seen or not seen) and random obstacle layouts, every change of `mode` is one of: patrol→windup (only when the Player is seen and `rushCd === 0`, with `facing` set toward the Player), windup→rush (after exactly 0.6 s ± one sub-step), rush→stagger, rush→recover, stagger→patrol (after 1.2 s ± one sub-step, with `rushCd = 1.0`), recover→patrol (after 0.5 s ± one sub-step, with `rushCd = 1.0`). No other change happens.

**Validates: Requirements 4.1, 4.3, 4.6, 5.7, 5.8**

### Property 6: He stands still in wind-up, stagger and recover

*For any* frame sequence, over every sub-step whose mode is windup, stagger or recover from start to end, `x` does not change.

**Validates: Requirements 4.2, 5.9**

### Property 7: Rush end reason matches the model

*For any* rush that starts on flat floor, with a random distance to the next Obstacle, to the patrol edge and to the Player (each possibly beyond 256 px), the rush ends in stagger when the Obstacle is the nearest of the four limits. It ends in recover when the Player, the patrol edge or the 256 px limit comes first. In every case the distance covered is at most 256 px.

**Validates: Requirements 5.2, 5.4, 5.5, 5.6**

### Property 8: Shield rule

*For any* facing, mode, Enforcer HP above 0 and hit source drawn from {melee at any x, bolt with dirX ∈ {-1, 0, 1} at any x, no source}, a hit lowers HP by exactly 1 when the mode is stagger, or the hit is not a Front hit, or there is no source. Otherwise it leaves HP unchanged and pushes one `enforcer-block` event.

**Validates: Requirements 6.1, 6.2, 6.3, 6.7**

### Property 9: Defeat pays out exactly once

*For any* sequence of 1..20 landing or blocked hits, after every hit `hp >= 0` holds and `alive === (hp > 0)` holds. Exactly 3 new Charge pickups, worth 3 units in total, are added to the level, at the hit where `hp` first reaches 0, and never again. After that, further hits and contacts change nothing.

**Validates: Requirements 7.3, 7.4, 7.6, 7.7**

### Property 10: Contact stuns at most once per cooldown and pushes away

*For any* sequence of Player positions over frames, every call to `player.stun` made by an Enforcer has these features: it happens while he is alive and the boxes overlap; its knockback is ±420, with the sign pointing away from his centre; it comes with exactly one `scatter`; and it is at least `STUN_COOLDOWN` after the previous stun from the same Enforcer.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4**

### Property 11: Checkpoint round trip

*For any* level and input run that reaches an Enforcer state after k frames, take `Level.snapshot()`, record the next n frames (n ≤ 240), call `Level.restore(snapshot)` and replay the same n frames. Every Enforcer's `x, y, vy, facing, mode, modeT, hp, alive, rushDist, rushCd, turnT, deathT` matches the first run frame for frame.

**Validates: Requirements 9.1, 9.2, 9.3**

### Property 12: Builder save and load keep the Enforcer

*For any* Enforcer entry placed through the Builder's spawn path at a random grid position, and then edited with random `patrolLeft`, `patrolRight`, `speed` and `facing`, saving the level with the Builder's serialiser and loading it again gives an entry with identical `type, x, y, patrolLeft, patrolRight, speed, facing`.

**Validates: Requirements 11.7**
