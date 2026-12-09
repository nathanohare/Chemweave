Fixed: Command line: a 3-D molfile or SD record that the chemistry engine can't lay out flat is now said in a note, as the app says it, instead of being read as its flat projection without a word.
Fixed: Files: File ▸ Export ▸ Batch Convert shows how far it has got laying out a big SD file of 3-D structures, as opening the file does.
Fixed: Files: the "Laying out 3-D structures" note no longer stays up for 20 seconds after reading a file fails.
Fixed: Copy and paste: Copy as SMILES of a structure with a Rac or Rel chiral flag keeps it racemic or relative (CXSMILES &1 or o1) instead of giving one enantiomer.
Fixed: Files: a label from a ChemDraw file with bonds to two of its atoms (F–CH2CH2–Cl) is saved in molfiles and SMILES with each bond on the atom it meets, not both on the first.
Fixed: Files: a carbon–carbon or carbon–nitrogen double bond inside a label (CH=CHCH3) is saved in molfiles as either E or Z, not with an E or Z made up from where the label's atoms were placed.
Fixed: Compound Library: a compound with a name and no number, exported to an SD file and imported again, no longer gets its name as its Compound Number.
Fixed: Files: a CIF atom with no type symbol, labeled with an element written as its symbol and a number whose first letter is no element (Th1, Am1), is read as that element, not carbon.
Fixed: Files: a ChemDraw caption that is centered, right-aligned or justified and turned opens at its own place and width, not its turned outline's (near 45°, its width is measured from its text).
Fixed: Files: a hydrogen joined to an atom only by a hydrogen or ionic bond is no longer counted in that atom's hydrogens when a structure is saved into Word (Chem4Word).
Fixed: Files: a ChemDraw file with an empty label on a carbon told to run left or right opens instead of failing.
Fixed: Files: a label read from a file that left its hydrogens to the valence rule (N on one bond, NH2) is saved into Word with those hydrogens, not none.
Fixed: Files: changing only a radical or the hydrogens of a Chem4Word structure now drops its old formula and name when it is saved back to Word.
Fixed: Files: chemical properties and bracketed groups pasted from ChemDraw into an opened ChemDraw file are kept when it is saved, also on later saves.
Fixed: Files: editing the text or place of a ChemDraw table no longer drops pictures and other objects in its cells when it is saved (adding or removing rows or columns still does).
Fixed: Files: ChemDraw bonds of order 2.5, 3.5, 4.5, 5, 5.5 or 6 are shown as the nearest order this program has, with a note on opening, and saved back as the file had them, instead of as single bonds.
Fixed: Files: opening a ChemDraw file with a very tall table (tens of thousands of rows) no longer takes minutes.
Fixed: Files: a bracketed group pasted from ChemDraw into an opened ChemDraw file is kept when the file is saved again after an Undo and another paste.
Fixed: Files: a ChemDraw bond of order 2.5 changed to triple and then back to double is saved as a double bond, not as order 2.5 again.
Fixed: Files: editing a ChemDraw table whose cells the file lists out of row order keeps each picture in its own cell.
Fixed: Files: a ChemDraw label that keeps its group from the file, with bonds to two of its atoms (F–CH2CH2–Cl), is saved in molfiles with each bond on the atom it meets.
Fixed: Files: a double bond inside a label whose end holds two of the same group (CH=CMe2) is saved in molfiles as a plain double bond, not as either E or Z.
Fixed: Files: a Chem4Word structure from a file that leaves out some atoms' hydrogen counts now drops its old formula and name when only the hydrogens of an ordinary atom change (one not next to a metal, not on a dative bond and not a carbene).
Fixed: Files: in Import Structures, what you type in a SMILES box while the picture is read or an earlier correction is checked stays in the box, and Place uses it.
Fixed: Files: two identical Chem4Word structures in a Word document drawn at another scale than Chem4Word's keep their own names when saved, and a singlet carbene from such a file made an ordinary carbon drops its old name.
