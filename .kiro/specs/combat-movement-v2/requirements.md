# Requirements Document

## Introduction

Chief played Level 1 with the Enforcer on 2026-12-24 and asked for a better combat and movement system. These were his problems:

- after the Enforcer rams the hero, he goes back to walking around "like he never saw you";
- the hero has no way to block, and no way to dodge the ram except running the other way;
- running stops dead, with no slide, no sparks and no transition animations;
- jumps have no sparks;
- the melee is "the same punch over and over".

He said the hero can be regenerated if needed. Chief approved Kiro's proposal on 2026-12-24 ("use these"):

1. **Enforcer phase two (a hunt)** after his ram or contact hits the hero, or after the hero lands a hit on him. It has a chase and three attacks (shield bash, ground slam with a floor shockwave, fast ram), and it ends after 3 s without sight.
2. **Hold I to block** in front, with a 0.15 s perfect block that staggers the Enforcer's ram.
3. **J for an electric dash:** about 4 tiles, passes through enemies and their attacks, free, 0.8 s cooldown, ground only.
4. **Movement feel:** walk speed, sprint speed and jump height do not change. Added: a run-start lean, a skid with heel sparks, take-off sparks and landing sparks.
5. **A 3-hit K combo** (jab, cross, electric uppercut), plus a downward strike in the air.
6. **A new, complete hero pack** generated with PixelLab from the current in-game look. Chief sees the key pose and 3 sample clips before the full set is made.

Every rule below is CONFIRMED by that approval unless it is marked RECOMMENDED. Numbers not stated in the proposal are RECOMMENDED by Kiro and can be tuned in one place.

## Glossary

- **Game**: the OVERCHARGE runtime in `src_scroll/`.
- **Hero**: the player character (`Player` in `src_scroll/player.js`).
- **Enforcer**: the MIOR shield enemy in `src_scroll/enforcer.js` (spec `enforcer-unit`).
- **Enemy**: any entry in `Level.enemies`: Drain, Patrol, Sky Sentry, Wheel Drone or Enforcer.
- **Hit handler**: the single Hero function, `receiveHit`, that every Enemy attack calls instead of calling `stun` and `scatter` directly.
- **Attack hit**: one blow from an Enemy that would stun the Hero. It is a contact, a shield bash, a shockwave, a plasma shot or a laser.
- **Front of the Hero**: the side the Hero faces. An Attack hit comes from the front when its source x is on the Hero's facing side of the Hero's centre, or exactly level with it.
- **Block**: the state in which the Hero holds the block key (I) while standing on ground.
- **Perfect block**: a Block that meets an Attack hit within 0.15 s of the block key being pressed.
- **Dash**: the Hero's electric burst along the ground, started with the dash key (J).
- **Dash immunity**: the time from the start of a Dash until 0.05 s after it ends, during which Attack hits do not affect the Hero.
- **Sprint speed**: the Hero's current top run speed, `PLAYER_SPEED * RUN_MULTIPLIER` = 127.5 px/s.
- **Top ground speed**: the highest horizontal speed the Hero reaches today without a Dash, which is the charge sprint, 150 px/s.
- **Skid**: the short slide when the Hero lets go of the run direction, or presses the opposite direction, while moving at sprint speed or faster.
- **Combo**: the sequence of K presses that play jab, cross and uppercut in order.
- **Combo window**: the 0.4 s after a combo hit's recovery ends, during which the next K press continues the Combo.
- **Air strike**: the K attack used while the Hero is airborne.
- **Grounded Enemy**: a Drain, Patrol, Wheel Drone or Enforcer. It is not a Sky Sentry.
- **Hunt**: the Enforcer's phase two.
- **Hunt range**: the Enforcer's patrol range widened by 192 px on each side.
- **Shockwave**: the floor wave the Enforcer's ground slam sends out.
- **Juice**: the feedback system in `src_scroll/juice.js` (particles, shake, hit-stop), plus the audio it drives.
- **Hero hit**: a combo move, air strike or L bolt from the Hero that reaches an Enemy.
- **Impact effect**: the animated electric hit VFX played where a Hero hit lands.
- **Hero pack**: one complete folder of hero animation frames, listed in `HERO_PACKS` in `src_scroll/hero-sprites.js`.
- **Hero v7 pack**: the new Hero pack, `assets/sprites/hero-v7/`.
- **Current hero look**: the art the Game draws today, which is the `hero-v3` pack with the `hero-gait-v5` walk and run.
- **Checkpoint restore**: `Level.restore()` plus the Hero respawn in `main.js`.
- **Test runner**: `node _dev/run_all.mjs`.
- **Kiro**: the agent building this feature for Chief.
- **Feature**: the full set of code, art, test and document changes made for this spec.
- **Enforcer art**: the Enforcer's sprite frames in `assets/sprites/enforcer/`.
- **Shield bash**, **ground slam**, **fast ram**: the Enforcer's three Hunt attacks (Requirement 11).
- **Stagger** and **Recover**: the Enforcer states defined in the `enforcer-unit` spec. Stagger means guard down for 1.2 s; Recover means standing still with guard up for 0.5 s.

