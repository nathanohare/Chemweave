Fixed: Copy and paste: Paste SMILES takes a molfile whose title line is blank (such as one made by Copy as Molfile).
Fixed: Copy and paste: in the web version, pasting a structure copied from Chemweave into a Document or Spreadsheet gives the editable drawing instead of its SMILES text (a table copied from Chemweave still pastes as cells), and the Paste menu asks the browser for the clipboard's other formats only when the text may have a drawing beside it or inside it (a structure's SMILES, or SVG text).
Fixed: Canvas: a linked Newman projection that is recalculated after the structure changed again no longer keeps the old conformer.
Fixed: Canvas: closing the Newman Projection window while an xTB energy chart or conformer search runs now stops xTB, instead of leaving it running.
Fixed: 3-D Model: the window still opens when the structure can't be turned into a SMILES string, and an older request no longer replaces the model shown for a newer one.
Fixed: Files: Find Structure in Files selects the structure on the slide it opens (leaving Slide Master view if it is open), and Check Figure for Journal checks the right keyframe of a canvas slide.
Fixed: SI Project: Compile to PDF and Print wait for Document mode to load, and drawing commands run from a shortcut or Command Search no longer change the hidden drawing behind an SI Project tab.
Fixed: Desktop app: an object opened in its own program from a document stops being watched once its tab closes, and SVG objects now ask before they open.
Fixed: Desktop app: Open Workspace no longer loops when a workspace lists a workspace that lists the first again, and on Linux it no longer takes two workspaces whose names differ only in capital letters for the same one.
Fixed: Slides: Reuse Slides keeps the references that the slides it brings in cite.
Fixed: Copy and paste: when several files are dropped at once, a picture dropped after a document or spreadsheet goes into that tab, not onto the drawing behind it.
Fixed: Spreadsheet: saving an Excel file with a structure in a very large merged cell no longer fails.
Changed: Canvas: the label check sends only the structures that have a label to the chemistry engine, so big drawings stay quick to edit.
Fixed: Settings: Drawing Style on an SI Project tab says where an SI project's style is set, instead of doing nothing.
Fixed: Canvas: Orient Like First no longer fails when the drawing is edited while it works.
Fixed: Slides: pressing Enter at the very start of the speaker notes no longer adds a bullet.
Fixed: Slides: recording a slide show with a microphone that gave no sound says so once, and no longer claims narration was added.
Fixed: SI Project: a Save started while Save As is still running no longer reports a change made elsewhere or writes to the old file.
Fixed: Document: a linked SI notices a structure that was redrawn in SI Assistant when Chemweave comes to the front.
Fixed: Canvas: the Lab Calculator fills in the structure selected now, not an earlier one.
Fixed: Canvas: Skip blank pages prints the pages that a curved arrow or a tall text box reaches into.
Fixed: Files: Batch Convert into a folder writes each file as it is made, so a big batch no longer runs out of memory.
Fixed: Desktop app: Save Workspace, Open Workspace and closing the web page keep a structure still being drawn in a cell or figure.
Fixed: Split screen: Reload from disk and Restore Version on a canvas shown beside a document keep the document showing with the canvas beside it.
Fixed: Desktop app: Open Workspace fits the canvas beside the document when the document is the last tab.
Fixed: Split screen: the width of the two sides leaves room for the slide list, Chart Data and the Slide Master panel.
Fixed: Canvas: Change Existing Alkyl Groups marks the file as unsaved at once.
Fixed: Canvas: R-Group Table, Attach Descriptors, the Analysis panel and the Fragmentation tool no longer fail when the drawing is edited or another tab is opened while they work.
Fixed: Canvas: a command from a key or the ribbon no longer acts on an atom or bond that was right-clicked earlier.
Fixed: Slides: the check for ChemDraw objects when saving as PowerPoint, and the note about pictures, look at the slides while Slide Master view is open.
Fixed: Split screen: dragging a document beside a canvas fits the canvas to its side.
Fixed: Canvas: the problems list is checked again when a cell's drawing is replaced by one with the same number of atoms.
Changed: Canvas: Check Structure is faster on drawings with thousands of problems.
Under the hood: Developer: the Round-Trip Check no longer reports custom slide shows as changed.
Fixed: Files: Print finishes a structure still being drawn in a cell or figure first, as Save does.
Fixed: Canvas: a command picked from the right-click menu on an atom or bond still acts on it when a key was pressed while the menu was open.
Under the hood: Developer: commands run while an SI Project tab shows no longer search the menus again each time.
Fixed: Slides: going to a slide from a link, or to a problem in the problems list, while Slide Master view is open leaves that view first, so the slide shown is the one asked for.
Fixed: Files: Export Molfile finishes a structure still being drawn in a cell or figure first, as the other exports do.
Fixed: Desktop app: Find Structure in Files and Open Compound compare the file's path as the computer does (capital letters, and on Windows \ and /), so a compound found in a file open under another spelling is still found.
Fixed: Desktop app: when two tabs show the same file under two spellings of its path, closing both takes away the lock file beside it.
Under the hood: Developer: a menu rebuilt for the layouts or the custom toolboxes is read again when a command is checked for the SI Project tab.
