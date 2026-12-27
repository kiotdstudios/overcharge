# #07 ST. MARSHALL (hospital)
Sections (all fully opaque except crown sky): base_left 64x128, base_bay 128x128 (tile x), base_entry 128x128 (EMERGENCY canopy + red cross),
base_right 64x128, upper_left 64x96, upper_bay 128x96 (tile x,y), upper_right 64x96, upper_identity 128x96 (ST. MARSHALL sign + red cross, replaces an upper_bay), crown 128x64 (tile x). Each has `_lights.png`.
Bays are 128 wide (not 96): the generated window rhythm is 124-128 px, snapped to the 32 grid. Stack: left 64 + bays 128n + entry 128 + right 64.
## Method
PixelLab create_image_pro_flash with recoloured crop pal_hospital as style_image (cover-cropped to canvas so no white padding):
entry 128x128, base row 256x128, upper row 256x96, crown 256x64 (no_background). Entry top 24 rows had white style padding: inpaint_image_pro_flash.
PIL: cut bay at the pier-to-pier period found by column-diff search (bay|bay mean diff ~2.2), 4 cols duplicated in a window pane to reach 128;
end pieces built from pier texture + drain pipe + end-cap shading; pier strips pasted over entry edges; purple glow in entry hue-remapped to blue;
upper_identity sign drawn in PIL with a 5x7 pixel font. Lights = warm amber (hue 15-55, bright) + red/white sign pixels.
QA: magenta pixels 0 on every PNG, no white edge, seams checked.
## Gens: 45 (entry 6, base 9, inpaint 6, upper 9, crown 9, one accidental duplicate inpaint 6 rejected).
## Weak: base_left/right and upper_left/right are plain pier walls (end caps); crown windows are generic; entry edge vs bay has small tonal step.
