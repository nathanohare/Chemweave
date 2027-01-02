# pKa network (pka-net-clean.dat)

`pka-net-clean.dat` holds the weights (float16) of five graph networks, averaged, that predict the pKa
in water of each acidic hydrogen and each basic atom of a molecule, for `src/chem/pka/pka-net.ts`, the
program that reads it. `src/chem/pka/pka-model.ts` decides which of its values are shown.

Each network ends in a linear free-energy relation per kind of group, fed by deprotonation and
protonation energies the network learned from quantum-chemical calculations in implicit water
(AIMNet2 and GFN2-xTB with the ALPB water model). The pKa values it was fitted to are measured
aqueous values from published compilations: R. Williams' compilation (as in the Knowledge Base's pKa
table), the DataWarrior pKa set (drawn from ChEMBL), other published aqueous values, and textbook values for common inorganic and
strong acids. Four held-out test sets were kept out of training. No data set's records are included in
the file; the weights are distributed under the program's own license (GPL-3.0-or-later). The data sets and their licenses are credited in THIRD-PARTY-NOTICES.md.
