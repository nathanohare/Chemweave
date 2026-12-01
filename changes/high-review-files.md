Fixed: Library: Attach PDF… always keeps the PDF inside the library's PDF folder, even when a shared library file gives a reference an odd id, and Open PDF never reads a file outside that folder.
Fixed: Files: Word 97-2003 documents, Excel 97-2003 workbooks and embedded objects are read from the file's own contents, not from those of another object embedded inside it.
Fixed: AutoSave: after a file changed on disk, Open Their Version keeps AutoSave paused, so the next save asks before writing over their version, and the notice stays so you can still choose once you have compared the two.
Fixed: AutoSave: a file that goes missing for a moment (a sync, a drive briefly offline) pauses AutoSave, even in the first seconds, and if it comes back changed you are asked what to do instead of having it overwritten.
Fixed: Files: reloading a file changed on disk no longer throws away edits made while it was being read, or reopens a tab closed meanwhile, and Reload on the notice asks again if you have made changes since the notice appeared.
Fixed: Library: Sync with Zotero no longer puts your API key in the web address, so it never shows in an error message or a log, and the desktop app never sends it on to another site.
Fixed: Spreadsheet: saving an SD file whose first record has no structure keeps the column headers and that record, also after Unfreeze Panes or with a title row typed above the headers.
Fixed: Spreadsheet: data items in an SD file (such as 1.50, 00123, a date or text starting with =) are kept exactly as written when the file is opened and saved again, and numbers among them still sort and add up as numbers.
Fixed: Canvas: after saving a CDXML file, later changes to the document style or background are written by the next save.
