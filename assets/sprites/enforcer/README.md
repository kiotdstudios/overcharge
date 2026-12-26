# Enforcer sprites

Ground enemy **Enforcer**, from the OVERCHARGE MIOR villain sheet, entry 12 (riot shield, rush, guard drop on impact).
Runtime: `src_scroll/enforcer.js` (`ENFORCER.DRAW_SIZE`, `ENFORCER.FEET_ANCHOR`, `ENFORCER_ANIMS`).

## Source

- Generated with PixelLab. Character `a6f26f9b-5776-47fd-a611-9cd79df44e1e` ("MIOR Enforcer C", key pose candidate 3, approved by Chief).
- `reference.png` is that approved key pose (`keypose_3.png`), 128x128, east-facing. It sits 6 px further left than the animation frames (the crop below), with the same feet row (124).
- Animations: PixelLab `animate_character`, mode `skeleton-v3`, direction `east` only.
- **Generations used: 45** (9 for the key pose, 27 for the first 9 clips at 3 each including the 2 rejected clips below, and 9 for the ground slam: 3 attempts at 3 each, see "Ground slam").

## Frames

All frames are 128x128 PNG, fully transparent background, no semi-transparent pixels, **east-facing only**.
West is drawn by mirroring at draw time (`ctx.scale(-1, 1)` around the foot point), so the two facings cannot drift apart.
Names are `<animation>/frame_000.png`, `frame_001.png`, ... (3 digits).

| Animation | Frames | fps | Loop | Plays for | PixelLab job id | Notes |
|---|---|---|---|---|---|---|
| idle | 4 | 6 | yes | 0.67 s cycle | `e2f8f165-11e0-43ed-a1fd-3477cb671c60` | template breathing-idle |
| walk | 6 | 8 | yes | 0.75 s cycle | `19bf174d-6273-4f9d-a150-ce0a8ae8feed` | template walking (stride 0.8, arm swing 0.3). Planted foot travels about 7 px per frame in the 128 frame, about 5.7 px on screen, so 8 fps is about 45 px/s. f003 is close to the key pose and a little crisper. |
| windup | 8 | 13 | no | 0.62 s | `cfa53b10-4ae8-44bc-8778-27efad6dc330` | crouch behind the shield. f004-f007 are identical (hold). The red glow is drawn in code. |
| rush | 8 | 14 | yes | 0.57 s cycle | `f9f8344b-0b3a-46f1-b23f-6e6829b3c9e7` | charge with the shield held forward. Feet leave the floor by up to 8 px (bottom row 117-125). |
| bash | 8 | 27 | no | 0.30 s | `a2b0d795-5bb0-48ae-8166-5bc62a5a3d8f` | shield bash. f003 reaches x=126. |
| hit | 6 | 16 | no | 0.375 s | `62f1b65f-9da1-4bd8-9cbc-53934f19b6f7` | recoil, step back, off-balance hold. The last frame is held during stagger. |
| death | 8 | 10 | no | 0.80 s | `3611483c-a1d8-44c4-af31-8376e9a7ee52` | slump to the knees, head down, shield kept. f003-f007 hold. Kneeling bottom row is 120. |
| slam | 9 | 14 | no | 0.64 s | `438daa11-a3c4-4c6c-930c-2f01aa768e29` | ground slam for the Hunt (combat-movement-v2 Req 15.1). See "Ground slam" below. |

Rejected and not shipped: `hit_v1_taking-punch` (job `962dd698-4435-41b7-997d-84d54799e4c6`, the shield vanished) and `death_v1_falling-back-death` (job `3c43c34a-ccc3-4d30-b211-06056d6df766`, the shield vanished and the body floated).

## Ground slam

PixelLab animation `enforcer_slam_v3` (group `a1ce19aa-d6f2-4f52-8f65-e2622edc8363`), `skeleton-v3` with hand-written poses, 10 raw frames, east only.
No ground, dust or Shockwave is painted; the Shockwave is drawn by code.

| Frame | Raw frame | Pose |
|---|---|---|
| f000-f001 | 0, 1 | anticipation: leans back, shield tipped up and back to head height |
| f002 | 3 | downswing, shield coming down in front |
| f003-f004 | 4, 5 | impact: deep crouch, head down, shield bottom edge on the floor. f004 repeats f003 (hold) |
| f005-f008 | 6, 7, 8, 9 | rises back toward the guard stance |

- At 14 fps the shield meets the floor at 3/14 = 0.21 s after the clip starts, and the clip ends at 0.64 s.
- Raw frame 2 (the top of the raise) was dropped: its shield rose 2 px above the 128 crop, and cutting it would clip the shield.
- Lowest opaque row is 124 in all 9 frames and the planted foot spans x 56-68 in every frame, the same as idle f000. So the feet stay on the floor line and do not drift.
- Palette: 0 to 4 opaque px per frame (at most 0.1 %) use a colour not found in the shipped frames. There are no semi-transparent pixels.

Rejected and not shipped:

| Attempt | Job id | Why |
|---|---|---|
| `enforcer_slam` (move `cast_down`, 8 frames) | `2e382214-7d12-4921-8cda-c02c331c43d1` | Best motion (shield raised fully overhead), but it does not fit the 128 frame: up to 1300 opaque px above the crop and 140 px past its right edge. |
| `enforcer_slam_v2` (poses, 10 frames) | `89071a67-60db-4271-a405-cc6a59177aa8` | Fits, but the raise and the crouch are too small to read as a heavy slam. |

The 128 frame with the feet on row 124 leaves 6 px above the idle helmet (top row 6; the slam's f001 shield already reaches row 1), so an overhead raise cannot fit without a larger canvas or a new anchor. The shipped clip raises the shield to head height instead.

## Drawn in code over the frames
- Hunt glow (combat-movement-v2 Req 10.3): an additive red glow on the visor while he hunts. Its position per frame is `ENFORCER_VISOR` in `src_scroll/enforcer.js`, the centre of the largest red blob in each PNG. **Re-measure that table if any clip is regenerated.**
- The Shockwave and the wind-up glow have no art; both are drawn by code.
## How the frames were cropped

PixelLab `skeleton-v3` returns 176x176 frames: the 128 character padded 24 px on each side.
Every frame was cropped to 128x128 at **(x=30, y=24)** of the 176 frame. The same crop is used for every animation, and no opaque pixel was cut.
The frames here are byte-identical copies of those crops.

## Anchor and size

- Lowest opaque row: idle 124 in all 4 frames, walk 125 in f000-f002 and 124 in f003-f005. The deepest row across idle and walk is 125.
- `FEET_ANCHOR = (125 + 1) / 128 = 0.984375`. The bottom edge of row 125 sits on the floor line. Idle frames float 1 source px (0.8 screen px), and no frame sinks into the floor.
- `DRAW_SIZE = 104`: the 128 frame is drawn into a 104 px square, a scale of 0.8125.
  - The hero (hero-v6 idle) is 105 rows tall in a 128 canvas, drawn at `HERO_SIZE` 80, so about 65.6 px on screen.
  - The Enforcer's idle is 119-121 rows tall, so about 97-98 px on screen. That is 1.49x the hero.
- Visible width: the idle bounding box is 65-67 px in the frame (shield included), about 53-54 px on screen. That is about 1.8x the 30 px collision box. The shield sticks out on the facing side.
- The collision box is 30x46, and the visible body is about 98 px tall. That is the same ratio as the hero, whose box is 20x30 and who is about 65 px visible.

The body centre sits about 2 source px east of the frame centre (idle x 34-98).
