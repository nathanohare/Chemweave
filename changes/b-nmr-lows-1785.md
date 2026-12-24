Fixed: Check NMR Data: an entry's number with a temperature after it, such as Entry 3, 25 °C:, is not read as a shift.
Fixed: Check NMR Data and SI Project: a peak list written inside the header's brackets, such as (101 MHz, CDCl3, δ 170.5, 128.4), is read.
Fixed: SI Project: the numbers in a solvent's name in a header with a δ, such as 1,2,3-trichlorobenzene, are not read as shifts, and chemical shift (ppm) is not taken for the solvent.
Fixed: Check NMR Data and SI Project: CHCl3 in a mixture with D2O and another deuterated solvent is not taken for CDCl3.
Fixed: Check NMR Data and SI Project: a whole-number 13C shift before labeled ones is kept, such as δ 14, C2: 128.4 or δC 170, 128, C1″: 60.
Fixed: Check NMR Data and SI Project: whole-number shifts are read after labels such as C1″:, C1–C3:, CH3-1: and C1 –.
Fixed: Check NMR Data and SI Project: labels with a comma after them, such as δC1, 171.36, C2, 60.5, are not read as shifts.
Fixed: SI Project: a 13C range from low to high right after δC, such as δC76 – 77.5 (m), keeps its start.
Fixed: Check NMR Data and SI Project: couplings with an uncertainty on some values, or with decimal commas, such as J = 8.0(2), 2.0, 1.5 Hz, are all read.
Fixed: Check NMR Data and SI Project: couplings with uncertainties after a bracket that is never closed are not read as peaks.
Fixed: Check NMR Data and SI Project: a shift right after a solvent ratio's colon, such as 9.5:0.5:77.0, is kept, and a ratio of three with slashes is not read as shifts.
Fixed: SI Project: the numbers in a ratio of 3:1, or in 100:1 before the solvents, are not read as shifts.
Fixed: SI Project: the solvent of a comparison that starts with cf. alone, or with lit. and has a colon after the solvent, is not taken for the sample's.
Fixed: SI Project: in addition of 2 drops of D2O, the 2 is not read as a shift, nor the D2O as the solvent.
Fixed: Check NMR Data: two shifts with a slash that add up to 100, such as δ 60/40, are read.
Fixed: SI Project: an optical rotation or a mass after the shifts is not read as a shift, and a label with its shift and ppm in brackets, such as C1 (−5.2 ppm), is read.
