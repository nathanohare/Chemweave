Fixed: SI Projects: what you type while Save As writes a large project is kept, and saved with the next save, instead of being replaced by the version just saved.
Fixed: SI Projects: what you type while a new project is saved to its file for the first time is kept too.
Fixed: SI Projects: Don't Save, chosen while AutoSave is writing the project file, stops that save.
Fixed: SI Projects: Don't Save also stops an AutoSave that is still packing a large project.
Fixed: SI Projects: a project file that arrives from OneDrive just as a half-arrived one is read comes in a few seconds later, not only when it changes again.
Fixed: SI Projects: a project with NaN in its settings file can be saved after a second person changed it.
Fixed: SI Projects: when one person changes a structure while another enters an optical rotation, ee, dr, IR, melting point, Rf or X-ray number for the old one, the Review tab asks which belongs to it, as it does for NMR and HRMS.
Fixed: SI Projects: large files that someone replaced no longer stay in memory for as long as the project is open.
Fixed: SI Projects: a project larger than 1 GB opens for editing again, by one person at a time, instead of read-only.
Fixed: SI Projects: a save that waits for OneDrive or a virus scanner to let go of the project file looks again whether someone else's version has arrived, and doesn't replace it.
Fixed: SI Projects: a project file that is only a link to the file with your AI keys is never read.
Added: SI Projects: Project ▸ Save a Copy Without History saves a shared project as it is now, without its earlier versions, who changed what, or what was deleted for good from the Trash. Delete from Trash and Empty Trash now say that the history still holds what they delete.
