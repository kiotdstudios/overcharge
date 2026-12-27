# Design Document: Combat and Movement v2

## Overview

This feature makes fights and movement feel alive without moving any Level 1 route:

- **Hit handler.** Every enemy attack goes through one Hero function, `receiveHit`, so block and dash work against everything.
- **Block** (hold I), with a 0.15 s perfect block.
- **Electric dash** (J): ground only, free, 0.8 s cooldown, passes through attacks.
- **Skid** with heel sparks when the Hero stops or turns at sprint, plus take-off and landing sparks and visual-only run-start, turn and land clips.
- **Melee:** a K combo (jab, cross, uppercut) and an air strike.
- **Enforcer Hunt:** a chase and three attacks (bash, slam with a floor Shockwave, fast ram), ending after 3 s without sight.
- **Art:** a new Hero v7 pack and an Enforcer slam clip, both from PixelLab.

### Key decisions

| Decision | Choice | Why |
|---|---|---|
| Hit routing | New `Player.receiveHit(level, hit)`, with `hit = { x, knockback, kind, attacker }`. It returns `'dodged' \| 'blocked' \| 'perfect' \| 'landed'`. Every Enemy calls it instead of `stun` and `scatter`. | Req 1. One place decides dodge, block or land, so no enemy can forget the rules. A landed hit runs exactly the old `stun(STUN_DURATION, knockback)` plus `scatter(level)` (Req 1.4). |
| Movement limits | Walk, sprint and charge-sprint speeds, `JUMP_FORCE`, `CHARGE_JUMP_FORCE` and gravity are not touched. A single clamp in `_applyPhysics` holds airborne `|vx|` at 150 px/s or less. The Dash ends the moment the Hero is airborne. | Req 5. The dash is the only new source of speed. Ending it on take-off and clamping air speed means no gap can be crossed that cannot be crossed today. |
| Skid | Constant braking `a = v0² / (2 × 24 px)`, so every skid covers about 24 px. Edge rule: stop when the Hero's centre would leave the floor. Below sprint speed the old `vx *= 0.75` stop is kept unchanged. | Req 6. A fixed distance is predictable and easy to test. The edge rule means a skid never drops him off a ledge he could stand on before. |
| Animation choice | Pull the precedence chain out of `PlayerSprites.update` into a pure, exported `pickHeroState(status, prev)`. | Req 7.6. One fixed order, testable with no images. |
| Visual-only clips | run-start, turn and land are chosen by `pickHeroState` from status flags. Physics never reads them. | Req 7.7. |
| Combo | A small pure state machine, `comboStep(state, input, dt)`, in a new `src_scroll/hero-combat.js`. `player.js` calls it. | Req 8. Testable without a level. |
| Uppercut push | `pushEnemy(enemy, dir, 40, level)` in `hero-combat.js`. It moves `enemy.x` in 1 px steps and stops at an obstacle, a ledge or the patrol range. It applies only to Grounded Enemies, and only when the `hit()` result was not `'blocked'`. | Req 8.8. The enemies keep their own movement code; the push is an outside nudge. |
| Feedback | The Hero gets an `events` list, like the Enforcer's (`hero-takeoff`, `hero-land`, `hero-skid`, `hero-dash`, `hero-block`, `hero-perfect-block`, `hero-hit`). `juice.observe` drains it. | This is the pattern `enforcer-unit` already uses. Headless tests read the events, and no audio or canvas code goes into `player.js`. |
| Enforcer Hunt | Add `phase` (`'patrol' \| 'hunt' \| 'return'`) next to the existing `mode`. New modes: `bash`, `slam`. The fast ram reuses `windup` then `rush`, with `windupTime` set to 0.4. | It keeps the tested phase-one state machine as it is. Phase two picks modes; the rush code is shared. |
| Hero pack | New `hero-v7` entry in `HERO_PACKS`, with a per-state `counts` table and `standIn` aliases. `DEFAULT_PACK` changes only after Chief approves the pack in the browser. | Req 14. It ships safely before the art is done, and switching back is a one-line revert. |
| Keys | I = block, J = dash. | Both are free (the game reads A, D, E, F, G, K, L, P, Q, R, S, W). They sit under the right hand next to K and L. |

### Overlap with the `level1-finish` spec

That spec's Requirement 6 ("Retune") wants jump height held at 99.17 px and lists knobs: jump cut, fall multiplier, walk ramp, look-ahead. This feature changes none of those knobs, holds jump height and top speeds (Req 5), and only adds the skid on top. The Retune can still run later, against a baseline that this feature leaves unchanged.

## Architecture

```mermaid
flowchart LR
  subgraph Enemies
    D[Drain / Patrol tryContact]
    W[drone-weapons damage<br/>plasma + laser]
    E[Enforcer: contact, bash, Shockwave]
  end
  D --> RH
  W --> RH
  E --> RH
  RH[Player.receiveHit<br/>dodged / blocked / perfect / landed] --> PS[stun + scatter<br/>only when landed]
  RH -- perfect / blocked --> E
  subgraph Player
    IN[Input I, J, K] --> MV[_handleMovement<br/>block, dash, skid]
    MV --> PH[_applyPhysics<br/>air vx clamp]
    IN --> CB[hero-combat comboStep]
    CB -- hit(level, source) --> Enemies
    CB --> PU[pushEnemy on uppercut]
    MV --> EV[player.events]
    CB --> EV
  end
  EV --> J[juice.observe<br/>sparks, trail, hit-stop] --> AU[audio SOUNDS]
  ST[pickHeroState] --> SP[PlayerSprites<br/>hero-v7 / hero-v3]
```

