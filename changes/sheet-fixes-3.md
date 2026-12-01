Fixed: Spreadsheet: opening an Excel file keeps a sheet whose name contains text such as _xlfn. exactly as named in formulas, and saving no longer changes a sheet name that looks like a function.
Fixed: Spreadsheet: LINEST, LOGEST and the Regression tool keep a predictor whose values are large but vary a little (such as timestamps or large counts) instead of dropping it.
Fixed: Spreadsheet: Solver refuses a huge block of variable cells at once with its "at most 200 variable cells" message, instead of freezing while it lists them.
Fixed: Spreadsheet: a long weekday series (Series with Weekday) fills quickly, however many rows it has.
Fixed: Spreadsheet: Fitted Line in Cells says, when the data has hidden rows or columns, that its formulas count them as Excel does, while the chart leaves them out.
Changed: Spreadsheet: the Isotope Pattern window and its message say that the masses and heights follow the structure, while the list of peaks stays as it was made.
Fixed: Spreadsheet: changing the workbook theme keeps Bold, Italic, Size, fonts and borders you set by hand on a cell with a cell style, and changes only its theme colours.
Fixed: Spreadsheet: Compound on a very large selection no longer scans every empty cell of it.
Fixed: Spreadsheet: pictures of a workbook that has been closed are no longer kept in memory.
Fixed: Pictures: a Word or PowerPoint picture that draws the same EMF+ bitmap several times no longer repeats its data, so exported SVG files are smaller.
Fixed: Pictures: text set to 100% transparency (and partly transparent text and shapes) is transparent in SVG, PDF, EPS and EMF exports of a drawing, not drawn solid.
Fixed: Pictures: a damaged EMF picture with a line that claims more points than it holds no longer draws a stray line to the next record's numbers.
