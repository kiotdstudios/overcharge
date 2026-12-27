# research (#04 MIOR Research Facility, B3), 30 gens

Method: PixelLab Pro Flash masters with the RECOLOURED mockup crop (pal_research) as style_image, then PIL cutting/assembly.
- r1 (256x128, 9 gens): ground floor, B3 stencil bunker wall | blue-lit secure gate door under hazard-striped canopy with keypad | chain-link fence with razor wire + floodlight. Source of base_left / base_entry / base_right (art placed under a 28-row armour-panel top band, ground strip extended 7 rows).
- r2 (96x128, 6 gens): repeatable fence + armour wall bay with floodlight. Source of base_bay (L/R wrap-blended) and the top band above the master.
- r3 (256x96, 9 gens): upper wall master: edge pilaster, armoured panels, vertical blue light strips, amber slit window, vent louvres, conduits. Cut at pilaster edges into upper_bay (amber window), variants/upper_bay_vent, upper_left (outer pilaster + panel); wrap-blended L/R and top/bottom.
- r4 (128x96, 6 gens): big MIOR logo panel with blue strips (style = logo crop). Left strip mirrored from the right one. upper_identity (128w, sits over base_entry).
- crown: drawn in PIL (parapet teeth, ledge, blue underlight, textured frieze from r3 panel, pilaster with blue strip, base band), transparent sky.
- *_lights.png derived automatically (blue strips, amber windows, floodlights, white logo, red lamp).
Sections (8, cap): base_left base_bay base_entry base_right upper_left upper_bay upper_identity crown. upper_right = upper_left flipped. variants/upper_bay_wide128.png goes above base_entry when no logo.
Rejects: none. QA: magenta px 0 on all PNGs, all opaque except crown sky, tile seams 0 for upper_bay (x,y), base_bay (x), crown (x).
Weak spots: base_left's leftmost 13 px are replicated edge columns (flat); upper bays are a strong repeating rhythm (use variant + lights); research ground is wet-sheen vs slab pavement in base_entry (similar tone).
