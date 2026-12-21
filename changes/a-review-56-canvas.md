Fixed: Canvas: typing text on a reaction arrow moves the product together with its repeat brackets. The brackets used to stay behind, so a structure such as CH₃–[CH₂]₄–CH₃ became another compound.
Fixed: Canvas: Arrange Scheme moves each structure together with its repeat brackets, in every layout.
Fixed: Smart Scheme: tidying a cycle, dragging a species and resizing a scheme keep each structure's repeat brackets round the same atoms.
Fixed: Canvas: Align, Distribute, the arrow keys, dragging, Flip, Rotate, Scale and Orient Like take a structure's repeat brackets along when only its atoms are selected. Brackets round something that stays, and locked ones, stay where they are.
Fixed: Canvas: a structure held in a table cell or a diagram item keeps its repeat brackets when the table or diagram moves it, and changing the drawing style resizes the brackets with their structure.
Fixed: Copy and paste: a pasted molfile with a repeat group keeps its brackets round the repeated atoms, and Structure from Name or SMILES does the same with a molfile typed into it.
Fixed: Copy and paste: pasting several SD file records keeps each structure's repeat brackets with it.
Fixed: Energy Diagram: after the top structure is edited by hand on the Canvas, the next change to the diagram no longer draws a second copy of it or shifts the plot.
Fixed: Smart Scheme: replacing a species' structure, or turning it back into text, keeps its place in the scheme when the step names the structure by an atom other than its first.
Fixed: Smart Scheme: a 3-D molfile pasted into a species box is laid out flat with its stereocenters kept, as elsewhere on the Canvas.
Fixed: Canvas: a 3-D molfile typed into Structure from Name or SMILES is laid out flat with its stereocenters kept.
Fixed: Files: a CO label on a metal is saved to a ChemDraw file as carbon monoxide with no hydrogens, so other programs no longer count hydrogens on it.
Fixed: Command line: the information on a structure with a Rac or Rel flag keeps the flag in its SMILES when the structure also has a numbered repeat group.
Fixed: Copy and paste: Copy Reaction as RXN now says when ionic, partial or quadruple bonds could not be kept in the RXN file.
