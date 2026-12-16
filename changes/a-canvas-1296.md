Fixed: Canvas: Chemistry ▸ Show Stereo Labels with nothing selected leaves structures hidden in the Selection Pane or drawn by a hidden figure as they are, and counts only the labels it shows.
Fixed: Canvas: Check Structure and the Warnings panel leave out problems in hidden structures and text, so Check Structure no longer selects something hidden or zooms to a place where nothing shows, and the Warnings count matches what can be seen.
Fixed: Spreadsheet: a molfile with an atom list (such as [C,N]) pasted or typed into a cell now says that each list was read as its first element, as pasting it on the Canvas does, instead of saying nothing.
Fixed: SI Project: Import SI no longer stores a compound's structure from a molfile with an atom list (such as [C,N]), which has no formula; the import's notes say which compound to draw by hand.
Fixed: SI Project: Paste Structure refuses a ChemDraw copy with an element list (such as [N,O]), as it refuses a molfile with an atom list, instead of storing the list as a plain carbon.
Fixed: Canvas: Edit ▸ Cut on whole species of a Smart Scheme puts the step and its conditions that go with them on the clipboard too, so Paste brings back everything that was removed.
Fixed: Canvas: Edit ▸ Cut on a structure puts the text tied to it (a label or caption that goes with it) on the clipboard too, instead of deleting that text without copying it.
Fixed: Canvas: Ctrl+drag of a table makes a copy with copies of the structures in its cells, and leaves the original structures in the original table instead of moving them into the copy.
