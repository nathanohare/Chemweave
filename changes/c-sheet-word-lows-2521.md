Fixed: Spreadsheet: a formula that reads its own cell through INDIRECT now shows #CIRC! also where the answer doesn't depend on that cell: =LEN(INDIRECT("A1")) in A1 showed 1.
Fixed: Spreadsheet: T.DIST and the other t functions are right near 0 with 10^16 and more degrees of freedom.
Fixed: Excel files: a formula that gives INDEX its row or column from TRANSPOSE(INDIRECT(…)) is saved as a dynamic array formula.
Fixed: Excel files: a formula that works on each cell of a named block, =SUM(ROW(data)) or =SUM(data*2), also one whose name is made with OFFSET, is saved as a dynamic array formula, so Excel shows the same number. One that an older file has as an ordinary formula is shown with @, =SUM(@data*2), as Excel shows it.
Fixed: Excel files: a PivotTable whose source is a sheet's own name keeps its Chemweave settings when a table on that sheet has the same name.
Fixed: Excel files: a PivotTable of a table is read as Excel changed it once a name of the workbook has taken the table's name.
Fixed: Excel files: a PivotTable of a table that another program saved with a sheet's name beside the table's still finds the table once it is moved to another sheet.
Changed: Word files: a document with thousands of empty lines moved with Track Changes on is saved much faster.
Fixed: Word files: a deleted Reference in a header or footer keeps the words of its target that were deleted with Track Changes on.
