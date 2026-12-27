# white_research (MIOR Research Campus), ~65 gens (11 PixelLab jobs, cost estimated from sizes)

Method: PixelLab Pro Flash masters with a native-pixel crop of the shared style key (key_a.png) as style_image, then PIL cut/assembly.
- b1 (256x128): ground floor strip wall | glass airlock entry with scanner gate and MIOR LABS sign | slot-window wall. Source of base_entry (x47..175), base_right (x175..239), base_left (left wall, B-07 text erased, padded to 64) and the plinth rows (y93..127) reused by base_bay.
- b2b (96x128): white panel wall bay with long cyan slit + B-07 + vent. base_bay = wall rows 0..92, 11 plain columns inserted so the panel period is 96, top 10 rows replaced by white wall cap, plinth swapped to the b1 plinth so all base pieces share one ground line. (b2a = rejected alt, plain top rail.)
- ub (96x96) upper_bay: one storey, cyan slab line, spandrel vent, two slot windows (cyan lab with scientists + amber). Re-spliced so the tile seam falls in a pillar (windows never cut). ul (64x96) upper_left: rounded corner pier with vertical cyan LED, rolled 12px so slab lines align with upper_bay, pier cap rows repaired.
- lg (128x96) upper_identity: generated empty backlit glass logo wall frame; glass tinted teal-cyan so the white emblem reads; emblem + MIOR wordmark lifted from office/upper_identity (white pixels only) with a dark-blue outline, small red accent LED on top.
- variants (edit_image_pro_flash on upper_bay): dark, blinds, botany (green plants), holo (cyan displays).
- crown: drawn in PIL (cap, panels, cyan line, vents), roofTop 20.
- Whites tone-shifted slightly on upper pieces to match base whites. Lights files derived by colour (cyan LED, amber, lit cyan glass; logo glass+emblem+red).
QA: magenta px (hue 280-345, s>.35, v>.25) = 0 on every PNG; all facades opaque, crown sky transparent; no vignette frames; seams land on panel seam / pillar lines by design.
Rejects: b2a (alt bay), first bay duplicate. Weak spots: upper_bay is one repeated window pair (use 4 variants); base_left lost its second panel seam; upper_left window is a small slit (corner piece); crown is graphic rather than organic; logo glass is mid-cyan rather than very pale.
work/ holds masters and scripts.