### Enforcer phases

```mermaid
stateDiagram-v2
  [*] --> patrol
  patrol --> hunt: his Attack hit landed / Hero hit landed on him
  hunt --> hunt: chase -> bash / slam / fast ram -> recover or stagger
  hunt --> return: 3 s without sight / Hero dead
  return --> patrol: back inside patrol range
  return --> hunt: his Attack hit landed / Hero hit landed
```

Inside `hunt`, `mode` cycles through `chase` → (`bash` | `slam` | `windup` → `rush`) → `recover` or `stagger` → `chase`. The phase-one rules (sight box, 0.6 s wind-up, rush ends) apply only while `phase === 'patrol'`.

## Components and Interfaces

### `src_scroll/constants.js` (additions only)

```js
export const BLOCK = Object.freeze({ PUSH: 120, PERFECT_WINDOW: 0.15, REPRESS_LOCK: 0.3 });
export const DASH  = Object.freeze({ SPEED: 720, TIME: 0.18, COOLDOWN: 0.8, IMMUNE_TAIL: 0.05 });
export const SKID  = Object.freeze({ DISTANCE: 24, SPARK_EVERY: 0.03 });
export const TOP_GROUND_SPEED = PLAYER_SPEED * CHARGE_SPRINT_MULTIPLIER; // 150
export const SPRINT_SPEED     = PLAYER_SPEED * RUN_MULTIPLIER;           // 127.5
```

### `Player` (`src_scroll/player.js`)

**New fields:**
- `blocking`, `_blockPressT` (seconds since the I press), `_blockReleasedT` (seconds since the last release), `_blockPerfectOk`;
- `dashing`, `_dashT`, `_dashDir`, `_dashCd`, `_immuneT`;
- `skidding`, `_skidDecel`, `_skidSparkT`, `_turnT`;
- `_combo` (state from `hero-combat.js`), `_airStrikeUsed`;
- `events: []`, capped at 12;
- `_landFall` (the last landing speed, read by `pickHeroState`).

All of them start at zero or false in the constructor. Respawn builds a new `Player` (`main.js` line 189), so Requirement 13 holds by construction.

**`receiveHit(level, { x, knockback, kind, attacker })`** (Req 1, 2.5, 2.7, 3.1, 3.2):

```
if dead: return 'landed' (no effect)
if _immuneT > 0: return 'dodged'
front = sign(x - cx) === facing || x === cx        (facing: +1 right, -1 left)
if blocking && front:
    perfect = _blockPerfectOk && _blockPressT <= 0.15
    vx = -facing * BLOCK.PUSH; push event hero-block / hero-perfect-block
    return perfect ? 'perfect' : 'blocked'
stun(STUN_DURATION, knockback); scatter(level); return 'landed'
```

`knockback` is the signed velocity the old code passed (`dir * 300`, `dir * 260` or `dir * 420`). Every call site keeps its own number.

**Block, inside `_handleMovement`** (after the stun, ledge and grapple early returns, before the ladder logic):
- `wantBlock = Input.held('KeyI') && grounded && abilities.block !== false && !dashing`.
- On a rising edge: `_blockPressT = 0` and `_blockPerfectOk = _blockReleasedT >= 0.3`.
- While blocking:
  - `vx` decays with the old friction, except during the block push (it keeps the 120 px/s and then decays);
  - a direction key sets `_facingRight` without moving;
  - `running = false`;
  - return before the jump, ladder, dash and run code.
- `_updateAttack`, `_updateAbsorb` and `_updateDischarge` return early while blocking (Req 2.2).

**Dash** (Req 4):
- Start: `Input.pressed('KeyJ') && grounded && _dashCd === 0 && abilities.dash !== false && !blocking && _stunTime === 0`.
- Direction: the held direction key, or the facing.
- Set `dashing = true`, `_dashT = 0`, `_dashCd = 0.8`, `_immuneT = 0.18 + 0.05`, `vx = dir * 720`, and push event `hero-dash`.
- Each frame while dashing: `vx = dir * 720`, and `_dashT += dt`.
- End the dash when any of these happens:
  - `_dashT >= 0.18` sets `vx = dir * SPRINT_SPEED` if a direction is held, else `vx = dir * PLAYER_SPEED`;
  - `!grounded` clamps `vx` to `SPRINT_SPEED` (Req 4.7);
  - the jump key clamps `vx` to `SPRINT_SPEED` before the jump code runs (Req 4.8);
  - a wall stops him (existing `_resolveX` zeroes `vx`).
- Collision is unchanged: `_applyPhysics` moves `x` by `vx * dt` and resolves against tiles, gates and crates (Req 4.5). At 720 px/s, one 1/60 s frame moves 12 px, which is less than the 32 px tile, so the existing resolver cannot tunnel.

