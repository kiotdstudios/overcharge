# Implementation Plan: Enforcer Unit

## Overview

Build the Enforcer in vanilla JavaScript (ES modules), in this order: runtime core, movement and states, combat, checkpoints, art, drawing and feedback, Builder, then the browser proof and the full test run. Tests are plain Node `assert` suites in `_dev/`, run by `node _dev/run_all.mjs`. Property tests use the seeded generator in `_dev/support/prng.mjs`, with 200 cases each.

Rules that apply to every task:
- Never edit `src_scroll/levels/*`.
- Never stage `assets/fixtures/hero-mechanics.json` or `assets.zip`; stage files by name.
- After any editor JS change, run `node scripts/version_editor.mjs`.

## Tasks

- [x] 1. Shared test support
  - [x] 1.1 Create or reuse the seeded generator `_dev/support/prng.mjs`
    - If the file exists (the level1-finish spec plans it), reuse it and add any missing helpers.
    - Export `mulberry32(seed)`, `int(rng,a,b)`, `float(rng,a,b)`, `pick(rng,arr)` and `forAll(name, runs, gen, check, { seed })`. The `seed` defaults to a fixed number and can be overridden with `SEED=`.
    - On a failure, `forAll` throws with the seed, the case index and the generated case.
    - Add a self-check suite `_dev/prng_selfcheck.mjs`: the same seed gives the same sequence, and `int` stays within its bounds.
    - _Requirements: 12.3_

- [x] 2. Enforcer runtime core
  - [x] 2.1 Create `src_scroll/enforcer.js` with `ENFORCER`, `normaliseFacing` and the `Enforcer` constructor
    - Freeze `ENFORCER` with the values in the design (W 30, H 46, HP 4, DROPS 3, speeds, timers, KNOCKBACK 420, TURN_ON_BACK_HIT true, TURN_DELAY 0.3, EVENTS_MAX 8, plus DRAW_SIZE and FEET_ANCHOR placeholders).
    - Constructor fields:
      - `type: 'enforcer'`, `x`, `y`, `w: 30`, `h: 46`, `patrolLeft`, `patrolRight`;
      - `speed` (default 45) and `facing = normaliseFacing(def.facing ?? 1)`;
      - `hp` and `maxHp` of 4, `alive: true`;
      - `mode: 'patrol'`, with all timers at 0 and `deathT: -1`;
      - `drops: [{ type: 'charge', value: 3 }]` and `events: []`.
    - Add the `cx` and `cy` getters and `overlaps(px,py,pw,ph)`.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.7, 7.1_
  - [x]* 2.2 Write property test for load fidelity in `_dev/enforcer_core.mjs`
    - **Property 1: Load keeps the authored fields**
    - **Validates: Requirements 1.1, 1.4, 1.5, 1.7**
    - Also add examples: missing `speed` gives 45, missing `facing` gives 1, and the box is 30x46.
  - [x] 2.3 Load the Enforcer in `src_scroll/level.js`
    - Import `Enforcer`.
    - In the `enemies` map, add `if (d.type === 'enforcer') return new Enforcer(d);` before the `PatrolEnemy` fallback.
    - _Requirements: 1.1, 1.6_
  - [x] 2.4 Add `isFrontHit`, `seesPlayer` and `obstacleAhead` to `src_scroll/enforcer.js`
    - `isFrontHit`:
      - no source gives `false`;
      - a nonzero `dirX` is a front hit when `dirX === -facing`;
      - otherwise use the position rule, where exactly level counts as front.
    - `seesPlayer`:
      - the Player must be alive;
      - `0 <= (player.cx - cx) * facing <= 192`;
      - the feet must be within 16 px vertically;
      - the chest line must be clear, checked with `ray()` from `drone-weapons.js`.
    - `obstacleAhead` returns `'solid' | 'crate' | 'gate' | 'ledge' | null`, using the Wheel Drone probes (leading edge 2 px from top and bottom, a crate or closed gate overlapping, no floor 2 px below the leading foot while grounded).
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 6.1, 6.2, 6.7_
  - [x]* 2.5 Write property test for sight in `_dev/enforcer_core.mjs`
    - **Property 4: Sight matches the reference model**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4**
    - The reference model walks the chest line in 1 px steps against generated solid cells, crates and closed gates.

