# Built-in 3-D engine (engine3d-v1.2.dat)

`engine3d-v1.2.dat` holds the weights (float16) of an equivariant message-passing network (PaiNN,
width 128, 3 layers, 5 Å cutoff) that gives a molecule's energy and the forces on its atoms, read by
`src/chem/engine3d/engine3d-net.ts` (the 3-D Model window's engine).

It was trained on SPICE 2 (P. Eastman et al., "SPICE, A Dataset of Drug-like Molecules and Peptides for
Training Machine Learning Potentials", Scientific Data 10, 11 (2023); version 2.0.1 on Zenodo), which is
released under CC0: energies and forces at ωB97M-D3BJ/def2-TZVPPD for molecules of H, B, C, N, O, F,
Si, P, S, Cl, Br and I with total charges from −1 to +1. No records of the data set are included; the
weights are distributed under the program's own license (GPL-3.0-or-later).
