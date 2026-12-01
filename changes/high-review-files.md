Fixed: Library: Attach PDF… always keeps the PDF inside the library's PDF folder, even when a shared library file gives a reference an odd id, and Open PDF never reads a file outside that folder.
Fixed: Files: Word 97-2003 documents, Excel 97-2003 workbooks and embedded objects are read from the file's own streams, not from those of another object embedded inside it.
Fixed: AutoSave: after a file changed on disk, Open Their Version keeps AutoSave paused, so the next save asks before writing over their version.
Fixed: AutoSave: a file that goes missing for a moment (a sync, a drive briefly offline) pauses AutoSave, and if it comes back changed you are asked what to do instead of having it overwritten.
Fixed: Files: reloading a file changed on disk by itself no longer throws away edits made while it was being read, or reopens a tab closed meanwhile.
Fixed: Library: Sync with Zotero sends your API key in a request header instead of the web address, so it never shows in an error message or a log.
Fixed: Spreadsheet: saving an SD file whose first record has no structure keeps the column headers and that record.
Fixed: Spreadsheet: data items in an SD file (such as 1.50, 00123, a date or text starting with =) are kept exactly as written when the file is opened and saved again.
Fixed: Canvas: after saving a CDXML file, later changes to the document style or background are written by the next save.
