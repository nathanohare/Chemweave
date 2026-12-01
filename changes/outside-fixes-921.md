Fixed: SI Project: an Excel mass-spec report with one sheet too large to read is refused before any of its other sheets are unpacked.
Fixed: Spreadsheet: in Add Series, a name such as T2 or TcO2 stays the name typed when that cell is empty; a cell on another sheet (Sheet2!C10) is read as a cell; and a cell holding a formula is read as a cell even while the formula gives empty text.
Fixed: SI Project: Import SI reads an HRMS formula whose only numbers are isotope labels, such as [13C]O, and takes the D of an [M+D]+ ion off a formula written with [2H].
Fixed: SI Project: Import SI no longer gives a compound an isotope label when the HRMS line names a natural isotope peak, such as "calcd for C2H5[81Br]"; the compound keeps its ordinary formula.