## Requirements

### Requirement 1: One hit handler for every enemy attack

**User Story:** As a player, I want blocking and dashing to work the same against every enemy, so that I can trust them.

#### Acceptance Criteria

1. THE Game SHALL route every Attack hit from every Enemy through the Hit handler.
2. WHEN the Hit handler receives an Attack hit during Dash immunity, THE Hero SHALL take no stun, no knockback and no charge loss, and THE Hit handler SHALL report the hit as dodged.
3. WHEN the Hit handler receives an Attack hit from the Front of the Hero while the Hero is in Block, THE Hero SHALL take no stun and no charge loss, and THE Hit handler SHALL report the hit as blocked or as perfect.
4. WHEN the Hit handler receives any other Attack hit, THE Hero SHALL be stunned, knocked back and scattered exactly as the attacking Enemy did before this feature, and THE Hit handler SHALL report the hit as landed.
5. WHEN an Attack hit is reported as dodged, THE attacking Enemy SHALL NOT start its contact cooldown.
6. WHEN an Attack hit is reported as blocked, perfect or landed, THE attacking Enemy SHALL start its contact cooldown, the same as it does today.

### Requirement 2: Block

**User Story:** As a player, I want to hold a guard against attacks in front of me, so that I can stand my ground against the Enforcer.

#### Acceptance Criteria

1. WHILE the block key (I) is held and the Hero is standing on ground, THE Hero SHALL be in Block.
2. WHILE the Hero is in Block, THE Hero SHALL NOT move sideways, jump, attack, absorb or charge.
3. WHILE the Hero is in Block, WHEN a direction key is pressed, THE Hero SHALL turn to face that direction without moving.
4. WHILE the Hero is in Block, THE Game SHALL draw a crackling electric guard on the Front of the Hero.
5. WHEN a Block stops an Attack hit, THE Hero SHALL be pushed away from the attacker at 120 px/s. (RECOMMENDED number)
6. WHEN a Block stops an Attack hit, THE Juice SHALL show sparks at the guard and play a block sound.
7. IF an Attack hit comes from behind the Hero while the Hero is in Block, THEN THE Hit handler SHALL treat it as landed.
8. WHILE the Hero is airborne, THE Hero SHALL NOT enter Block.
9. WHERE a level sets `abilities.block` to `false`, THE Hero SHALL NOT enter Block.

### Requirement 3: Perfect block

**User Story:** As a player, I want a well-timed block to punish the Enforcer's ram, so that skill gets rewarded.

#### Acceptance Criteria