- [x] 3. Movement and states
  - [x] 3.1 Implement gravity and the patrol step in `Enforcer.update`
    - Cap `dt` at 0.25 and run sub-steps of at most 1/120 s.
    - Copy the Wheel Drone's fall-and-land loop.
    - Patrol step: `facing * speed * h`. If the step would leave `[patrolLeft, patrolRight]` or `obstacleAhead` returns non-null, flip `facing` instead of moving.
    - Keep `vx` in step with the state.
    - A patrol range narrower than the box means he stands still and turns in place, without throwing.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [x]* 3.2 Write property test for the patrol range in `_dev/enforcer_motion.mjs`
    - **Property 2: Patrol stays inside the patrol range**
    - **Validates: Requirements 2.1, 2.2**
  - [x] 3.3 Implement wind-up, rush, stagger and recover in `Enforcer.update`
    - patrol → windup:
      - only when `rushCd === 0` and `seesPlayer`;
      - face the Player and push the `enforcer-windup` event.
    - windup → rush after 0.6 s, with `rushDist = 0`.
    - Rush step is `min(260*h, 256 - rushDist)`:
      - an Obstacle means stagger and the `enforcer-impact` event, without moving;
      - the patrol edge means clamp to the edge and recover;
      - 256 px covered means recover.
    - Stagger lasts 1.2 s and recover 0.5 s. Both return to patrol with `rushCd = 1.0`. No movement in windup, stagger or recover.
    - `modeT` resets to 0 on every state change.
    - `events` is capped at `EVENTS_MAX`, dropping the oldest first.
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 5.1, 5.2, 5.5, 5.6, 5.7, 5.8, 5.9_
  - [x]* 3.4 Write property test for Obstacles and ledges in `_dev/enforcer_motion.mjs`
    - **Property 3: Never inside an Obstacle, never off a ledge**
    - **Validates: Requirements 2.3, 2.5, 5.2**
    - Generate strips with solid columns, crates, closed gates and gaps. Put a Player in sight on some cases so rushes happen.
  - [x]* 3.5 Write property test for the transition table in `_dev/enforcer_motion.mjs`
    - **Property 5: State changes follow the transition table**
    - **Validates: Requirements 4.1, 4.3, 4.6, 5.7, 5.8**
  - [x]* 3.6 Write property test for standing still in `_dev/enforcer_motion.mjs`
    - **Property 6: He stands still in wind-up, stagger and recover**
    - **Validates: Requirements 4.2, 5.9**
  - [x]* 3.7 Write property test for the rush end reason in `_dev/enforcer_motion.mjs`
    - **Property 7: Rush end reason matches the model**
    - **Validates: Requirements 5.2, 5.4, 5.5, 5.6**
  - [x]* 3.8 Write movement examples in `_dev/enforcer_motion.mjs`
    - A single patrol frame moves 45 px/s; a rush frame moves 260 px/s.
    - Dropped from 3 tiles up, he lands on the tile top.
    - A range narrower than the box gives no movement and no throw.
    - A rush of exactly 256 px with nothing in the way ends in recover.
    - _Requirements: 2.1, 2.4, 5.1, 5.5_

