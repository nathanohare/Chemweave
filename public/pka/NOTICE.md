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

## Training data, in detail

- R. Williams' pKa compilation (ACS Division of Organic Chemistry), as in the Knowledge Base.
- The DataWarrior pKa set and experimental pKa values from ChEMBL release 25, as collected by M.
  Baltruschat and P. Czodrowski, "Machine learning meets pKa - Datasets", Zenodo,
  https://doi.org/10.5281/zenodo.7884512 (F1000Research 9, 113, 2020), file
  `combined_training_datasets_unique_no_oe.sdf`. The collection: CC BY 4.0; ChEMBL: CC BY-SA 3.0
  Unported.
- Measured aqueous values from the SAMPL6 (MIT), SAMPL7 and SAMPL8 (CC BY 4.0 and MIT) blind
  challenges, github.com/samplchallenges.
- Measured aqueous values from tables in these open-access articles in PubMed Central, under CC BY
  4.0: PMC12785511, PMC11173951, PMC7498751, PMC9762789, PMC8938951, PMC7367338, PMC5456979,
  PMC8125017, PMC8036725, PMC12311729, PMC9964319, PMC4360734, PMC4074347, PMC11920954, PMC6749416,
  PMC9228100, PMC12108296, PMC9000575, PMC10893103, PMC11833877, PMC5406438, PMC12447123; and under
  CC BY 3.0: PMC12128038, PMC13020772.
- Textbook and handbook values for common inorganic acids, oxyacids and amino acids.
- Deprotonation and protonation energies computed for the training molecules with AIMNet2 and
  GFN2-xTB (ALPB water).

No data from the IUPAC Digitized pKa Dataset was used.
