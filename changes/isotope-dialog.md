Fixed: Spreadsheet: Isotope Pattern and the ISOMZ and ISOABUND functions now say that a structure with a wildcard atom (such as *CC) has no isotope pattern, instead of giving numbers for the rest of it.
Fixed: Spreadsheet: Insert ▸ Isotope Pattern no longer waits for ever when the chemistry engine does not load; it stops after a few seconds and says so.
Fixed: Spreadsheet: a formula or SMILES typed into Insert ▸ Isotope Pattern is kept in the table's Compound cell, and the peaks follow that cell when you edit it.
Fixed: Canvas: the R-Group Table no longer calculates formulas and masses for compounds that have an empty or open-ended group (they show ?), so large tables are made faster.
