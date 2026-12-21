Fixed: Check Accessibility: past the first 50 hard-to-read texts, the pane says how many more there are and counts them in its totals. Fixes #1077.
Fixed: Check Accessibility: a document's table cells, text boxes, headers, footers, footnotes and endnotes are checked for hard-to-read text too, table cells against their own shading.
Fixed: Check Accessibility: text in a shaded paragraph is compared with the shading, not with the page behind it.
Fixed: Check Accessibility: subscripts and superscripts, those Formula Style makes too, are judged at the smaller size they are drawn at.
Fixed: Document: the side panel and the Layout tab no longer take margins, paper, an orientation, columns, column spacing or paragraph indents that leave no room for the text (a top margin of 500 in, say); the box goes back to the value it had.
Fixed: Document: Size in the side panel's Style settings takes units, as the Paragraph settings do ("14 pt", "0.25 in"), and is kept to the half point.
Fixed: Canvas and Slides: with several pictures selected, Picture Format crops each of them to the proportions chosen, and Reset Picture resets each of them, not only the first.
Fixed: Picture Format: Reset Picture gives a stretched picture its own proportions back even when it was not cropped, as the preview shows.
Fixed: Document: what the Navigation Pane finds in table cells is highlighted on the page, as finds in the text are.
Fixed: Document: a copied picture that the browser would not put on the clipboard, or whose copy finished only after another picture was copied, is no longer what a paste brings back.
Fixed: Document: copying a Windows metafile picture (EMF) on its own no longer ends in an error; other programs get the picture as the page shows it.
Fixed: Document: Plain Text for headers and footers keeps a first page's own page number, or its lack of one, instead of refusing.
Fixed: Document: Plain Text no longer takes the page numbers off plain even-page headers because another header has none, and no longer refuses when the number moves from the footer to the header.
Fixed: Document: Plain Text says when a title, author or other document property in the header became plain text that no longer updates.
Fixed: Raise Charge Digits: the message about ions left as typed names each one once, and only the first five.
Fixed: Document: where merged table cells overlap and together are taller than a page, a merged cell that fits on a page by itself is again kept on one page, so its text is not cut off.
Fixed: Document: where the browser or the desktop app gives the clipboard's formatted text, Paste on the ribbon no longer puts this window's last copy in place of text copied elsewhere that happens to read the same.
Fixed: Document: pasting a figure, picture, table or fields into a protected document that turns them away no longer leaves an unseen object in the file and a step of Undo that does nothing, or clears what Redo would bring back.
Fixed: Check Accessibility: pictures and tables that only a header or footer no page shows holds are no longer listed, as there was nowhere to go to.
Fixed: Check Accessibility: clicking an issue about a picture, structure or table in a header or footer goes to it, and Add Alt Text works there.
Fixed: Document: in a document protected for tracked changes with Track Changes off, Zotero is told that a citation can't be inserted, instead of having it turned away afterward.
Fixed: Document: pasting a footnote, text box or table of contents into a table cell, which can't hold one, no longer leaves it unseen in the file.
