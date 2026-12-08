Fixed: Paste: a pasted drawing resized to fit keeps its shapes' own outline widths, the text inside its shapes and the charges and lone pairs stuck to its atoms in proportion with it.
Fixed: Paste: a pasted drawing keeps its wedge widths, hash spacing and label gaps when only the line width or the label size differs from the document's.
Fixed: Canvas: a charge or arrow end stuck to a structure stays stuck, however far off it is, when the drawing is kept on its page or the structure is moved, aligned or spaced out.
Fixed: Canvas: joining two atoms keeps the joined atom in a multicenter attachment (such as a hapto ligand's) and keeps what was stuck to it, instead of dropping it from the list or removing the point.
Fixed: Canvas: with Fit Arrow to Text on, text on an arrow that is longer than its text stays centered along it, and text that a shortened arrow no longer reaches is still lined up with it.
Fixed: Canvas: Shift+click to take an atom out of the selection also takes out its bonds, and taking a bond out takes out the atoms it brought in (not an atom picked on its own), so Delete no longer removes them; a bond taken out of a larger selection, such as a ring, stays when Delete removes the rest.
Fixed: Canvas: Shift+wheel pans sideways on systems that already report the scroll as sideways, pans only once (by the larger amount) when both directions are reported, and pans a whole window's width for a wheel that scrolls by pages.
Fixed: Canvas: an atom's kept 3-D position goes with the atom when it is moved, joined, rotated, flipped or scaled, when a pasted drawing is resized to fit, and when the slide size changes, so it no longer stays where the atom was.
Fixed: Canvas: a dz² orbital's ring turns with the neighboring atoms that turn around its atom.
Fixed: Canvas: Align, Distribute and Grid move what an auto-fit frame holds once when that frame is placed inside another.
Fixed: MOL, SD, RXN, CML, Marvin, Ketcher and ChemDoodle JSON files: saving a structure with ionic or partial bonds now says which of them were left out, since these files have no such bond.
Fixed: NMR: a carbon labeled with a mass number other than 13, such as carbon-12 or carbon-14, no longer gets a predicted carbon-13 signal, and a carbon-12 one beside an equivalent natural carbon is not counted in that carbon's 13C line.
Fixed: Canvas: copies and pictures of a drawing (Copy, Copy as SVG, pictures kept in files, pictures of a selection or of a drawing with hidden objects) keep the R/S and E/Z labels as they were when made, and show only highlights when only highlights are wanted.
Fixed: Desktop: a lock file beside a file that can't be read is taken as someone else's lock and is never deleted, and the file shows as open by someone unknown.
Fixed: Canvas: a centered wedged, hashed or hollow wedged double bond (a ring drawn in perspective) keeps its wedge or hashes, drawn as a single bond's are, instead of turning into two plain lines.
Fixed: Canvas: the charge sign of a resized carbon drawn without a label is now drawn at the carbon's size.
Fixed: Energy Diagram: the span chips follow a species or pathway renamed in the table and a change of the energy shown on the axis.
Fixed: Newman Projection: choosing Insert or Redraw stops a conformer search still running, such as xTB's, as Cancel does.
Fixed: Energy Diagram: files for another pathway whose energies have no kind in common with the diagram's (free energy, enthalpy or electronic energy) are not added, and the window says why, instead of mixing kinds on one axis.
Fixed: Energy Diagram: a structure pasted, drawn or looked up by name or SMILES goes to the species it was asked for even if the species list changes meanwhile, and if that species was removed it is not added and the window says so.
Fixed: Diagram: a structure pasted, drawn or looked up for an item goes to that item even if items are added, removed, moved or renamed meanwhile, and if the item was removed it is not added and the window says so.
Fixed: Energy Diagram: an energy typed with extra characters, such as "12abc", "1.2.3" or "1,5,3", is no longer read as another number; one followed by the diagram's unit or a footnote mark, such as "12.5 kcal/mol" or "3.2*", is still read.
Fixed: Canvas: a charge, lone pair or arrow end stuck to a structure stays stuck, however far off it is, when the structure is rotated, flipped or scaled with it or the slide size changes.
Fixed: Canvas: joining a ring carbon onto the metal bonded to that ring's middle no longer makes the metal part of its own hapto attachment.
Fixed: ChemDraw files: a dz² orbital's ring saved after its neighboring atoms were turned still turns with them correctly when the file is opened again.
Fixed: CDXML files: an atom label size or bond line width of zero, below zero or not a number is read as the document's size, instead of drawing the atom or bond at no size.
