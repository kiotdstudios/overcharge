# combat-movement-v2 task 10.7, part 1: hero-v7 in the real game, for Chief's review

> **Part 2 (after Chief's decision "Switch to hero-v7 and fix all 4") is at the end of this file**, under
> "Part 2: the pack switch and the 4 fixes". Its clips are in `part2/`. Part 1 below is unchanged and is the "before".
> **Task 11.1 (browser proof on the default pack, items 9-14, plus a bug found while recording) is the last section**, "Task 11.1". Its clips are in `task11_1/`.

Recorded 2026-12-24 from the worktree `wt-overcharge` (HEAD 9791591 plus the uncommitted combat-movement-v2 work).
`DEFAULT_PACK` was NOT changed in part 1. It was still `'hero-v3'` (`src_scroll/hero-sprites.js` line 155).

## How it was recorded
- The game ran in Playwright Chromium through the Builder test path. The test level went into localStorage `overcharge.testLevel`, and the page was opened as `index.html?test=1&hero=hero-v7`. `?test=1` and `?hero=` combine. `player.js` line 28 reads `hero` on its own, and the boot log confirmed `pack: hero-v7` in every v7 run and `pack: hero-v3` in the 7a/7b runs (no param).
- The test level is built in memory and never written to `src_scroll/levels/`. It uses Level 1 tiles and the `night-city-rail` backdrop on a 48x22 grid: a flat street, walls at both ends, a 3-tile (96 px) ledge at columns 4-9, a closed gate (`required: 8`) at x 1280, and one Enforcer (`type: 'enforcer'`, speed 45) with patrolLeft/patrolRight around him.
- The local static server was bound to `127.0.0.1:3411`. It was closed at the end of each run, and port 3411 has no listener now.
- Time is stepped exactly. `requestAnimationFrame` was replaced by a stepper (1/60 s per step), so key timing is exact and screenshots never slow the game. One frame was captured every 3 steps, which is 20 fps. GIFs play at 5 cs per frame, which is real time. The crop is 480x240 world px around the hero, scaled 2x to 960x480. `2_jump_land` uses 384x352, scaled to 768x704.
- A read-only probe was appended to `main.js` as it was served. The file on disk is unchanged. The probe exposes player, level and camera for the traces. `player.receiveHit` was wrapped to log each result (dodged / blocked / perfect / landed).
- Test-harness choices that differ from a fresh Level 1 start:
  1. The hero starts with a full bar (`setEnergyState(25, 0)`). With 0 charge and 0 pips, the first landed hit kills him (`Player.scatter`), and the clip ends on GAME OVER.
  2. The test gate is `isExit: false`. An uncharged exit gate in a level with no charge sources makes `Level.isFailState` true on frame 1, which shows GAME OVER at once.
- Each clip has a frame-by-frame trace at `_frames/<clip>/trace.json`. It records hero animation and frame, x, vx, block/dash/skid/stun, the Enforcer's phase/mode/hp/waves, and every hit result. Each clip also has `_frames/<clip>/console.txt`.
- Reproduce with `node C:\Users\diepowel\Documents\_kiro_tools\review_v7.mjs all` (a copy is in this folder as `review_v7.mjs`).

## Browser console
None of the 10 runs had a page error, console error, console warning, failed request or HTTP status of 400 or more. VERIFIED: each `console.txt` reads "(no console errors or warnings)".

## The clips (each has `<clip>.gif` and `<clip>_sheet.png`, 8 labelled frames at 2x)
| Clip | What it shows | Trace evidence |
|---|---|---|
| `1_sprint_skid_turn` (4.3 s) | idle → Shift+Right run-start → sprint → release → SKID with heel sparks → sprint left → press Right → skid → turn → run → stop | run-start clip 0.3 s; skid 1: 127.5 px/s → 0 in 0.35 s over 27 px; skid 2 (reversal): 0.35 s over 21 px, then `turn`, then `run` |
| `2_jump_land` (6.1 s) | jump in place on the ledge (take-off sparks), land; walk off the 96 px ledge (landing sparks + land clip); running jump and landing | apex 99 px (y 482 → 383); fall speeds 380 and 405 px/s → `land` clip both times |
| `3_dash_through_ram` (3.35 s) | Enforcer winds up and rams; J at a 34 px gap; hero passes through | 3 ram contacts, all reported `dodged`, no stun; dash 720 px/s, about 122 px |
| `4a_perfect_block` (4.3 s) | I pressed at a 6 px gap (about 0.03 s before contact) → perfect → Enforcer stagger 1.2 s | `ram → perfect`; Enforcer `stagger` for 1.2 s; hero pushed at 120 px/s; `block-hit` clip; after the stagger he walks into the hero and contact lands (start of a Hunt) |
| `4b_normal_block` (3.5 s) | I held from the wind-up (about 1.2 s before contact) → normal block → Enforcer recover | `ram → blocked`; Enforcer `recover` for 0.5 s, then `patrol` |
| `5a_combo_from_behind` (4.4 s) | walk up behind him, K K K: jab → cross → uppercut | hp 4 → 3 → 2 → 1; uppercut push exactly 40 px (x 619 → 579); white silhouette on the uppercut; small and large impact VFX; HP bar white lag; the Hunt starts on the jab; he turns and slams, and the Shockwave lands on the standing hero |
| `5b_shield_clang` (1.5 s) | K into his shield during his wind-up → clang, no damage; then his ram lands (no block) and the bash starts | hp stays 4; `ram → landed`; Hunt → bash |
| `6_hunt_bash_slam` (9.8 s) | jab from behind → Hunt (red visor); dash away; ground slam Shockwave, which the hero JUMPS; fast ram (lands); shield bash, 2 shoves (land); hero sprints away (skid) and he keeps chasing | no hit while airborne over the wave; fast-ram wind-up 0.4 s (4.6 → 5.0 s); 2 `bash → landed` at 300 px/s |
| `7a_v3_sprint_skid_turn` | clip 1 on the current hero-v3 (no param) | v3 has no run-start or turn clips (stand-ins skipped); skid plays its stand-in |
| `7b_v3_combo_from_behind` | clip 5a on hero-v3 | same combat result, v3 punch stand-ins |

Zoom crops (3-4x): `zoom_1_skid_sparks.png`, `zoom_2_takeoff_landing_sparks.png` (take-off frames; the landing half is in the next file), `zoom_2_landing_sparks.png`, `zoom_combo_v7_v3.png` (v7 jab and cross next to v3), `zoom_6_shockwave_jump.png`, `zoom_6_visor_patrol_vs_hunt.png`.

## What looks right (VERIFIED in the frames I opened and in the traces)
- **Scale and feet:** hero-v7 draws at the same size as v3. The idle's opaque height is 104/128 → 65.0 px on screen, against v3's 415/512 → 64.8 px. Every v7 clip checked (idle, run, skid, jab, uppercut, block, dash, land, turn) ends at row 124 of 128, so the feet sit on the floor line in every sheet frame I looked at. I saw no foot sinking or floating.
- **Flicker:** no frames blank or swap packs in any clip. No placeholder boxes appear on the hero or the Enforcer.
- **Skid:** reads as a heavy brace-and-slide pose with cyan sparks at the heels. The distance and time are within Req 6.3 (20-28 px, under 0.4 s).
- **Combo:** three different moves read clearly. The impact effect is small for the jab and cross and large for the uppercut. The white silhouette flash and the white HP-lag segment both show. The uppercut push shows.
- **Block:** the electric guard arc in front of the hero shows while I is held. The block-hit flash and push-back show.
- **Dash:** the spark trail shows, and the hero passes through the ram with no hit.
- **Hunt:** the visor is brighter red in the Hunt than on patrol (zoom). The Shockwave is a red/white floor crackle, and a jump clears it. The bash, slam and fast ram all fire in the order the rules give.

## What looks wrong or weak (my judgment, for Chief to confirm)
1. **The hero's hurt effect is a flat red rectangle.** When the hero is hit, a translucent red 80x80 box covers his sprite cell (`src_scroll/player.js`, "Hurt red overlay on top of sprite", about lines 2004-2010, `fillRect(sx, sy, SPRITE_W, SPRITE_H)`). This code is old (commit 34ebc25) and not part of this spec, and it looks the same on v3. It is very visible in 5a, 5b and 6, and it is the same "red block" Chief complained about for enemies (Req 16 fixed only the enemy side). I did not change it. It could become a white or red silhouette tint, like the Enforcer's flash.
2. **The turn clip slides.** After a reversal skid, `turn` plays while the hero is already speeding back up (0 → 121 px/s over 0.3 s, clip 1 frames 67-72). A mostly front-facing standing pose glides along the floor. Req 7.7 asks the clip not to change speed, so the code follows the spec. The art or timing reads oddly anyway. A shorter turn clip (or playing it at a higher fps) would hide this.
3. **Land hides the skid, then the skid pops for one frame.** Landing at sprint speed and releasing Right in the same moment (clip 2, frames 110-118) does slow the hero like a skid, but the `land` pose wins the priority order, and `skid` shows for one frame at about 15 px/s right at the end. It is a small visual pop.
4. **The movement sparks are small.** Skid, take-off and landing sparks are mostly 1-3 px dots (see the zooms). At normal size they are easy to miss next to the large combat VFX. The landing from a 96 px fall (405 px/s) gives only a small puff, even though the rule scales it with fall speed. This may be too quiet for "dynamic".
5. **Contrast:** the dark purple suit on the dark blue city is low-contrast, the same as v3. This is not a regression.
6. Other things seen that are not hero-v7 problems: the Enforcer's wind-up glow is a large red ellipse over his whole body. The "[K] MELEE (x/4 HP)" prompt overlaps his HP bar and the hero during close combat.

I found no game-code bug that clearly breaks the spec, so I changed no game code.

## Not verified
- Audio (headless run; nothing was listened to).
- Real-time pacing and real input latency. The game was stepped at an exact 60 fps, so a real browser can drop frames where this run never did.
- Other browsers, a real GPU and touch.
- Clips not in this part: air strike, a blocked Shockwave, the Hunt ending after 3 s without sight, death and respawn.

---

# Part 2: the pack switch and the 4 fixes (Chief decision 2026-12-24: "Switch to hero-v7 and fix all 4")

Recorded 2026-12-24 from the same worktree (HEAD 9791591 plus the uncommitted work). Nothing is committed (task 11.3 commits).

## The switch
- `src_scroll/hero-sprites.js` line 167: `export const DEFAULT_PACK='hero-v7';`. **Revert: set it back to `'hero-v3'`** (one line).
- `?hero=hero-v3` still draws v3 for comparison (`player.js`, `HERO_PACK_PARAM`).
- All 5 part-2 clips ran with **no `?hero=` param**, and every boot log reads `pack: hero-v7`. VERIFIED (`rv7_p2*.log`).
- Places that assumed v3 as the default, checked:
  - `gaitRoot: 'assets/sprites/hero-gait-v5'` (player.js) is ignored on v7. `framesFor` applies it only when `pack === 'hero-v3'`. VERIFIED by `_dev/hero_pack.mjs` ("default PlayerSprites with the game's gait-v5 root draws v7 run") and `_dev/hero_mechanics.mjs`.
  - The v3 duck special case tests the pack name, so the default duck reads `hero-v7/duck` (7 frames). VERIFIED, `hero_pack.mjs`.
  - Draw size: `SPRITE_W/H` = 80 px for every pack. v7's foot line 124/128 equals v3's 496/512 (0.96875). The idle measures 65.0 px tall on screen on v7 and 64.8 px on v3. VERIFIED (`_kiro_tools/measure_v7.txt`).
  - Hero Lab (`editor/overcharge-lab.js`, `overcharge-lab.html`): added `'hero-v7': 18` to `LEDGE_FRAME0_TOP`. It was measured the same way as v3/v6 (`_kiro_tools/measure_v7.mjs` re-measures v3 = 69 and v6 = 20 exactly). Row 18 is the ledge-climb east and west frame_000 content top, which puts the hands 66.25 px above the feet (v6 66.25, v3 66.72). Added a Hero v7 button and `?pack=v7`. The V key cycles v7, v6, v3. The lab now opens on the game's `DEFAULT_PACK`. `hero_pack.mjs` checks that the lab table equals its own. `editor/hero-lab.js` uses the default (v7), and `?gait=4|5` names v3.
  - `assets/fixtures/hero-mechanics.json` is a level fixture. No suite compares sprites against it, and it was not staged.
  - Suites that asserted v3 as the default were updated with a note, and v3 coverage was kept by passing `pack: 'hero-v3'`: `hero_pack.mjs`, `hero_animation.mjs`, `hero_gait_v4.mjs`, `hero_mechanics.mjs`, `hero_anim_wiring_examples.mjs` (header only).
  - Not changed (found, for Chief): the HUD portrait (`src_scroll/ui.js` line 187) and the Builder spawn marker (`editor/renderer.js` line 1316) still crop the hero-v3 idle frame.

## Fix 1: the hero's flat red hurt box → white flash, red silhouette, impact
- The old `fillRect(sx, sy, 80, 80)` red overlay in `Player.draw` is gone. While hurt, the sprite's own silhouette is drawn in the same transform:
  - white (`drawWhiteFlash`) for `WHITE_FLASH` = 0.08 s after the hit (`_hurtWhiteT`, set in `stun()` and `takeDamage()`);
  - then a red `#ff3344` silhouette (`drawTintFlash`) that is on for 1/30 s and off for 1/30 s, at alpha 0.35-0.7, fading as the stun runs out.
- `hit-fx.js`: `tintSilhouette(img, colour)` caches one canvas per image and colour. `whiteSilhouette` and `drawWhiteFlash` keep their API.
- `receiveHit` 'landed' pushes `hero-hurt { x: the side that was hit, y: chest, dir: knock direction }`. Juice `heroHurt` plays `impact-small` there with 10 red/white sparks sprayed the way he is knocked, plus the old shake and 0.05 s hit-stop. The `_hurtFlash` watch skips that frame, so the 'hurt' sound, shake and hit-stop happen once. A hurt with no event (`takeDamage`) still gets the old burst.
- Clip **`part2/8_hero_hurt`** (60 fps capture, GIF at 2 cs, which is about half speed): the Enforcer's ram lands at t = 2.483 s (`ram -> landed`). Frames 148-154 show a white silhouette (the hit-stop freezes 148-151, so the white is on screen for about 0.12 s). Then a red silhouette, flickering. No box. VERIFIED: I opened `8_hero_hurt_sheet.png` and `zoom_hero_hurt_sequence.png`.
- Also seen in `part2/5a_combo_from_behind` (red silhouette after the Shockwave lands, frame 87).

## Fix 2: the turn clip slides
- Cause measured headless (`probe_turn_land.mjs`): the frame after a reversal skid stops, `vx` is already -91 px/s. A speed gate such as "turn only below 40 px/s" would show the pivot for 1 frame, so it was rejected.
- Fix (visual only, Req 7.7): `SKID.TURN_TIME` 0.25 → 0.125 s, and the v7 `turn` fps 20 → 40 (`HERO_PACKS`, `pack.json`, `export_hero_v7.mjs`, the pack README). The 5-frame pivot now completes within 0.125 s. Physics is unchanged. The `_turnT` value is read only by `pickHeroState`.
- Before/after (`part2/zoom_before_after_turn.png`, `1_sprint_skid_turn` traces): part 1 showed turn on 6 captures (x 396 → 424, about 27 px of glide). Part 2 shows it on 3 captures (x 396 → 406, then run). The headless example measures under 15 px. VERIFIED.

## Fix 3: the land pose hid the skid
- `pickHeroState`: `skid` now ranks above `land`. A new visual flag, `landSkid`, covers the landing frame itself: the Player sets it when this landing will start a skid on the next step (sprint speed, direction released or reversed, the same test `_updateSkid` uses). Spec `design.md` priority list updated.
- Clip `2_jump_land` frames 110-118: part 1 showed land on all of them, with skid on 1 frame at the end. Part 2 shows land on 110-111 (the run key was still held, so Req 7.5 land plays), then skid from frame 112, the moment the key is released, then idle. A release before touchdown gives fall > skid > idle with no land frame (headless example). VERIFIED.

## Fix 4: movement sparks too small
- New 'hot' particle (`juice.js` `moveSparks` and `draw`): a 3-4 px cyan body with a white-hot core, a third of them as 2x5 streaks along their motion, an additive glow 2 px around each, and life 0.42-0.45 s (was about 0.28).
- Counts (`HERO_FX`):
  - take-off: 5 → 8;
  - landing: 2 + f/80 (max 10) → 4 + f/60 (max 14), plus a floor ring of min(5, 2 + f/150) sparks each way;
  - skid: 2 → 4 sparks per event, plus 1 dust puff. The sparks spray backward and up at 0.85 rad with gravity.
- reducedMotion keeps 40 % of each spray. The 400-particle cap is unchanged.
- Before/after zooms: `part2/zoom_before_after_skid_sparks.png` and `part2/zoom_before_after_landing_sparks.png` (left two = part 1, right two = part 2). The part-1 1-2 px dots are now a bright cyan-white spray about 25-45 px wide that reads at game scale. VERIFIED (opened).

## Other clips re-run (no `?hero=`)
- `part2/1_sprint_skid_turn`, `part2/2_jump_land`: covered above.
- `part2/4a_perfect_block`: `ram -> perfect`, stagger, then contact and bash land. Same as part 1.
- `part2/5a_combo_from_behind`: jab, cross and uppercut, the Hunt, the slam, and `wave -> landed`. Same as part 1.
- All 5 clips: no page error, console error or warning, failed request or HTTP status of 400 or more. VERIFIED (each `console.txt`).
- 4a, 5a and 8 were recorded before the last two spark tweaks (the skid arc angle, and the landing ring's drag 0.88 → 0.94). Those tweaks change only how far the sparks fly. Clips 1 and 2 were recorded after them.

## Tests
- `node scripts/version_editor.mjs`: Builder module version b6f460a78f163e32 (59 modules).
- `node _dev/run_all.mjs`: TOTAL 4553 passed, 2 failed across 114 suites. That is exactly the baseline (`drone_sensing` 2 failing, with the same 2 level3 messages; `aki27_charge_defaults` CRASHED). No new failures. VERIFIED.
- New or updated checks:
  - `hit_vfx_preload_examples.mjs` section 5: the tint cache, and the hurt draw (white, then red, flicker off, no covering rect).
  - `hero_feedback_juice_examples.mjs`: new counts, spark size/streak/glow/core, life, reducedMotion, and hero-hurt firing once.
  - `hero_anim_wiring_examples.mjs`: turn length and glide; land into skid on both packs; skid over land in pure `pickHeroState`.
  - `hero_receive_hit_examples.mjs`: one `hero-hurt` event on a landed hit.

## Part 2: what looks right, what may still be weak
- Right: no red box anywhere. The white-then-red silhouette reads as a hit. The turn no longer glides. The skid shows through a sprint landing. The sparks are visible at 1x.
- Possibly weak (for Chief): the hurt impact sits at hip height (the hitbox chest line is low on the 65 px sprite). The skid spray reads more as a glowing smear than single sparks, because the glows overlap. The 40 fps pivot is quick and may read as a snap.

## Not verified (part 2)
- Audio, real-time pacing, other browsers, a real GPU and touch (same limits as part 1).
- The Hero Lab pages (`overcharge-lab.html`, `hero-lab.html`) were not opened in a browser. The lab's ledge table is checked by a Node suite only.

---

# Task 11.1: browser proof on the default pack (items 9-14, plus re-records of 4a, 5a and 8)

Recorded 2026-12-26 from the same worktree (HEAD 9791591 plus the uncommitted combat-movement-v2 work). Clips are in **`task11_1/`**. Nothing is committed and no game file was changed for this task: no file under `src_scroll/`, `editor/`, `assets/` or the root HTML was written after the first recording run started (03:17 local; the newest are `assets/fixtures/hero-mechanics.json` at 03:03 and `src_scroll/juice.js` at 03:02, both from part 2). `src_scroll/levels/` was not touched.

## How it was recorded
- Same method as part 1 (Builder test path: the test level in localStorage `overcharge.testLevel`, page `index.html?test=1`, exact stepping, 127.0.0.1:3411 only). **No `?hero=` param**: every boot line reads `pack: hero-v7`. VERIFIED (`_kiro_tools/rv7_t111_run1..4.log`).
- Harness: `review_v7.mjs` in this folder, now the task-11.1 version. Run with `node review_v7.mjs <clip,clip,...> <outDir> default` (`default` drops `?hero=` and uses the hand-picked sheet frames). Additions, all harness-only:
  - a read-only `snap` getter on the served probe (reads `main.js`'s `_snap`); the file on disk is unchanged;
  - `makeLevel({ checkpoints })` and a per-clip start `energy`;
  - hit logging on both sides: the hero's `receiveHit` (re-wrapped every step, because a respawn builds a new Player) and the Enforcer's `hit` (logged as `E<-move`);
  - a text **overlay** drawn on the GIF and sheet copies only (clips 13 and 14); the game canvas never sees it;
  - `stepMs` per clip (clip 14 steps 1/64 s, see below);
  - hand-picked sheet frames (`SHEETS_T111`) where the automatic pick missed the contact frames;
  - `trace.json` is now valid JSON with one row per line (the old writer could break note strings). Rows carry `n` (step number) and `f` (GIF frame, -1 = not captured).
- Clips 3, 4a, 5a, 10, 12a, 12b, 13, 14 and 15 come from run 4. 4b and 8 come from run 3, and 11 from run 1. The game code was the same in all runs. Re-running gave the same traces: the 9 run-4 clips match the earlier run's trace row for row (ignoring `n`/`f`). VERIFIED (`_kiro_tools/rv7_t111_trace_prev/`).
- Capture: one frame every 3 steps (20 fps), GIF at 5 cs = real time. Exceptions: 8 is every step (GIF at about half speed, as in part 2); 14 is every 3 steps of 1/64 s.
- Lengths: most clips are 3-5.5 s. 11 (6.35 s), 13 (8.95 s) and 14 are longer than 6 s because the behaviour itself takes that long: 3 s without sight plus the walk back. Clip 14's GIF holds about 10.5 s of capture out of 26 s of game time. The parts with nothing new to see are not captured: the last 2.5 s of each 5.5 s comparison window, and the walk to the death.

## Browser console
All 12 clips: no page error, console error or warning, failed request or HTTP status of 400 or more. VERIFIED: every `task11_1/_frames/<clip>/console.txt` reads "(no console errors or warnings)", and each run log prints `console 0`. Port 3411 had no listener after the last run (`netstat`).

## The clips
| Clip | What it shows | Trace evidence |
|---|---|---|
| `3_dash_through_ram` (3.35 s, redo) | wind-up glow → ram → J → hero passes through him | 3 ram contacts, all `dodged`; no stun |
| `4a_perfect_block` (4.3 s, redo) | I pressed just before contact → perfect → stagger | `ram → perfect` at 2.483 s; he staggers; after it he walks into the standing hero (`contact → landed` 3.883 s, `bash → landed` 4.2 s) |
| `4b_normal_block` (3.5 s, item 9) | I held from the wind-up → blocked → recover → patrol | `ram → blocked` at 2.5 s, no stun |
| `5a_combo_from_behind` (4.4 s, redo) | K K K from behind, Hunt, slam | jab/cross/uppercut hp 4 → 1; `wave → landed` 4.017 s |
| `8_hero_hurt` (3.5 s, redo) | his ram lands on the standing hero | `ram → landed` 2.483 s; white silhouette, then red flicker |
| `10_air_strike` (3.1 s, item 10) | sprint at his back, jump, K on the way down | K pressed 57.2 px centre to centre; `E<-air-strike` hit at 1.667 s (hp 4 → 3, Hunt starts) |
| `11_hunt_chase_bash` (6.35 s, item 11) | jab from behind → Hunt (visor glow) → bash, 2 shoves → recover → hero walks back in → chase → second bash | `bash → landed` 3.033 and 3.633 s (0.6 s apart); second bash 5.067 and 5.650 s |
| `12a_slam_blocked` (4.45 s, item 12) | jab, dash out, face him, hold I: the Shockwave is BLOCKED | `wave → blocked` at 3.867 s, stun stays 0 |
| `12b_slam_jumped` (5.1 s, item 12) | same opening, face him, jump: the Shockwave is JUMPED | no wave result in the hit log; the hero is airborne (y 571 → 489) on every frame the wave is within 40 px of him (3.70-4.00 s) |
| `13_hunt_lost_sight` (8.95 s, item 13) | Hunt, hero escapes onto the 96 px ledge, he loses sight for 3 s, leaves the Hunt and walks back into patrol | timeline below; overlay shows phase/mode, unseen time, x |
| `14_checkpoint_mid_hunt` (item 14) | checkpoint taken mid-Hunt → death → R → he resumes exactly | method and result below; overlay shows A/B, phase/mode, unseen time, x |
| `15_bug_ram_through_block` (5.45 s, extra) | a game bug found while recording 12a | see "Bug" below |

### Clip 13 timeline (from `trace.json`; rows every 3 steps, so ±0.05 s)
| t (s) | Enforcer | What happens |
|---|---|---|
| 0-1.9 | patrol/patrol, x 465 → 548 | hero walks up behind him |
| 1.92 | **hunt**/chase, hp 3 | jab from behind lands; the Hunt starts |
| 2.25-2.75 | hunt/slam → recover | hero dashes left; he slams; the wave goes out |
| 3.25 | hunt/chase, unseen 0.15 s | hero jumps up the ledge (on top at 3.42 s, feet 96 px above his) |
| 3.45 / 4.65 / 5.55 | hunt/chase, unseen 0.35 / 1.55 / 2.45 s | he walks to the ledge face, x 532 → 381; sight keeps failing |
| ≈ 6.1 | **return**/patrol, x 342.2, unseen reset to 0 | unseen reaches `HUNT_LOSE` = 3 s (`enforcer.js` line 332, `_leaveHunt()`) |
| 8.47 | **patrol**/patrol, x 449.5 | back inside his patrol range 448..960, after walking about 107 px at speed 45 |

### Clip 14: what I did
1. The test level has a checkpoint flag (`CP_REVIEW`, x 224, y 16 tiles) on the ledge. The hero starts with 1 charge (`energy: 1`), so the second landed hit kills him.
2. Same opening as 13. Mid-Hunt, the hero walks into the flag, and the game's own checkpoint code (`_takeSnapshot`) runs at t 4.188 s. At that moment the Enforcer is `hunt/chase`, x 475.30, unseen 1.1875 s, `lastAttack: 'slam'`.
3. **Run A:** the Enforcer's full state in `Level.snapshot().enemies[i]` form, recorded on every step for 5.5 s (353 frames). The hero stays out of sight on the ledge.
4. The hero walks down and stands next to him. `ram → landed`, then `bash → landed`, and the game shows GAME OVER (state 3) at t 22.813 s.
5. KeyR runs the game's own `_respawn()` at t 23.109 s. The hero is back at the flag (224, 512) with 1 charge, alive.
6. **Run B:** the same 353 frames, recorded after the restore with the same inputs.
7. Result, VERIFIED (`task11_1/_frames/14_checkpoint_mid_hunt/extra.json`):
   - `A0_equals_saved: true` and `B0_equals_saved: true`: the restored Enforcer equals the checkpoint save field for field;
   - `mismatches: 0` of 353 frames compared: A and B are identical on every step;
   - both timelines read hunt/chase (unseen 1.188 s) → return/patrol at +1.813 s (x 345.66) → patrol at +4.109 s (x 448.33);
   - the last frames are equal: patrol, x 510.906.
8. Why 1/64 s steps: at 1000/60 ms the step time is not exact in binary. Run B starts at a larger `now` than run A, so its dt values differ from run A's in the last bit. The 60 fps attempt showed small float mismatches in x/modeT that come from this and not from the restore (kept as `_kiro_tools/rv7_t111_14_extra_60fps_run1.json`). At 15.625 ms every dt is bit-identical, so any mismatch would be real. None were found.

## Bug: a front block fails against a ram that starts during the contact cooldown (clip 15)
- **Repro:** `node review_v7.mjs 15_bug_ram_through_block <outDir> default`. Jab from behind → Hunt. Dash out to slam range, turn to face him, and hold I through the blocked Shockwave and his next attack.
- **What happens** (trace and sheet):
  1. t 3.867 s: `wave → blocked`. The hero faces left toward him, blocking, with no stun. Correct.
  2. The blocked wave sets `this._cooldown = STUN_COOLDOWN` (1.2 s) in `src_scroll/enforcer.js` line 446.
  3. t 4.1 s: fast-ram wind-up (red glow); rush from 4.6 s. `tryContact` returns at once while the cooldown runs (`if (!this.alive || this._cooldown > 0 || !player) return;`, line 712). So the ram moves into the blocking hero's body with no contact (sheet frames 98 and 100: they overlap).
  4. t 5.067 s = 3.867 + 1.2: the first contact check after the cooldown. His centre is now 807.27, which is 0.30 px past the hero's centre (806.97). `_hitHero` passes no `x`, so the source is his centre (`x = this.cx`, line 531, called from line 718).
  5. `Player.receiveHit` (`src_scroll/player.js` line 278: `const front = ... Math.sign(x - this.cx) === facing;`) reads that as a hit from behind. Result: `ram → landed`, stun 0.75 s, while `blk` is true and the hero faces the side he came from (sheet frames 101-104: white, then red silhouette).
- **Expected:** blocked, because he rammed into the hero's front.
- **Scope:** any of his body contacts can do this if it first registers after the centres cross. A blocked or landed wave, bash or contact starts the same 1.2 s cooldown. Not changed (no game code changes in this task).
- **Possible fixes (for Chief to choose):**
  1. For body contact, take the side from his approach (`x = this.cx - this.facing * this.w / 2`, or his facing) instead of his centre.
  2. Keep the bodies apart, or end the rush on overlap, while the cooldown runs.
  3. Let a rush ignore the cooldown, like the bash shove does (lines 505-508).

## Notes per sheet (I opened every sheet; my judgment)
- **3 dash through ram.** Reads well: the red wind-up glow, the cyan-white dash streaks and the hero coming out the other side unhurt. Weak: for 2 frames (47-48) the hero is hidden behind his body. Nothing on the hero shows the dodge, such as an afterimage or flash, so a viewer can read it as "the ram missed" rather than "the dash beat it".
- **4a perfect block.** Reads well: the guard arc, his stagger pose, the push-back. Weak: at sheet scale the perfect block looks almost the same as the normal block in 4b. The perfect block does have 14 sparks against 6, plus 0.06 s hit-stop and shake (`juice.js` lines 287-294), but you have to know to look for it. The clear difference is what he does next (stagger in 4a, recover in 4b).
- **4b normal block.** Reads well: the wind-up glow is unmistakable, and the guard arc is held through the ram. Weak: the block-hit sparks at contact (frames 51-52) are small and sit under the "[K] MELEE (4/4 HP)" prompt, which covers both bodies.
- **5a combo from behind.** Reads well: three distinct moves; the white flash on him for the jab and the uppercut; the HP bar drop; the large impact ring on the uppercut. The red/white Shockwave crackle and the hero's red silhouette show at the end. Weak: the prompt text overlaps the jab and cross contact.
- **8 hero hurt.** Reads well: the white silhouette during the hit-stop, then the red flicker and the impact ring at contact. No box. Weak: the yellow charge bolts that fly out on a landed hit (scatter) look like a separate effect and draw the eye away from the hit.
- **10 air strike.** Reads well: the whole Enforcer flashes white on the hit (frames 33-34), with an impact ring at his back. That is the clearest hit in the set. Weak: the white flash hides the hero's air-strike pose on those frames. **Finding:** 0.066 s after the strike, the hero lands against his back and `contact → landed` (t 1.733 s, stun 0.75 s). Then both bash shoves land (2.483 and 3.083 s). So an air strike from behind, followed by the normal landing, costs the hero a hit at once. This follows the current rules (contact is any overlap), but it feels like a punishment for a good move. For Chief: a small push-off after an air strike, or no body contact on the frame the hero lands, would avoid it.
- **11 Hunt chase and bash.** Reads well: two shoves 0.6 s apart, each with the hero's white-then-red hurt silhouette, and his chase back in. Weak: the Hunt "red glow" is a visor glow (`enforcer.js` line 781: alpha 0.35 + 0.25·sin). On the sheet it is only a slightly larger red visor than on patrol. In the GIF it pulses, but it is easy to miss next to the hurt flashes. Also: the hero takes 5 hits in 2.6 s (bash, bash, `contact` at 4.883 s, bash, bash). He is free for only about 0.5 s between stuns. The harness hero walks back in on purpose, so this is partly the script. Still, a standing hero is close to stun-locked.
- **12a slam blocked.** Reads well: the guard arc is held, the wave travels in as red/white crackle, and no stun follows. Weak: the Shockwave is small at sheet scale, a few red chevrons at floor level. The block contact (frame 77) shows a small spark that is hard to tell apart from the wave itself. "Clang" is not obvious visually; audio was not checked.
- **12b slam jumped.** Reads well: the slam pose, the wave passing under the hero, the take-off sparks. Weak: the same small wave. The hero clears it by a large margin (feet about 58 px up when the wave is under him, t 3.85 s), so the clip shows the jump but not how tight the timing is.
- **13 Hunt lost sight.** Reads well with the overlay: the unseen counter climbs to 3 s, then return, then patrol. Without the overlay there is no tell that the Hunt ended. The visor glow stops and he turns and walks away. That may be enough for players, but it is subtle. Also seen: while chasing he leaves his patrol range (down to x 342 against 448..960). That is allowed by the rules, and he walks back.
- **14 checkpoint mid-Hunt.** Reads well: the flag shows "GAME SAVED", and the A and B rows on the sheet show the same states at the same offsets (+1.44 s x 371.8 against +1.41 s x 374.1; return/patrol at +1.91 s against +1.88 s). The sheet frames sit a step or two apart; the exact proof is the per-step comparison in `extra.json`. Weak: nothing in the game shows that he was restored mid-Hunt. The proof is the trace, not the picture. The GAME OVER frame is dark, with the hero's white death flash.
- **15 bug.** The sheet shows the problem plainly: frames 98-100 show the ram overlapping a blocking hero with no reaction, and frame 101 shows the hurt flash with the guard arc still up.

## Changes outside code
None. No settings, branches or commits. The temporary `package.json` in the worktree is still untracked and uncommitted.

## Not verified (task 11.1)
- Audio (the "clang" in item 12 was not heard), real-time pacing, other browsers, a real GPU and touch.
- Clip 14 proves equality for this one checkpoint moment (mid-chase, unseen 1.19 s). It does not cover a checkpoint during a bash, slam or live wave. Those are covered only by the Node suite `_dev/enforcer_hunt_checkpoint_examples.mjs`.