- [x] 4. Combat
  - [x] 4.1 Implement `Enforcer.hit(level, source)`
    - If he is dead, return.
    - A Front hit when not staggered is blocked: push the `enforcer-block` event at the shield edge, set `blockFxT = 0.15`, and leave HP unchanged.
    - Otherwise `hp = max(0, hp-1)` and `_hitFlash = 0.25`.
    - At 0 HP: set `alive = false` and `deathT = 0`, and push exactly 3 one-unit `ChargePickup`s at `(cx, cy)`, using the `_resolveDrops` spread.
    - A back hit in patrol while he is still alive, with `TURN_ON_BACK_HIT` on, sets `turnT = 0.3` and `turnDir` toward the source. `update` applies the turn when `turnT` reaches 0, but only while still in patrol.
    - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.7, 7.2, 7.3, 7.4, 7.6, 7.7_
  - [x] 4.2 Pass the hit source from player melee and bolts
    - `src_scroll/player.js` `_updateAttack`: `this.nearEnemy.hit(level, { x: this.cx, dirX: 0 })`.
    - `src_scroll/entities.js` `ElectricBolt.update`: `e.hit(level, { x: this.cx, dirX: Math.sign(this.vx) })`. The bolt still removes itself after any hit, blocked or not.
    - Confirm that `city_drones.mjs`, `drone_weapons.mjs` and `enemy_builder.mjs` still pass.
    - _Requirements: 6.1, 6.2, 6.3, 6.6, 12.2_
  - [x] 4.3 Implement `Enforcer.tryContact(player, level)`
    - Return if he is dead, `_cooldown > 0`, or the boxes do not overlap.
    - `player.stun(STUN_DURATION, dir * 420)`, with `dir` pointing away from his centre, then `player.scatter(level)`.
    - Set `_cooldown = STUN_COOLDOWN` and `bashT = 0.3`, and push the `enforcer-bash` event.
    - If he is in rush, enter recover.
    - _Requirements: 5.4, 7.6, 8.1, 8.2, 8.3, 8.4, 8.5_
  - [x]* 4.4 Write property test for the shield rule in `_dev/enforcer_combat.mjs`
    - **Property 8: Shield rule**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.7**
  - [x]* 4.5 Write property test for defeat payout in `_dev/enforcer_combat.mjs`
    - **Property 9: Defeat pays out exactly once**
    - **Validates: Requirements 7.3, 7.4, 7.6, 7.7**
  - [x]* 4.6 Write property test for contact in `_dev/enforcer_combat.mjs`
    - **Property 10: Contact stuns at most once per cooldown and pushes away**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4**
    - Use a fake Player that records `stun` and `scatter` calls.
  - [x]* 4.7 Write combat examples in `_dev/enforcer_combat.mjs`
    - Hit flash is 0.25 s.
    - The back-hit turn happens 0.3 s later and not before.
    - With `TURN_ON_BACK_HIT` set to false, there is no turn.
    - A real `ElectricBolt` fired into his shield is removed and his HP is unchanged.
    - A real K melee from behind lowers HP by 1.
    - A no-source hit lands.
    - _Requirements: 6.5, 6.6, 6.7, 7.2_

- [x] 5. Checkpoints
  - [x] 5.1 Add `Enforcer.snapshotCombat()` and reset events on restore
    - `snapshotCombat()` returns `{ vy, facing, mode, modeT, rushDist, rushCd, turnT, turnDir, deathT, bashT, blockFxT }`.
    - In `Level.restore`, after `Object.assign` for an enemy with an `events` array, set `events = []`.
    - _Requirements: 9.1, 9.2_
  - [x]* 5.2 Write property test for the checkpoint round trip in `_dev/enforcer_checkpoint.mjs`
    - **Property 11: Checkpoint round trip**
    - **Validates: Requirements 9.1, 9.2, 9.3**
    - Use a scripted Player position track (no `Math.random` on the path).

- [x] 6. Checkpoint: runtime core
  - Ensure all tests pass. Run `node _dev/run_all.mjs` (about 100 s), confirm 0 failed and that no file under `src_scroll/levels/` changed. Ask the user if questions arise.

- [x] 7. Art with PixelLab
  - [x] 7.1 Generate the east-facing key pose from MIOR sheet entry 12
    - Prompt for dark grey and black heavy armor, red visor and lights, a hulking build, and a large rectangular riot shield with the MIOR mark, held on his facing (east) side.
    - Pick a canvas size (128 px square expected) and use it for all frames.
    - Keep a running count of PixelLab generations. Show Chief the key pose and get a yes before animating.
    - _Requirements: 10.1, 10.7_
  - [x] 7.2 Generate the animations from the approved key pose
    - idle, walk, windup (shield braced, red glow build), rush (shoulder-first charge), bash (shield shove), hit, death. East only.
    - Reject clips with colour casts, painted backgrounds or jumpy frames.
    - Stop and ask Chief before generation 100.
    - _Requirements: 10.2, 10.7_
  - [x] 7.3 Export the frames into `assets/sprites/enforcer/<animation>/frame_NNN.png`
    - Every frame has the same canvas size and a transparent background.
    - Save `reference.png` and a `README.md` (source sheet entry, PixelLab job ids, frame counts, fps, generations used).
    - Measure the lowest opaque row across idle and walk to set `ENFORCER.FEET_ANCHOR`. Set `DRAW_SIZE` so he stands about 1.5 times the hero's visible height.
    - Add the `ENFORCER_ANIMS` table (frames, fps and loop for each animation) to `enforcer.js`.
    - _Requirements: 10.2, 10.4, 10.5_
  - [x]* 7.4 Write the art audit suite `_dev/enforcer_assets.mjs`
    - Every animation in `ENFORCER_ANIMS` has its folder and frame count.
    - All frames share one size, and no frame is empty.
    - The lowest opaque row of the idle and walk frames matches `FEET_ANCHOR` within 2 px.
    - _Requirements: 10.2, 10.4, 10.5_

