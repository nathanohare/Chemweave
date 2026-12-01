Fixed: Spreadsheet: SD files whose records repeat a data item keep every value, each in a column of its own, and save them back as separate items.
Fixed: Spreadsheet: an SD file's Name data item stays a data item when saved, instead of becoming the records' titles and disappearing.
Fixed: Spreadsheet and Compound Library: an SD file whose last record is cut short opens with a note saying a record was left out, instead of skipping it silently.
Fixed: Spreadsheet and Compound Library: saving an SD file no longer breaks it when a cell's text starts with blank lines, has a line starting $$$$, or a column header runs over two lines.
Fixed: Spreadsheet: a CSV file with more than 16,384 fields in a row leaves out the ones past column XFD, with a note, instead of putting them in the next row's cells.
Fixed: Spreadsheet: saving a sheet as CSV with a few cells far apart no longer looks at every empty cell between them.
Fixed: a table pasted from a web page with huge column or row spans is held to the table's real size instead of making millions of cells.
Fixed: a table pasted from a web page or Word keeps cells merged down over several rows, on drawings, slides, documents and in SI tables; merged cells pasted into an SI table also no longer gain an extra column.
Fixed: Spreadsheet: a chart template's data is never typed into the hidden cells of a merged range, into an old-style array formula's block, or with its chart reaching past column XFD, and a formatted empty cell far down no longer pushes it to the end of the sheet.
