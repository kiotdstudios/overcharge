# Requirements Document

## Introduction

The Enforcer is a new ground enemy for OVERCHARGE, taken from entry 12 ("Enforcer, brute unit with heavy armor") of the MIOR villain exploration sheet. He is a slow, heavily armored MIOR unit carrying a large riot shield. His shield blocks hits to his front. When he sees the player on his floor, he winds up and rushes forward. If the rush slams into a wall, ledge edge, crate or closed gate, he staggers with his guard down. That stagger is the main opening to hit him; the other is to get behind him.

This spec covers three things: the Enforcer in the game runtime (`src_scroll/`), his art (generated with PixelLab from the sheet), and placing him in the Builder (`editor/`). Chief approved the v1 rules on 2026-12-24:

- shield blocks front hits, back hits land;
- 4 HP, drops 3 charge when defeated;
- wind-up 0.6 s, rush, 1.2 s stagger on an obstacle;
- contact stun with a bigger knockback;
- PixelLab art, about 40-70 generations;
- Builder palette only, with no level file edits.

Status labels used in this document: every rule below is CONFIRMED by Chief's approval of the v1 proposal, except Requirement 6.5 (turn after a back hit), which is RECOMMENDED by Kiro and needs Chief's yes before it ships.

## Glossary

- **Enforcer**: the new enemy type, stored in level JSON as an entry in `enemies` with `type: "enforcer"`.
- **Game**: the OVERCHARGE runtime in `src_scroll/` (level loading, update, draw, checkpoints).
- **Builder**: the OVERCHARGE level editor in `editor/` (palette, placement, inspector, save and load).
- **Player**: the hero controlled by the person playing.
- **Facing**: the Enforcer's direction, `+1` (east) or `-1` (west). His shield is on his facing side.
- **Front hit**: a hit that reaches the Enforcer from his facing side. For melee this means the Player's centre is on the facing side of the Enforcer's centre, or exactly level with it. For a bolt it means the bolt travels against the Enforcer's Facing. A bolt with no horizontal speed is judged by the bolt's position, the same way as melee.
- **Back hit**: any hit that is not a Front hit.
- **Patrol range**: the horizontal span between `patrolLeft` and `patrolRight` (world pixels) in which the Enforcer walks.
- **Sight box**: the area in front of the Enforcer where he can see the Player. The Player's centre must be 192 px or less ahead of the Enforcer's centre on his facing side, the two sets of feet must be within 16 px of each other vertically, and the line between their chests must not be blocked.
- **Obstacle**: a solid tile, a crate or a closed gate directly ahead, or a ledge edge, meaning the next step ahead has no ground under it.
- **Wind-up**: the 0.6 s state in which the Enforcer stands still, faces the Player and glows red before a Rush.
- **Rush**: the state in which the Enforcer moves forward at rush speed.
- **Stagger**: the 1.2 s state after a Rush ends on an Obstacle. In this state the shield is down and every hit lands.
- **Recover**: the 0.5 s state after a Rush ends without an Obstacle. In this state the shield is up and he stands still.
- **Rush cooldown**: the 1.0 s after Stagger or Recover during which a new Wind-up cannot start.
- **Charge pickup**: the existing 1-unit `ChargePickup` object that the Player collects to gain charge.
- **Checkpoint snapshot**: the level state saved by `Level.snapshot()` and put back by `Level.restore()` when the Player respawns.
- **Manifest**: `assets/ASSET_MANIFEST.json`, the list of assets that the Builder palette reads.
- **Test level**: a level used only for checking the Enforcer. It is either built in memory by a test or loaded through the Builder's test path. It is never a file in `src_scroll/levels/`.
- **Enforcer art**: the Enforcer's sprite frames and their Manifest entry.
- **Enforcer feature**: the full set of code, art, test and document changes made for this spec.
- **Kiro**: the agent building this feature for Chief.
- **Test runner**: `node _dev/run_all.mjs`, which runs every test suite in `_dev/`.

## Requirements

### Requirement 1: Level data and loading

