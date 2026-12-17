Fixed: Document: a cross-reference to a bookmarked table cell leaves out text that was deleted while tracking changes when the view is No Markup ("Dose 5 mg", not "Dose 505 mg"), as it already did for a paragraph.
Fixed: Document: a cross-reference to a bookmarked paragraph or table cell includes the caption numbers, cross-references and form fields in it ("Figure 1. Overview", "Compound 1 (82%)").
Fixed: Word, RTF and OpenDocument: a page cross-reference in a header or footer, and in the text of a saved RTF or OpenDocument file, shows the page its bookmark's paragraph is on as laid out, not page 1 (for a bookmark in a table cell, the page the table's paragraph is on).
Fixed: OpenDocument: a cross-reference or an above or below field in a header or footer is saved with its text, not left out with a note.
Fixed: Document: a cross-reference in a header or footer, as shown on the page, has the caption numbers and references in the words it points to and leaves out text deleted while tracking changes when the view is No Markup, as in a saved file.
Fixed: RTF: a header with a binary picture or very many sections opens at once, and a table row in a text box or other skipped group no longer turns the header's stray in-table paragraphs into cells.
Fixed: RTF: an index entry or marked citation in a paragraph stays on it when a header or footer with a table begins inside the paragraph.
Fixed: RTF: a last table cell with no end-of-cell mark ends its paragraph where a row or the end of the file follows, so it no longer runs into the paragraph after the table; text that goes on in it still does.
Fixed: Word, RTF, OpenDocument and Copy as SVG: a picture or figure scaled to an extreme size (far beyond the page, or almost nothing) is saved, copied and fitted to columns at a size within range, not as an infinite or zero size; the Size box and dragging take no more than 10000%.
Fixed: Documents: editing a Drop-Down Form Field's items keeps only the blank items at the end of the list that you left there; one you deleted stays deleted, and one you typed into is an item.
Fixed: Save: notes that a file format adds after the file's name start with a capital letter ("Atom-atom map numbers left out."), except a name such as pH or n-butyl.
Fixed: RTF: after a bullet list split twice at one level, the next numbered item goes back to its earlier list (a., b., not a. again), but a nested item after an item of the level above starts again; a nested item with Restart Numbering or its own Start At opens a list that starts there.
Fixed: RTF: a caption's cross-reference bookmark that only a later section's header or footer links to is saved.
Fixed: Word: a caption's cross-reference bookmark never gets the name of a bookmark on a paragraph in a table cell or text box, and a file with many references to one caption saves at once.
Fixed: PowerPoint: a picture placeholder in a layout that takes its place from the master counts with the layout's other picture placeholders, so pictures keep the right one.
Fixed: PowerPoint: a group with only one of its place or size values missing (for instance an x but no y) still flips and turns about the middle of its children.
Fixed: PowerPoint: a shape, or a group, with no place of its own in a group whose children's space starts away from 0 is at the group's corner, not far outside it.
Fixed: PowerPoint: an empty picture placeholder with a picture fill says picture fills were left out.
