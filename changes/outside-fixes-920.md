Fixed: Files: a 3-D molfile with a crossed "either" double bond now keeps the stereocenters given by its geometry when it is opened or pasted, instead of being read as a flat drawing.
Fixed: Files: a 3-D V3000 molfile whose atom lines go on to the next line, or a molfile with old Mac line endings, is now laid out flat with its stereochemistry kept.
Fixed: Files: laying out a 3-D molfile flat keeps hydrogens that carry an atom-map number, and tries the other layout when the first one fails, instead of leaving the 3-D coordinates in place.
Fixed: Files: opening the same 3-D molfile twice in quick succession opens one tab, not two copies of the file; a molfile with a damaged counts line no longer stalls the app.
Under the hood: Files help says that an SD file opened as a Spreadsheet saves unchanged structures with their 3-D coordinates.
