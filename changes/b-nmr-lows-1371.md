Fixed: Estimate pKa: a trimethylammonio group on a ring now pulls like the published substituent constant, so 4-(trimethylammonio)benzoic acid comes out near 3.4 instead of 4.2.
Fixed: Estimate pKa: a carbon with an N,N-dihydroxy group is no longer treated as a nitroalkane, so it gets no nitroalkane CH acidity.
Fixed: Energy Diagram: a frequency job in a log with several jobs that stopped before its thermochemistry still tells that the molecule is a transition state (its imaginary frequency count is kept).
Fixed: Export for QM: ORCA's ZINDO/1, ZINDO/2, ZINDO/S and INDO/S are kept as typed, not replaced by the B3LYP default.
Fixed: Export for QM: a charge and multiplicity that no molecule of those atoms can have (water with charge +1 and multiplicity 1) is no longer saved; a message says what to change.
Fixed: Check NMR Data: a peak list with no 1H or 13C heading is no longer read as 13C because of a coupling constant ("J = 47.5 Hz") or a spectrometer frequency ("400.1 MHz").
Fixed: Energy Diagram: ORCA jobs naming LANL2DZ, pc-n, ANO-RCC or CEP-31G basis sets show that basis set instead of keeping the one from the job before.
Fixed: Check NMR Data and SI Project: both read solvent spellings from one table, so [D]chloroform and [D6]-acetone are found everywhere, and a header such as "[D6]-DMSO + D2O" gives DMSO-d₆ in Check NMR Data too.
Fixed: Check NMR Data and SI Project: the plain spellings CHCl3, MeOH and DCM in a header are read as chloroform, methanol and dichloromethane (their deuterated solvents), like the plain names.
Fixed: Check NMR Data: coupling labels with a figure dash ("JC‒F") or a slash ("J 19F/1H") are read.
Fixed: NMR Settings: a range typed as "0x10", "0b11" or "0o7" is rejected as not a number instead of being read as 16, 3 or 7.
