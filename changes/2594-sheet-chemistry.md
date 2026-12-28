Fixed: Spreadsheet: Remove Duplicates and Highlight Duplicate Values keep isomers with one SMILES apart where their drawings show which is which, as cisplatin and transplatin do.
Fixed: Spreadsheet: Remove Duplicates and Highlight Duplicate Values tell SMILES with an open end apart by their capitals, so *c1ccccc1 (phenyl) is not taken for *C1CCCCC1 (cyclohexyl). Reactions written as SMILES too.
Fixed: Spreadsheet: Highlight Duplicate Values no longer marks benzene (c1ccccc1) and cyclohexane (C1CCCCC1) as duplicates in a column of SMILES.
Fixed: Spreadsheet: =UNIQUE() on a column of SMILES lists both benzene (c1ccccc1) and cyclohexane (C1CCCCC1). It took them for one, as text that differs in capitals.
Fixed: Spreadsheet: a yield typed as 90% in a well of the screening plate templates is 90, as 90 is, where units are only in the headings. It was kept as 0.9 beside the others.
Fixed: Spreadsheet: a chemistry formula replaced by a number in Excel is no longer put into another cell of its column that holds the formula's old value.
Fixed: Spreadsheet: the enantiomeric excess template names neither peak as major for a racemate, and gives no result for a negative peak area.
