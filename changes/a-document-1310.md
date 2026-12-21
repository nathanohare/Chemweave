Fixed: Document: typing in a table cell, then changing a picture in it, then typing again now undoes in three steps, not one.
Fixed: Document: a chart or picture changed while a text box is being typed in is undone by itself, in the order the changes were made.
Fixed: Document: References ▸ SI Reference puts the whole reference in the text box being typed in, or in the text when a footnote is, not half in each. Insert Citation, Compound Number, SI Compound, Cross-reference, Field, Document Property, and Date & Time go into the text box too, instead of leaving it (Insert Citation also into a footnote, and fields into a header), and Compound Number offers the number it will get there.
Fixed: Document: a citation pasted from another document cites the same paper as there, not whichever paper has its place in this document's list; a paper already in the list isn't added twice, and one its own document lists twice comes once. The page, prefix, and suffix a reference manager gave it are kept.
Fixed: Document: the status bar and Review ▸ Word Count count the table cells dragged across.
Fixed: Document: the status bar and Review ▸ Word Count count the text that Select Text with Similar Formatting selects.
Fixed: Document: a heading with a line break in it (Shift+Enter) is one heading in the Navigation Pane and in Outline view, and is folded, moved, promoted, demoted, and deleted whole, with the headings under it.
Fixed: Document: a caption with a line break in it (Shift+Enter) is one entry in a table of figures.
Fixed: Document: Structure from Name or SMILES no longer shows its notes when a protected document kept the structure out.
Fixed: Document: Page Setup and Layout ▸ Margins no longer accept margins that leave less than 0.5 in for the text, or a page over 22 in, and say why.
Fixed: Document: a page smaller than 1 in keeps its size in a Word file.
Fixed: Document: the Ruler's First Line Indent and Hanging Indent markers move a list item instead of doing nothing.
Fixed: Document: a page number inside a table or text box in the header or footer is left off a first page set to have no number, in Word files.
Fixed: Document: the same in Rich Text Format (RTF) files.
Fixed: Document: the same in OpenDocument files, where the page number stayed even outside a table.
Fixed: Document: Review ▸ Compare no longer lists a reference twice, or marks its citation as changed, when its title was corrected and its first author, year, and pages are the same. The revised title is kept, and references with different DOIs stay apart.
Fixed: Document: Review ▸ Combine does the same, keeping the original's title and saying so.
Fixed: Copy and paste: a table copied with lists in its cells keeps them as lists when pasted into other programs.
Fixed: Copy and paste: the same table copied as plain text keeps its bullets and numbers.
Fixed: Copy and paste: a pasted web list that counts down (3, 2, 1) keeps its numbers.
Fixed: Copy and paste: a drawing changed while Copy is still preparing its pictures is copied as it was, without what was hidden then.
Fixed: References: a reference that a search, collection or tag filter, or collapsed group hides is no longer still selected, so Delete, Open PDF, and Tags act only on what is shown.
Fixed: References: without a DOI, two works with the same title and year but different first authors, volumes, or first pages are no longer taken for one when added, imported, copied, or read from a Word file.
Fixed: SI Project: Live Preview gives a figure its right size once its picture has loaded.
Under the hood: Tests that New Comment and Convert to Figures leave a document alone when it was not the one they were started in.
