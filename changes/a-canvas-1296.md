Fixed: Canvas: Chemistry ▸ Show Stereo Labels with nothing selected leaves structures hidden in the Selection Pane or drawn by a hidden figure as they are, and counts only the labels it shows.
Fixed: Canvas: Check Structure and the Warnings panel leave out problems in hidden structures and text, so Check Structure no longer selects something hidden or zooms to a place where nothing shows, and the Warnings count and the count of ignored problems match what can be seen.
Fixed: Spreadsheet: a molfile with an atom list (such as [C,N]) pasted or typed into a cell now says that each list was read as its first element, as pasting it on the Canvas does, instead of saying nothing.
Fixed: SI Project: Import SI no longer takes a compound's structure from a ChemDraw drawing in the Word SI that has an element list (such as [N,O]), which it read as a plain carbon; the compound's warnings say to draw the structure by hand. A structure refused for an atom list still keeps its picture.
Fixed: SI Project: Paste Structure refuses a ChemDraw copy with an element list (such as [N,O]), as it refuses a molfile with an atom list, instead of storing the list as a plain carbon.
Fixed: Canvas: Edit ▸ Cut on whole species of a Smart Scheme puts the step and its conditions that go with them on the clipboard too, so Paste brings back everything that was removed.
Fixed: Canvas: Edit ▸ Cut on a structure puts the text tied to it (a label or caption that goes with it) on the clipboard too, instead of deleting that text without copying it.
Fixed: Canvas: Ctrl+drag of a table makes a copy with copies of the structures in its cells, and leaves the original structures in the original table instead of moving them into the copy.
Fixed: Slides, Design, Document and Spreadsheet: the Problems box leaves out problems in structures hidden in the Selection Pane or drawn by a hidden figure, as the Canvas Warnings panel does.
Fixed: SI Project: Manuscript Check no longer reads a structure with a ChemDraw element list (such as [N,O]) in a .cdxml file as plain carbon; it says the structure was not read.
Fixed: Canvas: a table pasted over the table it was copied from moves clear with its own structures, and no longer takes the original table's structures with it.
Fixed: Canvas, Slides, Document and Spreadsheet: pasting a ChemDraw copy with an element list (such as [N,O]) now says the list was read as a plain label or atom, as opening the file does.
Fixed: Canvas: Ctrl+drag of a structure copies the label or caption tied to it too.
Fixed: Spreadsheet: Structure from Name or SMILES on a column of names now says what reading them found, such as an atom list read as its first element, as it does for one name.
