Fixed: Files: a 3-D molfile with a crossed "either" double bond now keeps the stereocenters given by its geometry when it is opened or pasted, instead of being read as a flat drawing.
Fixed: Files: a 3-D V3000 molfile whose atom lines go on to the next line, or a molfile with old Mac line endings, is now laid out flat with its stereochemistry kept, whether it is opened, pasted, typed into a cell, converted with Batch Convert or read on the command line.
Fixed: Files: laying out a 3-D molfile flat keeps hydrogens that carry an atom-map number or are deuterium or tritium, and tries the other layout when the first one fails, instead of leaving the 3-D coordinates in place; Clean Up and drawing from SMILES also skip a layout that failed.
Fixed: Files: opening the same file twice in quick succession (a molfile, an SD file, a spreadsheet, a document or a presentation) opens one tab, not two copies of the file; a molfile with a damaged counts line no longer stalls the app.
Fixed: Canvas: hiding explicit hydrogens keeps an H atom that has an atom-map number.
Changed: Help: Files says that an SD file opened as a Spreadsheet saves unchanged structures with their 3-D coordinates.
