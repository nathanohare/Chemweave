Fixed: Copy and paste: a reaction pasted as CXSMILES keeps a racemic (AND) or OR stereo group that spans two of its species as one group, instead of splitting it into one group per species, also when a species has a hydrogen written as an atom of its own.
Fixed: Copy and paste: Copy Reaction as SMILES, and the reaction SMILES put on the clipboard with a copied scheme, keep a stereo group that spans two species as one group.
Fixed: Canvas: a Gaussian log whose free energy comes from a TD-DFT job on one excited state and whose energy comes from a job on another (the first and second excited states, or the first triplet and the first singlet) no longer pairs the two in the energy diagram.
Fixed: Knowledge Base: a boiling point measured at a pressure in mbar, hPa or mm of mercury, with the pressure in parentheses, under a vacuum, or at a pressure written in a way that can't be read (1X10-3 mm Hg, a gauge pressure in psig), is no longer shown as a boiling point at normal pressure, and a later reading's pressure no longer hides an earlier boiling point.
Fixed: Document: References ▸ Linked SI asks before reading the SI project a document brought with it, as Update from SI does, and shows where that project is.
Fixed: Spreadsheet: data validation checks what typing will store: 95 typed into a percentage cell is checked as 95%, and 500 µL typed into a cell in mL as 0.5 mL.
Fixed: Spreadsheet: saving an Excel file with a chart or picture no longer works through all 1,048,576 rows of its sheet.
Fixed: Spreadsheet: TEXTJOIN over whole columns with a range of mostly empty separators joins without making a part for every cell, so it no longer takes seconds and hundreds of MB.
Fixed: Spreadsheet: TEXTSPLIT given a large block of long delimiters no longer builds a pattern of every one of them, so it no longer runs out of memory.
Fixed: Spreadsheet: placing a ready-made chart below many hidden rows no longer walks every hidden row again for each row tried.
Fixed: Files: a singlet nitrene, silylene or other non-carbon singlet saved in a CML file opens as a singlet again, in both CML readers.
Fixed: Files: a CML carbene that another program saved again keeps its singlet where the file marks spin only on the atoms it means: with its hydrogen count, or as a lone CH2 without one.
Fixed: Files: a CML carbene bonded to a metal (a Fischer carbene), or a carbene carbon with one bond, saved here opens as a singlet again.
Fixed: Command line: a 3-D SD record with data fields is flattened a second time only when an SD file is written, not for every output.
Under the hood: Files: the copy of each object kept from an opened ChemDraw file is a full copy, so a change made inside an object (its text or points) is never missed when saving.
