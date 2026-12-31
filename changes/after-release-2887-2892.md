Fixed: Spreadsheet: SORTBY by many whole columns of a sheet with a value far down no longer runs out of memory.
Fixed: Spreadsheet: A column of formulas with a LAMBDA that calls itself without end stops soon when its name reads a cell beside the formula. Each cell took seconds, so a long column stopped Chemweave responding. Formulas after them that do end give their value instead of #NUM!.
Fixed: Spreadsheet: Tab and Enter in a selected block go past a tall merged cell beside hidden columns or rows at once. It took seconds.
Fixed: SI Project: Compiling an SI from a drive that stops answering no longer waits without end. A picture or spectrum that doesn't open is left out with a note, and the compile ends with a message when a text or structure doesn't.
