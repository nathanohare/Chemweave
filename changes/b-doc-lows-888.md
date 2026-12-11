Fixed: Document: Undo straight after a web address became a link as it was typed puts the caret back after it, instead of leaving the address selected for the next key to replace.
Fixed: Document: a typing replacement made with Track Changes on, such as mgso4 to MgSO4, gets its chemistry formatting (the subscript in MgSO₄), instead of the replaced word, kept as deleted text, being read as part of it.
Fixed: Document: Word Count and the status bar's word count leave out deleted text in Simple Markup and No Markup, as Word does, and still count it in All Markup, where it shows.
Fixed: Document: the chemistry check underlines a deuterated solvent written the other way round, such as d6-DMSO or d8-THF, when its d isn't italic and its digit isn't lowered, and one written with a non-breaking hyphen either way round.
Fixed: Document: the chemistry check says "Deuterated solvent without subscripts" for CDCl₃, D₂O and C₆D₆, instead of asking for an italic d they don't have.
Fixed: Insert Symbol: searching for lambda finds the capital Λ as well as λ.
Fixed: Insert Symbol: a symbol's tip shows its name only, such as "Check mark" or "Lambda", without the extra words it is also found by, such as "tick" or "wavelength".
Fixed: Document: Insert Citation's DOI lookup reads a record whose title holds a character number past the last Unicode character, instead of stopping with "Invalid code point"; such a number, NUL or half a surrogate pair is left as written there and in MS reports, slide exports and the command line's pictures.
Fixed: Document: a link in a header or footer, or in a text box in one, is a link in the saved PDF too, as one in the text is.
Fixed: Document: Convert to Figures keeps a structure whose label reaches further on one side, such as CO₂Et, where the page showed it when it joins the figure of the structure before it.
Fixed: Document: copying a picture larger than 16 megapixels, or turned and stretched, then pasting it back in the document gives the picture itself with its crop and look, instead of a plain copy.
Fixed: Document: Copy on a blank figure says there is nothing to copy and leaves what was copied before for Paste, instead of pasting the blank figure.
Fixed: Document: in the Spelling and Grammar pane, a word left with Ignore Once or Ignore All stays ignored after a Change, typing or Undo before it makes the text shorter or longer.
Fixed: Document: dragging a floating figure that is grouped with others moves every figure of the group to the paragraph it was dropped beside, in one step of Undo, so the group keeps together as the text changes.
Fixed: Document: the Navigation Pane's search shows its matches highlighted on the pages of the document searched, as Word does.
Fixed: Document: the Convert to Figures preview shows in both panes of a split window, also one split while it shows, and Cancel takes it off both, wherever it was clicked.
Fixed: Document: the status bar shows the page of the header, footer, note, text box or table cell being typed in, instead of the page of the caret in the body text.
Fixed: Document: Replace All of one match says "Replaced one match. Ctrl+Z restores it.", and changing the style of several says "them".
Fixed: Document: pressing on the empty part or the scroll bar of the @mention list keeps the comment being typed open.
Fixed: Document: Insert Diagram draws and previews the structures in a diagram in the document's own drawing style, set in Design ▸ Drawing Style.
Fixed: Document: dragging a tab stop straight down off the ruler takes it away, as dragging it down at an angle does.
