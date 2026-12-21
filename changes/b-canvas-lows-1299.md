Fixed: Canvas: a picture, table or holder that is stuck to a structure and is moved alone by a scheme command (Clean Up Reaction and the like) now stays where it was put, or comes loose if taken far, instead of snapping back to its atoms.
Fixed: Canvas: the Arrow tool follows the Shift key while you drag, so pressing Shift and letting go in the middle no longer leaves the arrow branching; Shift held when you press still branches.
Fixed: Canvas: Animate Reaction keeps what Edit Pairing needs for a 3-D turn step whose first measurement fails, so pairing it again in Edit Pairing can measure it afresh instead of staying flat.
Fixed: Canvas: a double bond's dashed, bold or hashed second line is dropped when the bond is given another order by any command (circling a ring, Kekulé, electron pushing), so it does not come back when the bond is made double again.
Fixed: Canvas: dragging the plain Double bond tool along a dashed double bond and letting go short of its far atom now draws it plain, as clicking it does.
Fixed: Canvas: in the Energy Diagram window, the Transition State button now finds and removes a mark that is set as a superscript (TS^{‡}_{a}), and no longer takes a ‡ inside a name for one.
Fixed: Canvas: new transition states in an Energy Diagram are named TS1‡, TS2‡ and so on when TS‡ is already there, even when it is stored with the ‡ raised.
Fixed: Canvas: Join no longer leaves an Animate Reaction shift or slide that names one atom twice after two atoms become one.
Fixed: Canvas: deleting an atom takes it out of the pairs, shifts and slides kept for a turn step in Animate Reaction, instead of leaving ones that cannot be resolved.
Fixed: Canvas: reading an Animate Reaction mapping file that pairs two starting atoms with the same product atom now says so, naming the atom, instead of loading a pairing that fails.
Fixed: Canvas: the double bond keys (left, center, right) on a hydrogen, ionic or dative bond make a plain double bond, not a double bond drawn in the old style.
Fixed: Canvas: with one hapto bond picked, Split Hapto Bond and Kekulé Form for η Ligand work on that ligand only, not on every ligand of its metal; a metal picked alone still works on all of them.
Fixed: Canvas: clicking a visible member of a group, or grouping it, no longer selects the group's hidden text, arrows, shapes and hidden figure structures, so they are not moved or deleted with it.
Fixed: Canvas: connectors and arrows no longer attach to the connection points of a hidden shape, and its points are not shown while drawing one.
Fixed: Canvas: Undo and Redo on a large connected molecule no longer walk the whole structure once for every atom the step touched.
Fixed: Canvas: editing a drawing with many curved arrows stuck to atoms no longer rescans all the arrows once for each of them.
