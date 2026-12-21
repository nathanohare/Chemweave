Fixed: Document: saving as RTF a numbered list with different bullets nested inside it, at any level, keeps counting the outer list (1, bullet, bullet, 2) instead of starting again at 1, and a numbered item among those bullets no longer takes a bullet.
Fixed: Document: a header or footer that is a single bulleted or numbered item keeps its list when a .odt or .docx file is opened.
Fixed: Document: a hidden caption number is no longer an entry in a Table of Figures, and a caption line holding only zero-width characters is not one either.
Fixed: Document: a hidden caption number that starts again at each heading (SEQ with \s) keeps the number Word gave it, so the captions after it count on from there.
Fixed: Document: a hidden caption number is saved as hidden text in .docx and .rtf files, so Word keeps it hidden after Update Field.
Fixed: Document: saving as .odt writes a hidden caption number as nothing, not as an invisible character in the text.
Fixed: Document: a caption number in a .docx file that is hidden text, or set to hidden with the \h switch, now comes in as a hidden caption number that still counts, instead of showing and appearing in a Table of Figures.
Fixed: Document: a hidden caption number with no number saved beside it is written to .docx and .rtf files as the number it counts to.
Fixed: Document: copying and pasting a hidden caption number keeps it hidden, plain text and HTML copied from it hold no invisible character, and Cross-reference lists it by its number.
Fixed: Document: white shading on a table inside a shaded cell of a Word file stays white instead of showing the outer cell's color.
Fixed: Document: shading and fills from a theme color in a Word file (table cells, text boxes and shapes, text shading and paragraph shading) follow the document's color mapping, such as a dark background, and use the color Word saved beside them.
Fixed: Document: opening a Word file with no theme and many shaded table cells is no longer slow.
Fixed: Document: accepting one tracked insertion in a table in Word changes only that cell when the file is opened again, also in a table with content controls; the other cells keep their look.
Fixed: Document: a table followed by a section break in an RTF file saved by an earlier version no longer gains an empty paragraph when opened.
Fixed: Document: a very large closed Word freeform shape (over 100,000 points) with a fill and no outline is cut short and kept closed and filled, instead of disappearing.
Fixed: Document: a Word text box or shape whose fill is a pattern, a picture, the group's fill, a theme background fill or a color that cannot be read now says that some fills on Word text boxes and shapes are not supported and came in unfilled or white; one left out for having nothing else to show says so too.
Fixed: Document: a caption on a line after Shift+Enter, or a second caption on one line, gets a cross-reference bookmark in RTF and Word files that runs from the start of the line, so a reference to it shows the same text as here.
Fixed: Document: saving as RTF a reference to a compound number whose number was deleted no longer writes a reference to a missing bookmark.
Fixed: Document: saving as RTF keeps a caption bookmark that a link in the document goes to, and a reference to a caption no longer finds that bookmark's paragraph by mistake.
Fixed: Document: opening a Word file saved here with damaged table information no longer fails, and a table cell claiming a huge number of columns no longer costs time.
Fixed: Slides: a PowerPoint shape or picture with a position or size that is missing or cannot be read, or a layout placeholder with one, is kept in a default place, with a note, instead of being dropped.
Fixed: Slides: a PowerPoint group whose size or position was missing or unreadable flips and turns around the middle of its contents, with a note.
Fixed: Slides: a PowerPoint shape with a picture fill that cannot be kept now says that picture fills were left out.
Under the hood: Tests check that a hidden caption number and the saved record of each cell of a Word table come back from each file that holds them.
