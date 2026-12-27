# MIOR factory (#05) - brick factory/warehouse
Method: PixelLab create_image_pro_flash with RECOLOURED style crops (bld/pal_factory.png crops, then own outputs as style), PIL assembly.
- base master 256x128 (left|entry|right cut from it): "brick factory ground floor, MIOR sign over roll-up door, red beacons, amber windows" (9 gens). Sky/roof strip at top removed with inpaint_image_pro_flash (mask rows 0-22).
- base_bay 96x128 generated (padding came out white -> inpainted top/bottom 11 rows). upper_bay 96x96, upper_left 64x96 generated; upper_right = mirrored upper_left + red beacon bracket cut from a 256x96 upper master. crown 96x64 generated no_background.
- upper_stub 32x96 = crop of upper_left (filler so a 128 base_entry can be covered by 96 bay + 32 stub; 128 is not a multiple of 96).
- Lights masks by colour threshold (warm window light, red beacons, MIOR sign letters on entry). Stray pink/magenta-hue halo pixels around beacons recoloured by script.
Tiling: base_bay (x), upper_bay (x,y), upper_left/right/stub (y), crown (x). Seam diffs checked (edge diff ~ neighbour diff).
Gens: about 40. Rejects: none (first take on every piece). Weak spots: all upper bays repeat the same window art (use lights masks to vary); upper_right beacon patch has a faint box edge; factory base_bay has a thin baked ground strip at bottom.
