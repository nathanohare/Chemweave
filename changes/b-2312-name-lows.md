Fixed: Spreadsheet: ROW, COLUMN and OFFSET take cells handed on by another function, a LET name, a LAMBDA's argument or a defined name, such as =ROW(INDEX(A1:A9,3)) or =MAP(A5:A6,LAMBDA(c,ROW(c))), instead of showing #VALUE!.
Fixed: Spreadsheet: SUBTOTAL inside BYROW, BYCOL and MAP leaves out hidden rows, as in Excel.
Fixed: Spreadsheet: ROWS and COLUMNS count a cell that holds an error as one when it comes through a defined name such as =OFFSET(Sheet1!$A$1,0,0), and give the error when the formula itself makes it.
Fixed: Spreadsheet: COUNTIFS and SUMIFS show the error of a range that isn't there, such as INDIRECT("B3#") or a missing sheet inside IF, instead of 0.
Fixed: Spreadsheet: A1# is the cell itself when the formula in A1 gives an array of one value, such as a FILTER with one match, instead of #REF!.
Fixed: Spreadsheet: in an old .xls file, a formula using a defined name that can't be read (one for another workbook's cells) keeps the value Excel last calculated.
