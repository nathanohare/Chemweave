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
Fixed: Canvas: the Double Bond key turns a double bond with a dashed or bold second line into a plain double bond.
Fixed: Canvas: Flip Arrow Bend on a curved arrow stuck to atoms stays flipped when the drawing changes.
Fixed: Canvas: text typed beside an arrow uses the arrow text font when captions have a font of their own.
Fixed: Canvas: an arrow Shift+dragged from another arrow still branches from it when Shift is released before the mouse button.
Fixed: Energy Diagram: the Transition State button takes out a ‡ that has text after it, instead of adding a second one.
Fixed: Energy Diagram: deleting a row or pathway in the Bulk Table counts as a change, so clicking outside the window asks before discarding it, and the delete buttons have names for screen readers.
Fixed: Energy Diagram: the barrier and span labels name the quantity on the axis (ΔH or E), not always ΔG, and still name the axis when a quantity it can't use is refused.
Fixed: Format Background: removing a gradient stop counts as a change, so clicking outside the window asks before discarding it.
Fixed: Check Accessibility: the reading-order warning goes away once the overlapping picture is brought to the front, and the title is then saved first.
Fixed: Preflight: rotated text and pictures are found where they are drawn, not where they would be if level.
Fixed: Animation: in Edit Pairing on a turn shown in 3-D, the preview moves each atom to its new partner after the pairing is changed.
Fixed: Animation: pairing messages name atoms by the numbers shown, not by internal ids.
Fixed: Animation: a group shift or moving double bond typed with a product atom's number is reported, instead of being quietly ignored and saved.
Fixed: Animation: the message about a shift on a bond the pairing keeps now says to drop the shift or change the pairing, not to unpair an atom.
Fixed: Undo: the names Undo and Redo show are in Title Case everywhere, including Alt Text, Preflight's fixes, picture, table, chart, comment, page setup and Style panel changes; the arrow shapes are named as in the editor (S-Shaped Arrow).
Fixed: Tooltips: buttons that turn something off when chosen again, such as Mark as Detour and Hide Slide, say "choose it again" and describe the command, instead of "click again to undo".
Fixed: Animation: Save Pairing no longer saves a pairing the window says could not be measured in 3-D, and messages name atoms by the numbers shown, in Map Atoms too.
Fixed: Animation: a pairing read from a .mapping.json file whose shift, slide or pair names an atom of the wrong structure says so on its step instead of being left out quietly.
Fixed: SI Projects: removing a row of NMR Impurities in Project Settings counts as a change, so a click outside the window asks before discarding it.
Fixed: Canvas: bonds longer than 200 pt now get crossing gaps and the "sits on a bond" warning where they run far from both their atoms.
Fixed: Canvas: Restyle, pasting, the Scale window and animations no longer go by bonds whose atoms are all but on top of each other.
Fixed: Canvas: an OS/2 bitmap pasted from the clipboard now shows its pixels in the right place.
Fixed: Canvas: a dashed or bold second line no longer comes back after a double bond is made single or triple and then double again, by a bond key, the Bond tool or the Order list.
Fixed: Canvas: a link in text under a locked filled shape or picture no longer opens through it.
Fixed: Canvas: Reverse Arrow, and the arrow's Shape, Curve and Width/Height settings, stay as set on a curved arrow stuck to atoms when the drawing changes.
Fixed: Canvas: a curved arrow giving germabenzene's germanium a fourth bond now says why the ring can't take it, and the ring message shows beside other errors about the same atom.
Fixed: Canvas: turning off Lock Structures while Alt+clicking a structure no longer leaves the structures locked.
