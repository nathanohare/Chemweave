Fixed: Spreadsheet: Subtotal and Remove All take a moment on a table with a thousand groups, where they froze the window for half a minute or more.
Fixed: Spreadsheet: a PivotTable with Σ Values on Rows gives each group a subtotal line for every value, named, after the group's items; only the first value's subtotal was shown.
Fixed: Spreadsheet: a PivotTable on a date or percentage field shows 2024-01-05 or 5% as its source does, in the report, Filter Items and Show Details, not numbers such as 45296.
Fixed: Spreadsheet: dates filtered out of a PivotTable in Excel stay filtered out when the file is opened.
Fixed: Spreadsheet: Replace Values in the Query Editor finds dates, percentages and True/False as the editor shows them.
Fixed: Spreadsheet: a filter in the Query Editor on whole numbers (or dates) compares with the number or time typed, so "is greater than 89.5" keeps 90.
Fixed: Spreadsheet: running Auto Outline again makes the same groups over, and no longer puts a second copy inside each one.
Fixed: Spreadsheet: Subtotal keeps the labels of the total rows when the At each change in column is subtotaled itself: they go in the nearest column with no subtotal.
Fixed: Spreadsheet: with Σ Values on Rows, a PivotTable's one column of numbers is headed Total, not with the first value's name.
Fixed: Spreadsheet: Replace Values in the Query Editor replaces numbers in a column that mixes numbers and words.
Fixed: Spreadsheet: Get Data loads JSON whose table is under a name with a dot in it, such as run.1.
Fixed: Spreadsheet: Get Data From Web stops a cell that spans rows at the end of its table, so no rows are added that the page doesn't show.
Fixed: Spreadsheet: Solver holds each constrained cell to its own limit when the limits are a block on another sheet or a named block, and says so when the sizes don't match.
Fixed: Spreadsheet: Solver's Simplex LP says there is no solution when two limits contradict each other, also beside a very large third limit.
Fixed: Spreadsheet: a Solver model saved on a sheet with a comma in its name can be opened and solved again.
