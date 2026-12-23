Fixed: Canvas: a Mass Fragmentation line drawn across a hydrogen, ionic or partial bond, or a click on one or on a dative bond, no longer breaks it into two captioned "fragments".
Fixed: Substructure searches: a query drawn with a hydrogen on a wedge finds the structures that have that hydrogen without it being drawn, instead of nothing.
Fixed: Substructure searches: a very long search is no longer stopped and started again one structure at a time.
Fixed: Gaussian and ORCA outputs: an ORCA job written ! RHF, ! UHF or ! ROHF with only a basis set is labeled HF, not left without a level of theory.
Fixed: Gaussian and ORCA outputs: ORCA run types such as NEB-TS, COpt and L-Opt, and words such as UseSym and NMR, are no longer taken for the method, so the functional after them is shown.
Fixed: Gaussian and ORCA outputs: an enthalpy and free energy from frequencies run before an optimization are no longer added to the optimized structure's energy, nor those of a job at clearly different coordinates; a note says so.
Fixed: Check NMR Data and SI Project: a shift written right after an italic 𝛿, as copied from a PDF, is read.
Fixed: Check NMR Data and SI Project: shifts written with decimal commas (7,05 or 170,5) are read as decimals. Lists of whole numbers such as 171,60,21 are still read as separate shifts.
Fixed: Check NMR Data: a measured multiplet is drawn with its J values in the order written, so "dt, J = 3.1, 6.2 Hz" is a doublet of 3.1 Hz and a triplet of 6.2 Hz.
Fixed: NMR prediction: the coupling between H4 and H5 of a thiazole or oxazole no longer depends on which way the bond was drawn (3.2 Hz for a thiazole).
Fixed: Check NMR Data and SI Project: a carbon count written (2 × CH), (2 × OCH3) or (2CH3) counts two carbons.
Fixed: Check NMR Data and SI Project: the multiplicity h (sextet), alone, in dh or as app h, is read.
Fixed: Stoichiometry Table: equivalents written in full, as in "NaBH4 (1.1 equivalents)", or with a decimal comma, as in "(1,5 equiv)", are read.
Fixed: Canvas: a peptide sequence in three-letter codes may have commas, semicolons, long dashes or a final period ("Ala, Gly, Phe."), instead of being drawn as a different, longer peptide.
Fixed: Canvas: the key for two methyls on an aromatic or alkene CH adds an isopropyl group, instead of giving that carbon five bonds.
Fixed: Canvas: a chain cut from a ring and saved as a template joins by a bond, instead of merging its end atom.
Fixed: BR3, SiR4, MgR2 and their like in formula style get a subscript number, as they count the R groups; OR2 and CR4 still show a numbered R.
