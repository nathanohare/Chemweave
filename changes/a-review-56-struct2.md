Fixed: Canvas: Expand Generic Structure gives each compound the number the R-Group Table shows for it, also when a row before it has a blank group.
Fixed: Canvas: the Analysis panel's buttons (CAS Caption, the PubChem name, CAS and hazards, HRMS, Anal. and Attach Descriptors) work for a selected text box read as chemistry, such as DMAP: the text goes under it, not at the drawing's corner.
Fixed: Files: a multiple group or repeat unit in a Ketcher file opens as a repeat group with its brackets and count or label, so CH3-[CH2]4-CH3 is hexane, not propane. A group that can't be bracketed is said, and Ketcher files keep a polymer's n and a count too large to draw out when saved.
Fixed: Files: a multiple group or repeat unit in a Marvin document opens as a repeat group with its brackets and count or label, and a polymer's n and a count too large to draw out are kept when saved as Marvin.
Fixed: Files: an Abs flag is kept in Marvin, Ketcher and CML files, as Rac and Rel flags are, so the structure doesn't come back as racemic; saving as ChemDoodle JSON says the flag was left out.
Fixed: Files: an Ar (aryl) label saved as ChemDoodle JSON opens again as aryl, not as an argon atom.
Fixed: Canvas: an N2 label between a metal and another group is no longer read as dinitrogen giving the metal a lone pair, so files and electron counts have no extra hydrogen or dative bond.
Fixed: Canvas: Attach Descriptors no longer leaves a caption tied to nothing when the structure is deleted while its masses are being calculated.
Fixed: Canvas: attached descriptors that update after an Undo no longer clear the Redo list.
Fixed: Canvas: Structure to Name says how many of the selected structures were skipped, and why.
Fixed: Canvas: in the Stereo Group window, choosing another type of group sets the next free number of that type, so new centers don't join a group that is already there.
Fixed: Files: a * atom saved to a Marvin document opens again as *, not as R.
Fixed: Files: a Marvin alias on any atom (a carbon with the alias Ph) opens as its label, as it does from molfiles and Ketcher files.
