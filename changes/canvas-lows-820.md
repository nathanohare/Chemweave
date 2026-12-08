Fixed: Canvas: restyling a drawing that has a bond between two atoms drawn on top of each other no longer moves its atoms to nowhere.
Fixed: Canvas: clicking or hovering the middle of a bond longer than 200 pt now finds the bond.
Fixed: Canvas: an OS/2 bitmap picture now gets its real width and height.
Fixed: Canvas: locked structures lock again when an Alt+click press is taken away or turns into a pinch.
Fixed: Canvas: a link in text covered by a shape put in front of it no longer opens when the shape is clicked.
Fixed: Canvas: Tab in the last cell of a table whose last cell is merged down to the bottom row adds a row without an error.
Fixed: Canvas: typing in the label of a charged carbon no longer shows a stray charge beside it.
Fixed: Canvas: changing part of a structure with a gradient, glow or soft-edge highlight repaints the whole highlight, with no seams.
Fixed: Animation: Map Atoms and the animation read a label for the number of bonds it has, so a CO with two bonds no longer pairs as the same group as one with three.
Fixed: Canvas: a curved arrow that puts a carbon of an aromatic ring past its octet now gives one message instead of two.
Fixed: Canvas: Check Arrows and Draw Next Intermediate now stop when a step would bond the silicon of an aromatic ring to four atoms.
Fixed: Canvas: in Draw Next Intermediate, an atom drawn with both bar and dot lone pairs keeps the pairs the arrows did not start at.
Fixed: Canvas: in Draw Next Intermediate, a lone pair stuck to a bond stays stuck when its structure is turned.
Fixed: Canvas: a singlet carbene's lone pair drawn as a bar counts as its pair, so no extra dots are drawn.
Fixed: Canvas: Contract Label removes lone pairs drawn as bars along with the atoms of the group.
Fixed: Canvas: the message about an aromatic ring atom with too many neighbors now says it counts hydrogens.
Fixed: Canvas: the Double Bond key turns a double bond with a dashed or bold second line into a plain double bond.
Fixed: Canvas: Flip Arrow Bend on a curved arrow stuck to atoms stays flipped when the drawing changes.
Fixed: Canvas: text typed beside an arrow uses the arrow text font when captions have a font of their own.
Fixed: Canvas: an arrow Shift+dragged from another arrow still branches from it when Shift is released before the mouse button.
Fixed: Energy Diagram: the Transition State button takes out a ‡ that has text after it, instead of adding a second one.
Fixed: Energy Diagram: deleting a row or pathway in the Bulk Table counts as a change, so clicking outside the window asks before discarding it, and the delete buttons have names for screen readers.
Fixed: Energy Diagram: the barrier and span labels name the quantity on the axis (ΔH or E), not always ΔG.
Fixed: Format Background: removing a gradient stop counts as a change, so clicking outside the window asks before discarding it.
Fixed: Check Accessibility: the reading-order warning goes away once the overlapping picture is brought to the front, and the title is then saved first.
Fixed: Tooltips: Mark as Detour and other buttons you choose again to turn off no longer say "click again to undo".
Fixed: Undo: Alt Text and many other commands appear in Title Case in the Undo and Redo names.
Fixed: Preflight: rotated text and pictures are found where they are drawn, not where they would be if level.
Fixed: Animation: in Edit Pairing on a turn shown in 3-D, the preview moves each atom to its new partner after the pairing is changed.
Fixed: Animation: pairing messages name atoms by the numbers shown, not by internal ids.
Fixed: Animation: a group shift or moving double bond typed with a product atom's number is reported, instead of being quietly ignored and saved.
Fixed: Animation: the message about a shift on a bond the pairing keeps now says to drop the shift or change the pairing, not to unpair an atom.
