Fixed: Spreadsheet: an array formula in an .ods file (such as =LINEST(...) entered over two cells with Ctrl+Shift+Enter) opens with its results again, not as #SPILL!.
Fixed: Spreadsheet: names defined in an .ods file, for the workbook or for one sheet, are read, so formulas that use them no longer show #NAME?.
Fixed: Spreadsheet: a color scale, data bar or icon set in an Excel file whose limit is a cell or a formula is no longer read with another limit in its place: it is left out, and opening the file says so.
Fixed: Spreadsheet: conditional formatting rules in an Excel file such as Text that Contains, Begins With and Ends With that point at a cell (=$D$1) test that cell's text, and are saved so.
Fixed: Spreadsheet: data bars with Automatic limits look the same in Excel as here (bars from zero), with a gradient fill too, and Excel's Automatic is told from its Lowest Value and Highest Value on opening.
