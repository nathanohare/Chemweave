Fixed: Canvas: pressing Delete right after dragging a variable attachment from an atom removes the new attachment, not the atom it was dragged from.
Fixed: Canvas: a saved template keeps a variable attachment on just two ring atoms, which was dropped when the template was read back.
Fixed: Canvas: a saved template keeps two groups that share one variable attachment point as one point, so the template still means only one of them on any ring atom.
Fixed: Canvas: a saved template keeps a double-bonded group on a variable attachment (an =O on any ring atom) double, also when Expand uses it as a ligand.
Fixed: Canvas: joining an atom whose charge is shown by a circled sign takes the charge over with the sign, so saved files keep the charge.
Fixed: Canvas: Join also takes over a charge shown by a + or − moved off the label, and keeps the sign when the atom joined onto is next but one to the charged atom.
Fixed: Canvas: Join leaves no stale sign when two charges cancel, and shows a total charge of two or more in the label instead of as several signs.
Fixed: Canvas: Edit ▸ Cut leaves a bond that was Shift+clicked out of the selection, as Delete does.
Fixed: Canvas: Flip, Keeping Configuration keeps the handedness of atoms placed in 3-D that have no depth in the drawing.
Fixed: Copy and paste: text in a shape keeps its own size when a pasted drawing is resized, instead of taking the slide's body text size.
