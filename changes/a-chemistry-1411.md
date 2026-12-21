Fixed: Canvas: Expand Label draws out a metal's label that has two or more bonds, such as PdCl2, Fe(CO)3 or WCl4 in the middle of a structure, with every bond kept on the metal. Fixes #1411.
Fixed: Canvas: Expand Label on a label joined at its metal rather than at its first letter, such as CH3Pt(NH3)2 joined at the Pt, draws its neutral ligands with coordination bonds, not ordinary ones that give nitrogen four bonds.
Fixed: Canvas and Files: a label joined at its metal with a neutral ligand written first, such as H3NPtCl, keeps all of the ligand's hydrogens in its formula, mass and saved files (one was lost), and Ph3PPdCl joined at its Pd is read, not left without a formula.
Fixed: Canvas: the picture in a label's tooltip shows a cyclooctadiene or norbornadiene ligand (cod, nbd) beside its metal, as Expand Label draws it, not joined to it by one carbon.
Fixed: Canvas: two numbered repeat groups side by side, such as CH3–[CH2]3–[CF2]2–CH3, are both drawn out for the formula, mass, name, SMILES and saved files; before, such a structure got none of them.
Fixed: Canvas: a repeat group labeled 0 is no longer weighed as if it had one unit. The structure gets no formula or mass, with a note saying why, and the 0 is kept when it is saved as CDXML.
Fixed: Canvas: 3-D Model of a structure with a numbered repeat group shows the whole molecule (CH3–[CH2]4–CH3 as hexane), not only the atoms drawn. That model can't be placed on the page over the shorter drawing, and a message says so.
Fixed: Canvas: a Newman projection of a structure with a numbered repeat group is worked out from the whole molecule. A bond next to a unit that isn't drawn is refused with a message.
Fixed: Canvas: Mass Fragmentation says that a structure with a numbered repeat group must be drawn out first, rather than giving the masses of the pieces of the shorter drawing.
Fixed: Canvas: Expand Generic Structure lists a racemate once when two choices of its R groups give the same racemate drawn as either mirror image.
Fixed: Files: Find Structure in Files keeps its saved index when the index can't be read for a moment, instead of replacing it with one for the current folder only.
Fixed: Command line and MCP server: Compare Drawings lists a grouped salt's formula and mass with its larger ion (the cation when both are the same size), whichever ion was drawn first, so the same salt drawn in another order no longer shows as changed.
Changed: Canvas: drawings with many bracketed repeat groups are analyzed and searched faster.