**Skid** (Req 6):
- Entry: `grounded && |vx| >= SPRINT_SPEED - 1e-6 && !dashing && (no direction held || held direction opposite to sign(vx))`.
- On entry: `skidding = true`, `_skidDecel = vx² / (2 × 24)`, and push event `hero-skid` every 0.03 s while skidding.
- Each frame: `vx -= sign(vx) × _skidDecel × dt`. When the sign flips or `|vx| < 5`, set `vx = 0` and end the skid. If the skid was a reversal, the next frame's normal input runs the other way and `_turnT = 0.15` (visual only).
- Edge rule: before moving, if the floor tile under `cx + vx * dt` at feet level is not standing-solid (`tileSupportsStanding` or a one-way top), set `vx = 0` and end the skid.
- Below sprint speed the existing `vx *= 0.75` branch is untouched (Req 6.6).

**Air clamp, in `_applyPhysics`:** `if (!grounded) vx = clamp(vx, -TOP_GROUND_SPEED, TOP_GROUND_SPEED)` (Req 5.3). Today's airborne `|vx|` never exceeds 150, so this changes nothing in today's play. A test asserts that the clamp is a no-op on a recorded baseline run.

**Take-off and landing events** (Req 7.1, 7.2): push `hero-takeoff` when a jump starts, and `hero-land { fallSpeed }` when `grounded` turns true with `vy` above 120 px/s. Juice already shows dust and shake from `observe()`; the new events add sparks, so dust and shake are not doubled.

### `src_scroll/hero-combat.js` (new)

```js
export const COMBO = Object.freeze({
  MOVES: ['jab', 'cross', 'uppercut'],
  RECOVERY: { jab: 0.22, cross: 0.25, uppercut: 0.45, 'air-strike': 0.3 },
  WINDOW: 0.4, BUFFER: 0.15, PUSH: 40,
});
export function newCombo()                       // { step: -1, recover: 0, window: 0, buffered: false, move: null }
export function comboStep(c, { pressed, airborne, airUsed }, dt)
  // -> { c, fire: 'jab'|'cross'|'uppercut'|'air-strike'|null }   (pure)
export function pushEnemy(enemy, dir, dist, level)  // -> px moved (0..dist)
export function isGroundedEnemy(e)               // drain, patrol, wheel-drone, enforcer
```

**`comboStep` rules** (Req 8.1-8.6, 9.1, 9.2):

1. Count `recover` down. When it reaches 0, start `window = 0.4`. Count `window` down.
2. A press while `recover > 0` and `recover <= 0.15` sets `buffered = true`. A press earlier than that is ignored.
3. Fire when `recover === 0` and (`pressed` or `buffered`):
   - airborne, with no air strike used yet: fire `air-strike`;
   - airborne, with the air strike used: no fire;
   - on the ground: the move is `MOVES[step + 1]` if `window > 0` and `step < 2`, otherwise `jab`.
4. After firing: set `step`, `recover = RECOVERY[move]`, `window = 0` and `buffered = false`.

**`player._updateAttack`:** K uses `comboStep`. When a move fires:
- if `nearEnemy` exists, `r = nearEnemy.hit(level, { x: cx, dirX: 0, move })`;
- if the move is an uppercut, `r !== 'blocked'` and the enemy is grounded, call `pushEnemy`;
- push event `hero-hit { move, connected, x, y }`;
- set `_attackFx` to the move's recovery so the clip plays.

`_airStrikeUsed` resets on landing. L (bolt) keeps `ATTACK_COOLDOWN`, unchanged.

**`pushEnemy`:**
- Step 1 px at a time, up to `dist`, in `dir`.
- Stop if the next box overlaps a solid tile (probe at the leading edge, 2 px from top and bottom), a crate or a closed gate.
- Stop if the feet would leave the floor (no solid tile 2 px below the leading foot).
- Stop if the box would leave `[patrolLeft, patrolRight]`.
- Sky Sentry is never pushed.

### `src_scroll/hero-sprites.js`

**`HERO_STATES` adds:**

| State | Fps | Loop |
|---|---|---|
| `run-start` | 14 | no |
| `skid` | 12 | yes |
| `turn` | 16 | no |
| `jab` | 20 | no |
| `cross` | 20 | no |
| `uppercut` | 18 | no |
| `air-strike` | 16 | no |
| `dash` | 20 | yes |
| `block` | 8 | yes |
| `block-hit` | 16 | no |

**`pickHeroState(status, prev)`** (pure, exported). It returns the first match in this order (Req 7.6):

1. `death`
2. `hurt`
3. `stunned`
4. traversal (ladder, ledge-climb, grapple)
5. `dash`
6. `block-hit` (while `blockHitT > 0`)
7. `block`
8. an attack move just fired (`jab`, `cross`, `uppercut`, `air-strike`, or `projectile-cast`), and keep playing it until it finishes
9. `absorb`
10. `discharge`
11. airborne: `jump` when `vy < 0`, `fall` otherwise
12. `skid` (also on the landing frame of a landing that starts a skid, `landSkid`)
13. `land` (one-shot after `landFall > 220`, until done)
14. `turn` (while `turnT > 0`; `turnT` is 0.125 s and the hero-v7 turn plays at 40 fps)

Changed 2026-12-24 (task 10.7, Chief review): `skid` moved above `land`, so a sprint landing with the direction released shows the skid instead of the land pose. The turn was shortened from 0.25 s at 20 fps, because the run restarts at about 91 px/s on the frame after a reversal skid stops and the standing pivot glided about 27 px.
15. `run-start` (one-shot when going from standing to running, until done)
16. `duck`
17. `run`, `walk` or `idle`

