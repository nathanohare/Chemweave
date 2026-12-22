Fixed: Canvas: an R/S or E/Z label or an atom number that you moved or resized now grows and shrinks with its structure in a pasted or resized structure picture.
Fixed: Canvas: Scale now scales R/S and E/Z labels and atom numbers that you moved or resized along with the structure.
Fixed: Smart Scheme: resizing a scheme now scales R/S and E/Z labels and atom numbers that you moved or resized along with the structures.
Fixed: Slides: changing the slide size to fit, or making a slide from part of a canvas, now scales R/S and E/Z labels and atom numbers that you moved or resized.
Fixed: SI Project: R/S and E/Z labels and atom numbers that you moved or resized now shrink with a structure drawn smaller over a scheme's arrow.
Fixed: Files: a label whose abbreviation has R/S or E/Z in it now keeps it in saved MOL (V2000 and V3000), SD, Marvin, Ketcher and CML files, in copied SMILES and in the chemistry checks, instead of being written with no stereochemistry. A trans double bond in a label's ring, and some bridged-ring stereocenters, can't be shown and are saved as not given.
Fixed: Files: a group in a file is opened as an abbreviation with R/S or E/Z only when the file gives the same R/S and E/Z; another stereoisomer, or a group with none given, is drawn out as it is in the file.
Fixed: Files: a Racemic flag beside a structure now covers the stereocenters inside its labels in a V3000 file.
Fixed: Contract Label and Define Abbreviation now keep the R/S and E/Z of the labels in the group, instead of refusing the group.
Fixed: Labels: two lines to a metal drawn at the N of H2NCH2CH2 or H2N(CH2)2 now give the 2-aminoethyl ligand bonded by its carbon and its N lone pair, in files, the electron count and the tooltip (the file couldn't be read before).
Fixed: Labels: CN, NC or NCCH2 with lines to two metals is now written and counted as the carbon's bond and the nitrile N's lone pair, with no extra hydrogen on the N.
Fixed: Labels: a whole molecule typed as a label on a metal (H2NCH2Ph, PhCH2OH, PhCH2SMe, CH3COCH3) now gives its N, O, P or S lone pair wherever on the label the line is drawn, in files, the electron count and Expand Label, instead of bonding through a carbon that is already full.
Fixed: Expand Label: a double bond whose E or Z the abbreviation doesn't give, beside one that it does, is now drawn crossed instead of as an E or Z it doesn't have.
Fixed: Check Structure: an isocyanide label (MeNC, tBuNC) on an atom that isn't a metal is now flagged as having too many bonds.
Fixed: Chair and boat rings: a ring sulfoximine or sulfilimine now keeps its stereochemistry when its ring is drawn as a chair, boat or other ring view.