**User Story:** As Chief, I want the Enforcer to be stored like the other enemies, so that levels load him without changes to the level format.

#### Acceptance Criteria

1. WHEN a level's `enemies` array contains an entry with `type: "enforcer"`, THE Game SHALL create an Enforcer from that entry's `x`, `y`, `patrolLeft`, `patrolRight` and `speed` fields.
2. IF an Enforcer entry has no `speed` field, THEN THE Game SHALL use a walk speed of 45 px/s.
3. IF an Enforcer entry has no `facing` field, THEN THE Game SHALL start the Enforcer with a Facing of `+1`.
4. WHERE an Enforcer entry has a `facing` field of `-1` or `+1`, THE Game SHALL start the Enforcer with that Facing.
5. THE Game SHALL give every Enforcer a collision box of 30 px wide by 46 px tall, with `x` and `y` as its top-left corner.
6. THE Game SHALL load enemy entries of every other type exactly as it did before this feature.
7. IF an Enforcer entry has a `facing` value other than `-1` or `+1`, THEN THE Game SHALL use `-1` for a negative value and `+1` for any other value.

### Requirement 2: Patrol

**User Story:** As a player, I want the Enforcer to walk a predictable beat, so that I can read his route and plan around it.

#### Acceptance Criteria

1. WHILE the Enforcer is patrolling, THE Enforcer SHALL walk in his Facing direction at his walk speed.
2. WHEN a patrol step would take the Enforcer's collision box outside his Patrol range, THE Enforcer SHALL turn around instead of taking the step.
3. WHEN a patrol step would meet an Obstacle, THE Enforcer SHALL turn around instead of taking the step.
4. THE Enforcer SHALL fall under the Game's gravity and land on solid tiles, the same as the Wheel Drone does.
5. WHILE the Enforcer is standing on ground, THE Enforcer SHALL NOT walk or rush past a ledge edge.

### Requirement 3: Seeing the Player

**User Story:** As a player, I want the Enforcer to notice me only in front of him and on his floor, so that sneaking up behind him or staying above him is a real choice.

#### Acceptance Criteria

1. WHILE the Player is alive and the Player's centre is inside the Enforcer's Sight box, THE Enforcer SHALL treat the Player as seen.
2. WHILE the Player is outside the Enforcer's Sight box, THE Enforcer SHALL treat the Player as not seen.
3. IF the Player is dead, THEN THE Enforcer SHALL treat the Player as not seen.
4. IF a solid tile, a crate or a closed gate lies on the line between the Enforcer's chest and the Player's chest, THEN THE Enforcer SHALL treat the Player as not seen.

### Requirement 4: Wind-up

**User Story:** As a player, I want a clear warning before the Enforcer rushes, so that I can dodge or bait him into a wall.

#### Acceptance Criteria

1. WHEN the Enforcer sees the Player while patrolling and his Rush cooldown is zero, THE Enforcer SHALL enter Wind-up.
2. WHILE in Wind-up, THE Enforcer SHALL stand still.
3. WHEN the Enforcer enters Wind-up, THE Enforcer SHALL set his Facing toward the Player.
4. WHILE in Wind-up, THE Enforcer SHALL show a pulsing red glow on his body.
5. WHEN the Enforcer enters Wind-up, THE Game SHALL play a wind-up sound.
6. WHEN 0.6 s of Wind-up has passed, THE Enforcer SHALL enter Rush in his current Facing direction.

### Requirement 5: Rush, Stagger and Recover

**User Story:** As a player, I want the Enforcer's rush to be dangerous but punishable, so that baiting him into a wall is the clever way to beat him.

#### Acceptance Criteria

