Fixed: Files: opening an RTF file that ends in the middle of a table cell keeps that cell's text, with the cells before it, as a last row.
Fixed: Files: opening an RTF file with Japanese, Chinese or Korean text reads a character whole when one of its two bytes is written plainly and the other as a hex escape, and reads UTF-8 and Macintosh RTF files with the right letters.
Fixed: Files: a page break inside an RTF footnote at the very start of a document now splits the footnote's paragraph.
Fixed: Files: saving an RTF file keeps a text box's anchor in the look of the text around it (bold, italic, size and font).
Fixed: Files: opening a Word document with a drop-down form field whose list has an empty entry picks the entry Word had selected.
Fixed: Files: opening a Word document where a text box follows a table drawn here no longer empties the text box when its first line matches the table's notes.
Fixed: Files: opening an old Word (.doc) file no longer shows the result of a field nested in another field's code, such as one inside an IF field.
Fixed: Files: opening an old Word (.doc) file keeps its bookmarks, so links to them (#bookmark) go somewhere; Word's own hidden bookmarks are kept only where a link uses them.
Fixed: Files: opening an OpenDocument (.odt) file with several page layouts uses the one the first page's master page names for the paper size and margins.
Fixed: Files: saving an OpenDocument (.odt) file writes each bookmark name once and keeps the bookmarks of paragraphs holding a table, a bibliography, a header or a footer.
Fixed: Files: Review ▸ Compare for documents and presentations accepts macro-enabled files and templates (.docm, .dotx, .dotm, .pptm, .potx, .ppsx and the like), and the document picker also reads RTF, OpenDocument and old Word files.
Fixed: Files: the command line reads macro-enabled files, templates and slide shows (.docm, .dotx, .dotm, .pptm, .potx, .potm, .ppsx, .ppsm) as the Word or PowerPoint files they are, and reads a Word or PowerPoint file by what it holds, so a presentation named .docx is read as slides.
Fixed: Files: saving a document or presentation no longer stops when a drawing's picture cannot be made; the picture is left out and the file says so, as it does for a picture or background it cannot convert.
Fixed: Files: opening an RTF file that ends after a table no longer adds an empty last row, puts the table before the text that follows its last cell, keeps a header or footer table that ends without a closing row, and reads a stray table-paragraph mark with no table as an ordinary paragraph.
Fixed: Files: opening an RTF file reads a double-byte character (Japanese, Chinese, Korean) whole across a line break or an escaped brace, and treats Shift_JIS half-width katakana as one-byte letters.
Fixed: Files: opening an RTF file keeps a page break that follows a line break inside a footnote or table cell, and leaves out the result of a field nested in another field's code.
Fixed: Files: opening an old Word (.doc) file with thousands of unclosed fields is no longer slow, and a bookmark that starts after a line break in a paragraph, or after the last paragraph, is kept on that paragraph.
Fixed: Files: saving an OpenDocument (.odt) file treats bookmark names that differ only in capitals as one, keeps the bookmarks of an empty table or bibliography, and reads the page layout from the first table's style or past a deleted paragraph.
Fixed: Files: saving a workbook no longer stops when a structure's picture cannot be made; the picture is left out and the file says so. A drawing in a Word file whose picture cannot be made is now said so too.
