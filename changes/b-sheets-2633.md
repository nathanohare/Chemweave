Fixed: Excel files: when a conditional formatting rule saved by Chemweave is damaged, the other rules keep their order.
Fixed: Excel files: when a data validation rule saved by Chemweave is damaged, the other rules keep their order.
Fixed: Excel files: new conditional formatting and data validation rules no longer share an id after opening a file with very large rule ids.
Fixed: Excel files: an embedded object whose position is written with much space in it moves with its cells and keeps its size when rows or columns are inserted.
Fixed: Excel files: a sheet whose name has to be changed for Excel keeps the fitted heights of its rows with structures.
Fixed: Excel files: calls to a sheet's own function named ANCHORARRAY or SINGLE are kept when the file is opened.
Fixed: Excel files: in a workbook with damaged document properties whose sheets were numbered again, each sheet gets its own column formulas and dashboard back.
Fixed: Spreadsheets: a cut data table can no longer be pasted over the cell it tries its values in. A message names the cell.
Fixed: Spreadsheets: a table cut and pasted onto the first cell of a merged block unmerges the block.
Fixed: Spreadsheets: renaming a name that stands for another LAMBDA name also updates the formulas that call it.
Fixed: Spreadsheets: cutting many formulas to another sheet is quick in a workbook with thousands of names.
Fixed: Spreadsheets: copying whole columns takes along a merged block when it is all they hold, and pasting them on as many selected columns puts them in once.
Fixed: Spreadsheets: printed text that goes on over the next page keeps its own formatting there, not that of the empty cell under it.
Fixed: Spreadsheets: the Format box in the Side Panel keeps the insertion point and what is being typed when a structure's properties are added above it.
Fixed: Spreadsheets: Fill Down and Fill Right with thousands of blocks selected are quick beside thousands of spilled arrays.
Fixed: Spreadsheets: Go To Special ▸ Precedents and Dependents include the cells SUMIF and AVERAGEIF add when their ranges are defined names.
Fixed: Spreadsheets: Go To Special ▸ Precedents works on a very large selection with few cells in it.
Fixed: Spreadsheets: INDEX gives the right values for a column past the last cell in use of an array made from whole rows.
Fixed: Spreadsheets: MEDIAN, NPV and other functions given tens of millions of numbers show #NUM! instead of stopping Chemweave for a long time.
Fixed: Spreadsheets: Solver no longer takes a result of a data table, a structure or a compound as a variable cell, and Goal Seek no longer takes a result of a data table as its changing cell.
