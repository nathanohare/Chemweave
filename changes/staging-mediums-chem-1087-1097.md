Fixed: Lock Structures: Sketch ink passes through locked structures. A ring sketched over or beside one, a circle inside a locked ring included, a chain or scribble drawn over one, and a letter or charge written at its atoms no longer reuse, change, erase or fuse onto its atoms and bonds.
Fixed: A metal label typed with a ligand count of millions (PdCl1000000) is no longer read for that many ligands, which froze the electron count; it is counted from its drawn bonds with a note.
Fixed: A label with a typed hydrogen count no atom can hold (CH4294967296) no longer makes the check for stereocenters fail.
Fixed: A CML file holding plain CML molecules beside Chem4Word ones turns over only the Chem4Word ones, so a plain molecule's wedges no longer show its other enantiomer.
Fixed: SI Structure refuses a V2000 molfile with an atom list (an M  ALS line or the old atom list block), as it does a V3000 one, instead of showing a query as a definite compound with a formula and mass.
Fixed: Crystal Structure's molecule list gives the whole formula of a molecule that is only partly there, such as a solvent at half occupancy or one orientation of a disordered one (CH4O, not CH2O).
Fixed: An energy diagram with energies beyond a million (absolute energies in kJ/mol) is kept when a CDXML file is opened again, instead of being dropped.