- [x] 8. Drawing and feedback
  - [x] 8.1 Implement `Enforcer.draw(ctx)`
    - Load the frames once per animation into a module-level `Map`.
    - Choose the animation per the design table: death plays once and then nothing is drawn; bash; stagger holds the last hit frame; hit; windup; rush; walk; idle.
    - Mirror with `scale(-1,1)` when `facing < 0`, and anchor his feet at the bottom of the box.
    - Draw the wind-up red pulse, the hit-flash flicker and the HP bar (while alive and `hp < maxHp`).
    - If a frame is missing, draw the placeholder box with a red stripe on the facing side.
    - _Requirements: 4.4, 7.2, 7.5, 7.8, 8.5, 10.3, 10.5, 10.6, 10.8_
  - [x] 8.2 Wire the events to juice and audio
    - `src_scroll/juice.js` `observe`: for each enemy with an `events` array, emit each event by name. Add `sparks` for block and impact, and `shake(1.5, 0.12)` for impact. Then clear the array.
    - `src_scroll/audio.js`: add `enforcer-windup`, `enforcer-block`, `enforcer-impact` and `enforcer-bash` to `SOUNDS`, at low volumes like the existing recipes.
    - _Requirements: 4.5, 5.3, 6.4_
  - [x]* 8.3 Write drawing and feedback examples in `_dev/enforcer_draw.mjs`
    - Use a fake 2D context that records calls.
    - Check the animation choice for each state, including the held stagger frame.
    - Check the west mirror, the placeholder when images are unloaded, the HP bar only below max, and that the death animation stops drawing after its last frame.
    - Check that juice emits each of the 4 events exactly once and then clears them.
    - _Requirements: 4.5, 5.3, 6.4, 7.5, 7.8, 8.5, 10.3, 10.6, 10.8_

- [x] 9. Builder placement
  - [x] 9.1 Add the Enforcer to `assets/ASSET_MANIFEST.json`
    - `id: "enforcer"`, `name: "Enforcer"`, `category: "enemy"`.
    - Tags `["enemy","mior","enforcer","spawn"]`, idle frame 000 as `path`, the real frame size, `spawnsKind: "enforcer"`.
    - `boundingRect` 30x46, `generation.eligible: false`, and anchor notes.
    - _Requirements: 11.1_
  - [x] 9.2 Add the button, spawn and inspector in `editor/editor.html` and `editor/main.js`
    - Add the `spawn-enforcer` "+ Enforcer" button after "+ Wheel Drone".
    - Add a `_doSpawn` branch: grid-snapped `x`, ground-snapped `y` for height 46, `patrolLeft: px-64`, `patrolRight: px+64+30`, `speed: 45`, `facing: 1`. Add the new kind to `kindMap` and to the spawn button list.
    - Enemy inspector: add the enforcer colour, plus a `facing` number field shown for `type === 'enforcer'`.
    - Update the spawn-kind comment.
    - _Requirements: 11.2, 11.3, 11.4, 11.9, 11.10_
  - [x] 9.3 Draw and size the Enforcer in the Builder
    - `editor/renderer.js` `_drawEnemies`: 30x46 size. Draw the idle frame 000 with the runtime `DRAW_SIZE` and `FEET_ANCHOR`, mirrored when `facing < 0`, plus the patrol range line and the label `ENFORCER`.
    - `editor/selection.js` and `editor/tools.js`: the width and height lookups return 30x46 for `enforcer`.
    - _Requirements: 11.5, 11.6_
  - [x] 9.4 Update `_dev/enemy_builder.mjs` for three placeable enemies
    - The enemy category has exactly 3 entries: Enforcer, Sky Sentry and Wheel Drone.
    - Frame checks use each entry's own folder and declared size.
    - _Requirements: 11.1, 12.3_
  - [x] 9.5 Re-version the editor
    - Run `node scripts/version_editor.mjs` after all editor JS edits, and commit the hash file it writes.
    - _Requirements: 11.2_
  - [x]* 9.6 Write the Builder suite `_dev/enforcer_builder.mjs`
    - Examples:
      - the Manifest entry fields;
      - the button in `editor.html`;
      - the spawn object on a flat level (grid x, feet on the floor, range ±64, speed 45, facing 1);
      - undo and redo;
      - the 30x46 selection box;
      - the inspector shows `facing`.
    - **Property 12: Builder save and load keep the Enforcer**
    - **Validates: Requirements 11.7**
    - _Requirements: 11.3, 11.4, 11.6, 11.9, 11.10_

