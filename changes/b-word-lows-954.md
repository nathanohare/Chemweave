Fixed: Files: opening an old Word (.doc) file that has headers, footers or text boxes now says they were left out, as it already does for comments and endnotes.
Fixed: Files: saving a Word document keeps a line after a line break (Shift+Enter) in the same paragraph when only the numbered item's Start At or restart differs, as RTF and OpenDocument files already did.
Fixed: Files: a link in the cell of a table drawn in a Word document is saved as a link when the document is saved as a Word file.
Fixed: Files: opening an OpenDocument (.odt) file whose lists are nested hundreds of levels deep no longer stops with an error: lists nested more than 32 levels deep are left out, and a note says so.
Fixed: Files: opening an OpenDocument (.odt) file with a cropped JPEG picture that gives its resolution only in its Exif data crops it by that resolution instead of at 96 dots per inch.
Fixed: Files: saving a Chem4Word structure that has two parts with no bond between them, such as a salt (Na+ and Cl-), keeps the molecule's name as one molecule instead of losing it.
Under the hood: tests for tracked changes in an equation after a copy and paste and when the changes can't be matched to its runs, and for where the old Word (.doc) test maker writes its header counts.
