Fixed: Slides: in Notes Page view, deleting one of two alike characters in a note removes that character's bold, italic or underlining, not its neighbor's.
Fixed: Spreadsheet: a scatter chart tile on a dashboard saved by an earlier version, with rows of the same label combined, can be cleared in its settings (Same labels ▸ One point per row), with the "Average" axis title that setting gave.
Fixed: Spreadsheet: a dashboard table tile whose row limit in the file is 0, below 0 or not a number shows the usual 200 rows instead of none or too few, and Most rows takes only whole numbers of 1 or more; a table one row over its limit says "1 more row".
Fixed: Spreadsheet: the fill handle shows on a cell in the last row, so it can be filled right, left or up, as in Excel.
Fixed: Spreadsheet: Structure from Name or SMILES, Sort, Isotope Pattern and Insert Property Columns enter what is still being typed in a cell first, so a name typed without pressing Enter is read.
Fixed: Spreadsheet: in the Chart Pane, Chart All the Data, and a chart of all the data changed to a type that can't take it whole, say when the data is too large to chart, instead of keeping the chart without a word.
Fixed: Spreadsheet: formulas with defined names that use each other many times over are calculated in a moment instead of seconds.
Fixed: SI Project: an HRMS error that can't be calculated shows as a problem ("not calculated"), never with a check mark.
Under the hood: a chart's log axis is padded only from bounds above zero, so it can never be given infinite bounds.
Under the hood: the structure panel and Copy as SMILES ask the chemistry engine in the structure's own workbook's drawing style, given explicitly.
Under the hood: the change-file check finds the style guide's banned words (caret, look, work out, menu paths with >) in the lines a pull request adds, as the UI text lint does in the app; the banned-word list is in a file of its own.
Under the hood: tests for the fill handle's drag, a cancelled drag in Customize the Ribbon, and a Structure Gallery tile's card limit through a save and reopen.
