Fixed: Library: moving your library back to a place that kept an older copy of a reference's PDF now brings the newer PDF along, instead of leaving the old one next to the newer reference.
Fixed: Version History: a save that waited more than 30 seconds on a slow drive no longer writes its old list over the versions kept by the saves that went ahead of it.
Fixed: SI Project: moving a section tries a few times to update the list of hidden files kept with it, so a brief write failure no longer leaves them out of the saved project.
Fixed: SI Project: saving a project folder nested too deeply for the app to open again is now refused, with the old file kept as it was, instead of writing a project file that won't open.
Fixed: Command line: writing over an existing output file with the overwrite option no longer destroys the old file when the write fails (a full disk, say); the new file is written beside it first.
Fixed: Assistant: a proposed structure with a dative bond (N->[Cu] or [Cu]<-N) is now offered to draw instead of being dropped without a word.
Fixed: Assistant: if you change the selection while a proposed structure is being read, Replace no longer deletes whatever is now selected; it says nothing was replaced.
Fixed: Newman Projection: a look or turn changed while a linked projection is being recalculated is no longer put back to what it was before.
Fixed: Newman Projection: editing a projection on a copied slide no longer cancels the pending recalculation of the same projection on the original slide.
Fixed: Newman Projection: editing a projection made with GFN2-xTB no longer switches it to the default method in the dialog, so reopening it recalculates with the method it was made with.
Fixed: NMR: Save to Library records the file the structure was in when you chose it, even if you switch tabs while it saves.
Fixed: Web version: AutoSave of an SI Project now asks before saving over a file that may have changed elsewhere when the file's date could not be read at open or after the last save.
Fixed: Insert ▸ Reference: the first use in a session now lists the references in your saved library.
Fixed: Files: saving a copy of a macro-enabled spreadsheet template (.xltm) into a workspace keeps its macros by writing it as .xlsm.
Fixed: Analysis: the HRMS and Elemental Analysis insert buttons no longer put numbers from an earlier version of the structure in the drawing; they ask you to try again a moment later.
Fixed: Attach Descriptors: picking both ions of a grouped salt now makes one set of descriptors for the salt instead of two.
Fixed: Problems list: an empty spreadsheet opened after another file no longer shows that file's chemistry warnings.
Fixed: Memory: closed dialogs are no longer kept in memory for the rest of the session.
