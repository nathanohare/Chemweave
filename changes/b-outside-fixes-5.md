Fixed: Files: a ChemDraw object in a PowerPoint file whose preview is the gray box Chemweave once saved in place of a picture now gets a drawn preview the next time the deck is saved, not the gray box again.
Fixed: Document: a cross-reference, page reference or above/below field that points to a bookmark in a table cell now shows the cell's words or page, also in headers, footers and saved files, not "Error! Bookmark not defined."
Fixed: Document: a cross-reference, page reference or above/below field that points to a bookmark in a text box or a footnote now finds it, as a link to it does, in the same order when a name is used twice.
Fixed: Files: in an RTF file, a stray in-table paragraph that is read as ordinary text no longer turns the paragraphs after it into a table.
Fixed: Files: in an RTF file, a header or footer no longer takes its table state from a table in the body: a plain header stays plain. A table in a footnote, text box or header no longer changes the column edges of the body's row.
Fixed: Files: in an RTF file, a page break inside a footnote or header no longer ends the body's table early.
Fixed: Files: in an RTF file, index and authority entries on a stray in-table paragraph read as ordinary text are kept, with the paragraph or the cell they were on.
Fixed: Files: in an RTF file, a deleted paragraph mark in a stray in-table paragraph read as ordinary text stays a deleted mark.
Fixed: Files: in an RTF file, table cells with no row definition that are read as ordinary text come in as separate paragraphs, with their bookmarks, also an empty cell's.
Fixed: Files: in an RTF file, an empty paragraph between a table row's cells keeps its bookmark and index entries, and no longer makes the paragraph after the table a line of the one before.
Fixed: Files: an RTF file with a very long run of optional hyphens and page breaks in a note opens quickly.
Fixed: Document: the Drop-Down Form Field window keeps a blank entry at the end of the list that the field already had, with it still chosen, and adds none when the list is made shorter.
Fixed: Files: a gray stand-in picture for a drawing with very far-out parts or a damaged size or scale no longer gets a zero or unlimited size in a saved file.
Fixed: Document: Compare and Combine name the new document after the file when the tab shows a window number, such as Draft.rtf:1; a name with a colon and digits of its own keeps them.
Fixed: Files: saving a figure with nothing in it as RTF or OpenDocument no longer says some objects were left out or turned figures were saved upright.
Fixed: Document: links to bookmarks in table cells are found quickly in documents with thousands of them, as in PDF export.
Fixed: Files: AutoSave tells about every picture that was left out or saved as a gray box, not only the first, and tells a different note again when one comes later.
Fixed: Files: the message after saving reads as sentences with one period each, after the file name and between notes, also for PowerPoint, RTF, OpenDocument and exchange files. Compare for slides names the file once and does not call a partly read file the same.
Fixed: Document: Compare does not say the documents read the same when reading a file left something out: it says nothing was found in what could be read, with the notes.
Under the hood: Tests for each of the above, and the guide names Compare ▸ A PowerPoint File… as the window does.
