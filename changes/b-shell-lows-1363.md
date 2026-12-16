Fixed: Library: moving your library back to a place that holds another copy of a reference's PDF no longer leaves the older PDF next to the newer reference: the newer PDF is kept beside it under a new name, and nothing there is written over.
Fixed: Version History: a save, or the removal of a version, that waited more than 30 seconds on a slow drive no longer writes its old list over later saves, or leaves a copy or a version without its file.
Fixed: SI Project: moving a section tries again when the list of hidden files kept with it can't be written at once (held by a virus scanner or a sync tool), so they are no longer left out of the saved project.
Fixed: SI Project: saving a project folder nested too deeply for the app to open again is now refused (also in the web version), with the old file kept as it was, instead of writing a project file that won't open.
Fixed: Command line: writing over an existing output file with the overwrite option no longer destroys the old file when the write fails (a full disk, say); the new file is written beside it first and keeps the old file's permissions and links.
Fixed: Assistant: a proposed structure with a dative bond (N->[Cu] or [Cu]<-N) is now offered to draw instead of being dropped without a word.
Fixed: Assistant: if the selection, or a bond joining it to another structure, changes while a proposed structure is being read, Replace no longer deletes what is now selected; it says nothing was replaced.
Fixed: Newman Projection: a look, turn or kind changed while a linked projection is being recalculated is no longer put back, and a method or source changed meanwhile is not overwritten.
Fixed: Newman Projection: editing a projection on a copied slide no longer cancels the pending recalculation of the same projection on the original slide.
Fixed: Newman Projection: editing a projection made with GFN2-xTB no longer switches it to the default method in the dialog, so reopening it recalculates with the method it was made with.
Fixed: NMR: Save to Library records the file the structure was in when you chose it, even if you switch tabs while it saves.
Fixed: Web version: AutoSave of an SI Project now asks before saving over a file that may have changed elsewhere when the file's date could not be read at open, after the last save, or now.
Fixed: Insert ▸ Reference, Insert ▸ Citation and the slide's References box: the first use in a session now lists the references in your saved library.
Fixed: Files: saving a copy of a macro-enabled spreadsheet template (.xltm) into a workspace keeps its macros by writing it as .xlsm.
Fixed: Analysis: the insert buttons (HRMS, Elemental Analysis, CAS, names and the rest) no longer use results from an earlier version of the structure; they ask you to try again a moment later.
Fixed: Attach Descriptors: picking both ions of a grouped salt now makes one set of descriptors for the whole salt instead of two, whichever ion was picked first.
Fixed: Problems list: an empty spreadsheet opened after another file no longer shows that file's chemistry warnings.
Under the hood: Closed dialogs are let go of from the list of opened windows when the next window opens, instead of piling up for the rest of the session.