`PlayerSprites.update` calls `pickHeroState` and keeps its existing gait-sync and footfall code.

**`HERO_PACKS['hero-v7']`:** `{ root: 'assets/sprites/hero-v7', cell, footAnchor, rev, counts: { state: n, ... }, alias: {}, standIn: [] }`.
- `framesFor` uses `spec.counts?.[folder] ?? spec.frames` (Req 14.5).
- **Stand-ins** (Req 14.6), for packs that lack the new clips:

| Missing clip | Drawn with |
|---|---|
| `run-start` | `run` |
| `skid` | `idle` |
| `turn` | `idle` |
| `jab`, `cross`, `uppercut`, `air-strike` | `energy-strike` (the current melee) |
| `dash` | `run` |
| `block`, `block-hit` | `idle` |

  These aliases go into `hero-v3` and `hero-v6`, so the new moves are playable before the art exists.
- `DEFAULT_PACK` stays `'hero-v3'` until Chief approves hero-v7. Then it becomes `'hero-v7'`, and the `gaitRoot` override is ignored for v7 (as it is for v6).

### Enforcer (`src_scroll/enforcer.js`)

**`ENFORCER` gains:**

```js
HUNT_SPEED: 72, HUNT_SIGHT_X: 320, HUNT_LOSE: 3.0, HUNT_EXTRA: 192,
ATTACK_CD: 0.8, BASH_RANGE: 56, SLAM_RANGE: 200,
BASH_WINDUP: 0.25, BASH_ACTIVE: 0.1, BASH_GAP: 0.2, BASH_LUNGE: 16, BASH_REACH: 28, BASH_KNOCKBACK: 300,
SLAM_WINDUP: 0.5, WAVE_SPEED: 240, WAVE_MAX: 224, WAVE_H: 16, WAVE_W: 20,
FAST_WINDUP: 0.4, HUNT_GLOW: 1.0,
```

**New fields:** `phase`, `lostT`, `attackCd`, `lastAttack` (`null | 'bash' | 'slam' | 'ram'`), `shove` (0 or 1), `waves: []` (each `{ x, dir, dist, hitDone, y }`), and `windupTime` (0.6 or 0.4).

**Hunt entry** (Req 10.1, 10.2):
- in `tryContact`, and in the bash and wave hits: `if (player.receiveHit(...) === 'landed') this._enterHunt()`;
- in `hit()`: when the result is `'hit'`, call `_enterHunt()`.
- `_enterHunt()` sets `phase = 'hunt'` and `lostT = 0`, and leaves `mode` alone if he is mid-attack.

**Hunt step** (`phase === 'hunt'`):
- `seesHunt(e, player, level)`: the Hero is alive, `|player.cx - cx| <= 320`, the feet are within 16 px, and the chest line is clear (Req 10.6).
- If he sees the Hero, `lostT = 0`; otherwise `lostT += h`. At `lostT >= 3`, or when the Hero is dead, set `phase = 'return'` and `mode = 'patrol'` (Req 12.1, 12.2).
- **`chase`:**
  - face the Hero;
  - if `attackCd === 0` and he sees the Hero, choose an attack with `chooseAttack(d, lastAttack)` (pure, Req 11.1-11.3):

| Distance `d` | Attack |
|---|---|
| ≤ 56 | `'bash'` |
| ≤ 200 | `'ram'` if the last attack was a slam, otherwise `'slam'` |
| more than 200 | `'ram'` |

  - otherwise step toward the Hero at 72 px/s, refusing a step that would leave the Hunt range or meet an Obstacle (the same `obstacleAhead` as patrol, Req 10.5).
- **`bash`:** two shoves, each a wind-up, then a lunge, then a gap:
  - wind-up 0.25 s;
  - lunge 16 px over the active 0.1 s, refused by Obstacles;
  - during the active time, a hit box `[front edge, front edge + 28] × his box height`; overlap with the Hero calls `receiveHit({ knockback: ±300, kind: 'bash' })` once per shove;
  - 0.2 s gap, then the second shove;
  - then `recover`, or `stagger` if either shove got `'perfect'`.
- **`slam`:** a 0.5 s wind-up, then a Shockwave `{ x: front edge, dir: facing, dist: 0 }` and the event `enforcer-slam`, then `recover`.
- **`windup` (fast ram):** uses `windupTime = 0.4`, then the existing `rush`. A rush that meets the Hero calls `receiveHit(knockback ±420)`:

| Result | Enforcer goes to |
|---|---|
| `perfect` | `stagger` (Req 3.3) |
| `blocked` | `recover` (Req 3.4) |
| `landed` | `recover`, and he stays in the Hunt |
| `dodged` | keeps rushing; the Hero passes through him |

- When an attack ends (entering `recover` or `stagger`), set `attackCd = 0.8` and `lastAttack` (Req 11.11). `recover` and `stagger` end back in `chase`, not `patrol`.

