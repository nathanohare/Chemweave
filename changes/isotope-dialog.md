Fixed: Spreadsheet: Insert ▸ Isotope Pattern and the ISOMZ and ISOABUND functions now say that a structure with a wildcard atom (such as *CC) has no isotope pattern, instead of giving numbers as if the wildcard were not there.
Fixed: Analysis panel: a structure with a wildcard atom (such as *CC) no longer shows an ion m/z, isotope pattern or elemental analysis.
Fixed: Spreadsheet: when the chemistry engine fails to load or stops, Insert ▸ Isotope Pattern, sorting, filtering, copying SMILES and saving a workbook no longer wait forever; they report the failure at once. A slow engine is still waited for.
Fixed: Spreadsheet: a formula or SMILES typed into Insert ▸ Isotope Pattern is kept in the table's Compound cell (a typed SMILES now shows as the SMILES itself there), and the peaks follow that cell when you edit it.
Fixed: Canvas: the R-Group Table no longer sends compounds with an empty or open-ended group to the chemistry engine to be analyzed; they show ? as before.
