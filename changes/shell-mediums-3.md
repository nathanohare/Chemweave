Fixed: Library: moving it to another place says which PDFs were already missing from the old one, by the titles of their references; they were left out without a word before.
Fixed: Library: moving it onto a library whose record of a reference is newer keeps a PDF marked up here, with the newer details from there; the PDF without the marks was shown before.
Fixed: Embedded files opened from Chemweave: a slow earlier save no longer hides that a later one failed, and closing the tab waits a few seconds for a file deleted a moment before its new copy takes the name.
Fixed: Send Feedback: what you type while a report is being sent is kept for the next one, and the window says it was not in the report.
Fixed: R-Group Table: pasting a table with two headings that read alike (R1 and R¹) keeps both columns; the second was written over the first.
Fixed: Import Structures: a SMILES typed for a picture that is still being read, then cleared, can no longer be placed when the picture turns out to be unreadable.
Fixed: Diagram and Energy Diagram: after OK is held back for a structure still being read, any further change in the window (a button, a menu, a list, a paste, a level dragged, an item's name) makes OK ask again before it goes on without the structure.
Fixed: Energy Diagram: pasting lines with remarks or dashes beside the energies no longer makes empty pathways or writes over the next pathway's energies, and says that the text was left out.
Fixed: Animation Painter: an animation set off by a click on its own object, painted onto several objects of another slide, starts with a click on each of them; the second and later ones started automatically, with the first.
Fixed: Newman projections: a file saved before a projection was drawn again, then opened and saved once more, keeps the projection's name and Hide, and a label put over it isn't taken for a part of it and deleted. Where a file no longer says what belongs to a projection, one with something over it is left as it was, and a message says so.
Fixed: Journal check: a photo in an SVG or EMF picture is judged by its own pixels at the size it prints, the lower of across and down; it was judged by the size of the picture around it.
Fixed: Journal check: an EMF picture of lines alone is no longer said to have too low a resolution.
