# Implementation Plan: Combat and Movement v2

## Overview

Build in vanilla JavaScript (ES modules), in this order: shared hit handler, block and dash, movement limits and skid, combo, animation selection, the Enforcer Hunt, then feedback, art and proof. Tests are plain Node `assert` suites in `_dev/`, run by `node _dev/run_all.mjs`. Property tests use `_dev/support/prng.mjs` (`forAll`, 200 seeded cases).

Rules that apply to every task:
- Never edit `src_scroll/levels/*`.
- Never stage `assets/fixtures/hero-mechanics.json`, `_dev/fixtures/hero-mechanics.json` or `assets.zip`; stage files by name.
- Work in a git worktree, not the shared clone `C:\Users\diepowel\Documents\GitHub\overcharge` (other agents' uncommitted work lives there).
- Art (task 10) can run in parallel with code, but needs Chief's approval before the full hero pack is generated.

## Tasks

- [x] 1. Setup
  - [x] 1.1 Record the starting baseline
    - In a fresh worktree of `agent/orcha-gameplay`, run `node _dev/run_all.mjs` and save the list of failing suites and checks to `_dev/fixtures/cmv2_baseline_failures.txt`.
    - Record a 600-frame scripted hero run on a generated level (positions, `vx`, `vy`, grounded per frame) to `_dev/fixtures/cmv2_motion_baseline.json`.
    - _Requirements: 5.1, 5.2, 17.4_
  - [x] 1.2 Add the shared tuning constants to `src_scroll/constants.js`
    - Add `BLOCK { PUSH 120, PERFECT_WINDOW 0.15, REPRESS_LOCK 0.3 }`, `DASH { SPEED 720, TIME 0.18, COOLDOWN 0.8, IMMUNE_TAIL 0.05 }` and `SKID { DISTANCE 24, SPARK_EVERY 0.03 }`.
    - Add `SPRINT_SPEED` (127.5) and `TOP_GROUND_SPEED` (150), derived from the existing constants.
    - No existing value changes.
    - _Requirements: 2.5, 3.1, 3.2, 4.3, 4.4, 5.1, 6.3_

- [x] 2. One hit handler for every enemy attack
  - [x] 2.1 Add `Player.receiveHit(level, { x, knockback, kind, attacker })` and `player.events`
    - Results, in this order:
      - dead: no effect;
      - `_immuneT > 0`: `'dodged'`;
      - blocking and the hit comes from the front: `'perfect'` (perfect allowed and press age ≤ 0.15) or `'blocked'`, with a 120 px/s push away and a `hero-block` or `hero-perfect-block` event;
      - otherwise the old `stun(STUN_DURATION, knockback)` plus `scatter(level)`, and `'landed'`.
    - Add the new Player fields from the design, all starting at zero or false. Cap `events` at 12.
    - _Requirements: 1.2, 1.3, 1.4, 2.5, 2.6, 2.7, 3.1, 3.5_
  - [x] 2.2 Route the Drain, Patrol and drone attacks through `receiveHit`
    - `entities.js`: `DrainEnemy.tryContact` and `PatrolEnemy.tryContact` call `receiveHit` with `knockback: dir*300` and set `_cooldown` unless the result is `'dodged'`.
    - `drone-weapons.js` `damage()`: the same, with `dir*260`.
    - _Requirements: 1.1, 1.5, 1.6_
  - [x] 2.3 Route the Enforcer contact and phase-one rush through `receiveHit`
    - `enforcer.js` `tryContact` calls `receiveHit` with `dir*420` and acts on the result:

      | Result | Enforcer |
      |---|---|
      | `perfect` | Stagger (Rush ends) |
      | `blocked` | Recover |
      | `landed` | Recover, plus a hook for the Hunt entry (task 7.1) |
      | `dodged` | keeps rushing, no cooldown |

    - _Requirements: 1.1, 1.5, 1.6, 3.3, 3.4_
  - [ ]* 2.4 Write property test for the hit handler decision table in `_dev/hero_hit_handler.mjs`
    - **Property 1: Hit handler decision table**
    - **Validates: Requirements 1.2, 1.3, 1.4, 2.7, 3.1**
  - [ ]* 2.5 Write property test for enemy cooldowns in `_dev/hero_hit_handler.mjs`
    - **Property 2: Enemy cooldown follows the result**
    - **Validates: Requirements 1.5, 1.6**
    - Also add an example that scans `entities.js`, `drone-weapons.js`, `city-drones.js` and `enforcer.js` for direct `.stun(` or `.scatter(` calls on the player, and finds none.

- [x] 3. Block and dash
  - [x] 3.1 Implement Block in `Player._handleMovement`
    - Block while I is held, grounded, `abilities.block !== false` and not dashing.
    - Rising edge: `_blockPressT = 0` and `_blockPerfectOk = _blockReleasedT >= 0.3`.
    - A direction key turns him without moving. The push decays with the old friction.
    - Return before the jump, ladder, dash and run code.
    - Early-return `_updateAttack`, `_updateAbsorb` and `_updateDischarge` while blocking.
    - _Requirements: 2.1, 2.2, 2.3, 2.8, 2.9, 3.2_
  - [x] 3.2 Implement Dash in `Player._handleMovement`
    - Start on J when grounded, cooldown 0, `abilities.dash !== false`, not blocking and not stunned. Direction is the held key, or else the facing.
    - Set `vx = ±720`, `_dashCd = 0.8`, `_immuneT = 0.23`, and push the `hero-dash` event.
    - End after 0.18 s (`vx` drops to sprint or walk speed), on leaving the ground (clamp to `SPRINT_SPEED`), or on a jump press (clamp before the jump code).
    - Walls, gates and crates stop him through the existing `_resolveX`. No charge cost.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.11, 4.12, 4.13_
  - [ ]* 3.3 Write property test for blocking in `_dev/hero_block_dash.mjs`
    - **Property 3: Blocking freezes actions**
    - **Validates: Requirements 2.2**
  - [ ]* 3.4 Write property test for perfect block timing in `_dev/hero_block_dash.mjs`
    - **Property 4: Perfect block timing**
    - **Validates: Requirements 3.1, 3.2**
  - [ ]* 3.5 Write property test for dash start in `_dev/hero_block_dash.mjs`
    - **Property 5: Dash starts only when allowed and costs nothing**
    - **Validates: Requirements 4.1, 4.2, 4.4, 4.9, 4.12, 4.13**
  - [ ]* 3.6 Write property test for dash collision in `_dev/hero_block_dash.mjs`
    - **Property 6: Dash never enters solid space**
    - **Validates: Requirements 4.5**
  - [ ]* 3.7 Write block and dash examples in `_dev/hero_block_dash.mjs`
    - Block:
      - turning in place;
      - no block in the air;
      - `abilities.block: false` turns it off;
      - the push is 120 px/s.
    - Dash:
      - covers about 129.6 px on open floor;
      - emits a `hero-dash` event;
      - walking a real Enforcer ram with a dash passes through with no stun.
    - _Requirements: 2.3, 2.5, 2.8, 2.9, 4.3, 4.6, 4.10, 4.11_

- [x] 4. Movement limits and skid
  - [x] 4.1 Add the air speed clamp and the take-off and landing events in `Player._applyPhysics`
    - While airborne, clamp `|vx|` to `TOP_GROUND_SPEED`.
    - Push `hero-takeoff` when a jump starts, and `hero-land { fallSpeed }` on landing above 120 px/s.
    - _Requirements: 4.7, 5.3, 7.1, 7.2_
  - [x] 4.2 Implement Skid in `Player._handleMovement`
    - Entry: grounded, `|vx| >= SPRINT_SPEED`, not dashing, and the direction is released or reversed.
    - Braking: `decel = v0²/48`, so every skid covers about 24 px. End at `|vx| < 5` or when the sign flips.
    - Edge rule: stop when the Hero's centre would leave standing floor (one-way tops count as floor).
    - Push `hero-skid` every 0.03 s. Set `_turnT = 0.15` on a reversal.
    - Leave the walking-speed `vx *= 0.75` stop untouched.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [ ]* 4.3 Write the movement guard suite `_dev/hero_motion_guard.mjs`
    - Measure walk 75, sprint 127.5 and charge sprint 150 px/s, a jump height of 99.17 px, and a charge jump 64 px higher.
    - Assert that the air clamp is a no-op on `_dev/fixtures/cmv2_motion_baseline.json`.
    - **Property 7: Airborne speed never exceeds today's top ground speed**
    - **Validates: Requirements 4.7, 4.8, 5.3**
    - _Requirements: 5.1, 5.2_
  - [ ]* 4.4 Write property test for skid entry in `_dev/hero_skid.mjs`
    - **Property 8: Skid starts exactly at sprint release or reversal**
    - **Validates: Requirements 6.1, 6.2**
  - [ ]* 4.5 Write property test for skid distance in `_dev/hero_skid.mjs`
    - **Property 9: Skid distance and time**
    - **Validates: Requirements 6.3**
  - [ ]* 4.6 Write property test for skid edges and walk stops in `_dev/hero_skid.mjs`
    - **Property 10: Skid stops at the floor edge, and walking stops are unchanged**
    - **Validates: Requirements 6.4, 6.6**
  - [ ]* 4.7 Write the skid spark timing example in `_dev/hero_skid.mjs`
    - A sprint skid emits `hero-skid` at least every 0.04 s until it stops.
    - _Requirements: 6.5_

- [x] 5. Melee combo and air strike
  - [x] 5.1 Create `src_scroll/hero-combat.js`
    - `COMBO` (moves, recoveries 0.22, 0.25, 0.45 and 0.3 for the air strike, window 0.4, buffer 0.15, push 40).
    - `newCombo`, and the pure `comboStep(c, { pressed, airborne, airUsed }, dt)`.
    - `pushEnemy(enemy, dir, dist, level)`: 1 px steps, stopped by solid tiles, crates, closed gates, ledges and the patrol range.
    - `isGroundedEnemy`.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.8, 9.1, 9.2_
  - [x] 5.2 Wire the combo and the air strike into `Player._updateAttack`
    - On a fired move, call `nearEnemy.hit(level, { x: cx, dirX: 0, move })`.
    - Uppercut: if the result is not `'blocked'` and the enemy is grounded, call `pushEnemy` 40 px away.
    - Push `hero-hit { move, connected }`. Set `_attackFx` to the move's recovery.
    - Reset `_airStrikeUsed` on landing. The air strike never touches velocity.
    - The L bolt is unchanged. `abilities.melee === false` stops combo hits.
    - _Requirements: 8.7, 8.8, 8.9, 8.10, 9.1, 9.2, 9.3, 9.4_
  - [ ]* 5.3 Write property test for the combo machine in `_dev/hero_combo.mjs`
    - **Property 13: Combo follows the reference machine**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.7**
  - [ ]* 5.4 Write property test for the uppercut push in `_dev/hero_combo.mjs`
    - **Property 14: Uppercut push is safe**
    - **Validates: Requirements 8.8**
  - [ ]* 5.5 Write property test for the air strike in `_dev/hero_combo.mjs`
    - **Property 15: One air strike per jump, no velocity change**
    - **Validates: Requirements 9.2, 9.4**
  - [ ]* 5.6 Write combo examples in `_dev/hero_combo.mjs`
    - Recovery constants.
    - A connected uppercut emits a `hero-hit` event that juice turns into a 0.05 s hit-stop.
    - `abilities.melee: false` stops combo hits.
    - An air strike hits an enemy below him.
    - _Requirements: 8.6, 8.9, 8.10, 9.1, 9.3_

- [x] 6. Animation selection
  - [x] 6.1 Add the new states, `pickHeroState` and per-state frame counts in `src_scroll/hero-sprites.js`
    - Add the `HERO_STATES` entries from the design.
    - Export a pure `pickHeroState(status, prev)` with the documented priority list, and make `PlayerSprites.update` use it.
    - `framesFor` reads `spec.counts?.[folder] ?? spec.frames`.
    - Add stand-in aliases for the new states to `hero-v3` and `hero-v6`.
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 14.5, 14.6_
  - [x] 6.2 Pass the new status flags from `Player` to `PlayerSprites`
    - The flags are `dashing`, `blocking`, `blockHitT`, the fired move, `skidding`, `turnT`, `runStart`, `landFall` and airborne `vy`.
    - The Player's physics never reads the chosen animation.
    - _Requirements: 7.3, 7.4, 7.5, 7.7_
  - [ ]* 6.3 Write property test for animation priority in `_dev/hero_anim_state.mjs`
    - **Property 11: Animation priority matches the reference order**
    - **Validates: Requirements 7.3, 7.4, 7.5, 7.6**
  - [ ]* 6.4 Write property test for visual-only transitions in `_dev/hero_anim_state.mjs`
    - **Property 12: Transition clips are visual only**
    - **Validates: Requirements 7.7**
  - [ ]* 6.5 Write stand-in and respawn examples in `_dev/hero_anim_state.mjs`
    - In every pack in `HERO_PACKS`, every `HERO_STATES` state resolves to a folder that exists on disk.
    - A Hero built by the respawn path is not blocking, dashing or skidding, has a dash cooldown of 0, and has no combo in progress.
    - _Requirements: 13.1, 13.2, 14.6_

- [x] 7. Enforcer Hunt
  - [x] 7.1 Add the Hunt core to `src_scroll/enforcer.js`
    - New `ENFORCER` values from the design.
    - New fields: `phase`, `lostT`, `attackCd`, `lastAttack`, `shove`, `waves` and `windupTime`.
    - `_enterHunt()` is called on a `landed` result from his attacks and on a `'hit'` result in `hit()`.
    - Export the pure `seesHunt` and `chooseAttack`.
    - Chase:
      - face the Hero and walk at 72 px/s inside the Hunt range;
      - refuse a step into an Obstacle or past a ledge.
    - Leaving the Hunt:
      - 3 s without sight, or the Hero dies: set `phase` to `return`;
      - walk back into the patrol range;
      - once inside: `phase` is `patrol` and `rushCd` is 1.0.
    - The phase-one rules run only in `patrol`. `recover` and `stagger` go back to `chase` while hunting.
    - _Requirements: 10.1, 10.2, 10.4, 10.5, 10.6, 10.7, 11.1, 11.2, 11.3, 11.11, 12.1, 12.2, 12.3_
  - [x] 7.2 Implement the shield bash
    - Two shoves. Each one: 0.25 s wind-up, then a 16 px lunge over 0.1 s (refused by Obstacles), then a 0.2 s gap.
    - While active, a 28 px hit box in front calls `receiveHit({ knockback: ±300, kind: 'bash' })` once per shove.
    - It ends in `recover`, or in `stagger` if either shove got `perfect`.
    - Push the `enforcer-bash-windup` event.
    - _Requirements: 11.4, 11.10, 11.12_
  - [x] 7.3 Implement the ground slam, the Shockwave and the fast ram
    - Slam: 0.5 s wind-up, then a wave at his front edge, the `enforcer-slam` event, then `recover`.
    - Wave:
      - 240 px/s, removed at 224 px;
      - stopped by solid tiles, crates, closed gates and ledges;
      - one `receiveHit` while the Hero is grounded on his floor and overlapping it.
    - Fast ram: the existing wind-up and rush with `windupTime = 0.4`.
    - Every attack end sets `attackCd = 0.8` and `lastAttack`.
    - _Requirements: 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12_
  - [x] 7.4 Save and restore the Hunt state
    - `snapshotCombat()` adds `phase, lostT, attackCd, lastAttack, shove, windupTime` and deep-copied `waves`.
    - `Level.restore` deep-copies `waves` back the same way as `_plasma`.
    - An old snapshot leaves `phase` at `'patrol'`.
    - _Requirements: 12.4, 12.5_
  - [x] 7.5 Draw the Hunt
    - A red light glow while hunting.
    - The chase walk at 1.6 times its fps.
    - The bash clip once per shove.
    - The `slam` clip, with a stand-in until task 10.5 lands.
    - The Shockwave drawn by code: a red-white crackle and dust.
    - _Requirements: 10.3, 15.2, 15.3_
  - [ ]* 7.6 Write property test for Hunt phase transitions in `_dev/enforcer_hunt.mjs`
    - **Property 16: Hunt phase transitions follow the table**
    - **Validates: Requirements 10.1, 10.2, 12.1, 12.2, 12.3**
  - [ ]* 7.7 Write property test for Hunt bounds in `_dev/enforcer_hunt.mjs`
    - **Property 17: Hunt movement stays in bounds**
    - **Validates: Requirements 10.5**
  - [ ]* 7.8 Write property test for Hunt sight in `_dev/enforcer_hunt.mjs`
    - **Property 18: Hunt sight matches the reference model**
    - **Validates: Requirements 10.6**
  - [ ]* 7.9 Write property test for the shield and attack choice in `_dev/enforcer_hunt.mjs`
    - **Property 19: Shield and attack choice in the Hunt**
    - **Validates: Requirements 10.7, 11.1, 11.2, 11.3, 11.11**
  - [ ]* 7.10 Write property test for Shockwaves in `_dev/enforcer_hunt.mjs`
    - **Property 20: Shockwave stops at obstacles and hits a grounded Hero at most once**
    - **Validates: Requirements 11.6, 11.7, 11.8**
  - [ ]* 7.11 Write property test for the Hunt checkpoint round trip in `_dev/enforcer_hunt_checkpoint.mjs`
    - **Property 21: Hunt checkpoint round trip**
    - **Validates: Requirements 12.4, 12.5**
  - [ ]* 7.12 Write Hunt examples in `_dev/enforcer_hunt.mjs`
    - Bash timings and hit box.
    - Slam wind-up, wave speed and range.
    - The fast ram wind-up is 0.4 s.
    - A perfect block on the ram gives a stagger, and a normal block gives recover.
    - A dash through a ram is not hit.
    - The chase walks at 72 px/s.
    - The wind-up events fire.
    - _Requirements: 3.3, 3.4, 10.4, 11.4, 11.5, 11.9, 11.10, 11.12_

- [x] 8. Feedback and controls
  - [x] 8.1 Drain the Hero and Hunt events in `src_scroll/juice.js`, and add the sounds in `src_scroll/audio.js`
    - Take-off and landing sparks scaled by fall speed.
    - Heel sparks.
    - The dash trail, streamed while `player.dashing`.
    - Block sparks.
    - The perfect block: 14 sparks, `hitStop(0.06)` and a shake.
    - Hit sparks, plus a 0.05 s hit-stop on the uppercut.
    - Slam and bash wind-up effects.
    - Add the `SOUNDS` entries: `hero-dash`, `hero-block`, `hero-perfect-block`, `hero-skid` (rate-limited), `enforcer-slam` and `enforcer-bash-windup`.
    - _Requirements: 2.6, 3.5, 4.10, 4.11, 6.5, 7.1, 7.2, 8.9, 11.12_
  - [x] 8.2 Draw the block guard in `Player.draw`
    - While blocking, draw a crackling electric arc on the facing side.
    - _Requirements: 2.4_
  - [x] 8.3 Add "I BLOCK" and "J DASH" to the controls line in `src_scroll/main.js`
    - Show each one only when its ability is on.
    - _Requirements: 17.1_
  - [ ]* 8.4 Write feedback examples in `_dev/hero_feedback.mjs`
    - Each Hero event becomes the documented juice calls exactly once, then the list is cleared.
    - The perfect block requests a 0.06 s hit-stop.
    - The controls line contains "I BLOCK" and "J DASH".
    - A fake context records the guard arc while blocking.
    - _Requirements: 2.4, 2.6, 3.5, 7.1, 7.2, 8.9, 17.1_

  - [x] 8.5 Preload every Enemy frame and add `src_scroll/hit-fx.js`
    - Add `Enforcer.preload()`, which requests every `ENFORCER_ANIMS` frame. `Level`'s constructor calls `e.preload?.()` for each enemy.
    - Create `hit-fx.js` with:
      - `FX` loading from `assets/fx/hit/` (falling back to code-drawn sparks while the art is missing);
      - `drawWhiteFlash`, with a white silhouette cached per image;
      - the shared `drawHpBar`, with the 0.3 s white lag segment and the fade out 1.5 s after the last hit.
    - Replace `_drawHpBar` in `entities.js` and the inline bars in `city-drones.js` and `enforcer.js`.
    - _Requirements: 16.1, 16.3, 16.7, 16.8_
  - [x] 8.6 Play the hit effects
    - Juice `playFx` sprite particles.
    - `hero-hit` carries the `hit()` result and `defeated`. Bolts push the same event onto `level.fxEvents`.
    - The landed, blocked and defeated effects, sparks, hit-stops and `_whiteT` as in the design table.
    - The Enforcer, Sky Sentry and Wheel Drone draw the white silhouette instead of the alpha flicker.
    - _Requirements: 16.2, 16.3, 16.4, 16.5, 16.6_
  - [ ]* 8.7 Write the hit VFX examples in `_dev/hit_vfx.mjs`
    - A new Level with an Enforcer has requested all of his frames.
    - A jab, an uppercut, a block and a defeat each give the documented FX, sparks, hit-stop and white flash.
    - The HP lag segment reaches `hp` within 0.3 s, and the bar fades after 1.5 s.
    - No flat `fillRect` is drawn over a loaded sprite Enemy when it is hit.
    - Every FX folder exists with its declared frame count.
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9_

- [x] 9. Checkpoint: code complete
  - Ensure all tests pass. Run `node _dev/run_all.mjs` and compare with `_dev/fixtures/cmv2_baseline_failures.txt`: no new failures. Confirm no file under `src_scroll/levels/` changed. Ask the user if questions arise.

- [x] 10. Art with PixelLab
  - [x] 10.1 Generate the hero-v7 key pose and the idle, run and skid sample clips from the Current hero look
    - Use the current in-game hero (`hero-v3` idle and reference, `hero-gait-v5` run) as the source.
    - Pick one canvas size (128 px expected).
    - Count generations.
    - Show Chief the key pose and the 3 clips as GIFs, and wait for his yes before task 10.2.
    - _Requirements: 14.1, 14.2, 14.7_
  - [x] 10.2 Generate the rest of the hero-v7 animations from the approved key pose
    - The full list: walk, run-start, turn, jump, fall, land, duck, ledge-climb, ladder-up, ladder-down, wall-slide, grapple, absorb, discharge, hurt, stunned, death, cast, jab, cross, uppercut, air-strike, dash, block and block-hit.
    - East only.
    - Reject clips with colour casts, painted backgrounds or jumpy frames.
    - Stop and ask Chief before generation 250.
    - _Requirements: 14.3, 14.7_
  - [x] 10.3 Export hero-v7 and register it
    - The export script writes `east` frames, writes `west` as the exact mirror, and writes `pack.json` (cell, foot anchor, counts) plus `README.md` (source, job ids, generations used).
    - Add `HERO_PACKS['hero-v7']` with its `counts`, a bumped `rev`, and no stand-ins.
    - `DEFAULT_PACK` stays `'hero-v3'`.
    - _Requirements: 14.4, 14.5_
  - [ ]* 10.4 Write the hero-v7 audit suite `_dev/hero_v7_assets.mjs`
    - Every required state exists.
    - One canvas size.
    - Foot anchor within 2 px.
    - West is a pixel-exact mirror of east.
    - `pack.json` matches `HERO_PACKS`.
    - _Requirements: 14.3, 14.4, 14.5_
  - [x] 10.5 Generate the Enforcer ground-slam animation
    - Generate it from the approved Enforcer key pose, at the same canvas size and anchor.
    - Export it to `assets/sprites/enforcer/slam/`, and add `slam` to `ENFORCER_ANIMS` and the Enforcer asset audit.
    - _Requirements: 15.1_
  - [x] 10.6 Make the hit VFX art
    - Make `impact-small`, `impact-large`, `clang` and `defeat` with PixelLab `vfx_workbench`: electric blue-white, 8-10 frames each, transparent.
    - If the tool cannot make one, draw it by code into PNGs.
    - Save under `assets/fx/hit/<name>/frame_NNN.png` with a `README.md` (source, frame counts, fps, size). Count generations with the hero pack.
    - _Requirements: 16.2, 16.5, 16.6, 16.9_
  - [x] 10.7 Chief browser review and the pack switch
    - Run the game with `hero-v7` through a URL or test switch, and record GIFs of the main moves.
    - On Chief's approval, set `DEFAULT_PACK = 'hero-v7'` (one line) and note the one-line revert in the status entry.
    - _Requirements: 14.8_

- [ ] 11. Proof and ship
  - [x] 11.1 Record the browser proof
    - Use the Builder test path (`overcharge.testLevel`, `?test=1`) with a Test level holding an Enforcer, never a level file.
    - Record GIFs or screenshots of:
      - the skid sparks;
      - take-off and landing sparks;
      - a dash through a ram;
      - a perfect block and stagger;
      - a normal block;
      - the 3-hit combo and uppercut push;
      - an air strike;
      - the Hunt chase;
      - the bash;
      - the slam Shockwave, both jumped and blocked;
      - the Hunt ending after losing sight.
    - Open each one and check it, then put them in front of Chief.
    - _Requirements: 2.4, 4.10, 6.5, 10.3, 11.5_
  - [x] 11.2 Run the full suite and the scope checks
    - `node _dev/run_all.mjs` must show no failures beyond the baseline list.
    - `completability.mjs` and `level1_enforcer.mjs` must pass.
    - `git diff --name-only` must show nothing under `src_scroll/levels/`, and the protected fixtures and `assets.zip` must be unstaged.
    - _Requirements: 5.4, 17.2, 17.3, 17.4_
  - [-] 11.3 Update `KIRO_STATUS.md`, commit by file name and push
    - The status entry covers:
      - what shipped;
      - the PixelLab generations used;
      - the RECOMMENDED numbers for Chief to confirm (block push 120, dash 720 px/s for 0.18 s, the 0.3 s re-press lock, the combo recoveries);
      - the one-line pack revert.
    - Push with `git push origin HEAD:agent/orcha-gameplay` after a fetch and ancestor check.
    - The report ends with `KIRO_STATUS.md UPDATED: YES / COMMIT: <SHA> / PUSHED: YES`.
    - _Requirements: 17.3_

- [~] 12. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked `*` are optional. They hold the property tests and examples that prove the rules.
- Each property test names its design property and runs 200 seeded cases.
- `DEFAULT_PACK` stays on the current hero until Chief approves hero-v7 in the browser. Until then the new moves play on stand-in clips from the current pack.
- Respawn builds a new `Player` (`main.js`), so Requirement 13 is met by construction and only needs the task 6.5 example.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "10.1", "10.5", "10.6"] },
    { "id": 1, "tasks": ["2.1", "5.1", "6.1", "10.2"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4", "5.4", "6.3", "10.3"] },
    { "id": 3, "tasks": ["2.5", "3.1", "7.1", "10.4"] },
    { "id": 4, "tasks": ["3.2", "3.3", "7.2"] },
    { "id": 5, "tasks": ["4.1", "3.4", "7.3"] },
    { "id": 6, "tasks": ["4.2", "3.5", "7.4"] },
    { "id": 7, "tasks": ["5.2", "3.6", "4.3", "7.5", "7.6"] },
    { "id": 8, "tasks": ["6.2", "3.7", "4.4", "7.7"] },
    { "id": 9, "tasks": ["5.3", "4.5", "7.8", "8.1"] },
    { "id": 10, "tasks": ["5.5", "4.6", "7.9", "8.2", "6.4"] },
    { "id": 11, "tasks": ["5.6", "4.7", "7.10", "8.3", "6.5"] },
    { "id": 12, "tasks": ["7.11", "7.12", "8.4", "8.5"] },
    { "id": 13, "tasks": ["8.6"] },
    { "id": 14, "tasks": ["8.7"] },
    { "id": 15, "tasks": ["9"] },
    { "id": 16, "tasks": ["10.7"] },
    { "id": 17, "tasks": ["11.1"] },
    { "id": 18, "tasks": ["11.2"] },
    { "id": 19, "tasks": ["11.3"] },
    { "id": 20, "tasks": ["12"] }
  ]
}
```
