Fixed: Spreadsheet: a data table with more than 100,000 results in an opened Excel file keeps the results saved in the file, and says so, also when rows or columns are inserted or deleted, instead of being calculated again at every change.
Fixed: Spreadsheet: Data Analysis output, a PivotTable, query results and a fitted line's cells no longer go over part of a spilled array, which then showed #SPILL!; a message asks for another place.
Fixed: Spreadsheet: Solver's Evolutionary engine says that a constraint is an error when it never gives a number, instead of that there is no solution or that a limit was reached.
Fixed: Spreadsheet: a conditional formatting or data validation formula with an unknown function, name or sheet is refused, and the conditional formatting window stays open with what was typed, to be corrected.
Fixed: Spreadsheet: Isotope Pattern puts its table past hidden columns and rows.
Fixed: Spreadsheet: an exponential or first-order fit set to a value of 0 or less at x = 0, as a file can have it, shows no line instead of one that ignores the value.
Fixed: Spreadsheet: a chart's fitted line is drawn for x values near 1E15 that differ by 1.
Fixed: Spreadsheet: Regression, LINEST, SLOPE, INTERCEPT, FORECAST and CORREL give an error where values near 1E200 make sums too large to calculate, never NaN, Infinity or 0.
Fixed: Spreadsheet: Regression and LINEST find the line and residuals of points whose x is very large, 1.7E15 and up, where the average of x fell between two numbers.
Fixed: Spreadsheet: the picture of an embedded workbook shows sparklines to the right of or below the cells in use.
Fixed: Spreadsheet: a sparkline of one repeated value runs through the middle of its cell for the largest number possible, too.
Fixed: Spreadsheet: Goal Seek finds an answer that lies just past a wide range where the formula gives no number.
Fixed: Spreadsheet: sorting moves the formatting of a row formatted as a whole with its cells, and cells moved to such a row keep their own formatting.
Fixed: Spreadsheet: MW, FORMULA, HAMMETT, ISOMZ and the other chemistry functions give one answer per cell for a range (A1:A9), a spilled range (A1#) or an array, instead of #VALUE!.
