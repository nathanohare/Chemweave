Fixed: Canvas: Expand Generic Structure gives each compound the number the R-Group Table shows for it, also when a row before it has a blank group.
Fixed: Canvas: the Analysis panel's buttons (CAS Caption, the PubChem name, CAS and hazards, HRMS, Anal. and the formula and masses) work for a selected text box read as chemistry, such as DMAP: the text goes under it, not at the drawing's corner. Its descriptors button is Add Descriptors, as they are added once and don't follow the text.
Fixed: Files: a multiple group or repeat unit in a Ketcher file opens as a repeat group with its brackets and count or label, so CH3-[CH2]4-CH3 is hexane, not propane. A group that can't be bracketed is said. Saving keeps a polymer's n (any one letter) and a count too large to draw out, up to the 1000 a Ketcher file allows; another label or count is left out, and said.
Fixed: Files: a multiple group or repeat unit in a Marvin document opens as a repeat group with its brackets and count or label, and a polymer's n and a count too large to draw out are kept when saved as Marvin (a count only on a group joined by two bonds or none, as Marvin files have them).
Fixed: Files: an Abs flag is kept in Marvin, Ketcher and CML files, as Rac and Rel flags are, so the structure doesn't come back as racemic; saving as ChemDoodle JSON says the flag was left out, also beside enhanced stereo groups.
Fixed: Files: an Ar (aryl) label saved as ChemDoodle JSON opens again as aryl, not as an argon atom.
Fixed: Canvas: an N2 or O2 label between two atoms has one bond on each of its atoms, so M-N2-CH3 is the diazenido M-N=N-CH3, CH3-N2-CH3 is azomethane and CH3-O2-CH3 is dimethyl peroxide, with no hydrogens added, in formulas, masses and saved files. N2 or O2 between two metals is still the neutral ligand.
Fixed: Canvas: Attach Descriptors no longer leaves a caption tied to nothing when the structure is deleted while its masses are being calculated.
Fixed: Canvas: attached descriptors that update after an Undo no longer clear the Redo list.
Fixed: Canvas: Structure to Name says how many of the selected structures were skipped, and why, also when none gets a name.
Fixed: Canvas: in the Stereo Group window, choosing another type of group sets the next free number of that type, so new centers don't join a group that is already there.
Fixed: Files: a * atom saved to a Marvin document opens again as *, not as R.
Fixed: Files: a Marvin alias on any atom (a carbon with the alias Ph) opens as its label, as it does from molfiles and Ketcher files. A blank alias is ignored, and an alias that can't be read as chemistry is said on opening.
Fixed: Files: an abbreviation inside a multiple group or repeat unit of a Marvin document opens as that abbreviation, not as R.
Fixed: Files: copolymer, modification and other bracketed groups of Marvin and Ketcher files, which a drawing has none of, are said on opening.
Fixed: Canvas: a linked Newman or sawhorse projection that updates after an Undo no longer clears the Redo list, unless the undone step changed the projection itself.
