Fixed: Canvas: an isocyanide drawn with plain atoms, such as Fe–C≡N–CH₃, is read as the ligand it is, so the Analysis panel, SMILES and the 3-D model have it. A carbonyl drawn the same way was read already.
Fixed: Canvas: a thiocyanate bridging to a second metal still counts as a ligand that takes one electron, so cis and trans forms of a square planar complex with one are told apart.
Fixed: Canvas: ligands joined to each other only through another metal, such as two ammines on a potassium, no longer count as a chelate ring, which hid the isomer a drawing shows.
Fixed: Remove Duplicates: a complex with six ligands, one chelate ring and four ligands alike, such as [Co(gly)(NH₃)₄]²⁺, is one compound drawn as a hexagon or drawn clearly, as it is when the ring's two donors are alike.
