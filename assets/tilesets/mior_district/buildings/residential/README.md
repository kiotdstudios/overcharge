# residential: Brick Apartments (#01)
Sections (all 32px-grid): base_left 64x128, base_bay 96x128 (tile x), base_entry 96x128, base_right 64x128,
upper_left 64x96 (y), upper_bay 96x96 (xy), upper_right 64x96 (y), crown 96x64 (x, transparent sky). 8 sections.
Entry is 96 wide (not 128) so bays/entry share one column grid with the upper band: base = left + n*96 + right, upper = left + n*96 + right.
Method: PixelLab Pro Flash create_image_pro_flash, style_image = recoloured pal_residential crop (downscaled / cropped to fit the canvas), no raw art.
- base master 256x128 (left|door|right), then entry cut (cols 79-175) and right piece composed from window + drain pipe (brick strip removed); graffiti tail beside the door erased with brick copy.
- base_bay 96x128 generated with a crop of the master as style (plain brick edges so it repeats).
- upper master 224x96 (left | bay with iron fire-escape platform, railing, ladder | right with drain pipe), cut into 3.
- base_left re-generated at 64x128 (graffiti tag fully inside the piece) because the master graffiti crossed the cut.
- crown 96x64 no_background (stone coping, brick frieze, dentil cornice), roof empty.
PIL: top/bottom frame rows replaced (generator leaves a 1px dark/white frame line), edge crossfade on both bay tiles (wrap diff 12.5 -> 2.5, 5.4 -> 1.1), base_left colour matched to base_bay brick.
Lights: warm (hue 10-55, sat>.45, val>.62) pixels, opened 2x2 so thin orange trim/graffiti outline is excluded.
QA: all facades alpha 255, crown alpha only above the parapet, magenta (hue 280-345, s>.35, v>.25) = 0 on every PNG.
Gens: 6 jobs (base master 9, bay, upper master, 2 crowns (1 spare, first crown unused), left) ~ 38 gens. Rejects: none regenerated except the left.
Weak: no zig-zag fire-escape stair (platform + ladder only); base_entry left edge is a touch lighter than base_bay.
Preview: preview.png (3 bays x 3 storeys + base + crown).
