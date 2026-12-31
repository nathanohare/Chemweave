Fixed: Spreadsheet: a LAMBDA that calls itself more than once at each step without coming to an end gives #NUM! instead of freezing the app.
Fixed: Spreadsheet: formulas such as MAX(IF(A:A<>"",ROW(A:A))) and MAX((A:A<>"")*ROW(A:A)) are calculated at once instead of going over a million rows each.
Fixed: Spreadsheet: a SUMIF or AVERAGEIF in a formula with thousands of terms no longer empties the other formulas' values.
Fixed: Spreadsheet: a thousand formulas that each read whole rows no longer take hundreds of megabytes of memory.
Fixed: Spreadsheet: a formula for a very large range that can't spill says so at once, without filling out its millions of cells first.
Fixed: Spreadsheet: Enter and Tab in a selected block pass over large hidden or merged areas at once.
Fixed: Spreadsheet: formatting a large block over thousands of rows and columns with the same formatting no longer takes long.
Fixed: Spreadsheet: Undo keeps fewer steps after many very large sorts or pastes, so they no longer fill the memory. The last five can always be undone.
Fixed: Spreadsheet: a very large chart shows instead of a blank space, and the pictures of many large charts no longer fill the memory.
Fixed: Spreadsheet: AutoSave says when it cut text to the 32,767 characters that an Excel cell holds.
Under the hood: the filter list, the validation list and PivotTable items sort with one collator, and DUPLICATE keeps the molecules of at most 5 million cells, or of one larger block.
