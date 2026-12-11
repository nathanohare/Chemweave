Fixed: Aromatic Rings: Circle or Kekulé: turning circled rings back into double bonds now does each ring system on its own, so a ring with no alternating pattern keeps its circle while the others still get their double bonds.
Fixed: Labels written to files and the chemistry engine: a ring system with no alternating pattern no longer stops the other rings of the same label from getting their double bonds.
Fixed: Labels: an R number after a group written before its atom, as in ArNHR2, PhNHR2 or HetNHR2, is now raised (R²), since that nitrogen has room for only one R; Ar is read as the aryl group there, not argon.
Fixed: Templates: choices that make different ring sizes, such as decalin and bicyclopentyl, are no longer shown as one choice.
Fixed: Expand Label: a label with two or more bonds drawn out in place now keeps the hydrogens the chemistry engine gives an element such as aluminum, as a label with one bond already did.
Fixed: Files: a C=C written from a text box is no longer marked as either cis or trans when it is in a ring of fewer than eight atoms or has two of the same group on one end.
Fixed: Expand Label: a two-bond label such as CH2CH2 whose bonds meet different atoms of it (F–CH2CH2–Cl) is no longer drawn out with both bonds on its first atom.
Fixed: Contract Label and nicknames: a label inside a group now joins at the atom its bond meets, so F–CH2CH2–Cl keeps F and Cl on different carbons; a group that would have to join the rest at another atom of its first label is refused instead of written wrongly.
