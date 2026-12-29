Fixed: Electron Count: disulfide ligands, as in [MoOS2(S2)]2−, [MoO(S2)2]2− and Cp2Ti(S5), count as two electrons, X2, and saved files hold them by both ends. The sulfides of MoS2(O2) count as X2.
Fixed: Electron Count and saved files: O2 typed in a cobalt(II) complex's label, Co(TPP)(O2) or Co(salen)(O2), is a superoxide of cobalt(III), Co–O–O•. It was saved as neutral O2 or as a peroxide.
Fixed: Open: superoxide with only its 2 lowered, O₂−, in a CDXML file is read as superoxide, not oxide.
Fixed: Electron Count: a phosphorus in a five-membered ring drawn with a circle counts as an X ligand when it has P=O, P=S, P=CH2, two groups or nothing on it.
Fixed: Scheme reading: "2 Cl− (aq) in water, XPhos" over an arrow is no longer read as chloride alone when what follows is a reagent.
Fixed: Ring views: two rings joined by a wedged bond keep the configuration as drawn when either is changed to a chair or boat and back, in any order.
Fixed: Double bonds with both groups of one end drawn on the same side have no E or Z in SMILES and saved files. It depended on which was drawn first. Clean Up draws such a bond crossed.
Fixed: Canvas: a hollow wedge crossed by two bonds close together has one clean gap.
Fixed: Scheme reading: an arrow with only a tail head that runs under its structures keeps its starting materials and products.
Fixed: PowerPoint files, the clipboard and pictures leave out an R/S or E/Z label that could not be calculated after an edit, as saved drawings do.
