Fixed: Files: a PDF with a very long run of digits in it no longer makes Chemweave stop responding while it looks for an attached drawing.
Fixed: Files: a PDF with many attachments finds an attached drawing among the first ones again, and one whose other attachment holds text that looks like part of a PDF still opens with its drawing.
Fixed: Copy and paste: pasting text that starts with a great many DOCTYPE lines no longer makes Chemweave slow to respond.
Fixed: Files: a ChemDraw or SVG file whose DOCTYPE has declarations of its own, with brackets, quoted text or comments in them, is told as a drawing when pasted or opened as a picture, and is read by SI projects and the manuscript check.
Fixed: Copy and paste: a molfile with no tab in it pastes as a structure again when the clipboard also holds a web page's table around it, such as a numbered code listing.
Fixed: Copy and paste: on the canvas, an old molfile without a version stamp and a reaction SMILES with CXSMILES extras after a tab paste as structures, not tables, and cells that only start with a molfile's last line paste as cells.
Fixed: Copy and paste: a CXSMILES with a tab in it, copied from another Chemweave window, pastes as its drawing again instead of as its SMILES text.
Fixed: Document: a CXSMILES or reaction SMILES with a tab before its extras pastes as text, not as a two-cell table.
Fixed: Files: an abbreviation saved by an older version and written turned round in a CDXML file (SCl written as ClS) adds only the name it was typed as to the abbreviations when the file is opened.