1. WHEN a Block stops an Attack hit within 0.15 s of the block key being pressed, THE Hit handler SHALL report the hit as perfect.
2. IF the block key is pressed less than 0.3 s after it was last released, THEN THE Hero SHALL NOT be able to make a Perfect block with that press. (RECOMMENDED, stops tap spamming)
3. WHEN a Perfect block stops the Enforcer's ram, THE Enforcer SHALL enter Stagger.
4. WHEN a Block that is not a Perfect block stops the Enforcer's ram, THE Enforcer SHALL end the ram and enter Recover.
5. WHEN a Perfect block happens, THE Juice SHALL show a larger burst of sparks, a 0.06 s hit-stop and a distinct sound.

### Requirement 4: Electric dash

**User Story:** As a player, I want a quick electric dash, so that I can slip through the Enforcer's ram instead of only running away.

#### Acceptance Criteria

1. WHEN the dash key (J) is pressed while the Hero is standing on ground and the dash cooldown is zero, THE Hero SHALL start a Dash in the facing direction.
2. WHERE a direction key is held when the Dash starts, THE Hero SHALL Dash in that direction.
3. WHILE in a Dash, THE Hero SHALL move at 720 px/s for up to 0.18 s, covering up to about 128 px. (RECOMMENDED numbers)
4. WHEN a Dash starts, THE Hero SHALL set a dash cooldown of 0.8 s.
5. WHILE in a Dash, THE Hero SHALL stop at solid tiles, closed gates and crates, the same as when walking.
6. WHILE the Hero is in Dash immunity, THE Hero SHALL pass through Enemies and their attacks without being hit.
7. WHEN the Hero leaves the ground during a Dash, THE Hero SHALL end the Dash and set its horizontal speed to no more than Sprint speed.
8. WHEN the jump key is pressed during a Dash, THE Hero SHALL end the Dash and jump with a horizontal speed of no more than Sprint speed.
9. WHILE the Hero is airborne, THE Hero SHALL NOT start a Dash.
10. WHILE in a Dash, THE Juice SHALL draw an electric spark trail behind the Hero.
11. WHEN a Dash starts, THE Game SHALL play a dash sound.
12. WHERE a level sets `abilities.dash` to `false`, THE Hero SHALL NOT Dash.
13. THE Dash SHALL cost no charge.

### Requirement 5: Movement limits stay as they are

**User Story:** As Chief, I want the new moves to keep every Level 1 route working, so that the level I signed off still plays the same.

#### Acceptance Criteria

1. THE Hero SHALL keep a walk speed of 75 px/s, a Sprint speed of 127.5 px/s and a charge-sprint speed of 150 px/s.
2. THE Hero SHALL keep a maximum normal jump height of 99.17 px and a maximum charge-jump height that is 64 px higher, as measured by the movement harness.
3. WHILE the Hero is airborne, THE Hero SHALL NOT move horizontally faster than the Top ground speed.
4. WHEN the Feature is finished, THE Game SHALL still let the Hero complete every shipped level, as checked by the existing completability and Level 1 suites.

### Requirement 6: Skid

**User Story:** As a player, I want the hero to slide and throw sparks when he stops or turns at full speed, so that the running feels heavy and alive.

#### Acceptance Criteria

1. WHILE the Hero is standing on ground and moving at Sprint speed or faster, WHEN the run direction key is released, THE Hero SHALL enter a Skid.
2. WHILE the Hero is standing on ground and moving at Sprint speed or faster, WHEN the opposite direction key is pressed, THE Hero SHALL enter a Skid and then run the other way.
3. WHILE in a Skid, THE Hero SHALL slow to a stop within 0.4 s, covering 20 to 28 px. (Even braking from 127.5-150 px/s over 24 px takes 0.32-0.38 s.)
4. WHILE in a Skid, THE Hero SHALL keep his centre over the floor he is standing on, stopping at the edge instead of sliding off it.
5. WHILE in a Skid, THE Juice SHALL throw sparks from the Hero's heels at least every 0.04 s.
6. WHEN the Hero stops from walking speed, THE Hero SHALL stop the same way he does today, with no Skid.

### Requirement 7: Motion feedback and transitions

**User Story:** As a player, I want the hero's motion to flow from one move to the next with sparks on take-off and landing, so that it feels fluid and dynamic.

