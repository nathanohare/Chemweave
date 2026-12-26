Fixed: Spreadsheet: A cell with Formula Style in a saved Excel file, such as H2SO4, no longer keeps its lowered numbers after Formula Style is turned off.
Fixed: Spreadsheet: A filter takes in the rows Excel added to the end of its list or table, and its test for text that ends with a * is read as that.
Fixed: Spreadsheet: A cell of an Excel file whose value has nothing in it opens empty, not as 0, FALSE or another cell's text, and an add-in's function such as ADDIN.MW is saved as a formula.
Fixed: Spreadsheet: A dynamic array formula Chemweave can't read, such as one with a table's columns or GROUPBY, is saved as one again, so Excel puts no @ in it.
Fixed: Spreadsheet: A chemistry formula keeps the value Excel shows when a cell it reads was cut on a sheet that was renamed there too, and when its own row was deleted after it was cut.
Fixed: Spreadsheet: A chart or axis title linked to a cell in Excel keeps its words, and a combo chart with every series on the second axis is saved without empty first axes.
Fixed: Spreadsheet: An old .xls formula that calls a macro command shows its saved value, not another function.
Fixed: Spreadsheet: In .ods files, hidden rows at the end that have a height stay hidden, FILTER and SORT are read under Excel's prefix, and names of whole rows and ranges from a sheet to a later one are read right.
