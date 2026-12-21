Fixed: Spreadsheet: an array formula in an .ods file (such as =LINEST(...) entered over two cells with Ctrl+Shift+Enter) opens with its results again, not as #SPILL!.
Fixed: Spreadsheet: names defined in an .ods file, for the workbook or for one sheet, are read, so formulas that use them no longer show #NAME?.
Fixed: Spreadsheet: a color scale, data bar or icon set in an Excel file whose limit is a cell or a formula is no longer read with another limit in its place: it is left out, and opening the file says so.
Fixed: Spreadsheet: conditional formatting rules in an Excel file such as Text that Contains, Begins With and Ends With that point at a cell (=$D$1) test that cell's text, and are saved so.
Fixed: Spreadsheet: data bars with Automatic limits look the same in Excel as here (bars from zero), with a gradient fill too, and Excel's Automatic is told from its Lowest Value and Highest Value on opening.
Fixed: Spreadsheet: 3 Stars icon sets in an Excel file are read, and saved as Excel's own 3 Stars; other conditional formatting rules only newer versions of Excel have (3 Triangles, 5 Boxes, custom icon sets, rules reading another sheet) are said to be left out on opening, not dropped silently.
Fixed: Spreadsheet: dates left out of a PivotTable in Excel, by unticking them or by a report filter on one date, stay left out after Refresh and in the file saved next.
Fixed: Spreadsheet: a picture or shape turned about 90 or 270 degrees keeps its shape and place when opened from an Excel file, and in Excel when saved from here.
Fixed: Spreadsheet: a filter with (Blanks) unticked in Excel hides the empty rows when it is applied again, not the rows with 0, and is saved the same.
Fixed: Spreadsheet: a property column whose formula reads a block of its own row (=SUM(B2:C2)) keeps the right row after rows are put in or taken out under its header in Excel.
Fixed: Spreadsheet: a dashboard's tiles follow their data when rows or columns are put in or taken out, or the data's sheet is renamed, in Excel.
Fixed: Spreadsheet: Sankey charts, treemaps and decomposition trees, and fits Excel has none of (Arrhenius, Eyring, second order), are kept when rows or columns are put in or taken out, or the data's sheet is renamed, in Excel.