#### Acceptance Criteria

1. WHEN the Hero starts a jump, THE Juice SHALL throw take-off sparks and dust at his feet.
2. WHEN the Hero lands after falling faster than 120 px/s, THE Juice SHALL throw landing sparks scaled to the fall speed.
3. WHEN the Hero starts running from standing still, THE Game SHALL play the run-start animation once before the run loop.
4. WHEN the Hero changes facing while moving on ground, THE Game SHALL play the turn animation.
5. WHEN the Hero lands after falling faster than 220 px/s, THE Game SHALL play the land animation once.
6. THE Game SHALL choose the Hero's animation each frame by one fixed order of priority, so that two moves never fight over the frame.
7. WHEN the Game plays the run-start, turn or land animation, THE Game SHALL leave the Hero's speed and position unchanged.

### Requirement 8: Melee combo

**User Story:** As a player, I want my punches to chain into a combo that ends in a big electric uppercut, so that melee feels varied and powerful.

#### Acceptance Criteria

1. WHEN K is pressed on ground with no Combo in progress, THE Hero SHALL throw a jab.
2. WHEN K is pressed within the Combo window after a jab, THE Hero SHALL throw a cross.
3. WHEN K is pressed within the Combo window after a cross, THE Hero SHALL throw an electric uppercut.
4. WHEN K is pressed after the Combo window has passed, or after an uppercut, THE Hero SHALL start a new Combo with a jab.
5. WHEN K is pressed during a hit's recovery and within 0.15 s of the end of that recovery, THE Hero SHALL throw the next hit as soon as the recovery ends.
6. THE jab, cross and uppercut SHALL have recoveries of 0.22 s, 0.25 s and 0.45 s. (RECOMMENDED numbers)
7. WHEN a jab, cross or uppercut reaches an Enemy within attack range, THE Enemy SHALL take one hit through its existing `hit` function, with the hit's source.
8. WHEN an uppercut lands on a Grounded Enemy and the Enemy does not block it, THE Game SHALL push that Enemy 40 px away from the Hero, stopped by solid tiles, crates, closed gates, ledges and the Enemy's patrol range.
9. WHEN a combo hit connects with an Enemy, THE Juice SHALL show impact sparks, and the uppercut SHALL also add a 0.05 s hit-stop.
10. WHERE a level sets `abilities.melee` to `false`, THE Hero SHALL NOT throw combo hits.

### Requirement 9: Air strike

**User Story:** As a player, I want a melee move in the air, so that jumping into a fight is an option.

#### Acceptance Criteria

1. WHEN K is pressed while the Hero is airborne, THE Hero SHALL perform an Air strike.
2. THE Hero SHALL perform at most one Air strike per airborne period.
3. WHEN an Air strike reaches an Enemy within attack range, THE Enemy SHALL take one hit through its existing `hit` function, with the hit's source.
4. THE Air strike SHALL NOT change the Hero's velocity.

### Requirement 10: Enforcer hunt starts and chases

**User Story:** As a player, I want the Enforcer to come after me once he has hit me or I have hit him, so that he feels like a real threat.

#### Acceptance Criteria

1. WHEN an Enforcer Attack hit is reported as landed, THE Enforcer SHALL enter the Hunt.
2. WHEN the Hero's hit lands on the Enforcer and the Enforcer stays alive, THE Enforcer SHALL enter the Hunt.
3. WHILE in the Hunt, THE Enforcer SHALL show brighter red lights than on patrol.
4. WHILE in the Hunt and not attacking, THE Enforcer SHALL face the Hero and walk toward him at 72 px/s.
5. WHILE in the Hunt, THE Enforcer SHALL stay inside his Hunt range and SHALL NOT walk past a ledge edge or into an Obstacle.
6. WHILE in the Hunt, THE Enforcer SHALL see the Hero when the Hero is alive, within 320 px on either side, with feet within 16 px of the Enforcer's feet, and a clear line between them.
7. WHILE in the Hunt, THE Enforcer's shield SHALL block Front hits exactly as it does on patrol.

