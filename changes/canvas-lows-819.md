Fixed: Paste: a pasted drawing resized to fit keeps its shapes' own outline widths, the text inside its shapes and the charges and lone pairs stuck to its atoms in proportion with it.
Fixed: Paste: a pasted drawing keeps its wedge widths, hash spacing and label gaps when only the line width or the label size differs from the document's.
Fixed: Canvas: a charge or arrow end stuck to a structure stays stuck, however far off it is, when the drawing is kept on its page or the structure is moved, aligned or spaced out.
Fixed: Canvas: joining two atoms keeps the joined atom in a multicenter attachment (such as a hapto ligand's) and keeps what was stuck to it, instead of dropping it from the list or removing the point.
Fixed: Canvas: with Fit Arrow to Text on, text on an arrow that is longer than its text stays centered along it, and text that a shortened arrow no longer reaches is still lined up with it.
Fixed: Canvas: Shift+click to take an atom out of the selection also takes out its bonds, and taking a bond out takes out its atoms, so Delete no longer removes them.
Fixed: Canvas: Shift+wheel pans sideways on systems that already report the scroll as sideways, and pans only once when both directions are reported.
Fixed: Canvas: Rotate, Flip and Scale turn, mirror or scale an atom's kept 3-D position with it, so it no longer stays where the atom was.
Fixed: Canvas: a dz² orbital's ring turns with the neighboring atoms that turn around its atom.
Fixed: Canvas: Align, Distribute and Grid move what an auto-fit frame holds once when that frame is placed inside another.
Fixed: MOL, SD, RXN, CML and Marvin files: saving a structure with ionic or partial bonds now says they were left out, since these files have no such bond.
Fixed: NMR: a carbon labeled as carbon-12 no longer gets a predicted carbon-13 signal.
Fixed: Canvas: pictures of a drawing that has hidden objects, and pictures of a selection, keep the R/S and E/Z labels and show only highlights when only highlights are wanted.
Fixed: Desktop: a lock file beside a file that can't be read is taken as someone else's lock and is never deleted.
Fixed: Canvas: a centered wedged or hashed double bond (a ring drawn in perspective) keeps its wedge or hashes instead of turning into two plain lines.
Fixed: Canvas: the charge sign of a resized carbon drawn without a label is now drawn at the carbon's size.
Fixed: Energy Diagram: the span chips follow a species or pathway renamed in the table and a change of the energy shown on the axis.
Fixed: Newman Projection: choosing Insert or Redraw stops a conformer search still running, such as xTB's, as Cancel does.
Fixed: Energy Diagram: files for another pathway whose energies have no kind in common with the diagram's (free energy, enthalpy or electronic energy) are not added, and the window says why, instead of mixing kinds on one axis.
Fixed: Energy Diagram: a structure pasted, drawn or looked up by name or SMILES goes to the species it was asked for even if the species list changes meanwhile, and is dropped if that species was removed.
Fixed: Diagram: a structure pasted or looked up for an item that was removed, moved or renamed meanwhile is no longer put on another item.
Fixed: Energy Diagram: an energy typed with extra characters, such as "12abc" or "1.2.3", is no longer read as a shorter number.
