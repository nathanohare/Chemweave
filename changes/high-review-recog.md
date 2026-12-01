Fixed: Canvas: Import Structures from Picture reads only the part of a cropped picture that shows, so the part cut off is never read or sent to a linked AI model.
Fixed: Import Structures: a wedge or hashed wedge read from a picture now starts at the atom that can be its stereocenter (one with three or more bonds and no double bond; between two stereocenters, the one without another wedge), whichever atom the reader found first.
Fixed: Import Structures: hydrogens written in brackets are kept, so a radical such as the ethyl radical is placed as a radical instead of ethane; a stereocenter read with a bond missing is flagged for checking instead of being made a radical.
Fixed: Import Structures: a D or T read in a structure from a picture is placed as deuterium or tritium instead of ordinary hydrogen.
Fixed: Web version: Make Editable can read the text of a scheme again; the text reader's model was saved under a name it could not find.
Fixed: Insert ▸ Structure from Sequence: the example beside the "Small letters are D-amino acids" box now matches what is drawn (AfA is L-Ala, D-Phe, L-Ala).
Fixed: NMR: a CH₂ shown as two rows no longer gets a second geminal coupling when its protons already couple to each other.
Fixed: NMR: the two rows of a terminal =CH₂ each show one coupling across the double bond (trans or cis), without an invented 12.5 Hz geminal coupling.
Fixed: Analysis panel: a density or vapor pressure written as a range (0.86-0.88 g/cm³, 10-12 mm Hg) or with its uncertainty (1.2±0.1 g/cm³) is read by its first value, not as a negative number or the uncertainty.
