Fixed: Spreadsheet: Insert ▸ Isotope Pattern no longer reads text past the sheet's edges, such as XFE2, as a cell (it read the cell at the end of the row above), and no longer inserts a lone proton peak for C0, which has no atoms.
Fixed: Spreadsheet: Insert ▸ Isotope Pattern reads C10 as the cell when that cell's formula is still being worked out, and waits for its value, instead of reading ten carbon atoms or saying the cell has no compound.
Fixed: Analysis panel: a structure with an isotope label but no SMILES, such as a very long chain or one with a numbered repeat group, shows no isotope pattern rather than one for natural abundance, and no m/z for an ion that loses atoms, since which atoms leave can't be told.
Fixed: Analysis panel: an ion that loses the labeled atom, such as C[18OH] with [M+H-H2O]+, now gets its isotope pattern and its right m/z.
Fixed: Analysis panel: an isotope label on an aromatic tellurium, written in lowercase SMILES as c1cc[130te]c1, is read for the isotope pattern.
Fixed: Spreadsheet: HRMS() takes labeled atoms in a loss as the Analysis panel and ISOMZ do, so C[18OH] with [M+H-H2O]+ gives 15.0229, not 17.0272.
Fixed: SI Project: the HRMS check of a labeled compound whose ion loses the labeled atom, such as C[18OH] with [M+H-H2O]+, works out its m/z instead of saying the ion removes atoms the structure does not have.
Fixed: Analysis panel and Spreadsheet: a loss of H from a deuterated compound with no other H, such as D2O with [M-H]-, takes a D instead of giving no ion.
Under the hood: the CDXML picture limit is checked with a real picture padded past it, and the check that every unpack is capped also runs on Windows.
