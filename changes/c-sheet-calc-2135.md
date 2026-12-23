Fixed: Spreadsheet: SLOPE, RSQ, CORREL, FORECAST, the variance, standard deviation and covariance functions, SKEW, KURT and the R² of a fitted line keep their precision for numbers near 1E15 and above, such as times in microseconds.
Fixed: Spreadsheet: LINEST and Regression no longer give a standard error of 0 and wrong degrees of freedom for x values too large for their squares, near 1E155 and above.
Fixed: Spreadsheet: Remove Duplicates keeps the formatting of a row that moves up into a row formatted as a whole, and leaves none of it behind.
Fixed: Spreadsheet: sorting whole columns no longer leaves a moved row's formatting on its old place too.
Fixed: Spreadsheet: when Solver stops at a limit with values that break a constraint, it says so and suggests restoring the original values, instead of calling them the best solution.
Fixed: Spreadsheet: a column sparkline whose axis starts and ends at the largest number a cell can hold draws its columns.
Fixed: Spreadsheet: a second-order fitted line keeps to the value at x = 0 set for it, which the chart panel now offers.
Fixed: Spreadsheet: a fitted line that can't have the value set at x = 0 says so, instead of that there are too few points.
Fixed: Spreadsheet: MW and the other property functions, HAMMETT, ISOMZ and ISOABUND read a drawn structure from a cell that INDEX, XLOOKUP, IF, MAP or a defined name gives.
Fixed: Spreadsheet: TAKE and DROP give back the cells they take, so ROW, COLUMN and OFFSET work on them.
Fixed: Spreadsheet: a DUPLICATE formula opened from a plain Excel file looks in all the cells of its list instead of giving #VALUE!.
Fixed: Spreadsheet: a defined name from the cell using it back to row 1 or column A no longer becomes #REF! when that row or column is deleted.
Fixed: Spreadsheet: a formula refused in data validation or conditional formatting because a 3-D reference has no such sheet names the sheet that is missing, not both.
Fixed: Home: the pictures of spreadsheet templates show sparklines to the right of the last column in use.