### Requirement 11: Enforcer hunt attacks

**User Story:** As a player, I want the Enforcer to mix his attacks, so that I have to read him and choose block, dash or jump.

#### Acceptance Criteria

1. WHILE in the Hunt with his attack cooldown at zero and the Hero seen, WHEN the Hero's centre is within 56 px of his centre, THE Enforcer SHALL start a shield bash.
2. WHILE in the Hunt with his attack cooldown at zero and the Hero seen, WHEN the Hero's centre is between 56 px and 200 px from his centre, THE Enforcer SHALL start a ground slam, unless his last attack was a ground slam, in which case he SHALL start a fast ram.
3. WHILE in the Hunt with his attack cooldown at zero and the Hero seen, WHEN the Hero's centre is more than 200 px from his centre, THE Enforcer SHALL start a fast ram.
4. THE shield bash SHALL be two shoves, each with a 0.25 s wind-up, a 16 px lunge and a hit box reaching 28 px in front of him. Each shove is one Attack hit with 300 px/s knockback.
5. THE ground slam SHALL have a 0.5 s wind-up, then send a Shockwave from his front edge toward the Hero at 240 px/s, for up to 224 px.
6. WHEN the Shockwave reaches a solid tile, crate, closed gate or ledge edge, THE Shockwave SHALL stop.
7. WHEN the Shockwave overlaps the Hero while the Hero is standing on the Enforcer's floor, THE Shockwave SHALL deliver one Attack hit.
8. WHILE the Hero is airborne, THE Shockwave SHALL NOT hit the Hero.
9. THE fast ram SHALL be the existing rush with a 0.4 s wind-up instead of 0.6 s.
10. WHEN a shield bash or ground slam ends, THE Enforcer SHALL enter Recover, unless a Perfect block put him into Stagger.
11. WHEN an attack ends, THE Enforcer SHALL set an attack cooldown of 0.8 s.
12. WHEN the Enforcer starts a hunt attack, THE Juice SHALL play that attack's wind-up sound and glow.

### Requirement 12: Enforcer hunt ends

**User Story:** As a player, I want to be able to escape the Enforcer, so that running away is still a choice.

#### Acceptance Criteria

1. WHILE in the Hunt, WHEN the Enforcer has not seen the Hero for 3 s, THE Enforcer SHALL leave the Hunt and walk back into his patrol range at walk speed.
2. WHEN the Hero dies, THE Enforcer SHALL leave the Hunt.
3. WHEN the Enforcer is back inside his patrol range after a Hunt, THE Enforcer SHALL patrol as before.
4. WHEN the Game takes a checkpoint snapshot, THE Game SHALL save the Enforcer's Hunt state, attack state, timers, last attack and live Shockwaves.
5. WHEN the Game does a Checkpoint restore, THE Enforcer SHALL behave on the following frames exactly as he did after the snapshot was taken, given the same Hero input.

### Requirement 13: Hero state on respawn

**User Story:** As a player, I want a clean start after a respawn, so that a death never leaves me stuck mid-move.

#### Acceptance Criteria

1. WHEN the Hero respawns at a checkpoint, THE Hero SHALL not be in Block, Dash or Skid.
2. WHEN the Hero respawns at a checkpoint, THE Hero SHALL have a dash cooldown of zero and no Combo in progress.

### Requirement 14: New hero pack

**User Story:** As Chief, I want the hero regenerated as one matching set of animations, including the new moves, so that he looks fluid and every clip matches.

#### Acceptance Criteria

