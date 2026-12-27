# #08 RIVERDALE HIGH (school)
Sections: base_left 64x128, base_bay 128x128 (tile x), base_entry 128x128 (RIVERDALE HIGH sign, stone steps, arched doors), base_right 64x128,
upper_left 64x96, upper_bay 128x96 (tile x,y), upper_right 64x96, crown 128x64 (tile x). Each has `_lights.png`. No upper_identity (sign is on the entry).
Bays 128 wide: pilaster period of the generated art is 120 px, 8 brick columns duplicated in the gap to reach 128.
Layout: left | bay... | entry | bay... | right; bay starts at a stone pilaster, left/right end in brick.
## Method
PixelLab create_image_pro_flash with recoloured pal_school crop as style_image: entry 128x128, base row 256x128, upper row 256x96, crown 256x64.
PIL cuts, end-cap shading, stone strips over entry edges, crown beige stone and rust brick patches hue-remapped to slate blue, crown sky rows made transparent,
crown seam chosen by column-diff search. QA: magenta 0, no white edges, seams checked (bay|bay 2.3, u|u 4.8).
## Gens: 33 (entry 6, base 9, upper 9, crown 9).
## Weak: end pieces reuse cut windows; upper brick slightly more saturated indigo than base; entry slightly greyer than bays.
