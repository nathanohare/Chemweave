Fixed: Open: a file with a password to open is now reported as password protected whatever its name is (.csv, .tsv, .txt, .sdf, .xltx, .rtf, .doc, .xls), and wherever a file is read to compare it, preview it or search it, instead of being read as text or called damaged.
Fixed: Document: pasting a list from a web page or Word where an item starts again at the same number as the item before (3, 3) keeps both numbers. Copying such a list to another program keeps them too.
Fixed: Document: pasting a web page list that comes right after another list, such as two lists in a row or a second list starting at the number the first ended at, keeps it as a list of its own, as the page shows it.
Fixed: Document: pasting Word text with a very large list level no longer stops the paste.
Fixed: Document: pasting a web page whose lists or other tags are nested thousands deep no longer stops the paste, and lists nested past nine levels paste at the ninth.
Fixed: Document: saving a list to Word where an inner level starts again no longer restarts the outer level's next item at 1.
Fixed: Document: a bookmark moved onto a Word table is saved, so links to it still work after the next save.
Fixed: Document: a bookmark on a table is saved to RTF, so links to it still work after the next save.
Fixed: Document: a bookmark on a table is saved to Word once, not again where a form field in the table writes its own.
Fixed: Document: a bookmark on a later line of a table's title in a Word file is kept when the file is opened.
Fixed: Document: a link address changed in Word inside a table made here is read as changed.
Fixed: Document: a link address changed in Word in the title or the notes of a table made here is read as changed.
Fixed: Slides: a link address changed in PowerPoint inside a table cell is read as changed.
Fixed: Document: a numbered line of its own that follows a line break is saved with its own number, not joined to the line above.
Fixed: Document: Word headers and footers are saved with the real page count for NUMPAGES, also in a table in them.
Fixed: Document: saving to RTF or OpenDocument writes the real page count for the page count field, in the text and in headers and footers.
Fixed: Document: opening an OpenDocument file keeps links, line breaks and tabs in deeply nested text, and keeps a deeply nested table as a table; a damaged meta.xml no longer stops the file from opening.
Fixed: Document: opening an OpenDocument file keeps links, tabs and spaces in a paragraph nested 63 or 64 levels deep or in text nested deeper than that, and leaves out the text of drawn shapes at any depth.
Fixed: Document: a damaged .doc footnote no longer pulls header text into the note.
Fixed: Document: a table link containing a damaged character no longer stops saving to Word.
Fixed: Document: text after a column or section break inside an RTF table cell or note is its own paragraph, not joined to the text before it.
Fixed: Slides: a picture that could not be written no longer leaves an animation or an empty group slot behind in the saved PowerPoint file.
Fixed: Slides: a picture that could not be written no longer leaves its link or a taken picture slot behind, and a group is sized to the pictures that were written.
Fixed: Document: opening files with tens of thousands of bookmarks in one paragraph, following many links to bookmarks in a long document, and saving a list item with tens of thousands of continuation paragraphs, no longer slows to a crawl.
Fixed: Document: links to bookmarks inside a text box or a note find them.
Fixed: Open: a Word file whose properties or settings part is damaged, and an OpenDocument text or spreadsheet whose styles part is damaged, opens with its text and values, and says what was left out.
Fixed: SI Project: Word snapshots of two project files in one folder whose names differ only in the case of the extension (Run.chemsi and Run.CHEMSI) no longer share a snapshot file name.
