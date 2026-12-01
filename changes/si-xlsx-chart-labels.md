Fixed: SI Project: an Excel mass-spec report whose parts together would unpack to more than 1 GB is refused instead of filling the memory.
Fixed: Spreadsheet: in Add Series, a name such as C10 or CO2 stays the name typed unless that cell has something in it; a name written with = or $ (=C10, $C$10), or one that can't be a formula (A1), is always read as a cell.
Fixed: SI Project: Import SI reads an HRMS ion formula with an isotope label, such as C[13C]H5O2, and gives the compound its labeled formula.