1. WHILE in Rush, THE Enforcer SHALL move in his Facing direction at 260 px/s.
2. WHEN a Rush step would meet an Obstacle, THE Enforcer SHALL stop in front of the Obstacle and enter Stagger.
3. WHEN the Enforcer enters Stagger, THE Game SHALL play an impact sound and show an impact effect at the Enforcer's front.
4. WHEN the Rush touches the Player, THE Enforcer SHALL end the Rush and enter Recover.
5. WHEN a Rush has covered 256 px, THE Enforcer SHALL end the Rush and enter Recover.
6. WHEN a Rush step would take the Enforcer's collision box outside his Patrol range, THE Enforcer SHALL end the Rush at the edge of his Patrol range and enter Recover.
7. WHEN 1.2 s of Stagger has passed, THE Enforcer SHALL return to patrolling with a Rush cooldown of 1.0 s.
8. WHEN 0.5 s of Recover has passed, THE Enforcer SHALL return to patrolling with a Rush cooldown of 1.0 s.
9. WHILE in Stagger or Recover, THE Enforcer SHALL stand still.

### Requirement 6: Shield

**User Story:** As a player, I want the shield to stop hits to his face, so that the fight asks me to get behind him or catch him staggered.

#### Acceptance Criteria

1. WHILE the Enforcer is not in Stagger, WHEN the Enforcer takes a Front hit from K melee or an L bolt, THE Enforcer SHALL block the hit and keep his HP unchanged.
2. WHEN the Enforcer takes a Back hit, THE Enforcer SHALL lose 1 HP.
3. WHILE the Enforcer is in Stagger, WHEN the Enforcer takes any hit, THE Enforcer SHALL lose 1 HP.
4. WHEN the Enforcer blocks a hit, THE Game SHALL show a spark at the shield and play a block sound.
5. WHILE the Enforcer is patrolling, WHEN a Back hit lands and the Enforcer stays alive, THE Enforcer SHALL turn to face the hit's source 0.3 s later. (RECOMMENDED, needs Chief's yes.)
6. WHEN an L bolt is blocked, THE Game SHALL remove that bolt.
7. IF a hit reaches the Enforcer with no source information, THEN THE Enforcer SHALL treat it as a Back hit.

### Requirement 7: Health and defeat

**User Story:** As a player, I want the Enforcer to take several hits and pay out charge when he goes down, so that beating him is worth it.

#### Acceptance Criteria

1. THE Enforcer SHALL start with 4 HP.
2. WHEN the Enforcer loses HP, THE Enforcer SHALL flash for 0.25 s.
3. WHEN the Enforcer's HP reaches 0, THE Enforcer SHALL stop counting as alive.
4. WHEN the Enforcer's HP reaches 0, THE Game SHALL create exactly 3 Charge pickups at the Enforcer's centre.
5. WHEN the Enforcer's HP reaches 0, THE Game SHALL play the death animation once and then stop drawing the Enforcer.
6. WHILE the Enforcer is not alive, THE Enforcer SHALL ignore hits and SHALL NOT stun the Player.
7. THE Enforcer SHALL NOT let his HP go below 0.
8. WHILE the Enforcer has less than 4 HP and is alive, THE Game SHALL draw an HP bar above him, the same as the other enemies have.

### Requirement 8: Contact with the Player

**User Story:** As a player, I want touching the Enforcer to hurt more than touching a drone, so that his size and shield feel heavy.

#### Acceptance Criteria

1. WHILE the Enforcer is alive and his contact cooldown is zero, WHEN his collision box overlaps the Player's box, THE Enforcer SHALL stun the Player for the Game's standard stun time.
2. WHEN the Enforcer stuns the Player, THE Enforcer SHALL push the Player away from the Enforcer's centre at 420 px/s.
3. WHEN the Enforcer stuns the Player, THE Game SHALL scatter the Player's charge the same way as the other enemies do.
4. WHEN the Enforcer stuns the Player, THE Enforcer SHALL start a contact cooldown equal to the Game's standard stun cooldown.
5. WHEN the Enforcer stuns the Player, THE Game SHALL show the shield bash animation.

### Requirement 9: Checkpoints

**User Story:** As a player, I want a respawn to put the Enforcer back exactly as he was at the checkpoint, so that dying never leaves him in a broken or unfair state.

#### Acceptance Criteria

