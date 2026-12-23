Fixed: Spreadsheet: a defined name whose reference has no $ (=Sheet1!A1) stands for a different cell in each formula that uses it, as in Excel, instead of always the same cell, so formulas in Excel files using such names show the right values.
Fixed: Spreadsheet: old .xls and OpenDocument files keep their defined names with relative references, which were left out before.
Changed: Spreadsheet: names defined without $ in earlier versions now depend on the cell using them. Opening such a workbook says which ones; add the $ in Name Manager to keep the same cells.
