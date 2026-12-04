Fixed: Spreadsheet: SD files whose records repeat a data item keep every value, each in a column of its own, and save them back as separate items; items past column XFD are left out with a note.
Fixed: Spreadsheet: an SD file's Name data item stays a data item when saved, instead of becoming the records' titles and disappearing (the file opens with an empty Name column for the titles beside it).
Fixed: Spreadsheet and Compound Library: an SD file whose last record is cut short opens with a note saying a record was left out, instead of skipping it silently.
Fixed: Spreadsheet and Compound Library: saving an SD file no longer breaks it when a cell's text starts with blank lines or has a line starting $$$$, a title starts $$$$, or a column header runs over two lines.
Fixed: Spreadsheet: a CSV file with more than 16,384 fields in a row leaves out the ones past column XFD, with a note, instead of putting them in the next row's cells.
Fixed: Spreadsheet: saving a sheet as CSV with a few cells far apart no longer looks at, or builds a row for, every empty cell between them.
Fixed: Copy and paste: a table pasted from a web page with huge column or row spans is held to the table's real size instead of making millions of cells.
Fixed: Copy and paste: a table pasted from a web page or Word keeps cells merged down over several rows, on drawings, slides, documents and in SI tables.
Fixed: SI Project: merged cells pasted into an SI table no longer gain an extra empty column.
Fixed: Spreadsheet: a chart template's data is never typed into the hidden cells of a merged range.
Fixed: Spreadsheet: a chart template placed near column XFD keeps its whole chart on the sheet.
Fixed: Spreadsheet: a chart template's data is never typed into an old-style array formula's block while it is blocked.
Fixed: Spreadsheet: a formatted empty cell far down no longer pushes a chart template's data to the end of the sheet.
