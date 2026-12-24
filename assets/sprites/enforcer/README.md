# Enforcer sprites

Ground enemy **Enforcer**, from the OVERCHARGE MIOR villain sheet, entry 12 (riot shield, rush, guard drop on impact).
Runtime: `src_scroll/enforcer.js` (`ENFORCER.DRAW_SIZE`, `ENFORCER.FEET_ANCHOR`, `ENFORCER_ANIMS`).

## Source

- Generated with PixelLab. Character `a6f26f9b-5776-47fd-a611-9cd79df44e1e` ("MIOR Enforcer C", key pose candidate 3, approved by Chief).
- `reference.png` is that approved key pose (`keypose_3.png`), 128x128, east-facing. It sits 6 px further left than the animation frames (the crop below), with the same feet row (124).
- Animations: PixelLab `animate_character`, mode `skeleton-v3`, direction `east` only.
- **Generations used: 36** (9 for the key pose, 27 for the animations: 9 clips x 3, including the 2 rejected clips below).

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

Rejected and not shipped: `hit_v1_taking-punch` (job `962dd698-4435-41b7-997d-84d54799e4c6`, the shield vanished) and `death_v1_falling-back-death` (job `3c43c34a-ccc3-4d30-b211-06056d6df766`, the shield vanished and the body floated).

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
