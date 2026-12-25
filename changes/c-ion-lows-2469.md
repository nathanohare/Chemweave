Fixed: Files: An ion with its mass typed raised and no hydrogens of its own, such as ¹⁸O⁻ or ¹⁵N⁺, opens from a ChemDraw file as it was typed.
Fixed: Files: Such an ion with a space before or after it opens as that ion, too, and a mass typed before a label is read for the atom it stands before.
Fixed: Canvas: Brackets marked with a double dagger before the dot or the charge, ‡•, are read as a transition state's, not as a polymer's.
Fixed: Files: Brackets that mark a transition state, a radical or an ion are no longer saved as polymer brackets in MOL, SDF and RXN files, and the Analysis panel and the command line no longer count them as a repeat unit: butane in brackets marked •+ is C₄H₁₀, not C₂H₆(C₂H₄)•+.
Fixed: Document: Pasted white text is no longer left white over a background color the style mixes, with color-mix() or light-dark(), which may be pale.
Fixed: Document: Pasted white text on a pale gradient over a dark color is read against the gradient, and against the color under a gradient that fades out.
Fixed: Canvas: The R-Group Table puts a shown structure away with Esc wherever the typing point is in the window, and the window stays open.
Fixed: Canvas: The + menu of the R-Group Table names a column without a heading by whole characters of its first value.
Fixed: Spreadsheet: A custom view saved by an earlier version, whose filter has no condition, leaves no rows marked as filtered.
Fixed: Analysis panel: Estimated boiling points at 1 atm are about 1 °C different: the fit behind them now leaves out the boiling points a source says the compound decomposes at, "dec." included.
Fixed: Analysis panel: "DEC" for diethyl carbonate, and a count of decimal places, are no longer read as decomposition.
Fixed: SI Project: Compound IDs are read with (RS)-, DL-, rel- or ent- before them, and with rac, rel, (RS) or (±) after them, such as 3-rac or 3a (rac).
