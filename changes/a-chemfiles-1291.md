Fixed: Files: an η³ carboxylate or dithiocarboxylate on a metal (CpFe(η³-O2CH)) shows and saves each O or S without a hydrogen, and counts its carbon as CH, in CDXML as in molfiles; an O at the end of a chain that can't be written that way (O–S–O, a charged chain) keeps its hydrogen.
Fixed: Files: an unlabelled tin atom saves to molfiles and SD files with the hydrogens the drawing gives it (SnH4, CH3SnH3), not two fewer. A tin with two bonds and no label (drawn for SnCl2) now saves with the two hydrogens the drawing counts for it (SnH2Cl2); a tin bonded to a ring through a hapto bond (stannocene) saves as before.
Fixed: Files: an η³ chain with atoms other than carbon in it (an N, P, O or S, or another main-group atom such a chain is saved with: a 1-azaallyl, a cyanomethyl, a carboxylate) saved as a molfile opens again with its atoms plain, not with one labelled CH2 or O.
Fixed: Files: changing a bond to dative or back, or bonding a chain to a metal through a hapto bond or taking that bond off, in a CDXML file saves the new hydrogen counts of its atoms.
Fixed: Files: a contracted label with deuterium (CD3) saves to CDXML with its hydrogens marked as deuterium.
Fixed: Files: editing a polymer bracket in a CDXML file keeps its head-to-head or head-to-tail pattern and flip type.
Fixed: Files: an S-shaped reaction arrow keeps its no-go cross or hash and its dipole stroke when saved as CDXML.
Fixed: Files: an arrow changed to a plain arrow with Arrow Type, or put into a chart, no longer opens as a reaction step from the saved CDXML file; another arrow in the same step keeps it.
