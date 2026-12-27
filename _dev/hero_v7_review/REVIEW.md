# Hero v7: key pose and 3 sample clips for Chief (task 10.1)

Please answer: **approve these, so the rest of the pack (task 10.2) can be made in this style?**

| File | What it shows |
|---|---|
| `compare_old_vs_new.png` | Left to right: today's in-game idle, the v7 key pose, v7 idle mid-breath, today's in-game run (gait-v5), v7 run, v7 skid |
| `hero-v7_key_pose_4x.png` | The key pose at 4x |
| `hero-v7_idle_east.gif` | Idle, 8 frames at 6 fps, loops |
| `hero-v7_run_east.gif` | Run, 9 frames at 14 fps, loops |
| `hero-v7_skid_east.gif` | Skid, 6 frames at 12 fps, loops (sparks are added by the game, not painted) |
| `old_in-game_run_gait-v5.gif` | Today's run, for comparison |
| `sheet_idle_skid.png`, `sheet_run.png` | All frames side by side; the red line is the foot row |

- Canvas 128 x 128, feet on row 124, west = mirror of east.
- The key pose is today's hero idle frame at its native 128 px, not redrawn, so he looks exactly as he does in the game.
- The skid is posed by hand on a skeleton: leaning back, front heel planted, back knee bent, rear arm thrown out. It is a held slide with a small shake, because the slide lasts about 0.35 s in play.
- PixelLab generations used: 17.2 by receipts (the account counter moved 26.2). Cap for the full pack: 250.
- GIFs are shown 4x on a dark background.

## Task 10.2: the rest of the pack (made after Chief's "Approved, make the rest", 2026-12-24)

All 28 clips now exist in `assets/sprites/hero-v7/` (east and mirrored west). The full browser review is task 10.7.

| File | What it shows |
|---|---|
| `hero-v7_jab_east.gif` | Jab, 6 frames at 24 fps |
| `hero-v7_cross_east.gif` | Cross, 7 frames at 24 fps |
| `hero-v7_uppercut_east.gif` | Electric uppercut, 8 frames at 18 fps |
| `hero-v7_air-strike_east.gif` | Air strike, 5 frames at 18 fps |
| `hero-v7_dash_east.gif` | Dash, 4 frames at 20 fps, loops (the spark trail is drawn by the game) |
| `hero-v7_block_east.gif` | Block, 4 frames at 6 fps, loops |
| `hero-v7_block-hit_east.gif` | Block hit, 5 frames at 16 fps |
| `hero-v7_turn_east.gif` | Turn, 5 frames at 20 fps (from facing west, through the camera, to facing east) |
| `hero-v7_run-start_east.gif` | Run start, 4 frames at 16 fps (the run's first frame follows) |
| `hero-v7_land_east.gif` | Land, 7 frames at 18 fps |
| `sheets_10.2/v7_<state>.png` | Every clip's frames side by side; the red line is the foot row |

- Same pipeline as the samples: PixelLab from today's frames, 128 px, feet on row 124, colours snapped to today's palette.
- PixelLab generations: 66.1 for task 10.2; 92.3 of the 250 cap for the whole pack.
- Known flaws are listed per clip in `assets/sprites/hero-v7/README.md`.