**Shockwaves** (Req 11.5-11.8):
- Each sub-step, `step = 240 h`. Probe the wave box (`WAVE_W × WAVE_H`, on his floor, front at `x + dir × step`) with the same checks as `obstacleAhead`, ledge included. Stop the wave (remove it) on any hit or at `dist >= 224`.
- Hit test: the Hero overlaps the wave box, `player.grounded`, and the Hero's feet are within 2 px of the wave's floor y.
- Then `receiveHit({ x: wave.x, knockback: dir × 300, kind: 'wave' })` and `hitDone = true` (one hit per wave).

**Return:** walk at `speed` toward the nearest point inside `[patrolLeft, patrolRight]`. Once inside, set `phase = 'patrol'` and `rushCd = 1.0` (Req 12.3). A landed hit either way re-enters the Hunt.

**Patrol-phase rush meeting the Hero (phase one):** this now also goes through `receiveHit`, with the same three outcomes as above. A dodge lets him keep rushing.

**`snapshotCombat()` adds:** `phase, lostT, attackCd, lastAttack, shove, windupTime, waves` (deep-copied). `Level.restore` copies `waves` back the same way it copies `_plasma` (Req 12.4).

**Drawing:**
- in the Hunt, a red additive glow over his lights at `globalAlpha 0.35 + 0.25*sin(t*12)` (Req 10.3);
- the `chase` walk plays at 1.6 times its fps (Req 15.3);
- `bash` plays the bash clip once per shove (Req 15.2);
- `slam` plays the new `slam` clip (Req 15.1);
- a Shockwave is drawn by code: a 16 px red-white crackle with dust.

