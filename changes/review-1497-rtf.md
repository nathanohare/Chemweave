Fixed: Document: saving as RTF keeps each table's own lines (a three-line ACS table or a table with no lines is no longer boxed in a full grid), its cell shading, borders and vertical alignment, and its table style's colors; opening an RTF file reads them too.
Fixed: Document: a spreadsheet, equation or other object embedded in an RTF file shows as its picture when the file is opened, instead of vanishing, and a note says so, or says when it had no picture that can be shown. Windows metafile pictures (EMF and WMF) are kept too; a WMF shows as a gray box and is saved back unchanged.
Fixed: Document: a table's heading rows still repeat on each page after it is saved as RTF, and are read as heading rows when an RTF file is opened.
Fixed: Document: saving as RTF no longer turns left-aligned text into justified text or adds space after paragraphs and in table cells.
Fixed: Document: Greek letters and signs in the Symbol font (the α of α-pinene) open from RTF files as those letters, not as Latin ones, and a symbol put in with a SYMBOL field is no longer lost.
Fixed: Document: in tables from RTF files, cells after a merged cell stay over their own columns.
Fixed: Document: a table inside a table cell in an RTF file no longer opens with the text of its cells run together: there is a tab after each cell and a new line for each row, and a note says so.
Fixed: Document: two tables next to each other, in the text or in a header or footer, stay two tables when saved as RTF, instead of being joined into one.
Fixed: Document: a page break before a table is kept when the document is saved as RTF and opened again.
Fixed: Document: footnotes and endnotes keep their paragraphs' alignment, indents, spacing, tab stops and lists when saved as RTF and opened again.
