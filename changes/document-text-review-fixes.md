Fixed: Document: under tracked-changes protection, another reviewer can no longer delete part of your tracked insertion or formatting change.
Fixed: Document: opening a text box, footnote, or table cell now finishes any open header, footer, or box editing session so plain headers collapse back and no extra undo step is left behind.
Fixed: Document: right, center, and decimal tab stops on the first line of a wrapped paragraph now align against that line's text instead of text on later lines, and a left tab on a later line keeps its text at its stop.
Fixed: Document: grammar fixes for spaces before punctuation and sentence capitalization no longer split supplementary Unicode letters such as mathematical italic symbols.
Fixed: Document: multi-paragraph headers and footers now apply paragraph space-after between paragraphs so footer lines do not overlap or sit too high.
Fixed: Document: pressing Enter or Shift+Enter over a tracked selection that spans a line break now updates the newly created paragraph instead of the deleted one.
Fixed: Equations: SVG export now escapes the equation color attribute so special characters cannot break the image.
Fixed: Document: moving the last heading upward in the Navigation pane, sorting paragraphs, Convert Table to Text, Merge Cells, or inserting a picture into the center or right part of a header or footer no longer gives the line break, tab, or separator it adds the tracked change, comment, link, content control, field, or picture of the text next to it.
Fixed: Document: Quick Parts no longer keep the content controls, fields, and citations of the document they came from.
Fixed: Document: PDF export and page rendering now fill the shape outline rather than a white bounding box behind shadowed non-rectangular shapes.
Fixed: Chemistry formatting: Raise Charge Digits now leaves multi-digit organic C/H ions and non-formula words alone and treats deuterium and tritium as non-metals.
Fixed: Document: Compare Documents now accepts pending formatting revisions and nested changes before comparing so identical documents report zero differences.
Fixed: Document: clicking inside a multi-column section now resolves to the column on the page and section clicked rather than a matching band on an earlier page.
Fixed: Document: joining two paragraphs now keeps bookmarks from the second paragraph so cross-references to them stay intact.
Fixed: Document: cyclic object references from the clipboard are rejected, and internal document walks guard against cycles so they cannot overflow the stack.
Fixed: Equations: parsing equations with many LaTeX commands now runs in linear time instead of copying the remaining text at every backslash.
Fixed: Files: reading ChemDraw text tags now checks link schemes and validates each paragraph's formatting and the line spacing before applying them, keeping the paragraphs that are valid with their bookmarks and index entries.
Fixed: Copy and paste: a pasted paragraph or table border whose color isn't a real color is left out, and Word export writes only real border colors (a border color with transparency keeps its color).
Fixed: Document: equations and fields inside text boxes now measure, lay out, and paint on screen and in PDF export.
Fixed: Document: rejecting a formatting change or switching to Original view now keeps content controls, fields, and citations on the text, and puts the text's language, and whether spelling and grammar are checked, back as they were before the change.
Fixed: Export: shadowed outlined text in PDF and SVG export no longer disables shadows on later text on the same page.
Fixed: Document: pressing Enter in a restarted numbered list now continues the numbering instead of restarting every new item at 1.
Fixed: Files: reading Word DOCPROPERTY fields now matches only the exact Company property name instead of names starting with Company.
Fixed: Document: grammar checks for "a" and "an" now recognize vowel-sound Greek letters and Å so phrases like "an α-amino acid" are not flagged.
Fixed: Document: captions and compound numbers inside text boxes and footnotes are now numbered in their place in the document instead of being left without a number.
