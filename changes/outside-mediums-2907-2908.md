Fixed: Animate Reaction: Save GIF and Save Frames check that the size can be made before they ask for a file, so refusing one no longer leaves the file you chose empty. A file that can't be made after that is reported.
Fixed: Animate Reaction: Save Frames finishes the file when the window is closed meanwhile. When the frames are too many for one zip file, it saves those that fit and says how many.
Fixed: Animate Reaction: a small structure whose atoms are nearly all bonded to each other no longer freezes Chemweave, with double bonds or without.
Fixed: Animate Reaction: a drawing with thousands of bonds on top of each other no longer uses up the memory, and is drawn much faster.
Fixed: Animate Reaction: two very large structures joined by an equivalency sign open quickly. They froze Chemweave or gave an error, which a reaction arrow after a chain of 6,000 atoms did too.
Fixed: Animate Reaction: Whole Scheme and Edit Pairing no longer show every bond as breaking and forming when the structures are too large to be paired automatically.
Fixed: Canvas: Expand Label no longer hangs on a label too small to see.
Fixed: Energy Diagram: two energies pasted in the last row the table can have are no longer joined into one number. The first is put in, and a note says the rest were left out.
Fixed: Analysis: the electron count of a Fischer carbene is right when its carbon is part label and part drawn, such as CMe with its OMe drawn. Chromium was counted as Cr(II), not Cr(0).
Fixed: Analysis: a vapor pressure given as a range that starts with a bare power of ten, such as 10^2 to 500 Pa, is read in full. It was read as 2 Pa, as its upper value alone, or not at all.
Fixed: Analysis: a solution's densities given in g/cu cm at two temperatures are no longer taken as the pure compound's.
Fixed: Canvas: Draw Next Intermediate lets go of the metal's bond to an alkene when the arrow from the double bond points into the gap beside the metal.
