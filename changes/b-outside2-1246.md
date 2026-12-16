Fixed: Canvas: dragging the left edge of an Energy Diagram frame no longer draws a second copy of each species structure.
Fixed: Canvas: pasting a species name with a comma in it, such as "1,2-diol, 0.0" or "N,N-DMF, 12", into the Energy Diagram window keeps the name in one cell, so the energies stay in their places.
Fixed: Canvas: erasing the name text of an MO Diagram level no longer changes the bond order or loses the dashed lines to the orbitals made from it; the name is kept and only its text is not drawn.
Fixed: Canvas: when two Smart Scheme frames each hold a different piece of one structure and an atom between them is erased, the piece left between goes to one frame only.
Fixed: Canvas: erasing an atom and a bond together keeps every piece of a structure inside its Smart Scheme frame, also a piece reached only through the other piece that was cut off.
Fixed: Canvas: erasing an atom and a bond together names the structure in a reaction step or label by its larger remaining piece.
Fixed: Files: after a text listed in a reaction step's cycle names is deleted, saving a CDXML file no longer keeps its number in the step.
Fixed: Canvas: pasting a decimal-comma energy with an exponent and a unit, such as "TS,1,5e-3 a.u." or "1,5e-3 kJ", into the Energy Diagram window keeps the number and unit in one cell.
Fixed: Slides: opening a PowerPoint group with thousands of copies of one orbital is quicker.
Fixed: Canvas: orbitals and brackets attached to a structure drawn for an Energy Diagram species are placed with it, numbered on their own, and redrawn with the diagram.
Fixed: Canvas: erasing the energy arrow's "E" text of an MO Diagram turns its arrow off, so it does not come back with the next redraw.
Under the hood: the change file for the Canvas batch fixes says "text box" and names a pasted orbital number once.
