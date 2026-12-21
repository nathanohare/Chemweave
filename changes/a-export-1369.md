Fixed: PDF, SVG and EPS export: a pair of brackets in right-to-left text, such as "(abc)" in a Hebrew sentence, comes out as one pair, not as two closing brackets, in text boxes and documents (also when the pair is split over two lines) and in pictures read from EMF files.
Fixed: Rich Text: a picture cropped down to almost nothing is saved as the part kept, not as an empty picture.
Fixed: Pictures of structures (the compound library, the import review, Smart Scheme Studio previews, X-ray and NMR pictures) show text with a broken character in it, instead of leaving the picture out.
Fixed: Files: a ChemDraw name or calculated property of a structure made of several ions stays with it when one of its ions is deleted or hidden, and a CDXML file saved afresh points it at every ion.
Fixed: Templates: a saved template with a contracted label keeps what the label stands for, even when that nickname is later defined differently.
Fixed: Files: the message after saving as CML says it keeps the structures and the first reaction step, as it does, not text and arrows.
Fixed: Document: after Clear Character Style in the Styles pane, Delete and Modify act on the highlighted style, not the character style just taken off.
Fixed: Smart Scheme Studio: double-clicking the catalytic cycle you have been customizing inserts it with your changes.
Fixed: Energy Diagram: importing new quantum chemistry files in place of earlier ones puts the new level of theory in the caption, also after the diagram is closed and opened again, unless you typed one yourself.
Fixed: Desktop app: Check for Updates while an update downloads keeps its progress showing, also while What's New is open, and a failed download is reported where you can see it.
Fixed: Desktop app: choosing Don't Save while an SI project's AutoSave waits for another program to let go of the file no longer lets that save go ahead.
Fixed: Canvas and Slides: canceling the paste of a picture that holds a drawing (dropped, pasted or inserted) no longer inserts the picture anyway.
Fixed: Canvas: Insert as Picture after pasting into a drawing with no undo history no longer undoes an edit made after the paste was undone.
Fixed: Spreadsheet and Document: Copy As Molfile and Copy As SMILES of a structure leave out its hidden items, as Copy As CDXML does, and say there is nothing to copy when all of it is hidden.
