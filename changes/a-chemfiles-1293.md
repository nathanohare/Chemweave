Fixed: A ChemDoodle file with a wedge on a 1½ bond gets its Racemic or Absolute flag back when opened.
Fixed: A structure titled “M  END” keeps its molfile in an Excel workbook, and a reaction file with such a title pastes whole.
Fixed: An and/or stereo group keeps its number when its list of atoms wraps onto a second line after a trailing space.
Fixed: A nitrogen labeled N at the end of a coordinated chain stays neutral in saved molfiles when it is drawn with no hydrogen.
Fixed: R-group labels such as R0 and R01 are saved in MOL and SD files under their own names, not as R or R1.
Fixed: Two groups abbreviated under the same name are each saved in ChemDraw files as the group they stand for.
Fixed: D and T labels in a ChemDraw file that gives no isotope open as deuterium and tritium, not plain hydrogen.
Fixed: Chem4Word names and formulas are dropped when an atom's and/or/abs stereo group changes, as they are for any other change to the structure.
Fixed: A copied ChemDraw abbreviation keeps the order of its attachment points and bonds.
Fixed: Table text set in another size than the table's own keeps its size when a ChemDraw file is opened again.
Fixed: Opening a molfile says when it had query limits on an atom (substitution, unsaturation, ring bonds or hydrogens) that Chemweave leaves out.
Fixed: A hidden structure is no longer saved as part of a reaction that is showing.
Fixed: Text in a ChemDraw object hidden in the Selection Pane is not saved as a molecule.
Fixed: Hidden text is no longer saved as text that shows in Marvin and Ketcher files.
Fixed: A reaction file that holds more molecules than it says is refused, not opened with molecules in the wrong place or left out.
Fixed: Check Structure warns when a label such as Me2AlCl2, whose aluminum already has four bonds, is given another.
Fixed: Electron Count reads the ligands of a label with the metal last, such as Cl2Pd or (Ph3P)2Pd. Fixes #1293.
Changed: Large structures save faster in ChemDraw files.
Changed: CML files with many carbenes marked open faster.
