# corner_store: Quick Stop (#02)
Sections: base_left 64x128 (side door + ATM), base_bay 96x128 (tile x, lit shop window, blue awning), base_entry 96x128 (glass door, OPEN + 24 neon, awning text),
base_right 64x128 (roll-down steel shutter), upper_left 64x96 (AC unit, window; use flipX for the right end, no upper_right to stay at 8 sections),
upper_bay 96x96 (xy), upper_identity 192x96 (QUICK STOP red neon sign box = 2 bays, sits on the storey above the shopfront), crown 96x64 (x).
Method: PixelLab Pro Flash create_image_pro_flash with recoloured pal_corner_store crops as style. Generator left white margins on several outputs
(base master rows 112+, bay top, sign margins), so: bay top + sign margins inpainted (inpaint_image_pro_flash), master top/bottom rebuilt in PIL
(16 rows brick fill on top, bay plinth tail at the bottom so every base piece sits on the same plinth), awning edges extended so base_bay tiles.
QUICK STOP text and the BEER - SNACKS / LOTTERY - ATM awning lines are drawn in PIL (Impact + 3x5 font) so the text is exact.
Upper pieces recoloured brown -> indigo. Magenta/purple strays (posters, neon glow) hue-shifted to red (353) or blue (235): 0 offending px on every PNG.
Lights: warm windows + red neon + cyan neon (OPEN, 24, strips), 2x2-opened.
Gens: ~52 (7 creates, 4 inpaints; 1 create refused for a bad style size, no charge). Weak: base_left side-door is only so-so detailed; base top fill is a flat dark band; shutter graffiti is faint.
