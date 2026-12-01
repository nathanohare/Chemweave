Fixed: Canvas: Import Structures from Picture reads only the part of a cropped picture that shows, so the part cut off is never read or sent to a linked AI model.
Fixed: Import Structures: a wedge or hashed wedge read from a picture now starts at its stereocenter, whichever atom the reader found first.
Fixed: Import Structures: hydrogens written in brackets are kept, so a radical such as the ethyl radical is placed as a radical instead of ethane.
Fixed: Import Structures: D and T read from a picture are placed as deuterium and tritium instead of ordinary hydrogen.
Fixed: Web version: Make Editable can read the text of a scheme again; the text reader's model was saved under a name it could not find.
Fixed: Insert ▸ Structure from Sequence: the example beside the "Small letters are D-amino acids" box now matches what is drawn (AfA is L-Ala, D-Phe, L-Ala).
Fixed: NMR: a CH₂ shown as two rows no longer gets a second geminal coupling when its protons already couple to each other.
Fixed: NMR: the two rows of a terminal =CH₂ each show one coupling across the double bond (trans or cis), without an invented 12.5 Hz geminal coupling.
Fixed: Analysis panel: a density or vapor pressure written as a range (0.86-0.88 g/cm³, 10-12 mm Hg) is read by its first value, not as a negative number.
