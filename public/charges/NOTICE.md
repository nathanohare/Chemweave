# Partial charge network (charge-net-compact.dat)

`charge-net-compact.dat` holds the weights (float16) of five graph networks, averaged, that predict
each heavy atom's partial charge and its hydrogens' for `src/chem/charge/charge-net.ts`, the
program that reads it (Analysis ▸ Partial Charges).

They were trained on charges calculated for about 11,500 small molecules and ions: a generated set of
textbook functional groups, substituted rings, conjugated chains and reactive intermediates, and
structures from PubChem (public domain). The charges are intrinsic atomic orbital (IAO) charges from
PBE0/def2-SVP calculations in implicit water (ddCOSMO), run with PySCF. No outside data set's
records are included; the weights are distributed under the program's own license (GPL-3.0-or-later).
