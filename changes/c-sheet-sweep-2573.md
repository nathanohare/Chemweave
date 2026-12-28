Fixed: Spreadsheet: Paste Values of whole rows copied from a sheet with a cell far to the side pastes every value an array formula filled in, not only the first.
Fixed: Spreadsheet: after a query is refreshed with its columns in another order, a formula typed in the Total Row (=B3-B2) goes on reading the same columns, and the notes on the Total Row stay.
Fixed: Spreadsheet: a query step that splits a column at each delimiter makes another column when a refresh brings values with more pieces, instead of leaving the last pieces out.
Fixed: Spreadsheet: a formula over a very large empty block (=SUM(A1:XFD1048576) with a cell in the last corner) shows #NUM! instead of using up all memory, and a query or a PivotTable of such a sheet says that it has too many cells.
Fixed: Spreadsheet: conditional formatting on a large block with few cells filled in no longer stops Chemweave.
Fixed: Spreadsheet: a PivotTable with thousands of items on both its rows and its columns says that it would be too large, instead of using up all memory.
Fixed: Spreadsheet: LINEST and LOGEST with more than 1,000 columns of x values show #NUM! at once, instead of stopping Chemweave for half a minute.
Fixed: Spreadsheet: Find and Replace All with several blocks selected with Ctrl+click stay in those blocks, instead of changing the whole sheet.
Fixed: Spreadsheet: cutting cells and pasting them into another workbook leaves a picture placed in a cell where it was and says so, instead of deleting it.
Fixed: Spreadsheet: looking up compounds on PubChem skips the cells of hidden columns, as it does those of hidden rows.
Fixed: Excel files: a PivotTable that shows a running total, a rank or a difference keeps it when the file is saved, instead of becoming plain sums.
Fixed: Spreadsheet: in a scatter or bubble chart whose x and y values are in different rows, a hidden row leaves out its point, instead of putting the x values after it with other y values.
Fixed: Spreadsheet: a JSON file with a field named "assay.yield" beside a field yield inside assay gives a column for each, instead of losing one.
Fixed: Spreadsheet: ROW of more than 100,000 rows gives every row number, not only the first, so =SUM(ROW(A1:A100001)) is right.
Fixed: Spreadsheet: MAP over a whole column with a LAMBDA that uses ROW or OFFSET of each cell, itself or through another LAMBDA, gives each empty cell its own answer.
Fixed: Spreadsheet: CONCAT and TEXTJOIN of a whole column with text added (A:A&"x") count the rows past the last one in use, so the text is too long for a cell (#VALUE!), as in Excel, instead of cut short.
Fixed: Spreadsheet: YEAR, MONTH and DAY of a time in the last half second of a day give that day, not the next one.
Fixed: Spreadsheet: Paste SMILES no longer replaces what was typed in the cell while a name was being looked up.
