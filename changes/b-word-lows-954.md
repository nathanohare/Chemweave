Fixed: Files: opening an old Word (.doc) file that has text in a header or footer, or text boxes, now says they were left out, as it already does for comments and endnotes.
Fixed: Files: saving a Word document keeps a line after a line break (Shift+Enter) in the same paragraph when only the numbered item's Start At or restart differs, as RTF and OpenDocument files already did.
Fixed: Files: a link in the cell of a table drawn in a Word document is saved as a link when the document is saved as a Word file.
Fixed: Files: opening an OpenDocument (.odt) file whose lists, sections or spans are nested a thousand levels deep or more no longer stops with an error: what is nested more than 64 levels deep is read flat, its text is kept, and a note says so.
Under the hood: tests for tracked changes in an equation after a copy and paste and when the changes can't be matched to its runs, and for where the old Word (.doc) test maker writes its header counts and header stories.
