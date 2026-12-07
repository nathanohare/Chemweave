Fixed: Contract Label: a label inside the group keeps its own charge and mass number (Me3N with a +, a ¹³CH3), and a radical on an atom of the group other than the one where it joins is refused rather than turned into a hydrogen.
Fixed: Show/Hide Explicit Hydrogens no longer hides an H that is part of an agostic multicenter bond to a metal.
Fixed: Show/Hide Explicit Hydrogens on a carbon with an H-Dot or H-Dash draws its hydrogen on a wedge or hashed wedge and takes the dot off, so the stereocenter is kept when saved.
Fixed: Structure from Sequence: D-ALA is read as one D-alanine, not as Asp-Ala-Leu-Ala, and text with two or more FASTA records is refused instead of being joined into one chain.
Fixed: Stoichiometry Table: two neutral molecules drawn together get a row each when one of them is drawn with formal charges, such as a nitro group or an azide.
Fixed: Expand Label: a label with two or more bonds, such as NMe, counts its bonds by their order, so one with a double bond is no longer expanded in place into an atom with too many bonds.
Fixed: Chemical Abbreviation Tooltips: a label bonded to a metal, such as PPh3, shows its own formula, with no extra hydrogen.
Fixed: Valence warnings: P, As, Sb or Bi with a negative charge, or Si, Ge, Sn or Pb with one, may make up to six bonds, so PF6−, SbF6− and SiF6²⁻ are no longer flagged, drawn or as labels.
Fixed: Canvas: a variable attachment point on a ring is no longer taken for a metal's hapto bond: a hapto bond isn't drawn to it, reused from it or split from it, and Split Hapto Bond and the η ligand's Kekulé form aren't offered for it.
Fixed: Aromatic Rings: Circle or Kekulé no longer circles a ring closed by a hydrogen, dative or ionic bond, such as salicylaldehyde's O–H···O=C, and such a ring is no longer taken for an aromatic ring, a chair or a ring for a hapto bond.
Fixed: Labels: ligand names that start like a formula, such as BINAP, BINOL, SIMes and NMP, are kept whole, so they aren't drawn backwards on a bond to their left or read as an R group that hides the formula and mass.
Fixed: R-Group Table: each compound keeps the file label's hydrogen rule and a metal's hapto bond to a ring, so its formula and mass are right.
Fixed: Show Stereo Labels: an atom given a lighter mass number, such as ¹¹C or ¹H, ranks below the natural element, and a heavier one above it, by the element's atomic weight.
Fixed: R-Group Table and SI Project tables: a row copied from Excel that starts with an empty cell is pasted across the columns, not typed whole into one box.
