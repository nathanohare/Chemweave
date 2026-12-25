Fixed: Spreadsheet: a formula that reads its own cell through INDIRECT (=INDIRECT("A1") in A1, or two cells that read each other so) shows #CIRC!, where it showed 0.
Fixed: Spreadsheet: a calculation on an array wider than the sheet, SEQUENCE(1,20000)+1, keeps all of its values, not only the first 16,384.
Fixed: Spreadsheet: CHOOSEROWS and CHOOSECOLS give #NUM! for an array too large to make, and SUBSTITUTE and REPLACE give #VALUE! for text longer than a cell can hold, as other functions do, where Chemweave could run out of memory.
Fixed: Spreadsheet: Fourier Analysis no longer reads text such as 1.52.5i as a complex number.
Fixed: Spreadsheet: T.DIST, T.INV, F.DIST, F.INV and the functions like them are right to many digits with millions of degrees of freedom and more, where they were off from the seventh digit on, or far off.
Fixed: Spreadsheet: ISOMZ, ISOABUND and Insert Isotope Pattern read T in a formula as tritium (T2O, CT4), where they gave #VALUE!.
Fixed: Excel files: =SUM(ROW(A1:A5)) and formulas with ROW(INDIRECT("1:5")), COLUMN of several columns or TRANSPOSE inside another function are saved so that Excel gives the same answer.
Fixed: Excel files: a damaged custom view in a file no longer stops Page Setup and printing once it is shown.
Fixed: Excel files: in a workbook that counts dates from 1904, a filter or rule on cells with both dates and times keeps a limit that is a time of day.
Fixed: Spreadsheet: cells shown as chemistry raise the whole charge of common ions typed with no space (Ca2+, Fe3+, Cr6+, SO42-, PO43-).
Fixed: Spreadsheet: formatting a block that crosses hundreds of formatted rows and columns takes less than a second, where it took several.
Fixed: Spreadsheet: a Get Data column set to Percentage reads 5 mol% as 5% and 95% ee as 95%, not 500% and 9500%, and gives an error for a number with another unit.
Fixed: Solver: Evolutionary reports an error when the objective is an error for every set of values that meets the constraints, where it said that it had found a solution.
Fixed: Solver: with whole-number constraints, a later and worse answer no longer replaces the best one found.
Fixed: Solver: Simplex LP stopped by its time or iteration limit before it finds a whole-number answer says that, where it could say that there is no solution.
Fixed: Spreadsheet: an Advanced Filter criterion that is an error finds the cells with that error, where every row passed.
Fixed: Spreadsheet: Go To Special (Blanks, Row differences, Column differences) no longer stops Chemweave for a long time on a sheet with a cell far from the others.
Fixed: Spreadsheet: Circle Invalid Data no longer stops Chemweave for a long time on a sheet with a rule for whole columns and a cell far from the others.
Fixed: Spreadsheet: Remove Duplicates asks you to unmerge merged cells in the rows that would move, unless all of those rows are merged alike, where values ended up hidden under them.
Fixed: Spreadsheet: Subtotal on a table with nothing but old totals leaves them in place when it says that there is nothing to add up.
Fixed: Spreadsheet: the + button of a folded group that starts at the first row or column, with its summary above or to the left, opens it again.
Fixed: Charts from Office files: a series of a sheet with no values in the file no longer shows another sheet's numbers.
