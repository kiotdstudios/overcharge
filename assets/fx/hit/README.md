# Hit VFX (`assets/fx/hit/`)

Electric hit effects for Hero hits (spec `combat-movement-v2`, Requirement 16, design "Hit VFX (Req 16)").
They replace the flat red placeholder box Chief saw when doing damage.

| Effect | Used for | Canvas | Frames | fps | Length |
|---|---|---|---|---|---|
| `impact-small` | jab, cross, air strike, bolt landing on an Enemy | 48x48 | 9 (`frame_000`-`frame_008`) | 18 | 0.50 s |
| `impact-large` | uppercut landing on an Enemy | 96x96 | 9 (`frame_000`-`frame_008`) | 18 | 0.50 s |
| `clang` | an Enemy's shield blocks a Hero hit | 64x64 | 8 (`frame_000`-`frame_007`) | 18 | 0.44 s |
| `defeat` | an Enemy is defeated (drawn at the Enemy centre) | 128x128 | 9 (`frame_000`-`frame_008`) | 16 | 0.56 s |

## Format

- Files: `<name>/frame_NNN.png`, numbered from `000`, RGBA, fully transparent background.
- Alpha is binary (every pixel is either alpha 0 or alpha 255), so the frames stay crisp with `imageSmoothingEnabled = false`.
- Every frame of one effect has the same canvas size. The effect centre (the hit point) is the canvas centre: (24, 24), (48, 48), (32, 32) and (64, 64). Draw each frame centred on the contact point.
- All frames are one-shot. The engine should remove the effect after its last frame.
- `clang/frame_007.png` is intentionally empty (the sparks have died out). It is a 56 ms blank tail; the loader can count it or stop at `frame_006`.
- `clang` sparks spray up and to the right. Juice flips it horizontally (`flip: true`) when the Hero is on the left of the shield, so the sparks glance back off the shield face toward him (unflipped, they already spray toward a Hero on the right).

## Palette

Matches the existing electric art (`assets/sprites/electric-bolt/`, `assets/sprites/energy-arrival/`):

| Hex | Role |
|---|---|
| `#FFFFFF` | white-hot core |
| `#9FF6FF` | pale cyan |
| `#38B6FF` | cyan |
| `#4A5CF0` | electric blue |
| `#3A1F8F` | violet edge (cooling bolts) |
| `#1A0802` | 1 px dark outline (from PixelLab's renderer) |

`clang` adds steel tones for the metallic star: `#5A6E8C`, `#9FB4CC`, `#C8F4FF`. The other three effects use only the six colours above.

## Source

Made with PixelLab `vfx_workbench` (tuned parts, recoloured, resized and retimed; no AI image generation).
Each effect is saved in Chief's PixelLab "My effects" and can be reopened with sliders:

| Effect | Parts | PixelLab effect id |
|---|---|---|
| `impact-small` | `flash_burst` x0.55 + `zap_hit` x0.7 | `bbe34b45-3c29-44ee-bdc1-768dd2b833d2` |
| `impact-large` | `flash_burst` x1.0 + `zap_hit` x1.15 (sparks 1.6, thickness 1.3) + `spark_burst` x1.1 | `6d7cff45-80c0-401a-b265-e56a74490216` |
| `clang` | `hit_star` x1.25 (steel ramp) + `flash_burst` x0.49 + `sparks_shower` x0.57 | `0510070a-699f-4bab-9022-74407ba8ec87` |
| `defeat` | `flash_burst` x1.7 + `zap_hit` x1.47 (sparks 2.2, thickness 1.4) + `spark_burst` x1.5 + a second `flash_burst` x2.6 (ring and rays only, from 0.12 s) | `266e5194-1a15-44bf-9a32-726a79554ff4` |

Edit link: `https://pixellab.ai/create-vfx?effect=<id>`.

The PixelLab export is a spritesheet PNG plus JSON; the frames here were cut from it 1:1 with no rescaling or recolouring.

## Generation count

`vfx_workbench` is free and renders the effect itself (it does not call an AI generator), so these effects used **0 PixelLab generations** toward the 250-generation hero-pack budget (Requirement 14.7). 4 exports were made, one per effect.
