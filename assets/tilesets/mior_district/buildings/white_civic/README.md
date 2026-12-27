# white_civic (MIOR Civic Center, 2088 replacement for the old classical City Hall), 39 gens

Method: PixelLab Pro Flash masters (style_image = crops of wg/key/key_a.png sized to fit each canvas), then PIL: cutting, wrap-blend seams, drawn pillars/frames/lettering, auto lights.
- g1 entry (128x128, 6 gens): glass atrium + colonnade + double door. Source of base_entry. Its irregular pillars were removed (reflect-fill) and redrawn on a clean grid; wide white entablature slab drawn in PIL with 'CIVIC CENTER' (hand 5x7 pixel font) + small MIOR winged mark; sill copied from bay.
- g2 (256x128, 9 gens) REJECTED: bay master with baked, irregular pillars.
- g3 (256x128, 9 gens): pillar-free glass atrium wall (white band + LED on top, stone sill). Source of base_bay (cut x83, 8px linear wrap-blend, seam diff minimised), base_left, base_right. Slim 4px white pillars drawn in PIL at a continuous 32px pitch (bay: x=16,48,80; entry: 16,36,92,112; left x=48; right x=16 from its inner edge). End piers (white panels, cyan LED edge, vents) drawn on left/right.
- g4 (256x96, 9 gens): two floors of white-framed glass panes. Panes cropped (lit people, blinds, dark teal, amber) and re-gridded in PIL into upper_bay/upper_left/variants with drawn white mullions (8px, half mullions at tile edges), 12px white spandrel transoms with cyan LED line and a recess shade on each pane.
- g5 (112x76, 6 gens): sunrise skyline display content. Frame, cyan text 'A SAFER TOMORROW', MIOR mark drawn in PIL -> upper_identity (128w). variants/upper_identity_b.png = glitch/flicker frame (tear bands, dimmer, blue ghost, dropped letters).
- crown: drawn in PIL (cap, projecting cornice, cyan LED, frieze with vent slots). roofTop = 20.
Alignment: upper_left over base_left, bays over bays, upper_identity over base_entry (both 128w). upper_right omitted = upper_left flipped horizontally.
Variants (all 96x96, tile xy unless noted): upper_bay_{dark,blinds,desks,mix,blinds2}.png, upper_bay_wide128.png (128x96, goes above base_entry when no screen), upper_identity_b.png.
Lights: *_lights.png derived (amber windows, cyan LED, screen area for identity).
QA: magenta px (hue 280-345, s>0.35, v>0.25) = 0 on every PNG; all facades opaque, only crown has transparent sky; edges are content (no vignette); base_bay and crown seams checked, preview.png assembled (5 wide x 3 upper storeys + base + crown).
Weak spots: bay people/plant silhouettes repeat every 96px (use the pillars rhythm; no baked variants for base_bay); upper panes repeat per tile (use variants); wide128 uses mirror-padded panes; preview crown clipped at the right only because 448 is not a multiple of 96.
