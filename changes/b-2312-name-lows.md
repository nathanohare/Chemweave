Fixed: Spreadsheet: ROW, COLUMN and OFFSET take cells handed on by another function, a LET name, a LAMBDA's argument or a defined name, such as =ROW(INDEX(A1:A9,3)) or =MAP(A5:A6,LAMBDA(c,ROW(c))), instead of showing #VALUE!.
Fixed: Spreadsheet: SUBTOTAL inside BYROW, BYCOL and MAP leaves out hidden rows, as in Excel.
Fixed: Spreadsheet: ROWS and COLUMNS count a cell that holds an error as one when it comes through a defined name that uses OFFSET or another function, and give the error when the formula itself makes it.
Fixed: Spreadsheet: COUNTIFS and SUMIFS show the error of a range that isn't there, such as INDIRECT("B3#") or a missing sheet inside IF, instead of 0.
Fixed: Spreadsheet: A1# is the cell itself when the formula in A1 gives an array of one value, such as =IFERROR(FILTER(B1:B9,A1:A9=7),"") with one match, instead of #REF!.
Fixed: Spreadsheet: in an old .xls file, a formula using a defined name that can't be read (one for another workbook's cells) keeps the value Excel last calculated.
Changed: Spreadsheet: SUM, COUNT, MAX and the like leave out text and TRUE or FALSE in a cell that IF, CHOOSE, INDEX, XLOOKUP or LET gives them, as they do for the cell itself and as in Excel. =SUM(IF(TRUE,A1)) with the text 5 in A1 is 0, not 5.
Fixed: Spreadsheet: text pasted from another program into a large block of cells formatted as Text stays text, so 12.5%, dates and codes such as 00123 keep their characters; other formatting of a large block stays too.
