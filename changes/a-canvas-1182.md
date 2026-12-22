Fixed: Canvas: pressing Delete straight after a Variable Attachment drag, with the pointer still on the new bond, now removes the attachment and keeps the atom it was dragged from, even one left with no other bonds.
Fixed: Canvas: a bond Shift+clicked out of a selection is no longer copied by Copy, Cut or a Ctrl+drag copy, matching Delete, which leaves it in the drawing.
Fixed: Canvas: Copy as CDXML Text, Copy as SVG, the split pane's Insert and Reaction: Arrow and Copy (Ctrl+arrow keys) leave out a bond Shift+clicked out of the selection too, as Copy does.
Fixed: Canvas: Flip, Keeping Configuration on part of a structure placed in 3-D, or drawn with depth, now turns it over about its own middle depth, so it stays on its side of the page beside the atoms bonded to it that stay put, rather than going through to the other side; a flat atom in the part is turned over with it.
Fixed: Canvas: a saved template with a bond order or bond style the drawing doesn't have is now left out when the settings are read, as one with a bad variable attachment already was.
Fixed: Canvas: the bond tool now draws Si and P⁺ with two double bonds straight, as Clean Up does, and both read a charge or mass number typed into an atom's label (P+, ³⁴S), so O=³⁴S=O stays bent.
Fixed: Canvas: turned pictures and shapes now take up the room they show in when arrows find their targets, free space is looked for, schemes are laid out and Auto-Animate Steps frames its steps.
Fixed: Canvas: on a tablet, a palm resting on the screen before the pen touches is now taken back when the pen only hovers, and a palm's two contacts while the pen draws, or a finger already down when it lands or hovers, no longer pan or zoom the drawing.
Fixed: Canvas: an electron-pushing arrow drawn with a swing of the pointer now bends to the side it swung to, measured from the arrow's own line, and is worked out once for each move of the pointer.
Fixed: Canvas: a curved arrow Shift+dragged straight from an existing arrow now bends the usual way, even when it branches from an end of that arrow away from where it was pressed.
Fixed: Design: a sign moved around its atom in a diagram item's structure editor, with nothing else changed, is now kept.
Fixed: Design: a charged ion lying beside a salt that already nets to zero in a diagram item is no longer taken as part of that salt.
Fixed: Canvas: Clean Up now draws a neutral P, As or Sb with two double bonds, or S⁺, bent at 120°, with room for its third bond, instead of straight.
