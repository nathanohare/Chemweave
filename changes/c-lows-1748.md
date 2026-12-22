Fixed: Check NMR Data: a report in acetone with the lock's solvent in brackets, "acetone (CDCl3 lock)", is read as in acetone, not CDCl3.
Fixed: SI Project: the solvent of a 2H report with the lock in its bracket, "CHCl3 (D2O external lock)" or "CHCl3 (D2O, lock)", is CHCl3 alone.
Fixed: Check NMR Data: a report's own header written with a semicolon, "(400 MHz; CDCl3)", is read beside a literature comparison.
Fixed: SI Project: a temperature given in both units after the δ, "δ 298 [25 °C]: 171.4", is no longer read as a shift.
Fixed: Canvas: palladium(II) acetate and acetylacetonate drawn with labels that keep their charge (OAc, acac on Pd2+) are counted as MX₂ and ML₂X₂, not as cations with neutral ligands; an acetate between two metals gives X to one and L to the other.
Fixed: Files: saving a CDX file says when the comment of the document or of a page has characters the format cannot hold.
Fixed: Command line: comparing two drawings tells an S-shaped arrow in a frame from its mirror image.
Fixed: Command line: add_figure accepts a true or false setting given as text, and refuses any other text instead of reading "false" as true.
Fixed: Spreadsheet: after clicking elsewhere in a formula being typed, the next cell clicked is added there and no longer replaces the last reference.
Fixed: Spreadsheet: clicking a cell while typing in the formula bar shows its address in the bar too.
Fixed: Spreadsheet: Show Details on a PivotTable asks for a refresh when its filter now covers other items than the sheet says.
Fixed: SI Project: in the Live Preview, a section after tall HRMS reports has the page number it prints with.
Fixed: SI Project: the Live Preview's page numbers are right when a large heading leaves no room for a spectrum on the first spectra page.
Fixed: SI Project: a landscape section after the Spectra section and its HRMS reports has the page number it prints with in the Live Preview.
Fixed: SI Project: the Spectra section shown on its own is numbered from S1 when nothing prints before it.
Fixed: SI Project: "of {pages}" in the header or footer shows the whole document's number of pages when the Spectra section is shown on its own.
