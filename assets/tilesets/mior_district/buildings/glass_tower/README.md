# glass_tower: MIOR Tower (skyline anchor)
Method: PixelLab Pro Flash masters with style key key_a.png (cropped to canvas), then PIL assembly (cuts at fin centres, glass columns removed to hit 64/96 grid, wrap-safe pier mirror, recolor, lights extraction).
- upper_left/bay/right: master f1 (256x96, one storey: slab+cyan LED at the bottom rows, lit office). Cut at fin centres (x68/x172), 4 / 8 glass columns removed. Main sections = lit rooms darkened to blinds (PIL warm->dark teal), one small lit room kept in upper_bay. upper_right = real file, mirrored upper_left.
- variants/: upper_bay_dark, upper_bay_lit, upper_bay_flip, upper_left_lit, upper_right_lit.
- base: master b1 (256x128: left|entry|right cut at 64/192) + b2 (96x128 bay; left 10 cols mirrored from right 10 for x seamless).
- upper_identity: 128x96, white frame + dark plate, MIOR winged chevron emblem taken from office/upper_identity.png and retinted cyan (red tip kept), glow outline; fin half-columns at both edges to join bays.
- crown: drawn in PIL (white cap, flat roof row 14 = roofTop, cyan LED band, sloped glass facet rows, dark glass below). Transparent above the cap.
- spire.png 64x192: hand-drawn in PIL (a PixelLab try was too thin/blobby, rejected). Red aviation light at the tip; cyan ring LEDs. Stand collar bottom on roofTop, centred.
- _lights.png: warm amber + cyan LED pixels auto-extracted, plus manual rows for crown band/spire/emblem.
Gens: 7 jobs (up1 256x192 reject/ref, f1 used, f2 reject, b1, b2, c1 crown reject-redrawn, s1 spire reject-redrawn) ~55 gens.
QA: hue 280-345 check = 0 px; bay|bay x diff 0.0, upper_bay x ~4, crown x ~1.8; alpha 255 on all facades.
Weak spots: crown is flat (not truly stepped/sloped silhouette, kept flat for walkability); same diagonal reflection repeats per bay (use variants flip); upper y join is slab-to-glass by design, not identical rows.
