Fixed: Spreadsheets: Enter with several blocks selected goes down each column (or the way chosen in Settings), as it does in one block, instead of across the rows.
Fixed: Spreadsheets: Ctrl+click on a selected cell beside merged cells, or on a row or column that runs through some, leaves it out of what the next command changes.
Fixed: Spreadsheets: Shift+click with the insertion point before the # of a reference such as B2# gives a formula that can be entered.
Fixed: Spreadsheets: inserting rows or columns at several places at once is no longer refused when nothing would be pushed off the sheet.
Fixed: Spreadsheets: a name given by LET or LAMBDA that is spelled like a defined name no longer gives #CIRC! in the cell the defined name is of.
Fixed: Spreadsheets: the windows for data validation and conditional formatting say when a formula names a function or name that isn't there, also when the formula uses IFNA, ISNA or another error function elsewhere.
Fixed: Spreadsheets: a reference such as B1# reads the answer of a chemistry function (MW, HAMMETT, ISOMZ) given an array of one value, instead of showing #REF!.
Fixed: Spreadsheets: HAMMETT and the other chemistry functions read the drawing in a range of one cell (A1:A1), as they do for A1.
Fixed: Spreadsheets: @ before a value calculated from an array of one gives a single value.
Fixed: Spreadsheets: IFERROR and ISERROR catch the error of XLOOKUP with too many * in its pattern also inside ROW, ROWS and COLUMNS.
Fixed: Spreadsheets: a Solver model from a file that leaves out some of its limits keeps the others.
Fixed: Spreadsheets: a histogram asked for one bin has one bin however far apart the numbers are.
Fixed: Spreadsheets: sorting a very long block moves the formatting of an empty row filled whole along with it, as in a short block.
Fixed: Spreadsheets: Data Analysis, PivotTables and queries can ask to replace cells that hold a very large amount of text, instead of stopping with an error.
Fixed: Spreadsheets: Change Source in the Query Editor shows the file chosen last, even if one chosen before it takes longer to read.
Fixed: Excel files: a damaged link to another workbook no longer takes a web link for that workbook.
Fixed: Excel files: a link to another workbook keeps its saved values when a comment in it mentions another link.
Fixed: Spreadsheets: deleting many rows is quick with defined names that start in them and end at the cell that uses them.
Under the hood: Spreadsheets: many small spilled arrays with formatted cells take less time to lay out, and failures of the chemistry engine no longer take up memory for answers that were dropped.