- [ ] 10. Integration and proof
  - [x] 10.1 Run the browser proof through the Builder test path
    - Use a Test level kept in localStorage (`overcharge.testLevel`, `?test=1`), never a level file. Drive it with the `_kiro_tools` Playwright scripts.
    - Take screenshots of:
      - patrol;
      - the wind-up glow;
      - a rush into a wall and the stagger;
      - a blocked melee spark;
      - a blocked bolt;
      - a back hit;
      - the defeat with 3 pickups;
      - contact knockback;
      - a respawn at a checkpoint;
      - the Builder preview with label and patrol line.
    - Open each screenshot and check it, then put them in front of Chief.
    - _Requirements: 4.4, 10.1, 11.5, 11.8_
  - [x] 10.2 Run the full suite and the scope checks
    - `node _dev/run_all.mjs > file 2>&1` must show 0 failed.
    - `git diff --name-only` must show nothing under `src_scroll/levels/`, and `hero-mechanics.json` and `assets.zip` must be unstaged.
    - _Requirements: 12.1, 12.2, 12.3, 12.4_
  - [-] 10.3 Update `KIRO_STATUS.md`, commit by file name and push
    - The status entry covers what shipped, the PixelLab generations used, the open question on the back-hit turn (Req 6.5), and how to switch it off.
    - Push with `git push origin agent/orcha-gameplay`. The report ends with `KIRO_STATUS.md UPDATED: YES / COMMIT: <SHA> / PUSHED: YES`.
    - _Requirements: 12.4_

- [~] 11. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked `*` are optional and can be skipped for a faster first build. They hold the property tests and examples that prove the rules.
- Each property test names its design property and runs 200 seeded cases.
- Task 7 needs Chief's yes on the key pose before animating, and stops at 100 PixelLab generations.
- Requirement 6.5 (turn after a back hit) is RECOMMENDED. It is switched by `ENFORCER.TURN_ON_BACK_HIT`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "7.1"] },
    { "id": 1, "tasks": ["2.2", "2.3", "2.4", "7.2"] },
    { "id": 2, "tasks": ["2.5", "3.1", "7.3"] },
    { "id": 3, "tasks": ["3.2", "3.3", "7.4"] },
    { "id": 4, "tasks": ["3.4", "4.1", "4.2"] },
    { "id": 5, "tasks": ["3.5", "4.3", "4.4"] },
    { "id": 6, "tasks": ["3.6", "4.5", "5.1"] },
    { "id": 7, "tasks": ["3.7", "4.6", "5.2"] },
    { "id": 8, "tasks": ["3.8", "4.7"] },
    { "id": 9, "tasks": ["6"] },
    { "id": 10, "tasks": ["8.1", "9.1"] },
    { "id": 11, "tasks": ["8.2", "9.2"] },
    { "id": 12, "tasks": ["8.3", "9.3", "9.4"] },
    { "id": 13, "tasks": ["9.5", "9.6"] },
    { "id": 14, "tasks": ["10.1"] },
    { "id": 15, "tasks": ["10.2"] },
    { "id": 16, "tasks": ["10.3"] },
    { "id": 17, "tasks": ["11"] }
  ]
}
```
