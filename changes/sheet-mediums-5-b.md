Fixed: Spreadsheet: the Format Painter and Paste on many whole rows go only as far across as the cells in use, instead of through every column of each row, so they no longer hang; formatting of empty cells further across is still replaced and copied.
Fixed: Spreadsheet: the Format Painter paints only the selected cells when a copied look is repeated across a whole column or row, instead of spilling into the next column.
Fixed: Spreadsheet: the Format Painter on a whole sheet with one cell far away paints the cells that hold something without making a cell for every empty one in between.
Fixed: Spreadsheet: the Format Painter paints every cell of a small selection on the sheet's last rows, and a long run down to the foot of the sheet no longer makes a cell for every empty row.
Fixed: Spreadsheet: an SD file record whose structure can't be read keeps its molfile and is saved back with it, instead of as an empty structure.
Fixed: Spreadsheet: saving an SD file with a frozen title row above the header row takes the data item names from the header row, and a frozen header row over a first record with no structure is still the header.
Fixed: Spreadsheet: Copy and Cut, on the sheet and in the Chart Data pane, take the whole selection, blank cells included, and only cut whole columns, whole rows and huge selections down to the cells in use.