1. WHEN the Game takes a Checkpoint snapshot, THE Game SHALL save every Enforcer's position, vertical speed, Facing, HP, alive flag, current state, time spent in that state, Rush distance covered, Rush cooldown, contact cooldown, pending turn and death animation time.
2. WHEN the Game restores a Checkpoint snapshot, THE Game SHALL put every saved Enforcer value back.
3. WHEN the Game restores a Checkpoint snapshot, THE Enforcer SHALL behave on the following frames exactly as he did on the frames after the snapshot was taken, given the same Player input.

### Requirement 10: Art

**User Story:** As Chief, I want the Enforcer to look like entry 12 on the MIOR sheet, so that he matches the villain concept.

#### Acceptance Criteria

1. THE Enforcer art SHALL be generated with PixelLab from entry 12 of the MIOR villain sheet: dark grey and black heavy armor, red lights, and a large rectangular riot shield with the MIOR mark.
2. THE Enforcer art SHALL contain these animations facing east: idle, walk, wind-up, rush, shield bash, hit and death.
3. THE Game SHALL draw west-facing Enforcer frames by mirroring the east-facing frames.
4. THE Enforcer art SHALL be stored as `assets/sprites/enforcer/<animation>/frame_NNN.png`, with one size for every frame.
5. THE Game SHALL draw the Enforcer's art with his feet on the bottom of his collision box.
6. IF an Enforcer art frame has not loaded, THEN THE Game SHALL draw a placeholder box in the Enforcer's place instead of failing.
7. IF making the art would take more than 100 PixelLab generations, THEN Kiro SHALL stop and ask Chief before making more.
8. THE Game SHALL draw the Stagger state with the hit animation held on its last frame.

### Requirement 11: Builder placement

**User Story:** As Chief, I want to place an Enforcer from the Builder's enemy palette, so that I can put him into any level myself.

#### Acceptance Criteria

1. THE Manifest SHALL contain an `enemy` category entry named "Enforcer" with `spawnsKind: "enforcer"` and a bounding box of 30 by 46.
2. THE Builder SHALL show a "+ Enforcer" button in the enemy spawn buttons, next to "+ Wheel Drone".
3. WHEN Chief clicks the Enforcer palette entry or the "+ Enforcer" button and then clicks the level, THE Builder SHALL add an enemy entry with `type: "enforcer"`, its `x` snapped to the grid, its `y` set so his feet rest on the ground below the click, and a Patrol range of 64 px either side of his box.
4. WHEN the Builder adds an Enforcer, THE Builder SHALL record the change so that undo removes it and redo adds it back.
5. THE Builder SHALL draw each placed Enforcer with his first idle frame, his Patrol range line and the label "ENFORCER".
6. THE Builder SHALL use a 30 by 46 selection box for an Enforcer.
7. WHEN Chief saves a level containing an Enforcer and loads it again, THE Builder SHALL keep the Enforcer's `type`, `x`, `y`, `patrolLeft`, `patrolRight`, `speed` and `facing` fields unchanged.
8. WHEN a level containing an Enforcer is play-tested from the Builder, THE Game SHALL run the Enforcer with the rules in Requirements 2 to 9.
9. WHEN Chief selects a placed Enforcer, THE Builder SHALL show a `facing` field in the inspector, alongside the patrol range and speed fields.
10. WHEN the Builder adds an Enforcer, THE Builder SHALL set its `facing` to `1` and its `speed` to `45`.

### Requirement 12: Scope and safety

**User Story:** As Chief, I want this feature added without touching my levels or breaking what already works, so that Level 1 stays exactly as I signed it off.

#### Acceptance Criteria

1. THE Enforcer feature SHALL NOT change any file in `src_scroll/levels/`.
2. THE Enforcer feature SHALL NOT change the behaviour of the Drain, Patrol, Sky Sentry or Wheel Drone enemies.
3. WHEN the Enforcer feature is finished, THE Test runner SHALL report 0 failed.
4. THE Enforcer feature SHALL NOT stage `assets/fixtures/hero-mechanics.json` or `assets.zip`.
