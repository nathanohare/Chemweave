Fixed: Molfiles and formulas: an η³-bonded carbonate, oxyallyl or trimethylenemethane has no extra hydrogens on its two ends. Fixes #1292.
Fixed: Molfiles and formulas: an η³-bonded amidinate with groups on its nitrogens (NMe, NPh) is the anion it is, and stays so when the file is opened again.
Fixed: Molfiles and formulas: a cyclopentadienyl ring drawn with single and double bonds and its carbons labeled C keeps its hydrogens, as one drawn with a circle does.
Fixed: Contract Label: an alkene bonded to a metal by both its carbons is no longer taken for a small ring, so contracting it says that its E/Z geometry would be lost.
Fixed: Opening a CML file from Chem4Word keeps its crossed (E or Z not known) double bonds.
Fixed: Opening a CML file reads molecules nested several levels deep, and says how many atoms without coordinates were left out of all of them.
Fixed: Pasting or converting a CXSMILES keeps a bar inside an atom label, and two structures or a remark on one line are no longer read as one structure.
Fixed: Saving a ChemDraw file twice no longer writes a second copy of a kept bracket when the file has spaces around its equals signs.
Fixed: Saving a ChemDraw file whose objects already use the largest number an object can have gives new atoms and bonds a free number, so they stay joined in CDXML and CDX.
Fixed: Saving as CDX says when a graphic, picture or table was too far from the page's origin and had to be moved.
Fixed: Crystal structures: the note about symmetry operations that could not be read says how many there were.