**Hit source and the guard (task 11.2, fixes the task 11.1 clip 15 bug, Req 1.3, 3.4):**
- A ram, a bash shove and a Shockwave pass `x = approachX(player, dir) = player.cx - dir` (1 px on the side the hit travels in from), so `receiveHit`'s front test follows the travel direction and never depends on how far the centres have crossed. A ram keeps his centre when the Hero's centre is behind his back edge. Plain body contact keeps his centre. Knockback directions are unchanged.
- He never moves his box into a Hero who is blocking toward him (`guardMeets`): the chase walk and the bash lunge refuse that step (the shove's hit box then meets the guard), and a rush that would do it while the contact cooldown runs ends in `recover` with no hit. With the cooldown at 0 the rush hits the guard through `tryContact` as before (blocked → recover, perfect → stagger).

### Other enemies (call sites only)

Behaviour is unchanged except that block and dash now apply:
- `entities.js` `DrainEnemy.tryContact` and `PatrolEnemy.tryContact`: `const r = player.receiveHit(level, { x: this.cx, knockback: dir * 300, kind: 'contact', attacker: this }); if (r !== 'dodged') this._cooldown = STUN_COOLDOWN;` (Req 1.5, 1.6).
- `drone-weapons.js` `damage(e, p, level, dir)`: `const r = p.receiveHit(level, { x: e.cx, knockback: dir * 260, kind: 'shot', attacker: e }); if (r !== 'dodged') e._cooldown = STUN_COOLDOWN;`. A blocked or dodged plasma shot is still consumed by the existing code (`b.life = 0`).

### Juice and audio

`juice.observe(player, level, dt)` drains `player.events`:

| Event | Effect | Sound |
|---|---|---|
| `hero-takeoff` | `sparks(feetX, feetY, -π/2, 5)` | — |
| `hero-land` | `sparks` with count `2 + fallSpeed/80`, capped at 10 | — |
| `hero-skid` | `sparks` low and backward from the heels, 2 per event | — |
| `hero-dash` | starts a trail; while `player.dashing`, a stream of blue-white particles every frame | `hero-dash` |
| `hero-block` | `sparks` at the guard | `hero-block` |
| `hero-perfect-block` | 14 sparks, `hitStop(0.06)`, `shake(1.5, 0.1)` | `hero-perfect-block` |
| `hero-hit` (connected) | `sparks` at the target; the uppercut adds `hitStop(0.05)` | — |

Enforcer events add `enforcer-slam`, `enforcer-bash-windup` and `enforcer-wave-hit`.

`audio.js` `SOUNDS` adds `hero-dash`, `hero-block`, `hero-perfect-block`, `hero-skid` (soft noise, rate-limited by juice), `enforcer-slam` and `enforcer-bash-windup`.

The guard is drawn in `Player.draw` while `blocking`: an arc on the facing side with 3 flickering arcs.

### Hit VFX (Req 16)

**Cause of the "red block":** `enforcerFrames(anim)` creates each animation's `Image` objects the first time that animation is drawn. The first hit asks for the `hit` frames, they are not decoded yet, and `draw()` falls back to its placeholder: a dark box with a red stripe. The pink-red HP strip appears at the same moment.

**Fix and new effects:**

- **Preload (Req 16.1).** A new optional Enemy method `preload()`. `Enforcer.preload()` calls `enforcerFrames(a)` for every `ENFORCER_ANIMS` key, and the city drones already load in their constructor. `Level`'s constructor calls `e.preload?.()` for every enemy. The FX frames are loaded once when `hit-fx.js` is imported.
- **`src_scroll/hit-fx.js` (new):**
  - `FX = { 'impact-small', 'impact-large', 'clang', 'defeat' }`, each `{ frames, fps, size }`, read from `assets/fx/hit/<name>/frame_NNN.png`.
  - `drawWhiteFlash(ctx, img, dx, dy, dw, dh)` draws a white silhouette of a sprite frame, using an offscreen canvas and `source-in`, cached per image (Req 16.3).
  - `drawHpBar(ctx, e)` is a shared HP bar. `e._hpShown` drains toward `e.hp` over 0.3 s and is drawn as a white segment. The bar fades out over 0.3 s, starting 1.5 s after `e._lastHitT` (Req 16.7). It replaces `_drawHpBar` in `entities.js` and the inline bars in `city-drones.js` and `enforcer.js`.
- **Juice:** `playFx(name, x, y, { scale, flip })` adds a sprite-animation particle to the existing particle list (same cap). It is drawn with `imageSmoothingEnabled = false` and removed after its last frame.
- **Events:**
  - The `hero-hit` event carries `result`, which is the Enemy's `hit()` return. Drain and Patrol return `undefined`, which is treated as landed. It also carries `defeated: !enemy.alive`.
  - The bolt's hit in `ElectricBolt.update` pushes the same event onto `level.fxEvents` (drained by `juice.observe`), because the bolt has no player reference.

| Event and result | Effect |
|---|---|
| landed | `impact-small`, or `impact-large` for the uppercut, at the contact point (the Enemy's box edge nearest the Hero, at chest height). Add 8 sparks away from the Hero and a hit-stop of 0.03 s (0.05 s for the uppercut). Set the Enemy's `_whiteT = 0.08` and `_lastHitT = 0`. |
| blocked | `clang` at the shield edge, with 10 blue-white sparks. No hit-stop. |
| defeated | `defeat` at the Enemy's centre (larger), plus 16 sparks and `shake(2, 0.15)`. |

- **Drawing:**
  - The Enforcer, Sky Sentry and Wheel Drone draw `drawWhiteFlash` over their frame while `_whiteT > 0`, replacing the alpha flicker.
  - The Enforcer's placeholder stays as the last-resort fallback for missing files only. With preload, it is not drawn during play once the frames have loaded (Req 16.8).
  - Drain and Patrol are code-drawn shapes with no sprite. They keep their body flash and get the new impact effects and HP bar.
- **Art (Req 16.9):** the 4 effects are made with PixelLab `vfx_workbench` (electric blue-white, 8-10 frames, transparent), or drawn by code into PNGs if the tool cannot make them. They are saved under `assets/fx/hit/`, with a `README.md`.

### Controls line (`main.js` line 426)

Insert `   I BLOCK   J DASH` after `SPACE CHARGE`, each shown only when its ability is on (Req 17.1).

## Data Models

- **Level JSON:** no change is required. Optional `abilities.block` and `abilities.dash` booleans default to on; no shipped level sets them. No file in `src_scroll/levels/` is edited (Req 17.2).
- **Hero v7 pack layout:**

```
assets/sprites/hero-v7/
  <state>/east/frame_NNN.png      generated, transparent, one canvas size
  <state>/west/frame_NNN.png      written by the export script as the exact mirror of east
  reference.png                    approved key pose
  README.md                        source, PixelLab job ids, counts, fps, foot anchor, generations used
  pack.json                        { cell, footAnchor, counts: { state: n } }  (mirrored into HERO_PACKS)
```

- **Enforcer:** `assets/sprites/enforcer/slam/frame_NNN.png`, with a `slam` entry added to `ENFORCER_ANIMS`.
- **Checkpoint snapshot:** the Enforcer gains the fields listed above. The Hero is rebuilt on respawn, so nothing is added for him.

## Error Handling

| Situation | Behaviour |
|---|---|
| A clip is missing from the active pack | The stand-in alias draws an existing clip. The pack's `standIn` list names it, so the Hero Lab shows "stand-in". |
| hero-v7 frames fail to load | `currentFrame` already falls back to the first loaded idle frame. |
| `receiveHit` called with no `x` | Treated as from the front if the Hero is blocking (a safe default), otherwise landed. |
| `receiveHit` while dead | No effect; returns `'landed'`. |
| `pushEnemy` on an Enemy without patrol bounds | Bounds are treated as unlimited, and the obstacle and ledge checks still apply. |
| A Dash into a wall at frame 1 | `vx` goes to 0, the Dash keeps its timer, and nothing moves. The cooldown still applies. |
| A skid at a one-way platform edge | One-way tops count as floor for the edge rule. |
| A Shockwave spawned inside a wall (Enforcer flush against one) | The first probe stops it, so no hit happens. |
| Old snapshot without the new Enforcer fields | `Object.assign` leaves the current values. `phase` defaults to `'patrol'`. |
| PixelLab passes 250 generations, or the service stalls | Stop and ask Chief. The code ships on the hero-v3 stand-ins. |

## Testing Strategy

Tests are plain Node `assert` suites in `_dev/`, run by `node _dev/run_all.mjs`. Property tests use `_dev/support/prng.mjs` (`forAll`, 200 cases, fixed seed overridable with `SEED=`). Headless levels come from `_dev/support/headless.mjs` (`Player`, `Level`, `held`, `step`, `flat`).

| Suite | Covers |
|---|---|
| `_dev/hero_hit_handler.mjs` | Properties 1 and 2; examples for push, events and the `abilities` switches; a source scan that no Enemy file calls `.stun(` or `.scatter(` directly |
| `_dev/hero_block_dash.mjs` | Properties 3, 4, 5 and 6; block and dash examples (turn in place, no air block, 720 px/s distance, sound and trail events) |
| `_dev/hero_motion_guard.mjs` | Req 5.1 and 5.2 measured (75, 127.5, 150 px/s; 99.17 px and +64 px jump); Property 7 (air speed); a baseline trace recorded at the start commit, and the air clamp is a no-op on it |
| `_dev/hero_skid.mjs` | Properties 8, 9 and 10; heel-spark timing example |
| `_dev/hero_anim_state.mjs` | Properties 11 and 12; per-pack stand-in check (every state resolves to an existing folder in every pack) |
| `_dev/hero_combo.mjs` | Properties 13, 14 and 15; recovery constants; uppercut hit-stop event; `abilities.melee` off |
| `_dev/enforcer_hunt.mjs` | Properties 16, 17, 18, 19 and 20; bash, slam and fast-ram examples; perfect-block stagger; blocked-ram recover; dodge passes through |
| `_dev/enforcer_hunt_checkpoint.mjs` | Property 21 |
| `_dev/hit_vfx.mjs` | Examples: a `Level` with an Enforcer has requested every `ENFORCER_ANIMS` frame after construction; a landed jab, uppercut, block and defeat each produce the documented FX, spark, hit-stop and white-flash calls (fake context and juice spy); the HP bar's lag segment reaches `hp` within 0.3 s and the bar fades out after 1.5 s; no `fillRect` covering the Enemy box is recorded while a loaded sprite Enemy is hit; every FX folder exists with its declared frame count |
| `_dev/hero_v7_assets.mjs` | Pack audit: every required state, one canvas size, foot anchor within 2 px, west is the exact mirror of east, `pack.json` matches `HERO_PACKS` |
| Existing `completability.mjs`, `level1_enforcer.mjs`, `enforcer_*.mjs`, `parity_regression.mjs`, all others | Regression (Req 5.4, 17.4) |
| Browser proof (manual, `_kiro_tools` Playwright) | GIFs of skid sparks, dash through a ram, a perfect block stagger, the combo, the slam Shockwave jumped and blocked, and the Hunt ending after losing sight. Chief reviews the hero-v7 key pose, sample clips and full pack. |

Visual quality (art, glow, sparks) is judged by Chief on GIFs and screenshots, not by asserts.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system, essentially a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Hit handler decision table

*For any* Hero state (immune or not, blocking or not, block press age in 0..1 s, perfect allowed or not, facing ±1) and any Attack hit (source x on either side or level, signed knockback, kind), `receiveHit` returns exactly one result.
- It is `'dodged'` when immune.
- Otherwise, when blocking and the hit comes from the front, it is `'perfect'` if perfect is allowed and the press age ≤ 0.15, and `'blocked'` otherwise.
- Otherwise it is `'landed'`.

Stun time, knockback velocity and usable energy change only for `'landed'`. For `'landed'` they equal the result of the old `stun(STUN_DURATION, knockback)` plus `scatter(level)` applied to a copy of the same Hero.

**Validates: Requirements 1.2, 1.3, 1.4, 2.7, 3.1**

### Property 2: Enemy cooldown follows the result

*For any* Enemy type (Drain, Patrol, Wheel Drone shot, Sky Sentry beam, Enforcer contact) and any Hero state from Property 1's generator with the boxes overlapping, the Enemy's contact cooldown is unchanged after a `'dodged'` result. After any other result it is `STUN_COOLDOWN`.

**Validates: Requirements 1.5, 1.6**

### Property 3: Blocking freezes actions

*For any* sequence of up to 120 frames of random key states with I held on flat ground, the Hero's x changes only by the block push (at most 120 px/s, decaying), no jump starts, no attack fires, no bolt is spawned, and absorb and discharge stay false.

**Validates: Requirements 2.2**

### Property 4: Perfect block timing

*For any* block press time, release history and Attack hit time while blocking from the front, the result is `'perfect'` exactly when the hit comes 0 to 0.15 s after the press and the press came at least 0.3 s after the previous release. Otherwise it is `'blocked'`.

**Validates: Requirements 3.1, 3.2**

### Property 5: Dash starts only when allowed and costs nothing

*For any* random Hero state (grounded or airborne, cooldown in 0..1, blocking, stunned, `abilities.dash` on or off, direction held or not) and a J press, a Dash starts exactly when the Hero is grounded, the cooldown is 0, the ability is on, and he is neither blocking nor stunned. Its direction is the held direction or else the facing. No second Dash starts within 0.8 s, and usable energy is unchanged.

**Validates: Requirements 4.1, 4.2, 4.4, 4.9, 4.12, 4.13**

### Property 6: Dash never enters solid space

*For any* generated floor strip with random solid columns, closed gates and crates, and any Dash start position and direction, the Hero's box overlaps no solid tile, closed gate or crate after every frame of the Dash.

**Validates: Requirements 4.5**

### Property 7: Airborne speed never exceeds today's top ground speed

*For any* random input sequence of up to 600 frames on generated terrain, using walk, sprint, charge sprint, jump, charge jump, dash, skid and block in any order, every frame where the Hero is airborne has `|vx| <= 150`.

**Validates: Requirements 4.7, 4.8, 5.3**

### Property 8: Skid starts exactly at sprint release or reversal

*For any* grounded Hero with `|vx|` in 0..150 and any next-frame direction input (none, same, opposite), a Skid starts exactly when `|vx| >= 127.5` and the input is none or opposite.

**Validates: Requirements 6.1, 6.2**

### Property 9: Skid distance and time

*For any* Skid start speed in [127.5, 150] on a floor long enough to finish, the Skid stops within 0.4 s and covers between 20 and 28 px.

**Validates: Requirements 6.3**

### Property 10: Skid stops at the floor edge, and walking stops are unchanged

*For any* floor ending at a random column and any Skid start position and speed, the Hero's centre stays over the floor for the whole Skid. *For any* grounded stop from `|vx| < 127.5`, the per-frame velocity trace equals the old `vx *= 0.75` trace exactly.

**Validates: Requirements 6.4, 6.6**

### Property 11: Animation priority matches the reference order

*For any* random status object (dead, hurt, stunned, traversal, dashing, blockHitT, blocking, attack fired, absorbing, discharging, airborne, vy, landFall, skidding, turnT, runStart, ducking, moving, running, plus a previous state), `pickHeroState` returns the first state in the documented priority list whose condition holds.

**Validates: Requirements 7.3, 7.4, 7.5, 7.6**

### Property 12: Transition clips are visual only

*For any* random 600-frame input sequence, the Hero's x, y, vx and vy trace is identical whether `pickHeroState` is used or a stub that always returns `idle`.

**Validates: Requirements 7.7**

### Property 13: Combo follows the reference machine

*For any* sequence of K-press times over 4 s on the ground, the moves fired by `comboStep` equal those of an independent reference model of the rules:
- jab, then cross, then uppercut, each when pressed inside the 0.4 s window;
- a reset to jab when the window passes or after an uppercut;
- a press in the last 0.15 s of recovery fires at the end of the recovery;
- earlier presses are ignored.

Each fired move with an Enemy in range calls that Enemy's `hit` exactly once, with `source.x === hero.cx` and `source.dirX === 0`.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.7**

### Property 14: Uppercut push is safe

*For any* Grounded Enemy position, patrol range, obstacle layout and ledge, `pushEnemy` moves the Enemy away from the Hero by between 0 and 40 px. After the push, the Enemy overlaps no solid tile, crate or closed gate, still stands on floor, and is inside its patrol range.

**Validates: Requirements 8.8**

### Property 15: One air strike per jump, no velocity change

*For any* jump and any K-press times during the airborne period, at most one air strike fires. The Hero's x, y, vx and vy trace equals the trace of the same jump with no K presses.

**Validates: Requirements 9.2, 9.4**

### Property 16: Hunt phase transitions follow the table

*For any* random sequence of events (Enforcer Attack hit results, Hero hit results on him, sight gained or lost per frame, Hero death, position inside or outside the patrol range), every change of `phase` is one of these:
- patrol → hunt or return → hunt, only on a landed hit either way;
- hunt → return, after 3 s without sight or on Hero death;
- return → patrol, on re-entering the patrol range.

No other change happens.

**Validates: Requirements 10.1, 10.2, 12.1, 12.2, 12.3**

### Property 17: Hunt movement stays in bounds

*For any* generated floor with obstacles and ledges, Hunt range and Hero track, the Enforcer's box stays inside his Hunt range, never overlaps an Obstacle, and keeps standing on his floor throughout the Hunt.

**Validates: Requirements 10.5**

### Property 18: Hunt sight matches the reference model

*For any* Enforcer and Hero positions, Hero dead flag and blocking cells, `seesHunt` returns true exactly when the Hero is alive, `|dx| <= 320`, the feet are within 16 px, and a 1 px stepped walk of the chest line finds no blocking cell.

**Validates: Requirements 10.6**

### Property 19: Shield and attack choice in the Hunt

*For any* mode drawn from the Hunt modes (chase, bash, slam, windup, rush, recover, stagger) and any hit source, the phase-one shield rule (enforcer-unit Property 8) gives the same result.

*For any* distance `d` and last attack, `chooseAttack` returns bash for `d ≤ 56`; slam for `56 < d ≤ 200` unless the last attack was a slam, in which case ram; and ram for `d > 200`. No attack starts while `attackCd > 0`.

**Validates: Requirements 10.7, 11.1, 11.2, 11.3, 11.11**

### Property 20: Shockwave stops at obstacles and hits a grounded Hero at most once

*For any* generated floor with obstacles and ledges and any Hero track (grounded or airborne frames), each Shockwave front never passes a solid tile, crate, closed gate or ledge edge. It travels at most 224 px. It calls `receiveHit` at most once, and only on a frame where the Hero overlaps it while grounded on the Enforcer's floor.

**Validates: Requirements 11.6, 11.7, 11.8**

### Property 21: Hunt checkpoint round trip

*For any* level and input run reaching a Hunt state (including live Shockwaves and a mid-bash shove) after k frames:
1. take `Level.snapshot()`;
2. run n ≤ 240 frames;
3. restore;
4. replay the same n frames.

Every Enforcer field (`x, y, vy, facing, phase, mode, modeT, lostT, attackCd, lastAttack, shove, windupTime, hp, alive`, and each wave's `x, dist, hitDone`) matches frame for frame.

**Validates: Requirements 12.4, 12.5**
