Fixed: Spreadsheet: a yield typed as 90% in a well of a screening plate is 90 with lowercase row letters or a label such as Plate 1 in the plate's corner, too. It was kept as 0.9.
Fixed: Spreadsheet: the enantiomeric excess template names no major peak where the excess it shows is 0.0, as for areas of 50.0001 and 50.
Fixed: Library: a measured NMR report kept with both of two entries of one compound is listed once.
Fixed: Analysis panel: brackets around an ion with the charge written +2, circled or raised (²⁺) are read as a charge's, as 2+ is, not as a repeat unit's.
Fixed: Command line: a name of more than 80 characters is saved whole in an SD file, as the spreadsheet saves it. Its end was lost.
Changed: Command line: an Excel file with a different link in each of thousands of cells is read much faster.
Changed: Charts: a smoothed line through hundreds of thousands of points takes far less memory to draw.
Fixed: Charts: a dashed line that rises in steps keeps its length and its dashes with thousands of points.
Fixed: Excel files: a chart with a gradient behind it gets the background color that counts each of the gradient's colors for as much of it as it has. All of them counted alike.
Fixed: Excel files: showing a folded group shows no row that fails a filter's condition when the sheet has another condition that Chemweave does not read, such as Top 10.
Changed: Excel files: a sheet with thousands of folded groups and filtered rows opens faster.
Fixed: Excel files: a chart in a file whose series take their x and y values from more than 255 sheets in all keeps the values of every one.
Changed: Excel files: an Excel 97-2003 file with a very long formula shared by thousands of cells opens much faster.
Fixed: Spreadsheet: a formula that refers to its own cell through INDIRECT no longer makes the sheet count as many more rows in use.
Fixed: Spreadsheet: formulas that each refer to their own cell through INDIRECT all show #CIRC!, also when there are more than 100. They showed 0.
Fixed: Spreadsheet: =F.DIST() gives the density for x next to 0, where it gave 0.
Fixed: Spreadsheet: =CHISQ.INV.RT() keeps its precision for a probability next to 1.
Changed: Spreadsheet: Circle Invalid Data is faster in a sheet with many rules on empty cells.
Changed: Charts: a chart with very many series named by the same cells lists their names faster.
Fixed: Spreadsheet: a dashboard tile can no longer be placed or made so far down (past 10,000 rows) that the saved workbook loses the whole dashboard when it is opened again.
Fixed: Spreadsheet: Increase Indent on a whole row keeps a bold column bold where they cross, in a workbook whose Normal style is bold.
Fixed: Spreadsheet: a tiny amount typed in another unit, 0.000001 mM in a cell in M, shows its value. It showed 0.
Fixed: Spreadsheet: Highlight Duplicate Values keeps CO and Co apart under a Formula heading also when the first cell under the heading is blank or a number.
