Fixed: Files: a single tin atom (or one on a structure) saved as a MOL file opens again as a plain Sn, not as a typed SnH₄ label.
Fixed: Document: a tin atom in a Chem4Word structure, a tin radical too, opens again from the saved Word file as a plain Sn, not as a typed SnH₄ or SnH₃ label.
Fixed: Files: a CDXML file now saves the isotope and radical of a labeled atom (a ¹³C labeled CH₂OH) on the label's first atom, so other programs see them.
Fixed: Files: in a CDXML file, a metal's line to a later donor atom of a label (the N of CH₂CH₂NH₂ on Pt, the Cl of CH₂Cl) is now saved as a dative bond from that atom, its hydrogens stated, as MOL files already save it, and two lines from one label to one metal are both kept.
Fixed: Files: in a CDXML file, a bond drawn to a later atom of a label (the Cl of F–CH₂CH₂–Cl drawn at the second carbon) now joins that atom inside the saved label, not the label's first atom, a dative bond drawn by hand too.
Fixed: Files: a CDXML repeat bracket moved onto another chain no longer gives that chain the head-to-head pattern and flip type of the group it came from.
Fixed: Copy and paste: when a paste falls back to the copied CDXML, its note about element lists now describes what was actually pasted.
Fixed: Canvas: a thiane S-oxide drawn as a chair or boat now saves a wedge for its sulfur in CDXML files and in Chem4Word structures (MOL and SD files already gave it), so other programs read the sulfur's configuration from the ring's shape.
Fixed: Canvas: a thiane S-oxide redrawn as a boat no longer keeps the flat drawing's wedge at the sulfur, which showed other programs the opposite configuration; the boat's shape shows it, and the saved file wedges it to match.
Fixed: Document: a Chem4Word structure drawn as a chair is now saved with wedges for the configuration its shape shows, so Chem4Word reads it; it opens here again with its plain bonds, and keeps the names Chem4Word gave it when saved again.
Under the hood: the wedges saved for a chair with no depths are now placed the same way as those for one with depths, trying other bonds when two centers would want the same one.
