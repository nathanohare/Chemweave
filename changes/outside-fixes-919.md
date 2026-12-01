Fixed: Spreadsheet: Insert ▸ Isotope Pattern no longer reads text past the sheet's edges, such as XFE2, as a cell (it read the cell at the end of the row above), and no longer inserts a lone proton peak for C0.
Fixed: Spreadsheet: Insert ▸ Isotope Pattern reads C10 as the cell when that cell's formula is still being worked out, not as ten carbon atoms.
Fixed: Analysis panel: a structure with an isotope label but no SMILES, such as a very long chain or one with a numbered repeat group, shows no isotope pattern rather than one for natural abundance.
Fixed: Analysis panel: an ion that loses the labeled atom, such as C[18OH] with [M+H-H2O]+, now gets its isotope pattern and its right m/z.
Fixed: Analysis panel: an isotope label on an aromatic tellurium, as in [130Te]tellurophene, is read for the isotope pattern.
Under the hood: the CDXML picture limit is checked with a real picture padded past it, and the check that every unpack is capped also runs on Windows.
