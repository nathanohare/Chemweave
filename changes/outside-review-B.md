Fixed: SI Project: after a crash, the unsaved changes to a project opened from a zip of its folder are offered back instead of being deleted, and a copy with unsaved changes is never deleted because its project could not be found.
Fixed: Files: chemweave convert never writes over a file it has yet to read in the same run, or over the file being read under another name, even with --force.
Fixed: Desktop app: saving a drawing, document or SI project keeps the file's permissions on Mac and Linux, so a file only you could read stays private.
Fixed: SI Project: saving a project as a file never includes the saved AI keys, and moving files in a project never touches them.
Fixed: Files: changes made while a file is being saved or AutoSaved stay marked as unsaved, two saves of one file finish in order so the newer one is kept, and a presentation saved while you go to another slide or tab keeps its own slides.
Fixed: SI Project: Project ▸ Reload Project waits for a save in progress, keeps a read-only project read-only, and closing a project waits for its save; Save As never saves a read-only project over its own file.
