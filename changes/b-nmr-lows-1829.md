Fixed: Check NMR Data and SI Project: a 13C list of whole numbers that starts with an atom's label in brackets, such as 170 (C=O), 128 (2C), is read from its first shift.
Fixed: Check NMR Data and SI Project: the numbers of a ratio, such as dr 3:1, 9:1 CDCl3/CD3OD or 9.5:0.5:0.1, are not read as shifts.
Fixed: Check NMR Data and SI Project: in a 13C list, a number too large for a shift, such as 1234, is passed over, and the shifts after it are read.
Fixed: Check NMR Data: a list of a mass spectrum's fragments after the 13C shifts, such as 310, 105, 77, is not read as shifts.
Fixed: Check NMR Data and SI Project: atom labels before their shifts, such as C1″:, C1–C3:, CH3-1:, C1 – 171.36 or C 1 171, are not read as shifts.
Fixed: Check NMR Data and SI Project: a compound's number with a note after it, such as of 3 (1H, 298 K) or of 3 (d₆-DMSO), is not read as a peak.
Fixed: Check NMR Data and SI Project: the first peak after the words major isomer, such as 7 (ArH, 2H, br) or 7.26 (ArH, 2H), is read.
Fixed: Check NMR Data: two 13C reports of whole numbers, one after the other, stay two lists, also with details such as (CO2Me) or (Ar) or none.
Fixed: Check NMR Data: a report whose heading has no peaks no longer gives its frequency and solvent to the next one.
Fixed: Check NMR Data and SI Project: after a bracket that is never closed, shifts after t-Bu are read, and couplings such as 2.0(1) Hz are not read as peaks.
Fixed: Check NMR Data and SI Project: D2O added or shaken with the sample, such as D2O exchange or on addition of D2O, is not taken for the solvent.
Fixed: SI Project: a literature comparison's solvent before a colon, such as cf. lit. CDCl3:, is not taken for the solvent.
Fixed: Check NMR Data: a coupling written with its uncertainty, such as J = 8.0(2) Hz, is read.
Fixed: Check NMR Data: a range after δ H, such as δ H7.40-7.20 (m, 5H), and two whole-number shifts with a slash, such as δC170/169, are read.
Fixed: Check NMR Data and SI Project: a whole-number shift right after δC is kept when a labeled shift follows it, such as δC170, C2: 128.4.