1. THE Hero v7 pack SHALL be generated with PixelLab from the Current hero look.
2. WHEN the Hero v7 key pose and its idle, run and skid clips are ready, Kiro SHALL show them to Chief and SHALL NOT generate the rest of the Hero v7 pack until Chief approves them.
3. THE Hero v7 pack SHALL contain these animations: idle, walk, run, run-start, skid, turn, jump, fall, land, duck, ledge-climb, ladder-up, ladder-down, wall-slide, grapple, absorb, discharge, hurt, stunned, death, cast, jab, cross, uppercut, air-strike, dash, block and block-hit.
4. THE Hero v7 pack SHALL use one canvas size and one foot anchor for every frame, with east and west folders, where west is the east art mirrored.
5. THE Game SHALL read each Hero v7 animation's frame count from the pack's own table, not from one shared count.
6. IF a Hero pack has no clip for an animation, THEN THE Game SHALL draw a named stand-in clip from the same pack instead of failing.
7. IF making the Hero v7 pack would take more than 250 PixelLab generations, THEN Kiro SHALL stop and ask Chief before making more.
8. WHEN Chief approves the full Hero v7 pack in the browser, THE Game SHALL use it as the default Hero pack, and switching back to the Current hero look SHALL be a one-line change.

### Requirement 15: Enforcer art for the hunt

**User Story:** As Chief, I want the Enforcer's new slam to have its own animation, so that it reads clearly.

#### Acceptance Criteria

1. THE Enforcer art SHALL gain a ground-slam animation, generated with PixelLab from the approved Enforcer key pose, at the same canvas size and anchor as his other frames.
2. THE Game SHALL draw the shield bash with the existing bash animation, played once per shove.
3. WHILE in the Hunt and walking, THE Game SHALL play the walk animation at 1.6 times its patrol rate.

### Requirement 16: Hit VFX

**User Story:** As a player, I want every hit I land to explode with electric impact effects instead of a red block, so that dealing damage feels dynamic.

Chief, 2026-12-24: "i see a red block when doing damage thats not that dynamic needs to have a vfx". The cause is that the Enforcer loads his `hit` frames only the first time he is hit. Until they arrive, the Game draws its placeholder (a dark box with a red stripe) during the hit. The HP bar is also a flat pink-red strip.

#### Acceptance Criteria

1. WHEN a level loads, THE Game SHALL start loading every animation frame of every Enemy in that level, so that the Enforcer placeholder box is never drawn during play once the frames have loaded.
2. WHEN a Hero hit lands on an Enemy, THE Juice SHALL play an animated electric impact effect at the contact point, scaled by the move: small for jab, cross, air strike and bolt, large for the uppercut.
3. WHEN a Hero hit lands on an Enemy drawn from sprite frames (Enforcer, Sky Sentry, Wheel Drone), THE Game SHALL flash that Enemy's sprite as a white silhouette for 0.08 s.
4. WHEN a Hero hit lands on an Enemy, THE Juice SHALL throw sparks away from the Hero and add a hit-stop of 0.03 s, or 0.05 s for the uppercut.
5. WHEN an Enemy's shield blocks a Hero hit, THE Juice SHALL play a separate shield-clang effect with blue-white sparks at the shield.
6. WHEN an Enemy is defeated, THE Juice SHALL play a larger electric burst at the Enemy's centre.
7. WHEN an Enemy loses HP, THE Game SHALL draw its HP bar with a white segment showing the lost HP that drains away over 0.3 s, and SHALL fade the bar out 1.5 s after the last hit.
8. WHILE an Enemy drawn from sprite frames is alive, THE Game SHALL NOT draw a filled, flat-coloured rectangle in its place as hit feedback.
9. THE impact effect SHALL be made with PixelLab (the VFX tools) or drawn by code, with frames saved under `assets/fx/hit/`.

### Requirement 17: Controls and scope

**User Story:** As Chief, I want the new controls listed and nothing else broken, so that the game stays shippable.

#### Acceptance Criteria

1. THE Game's controls line SHALL list "I BLOCK" and "J DASH" alongside the existing controls.
2. THE Feature SHALL NOT change any file in `src_scroll/levels/`.
3. THE Feature SHALL NOT stage `assets/fixtures/hero-mechanics.json` or `assets.zip`.
4. WHEN the Feature is finished, THE Test runner SHALL report no failures other than those that already fail on the commit the work starts from.
