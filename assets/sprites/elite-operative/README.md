# MIOR Elite Operative (#03)

Reference: Chief's MIOR villain exploration sheet, entry 03. The operative is a separate fast ground enemy, distinct from the shielded Enforcer (#12).

The `source/` sheets were generated for this character from that reference. Final transparent frames are in `idle/` (4), `walk/` (6), `attack/` (6), `dash/` (4), and `death/` (6). Each is a 128 × 128 PNG, aligned to the same feet row (120). West facing mirrors the east-facing art at draw time. The game draws each frame at 84 × 84 with nearest-neighbor scaling.

Builder places this enemy through the Enemies palette or `+ Elite Operative`. It has 3 HP, telegraphs a dash and blade strike, and drops 2 charge on defeat. Level designers can change patrol bounds, speed, and facing in Builder. No authored level was changed as part of this asset.
