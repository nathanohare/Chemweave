Fixed: Spreadsheet: the Format Painter on many whole rows paints the columns in use instead of all 16,384 cells of each row, so it no longer hangs.
Fixed: Spreadsheet: the Format Painter paints only the selected cells when a copied look is repeated across a whole column or row, instead of spilling into the next column.
Fixed: Spreadsheet: the Format Painter on a whole sheet with one cell far away paints the cells in use without making a cell for every empty one in between.
Fixed: Spreadsheet: the Format Painter paints every cell of a small selection on the sheet's last row.
Fixed: Spreadsheet: an SD file record whose structure can't be read is saved back as it was, instead of as an empty structure.
Fixed: Spreadsheet: saving an SD file with a frozen title row above the header row takes the data item names from the header row.
Fixed: Spreadsheet: Copy and Cut in the Chart Pane take the whole selection, blank cells included, and only cut whole columns, whole rows and huge selections down to the cells in use.
