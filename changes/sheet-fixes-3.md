Fixed: Spreadsheet: opening an Excel or OpenDocument file no longer changes a quoted sheet name, a table column name or text in quotes that happens to hold an Excel function prefix, and an array reference (A1#) on a quoted sheet opens correctly.
Fixed: Spreadsheet: LINEST, LOGEST and the Regression tool keep a predictor whose values are large but vary a little (such as timestamps or large counts) instead of dropping it.
Fixed: Spreadsheet: Solver refuses a huge block of variable cells, or a constraint over more than 10,000 cells, at once with a message, instead of freezing while it lists them.
Fixed: Spreadsheet: a long weekday series (Series with Weekday) fills quickly, however many rows it has.
Fixed: Spreadsheet: Fitted Line in Cells says, when the data has hidden rows or columns, that its formulas count them as Excel does, while the chart leaves them out.
Changed: Spreadsheet: the Isotope Pattern window and its message say that the masses and heights follow the structure, while the list of peaks stays as it was made.
Fixed: Spreadsheet: changing the workbook theme keeps Bold, Italic, Size, fonts and borders you set by hand on a cell with a cell style, and changes only its theme colours.
Fixed: Spreadsheet: Compound on a very large selection no longer scans every empty cell of it.
Fixed: Spreadsheet: pictures of a workbook that has been closed are no longer kept in memory.
Fixed: Pictures: text and shapes set to be partly or fully transparent are see-through in SVG and PDF exports of a drawing, not drawn solid (EPS and EMF blend them with white; pictures are not made see-through yet).
Fixed: Pictures: a damaged EMF picture with a line that claims more points than it holds no longer draws a stray line to the next record's numbers.
