Fixed: SI Project: a condition written after a δ in an NMR report's header, such as "δ 25 °C", is no longer taken as the solvent, so the solvent written after it is captioned.
Fixed: SI Project: solvents written in a square bracket after a word in an NMR header, such as "sample [CHCl3, CH2Cl2]", are captioned one by one, as they already were in parentheses.
Fixed: SI Project: a solvent with a second solvent and an amount in its bracket, such as "CHCl3 (CH2Cl2, 0.5 mL)", is captioned as the two solvents, without the amount.
Fixed: Check NMR Data no longer reads a compound's number written before the peak list, such as "of compound 1.2:", as a shift.
Fixed: Check NMR Data and the SI Project no longer take the solvent or the frequency of a report from a literature comparison in brackets before the shifts, such as "cf. lit. (300 MHz, acetone)".
Fixed: SI Project: a single shift written in a δ bracket with its own details after it, such as "(δ 171.4 (s))", is read as a peak.
Fixed: SI Project: a solvent ratio in a bracket with the δ, such as "(δ, ppm, CDCl3/CD3OD 9:1, 25 °C)", is no longer read as two shifts.
Fixed: SI Project: a compound's number before the header, as in "13C NMR of 3 (101 MHz, CDCl3) C=O 171, CH2 60", is no longer read as a shift when nothing ends the preamble.
Fixed: Check NMR Data and the SI Project keep the shifts of a report whose header comes after them when a period follows, as in "7 (ArH), 2 (CH3) (400 MHz, CDCl3)." or "…, 2019.".
Fixed: Check NMR Data and the SI Project read the solvent of an NMR report written on the line after its frequency ("1H NMR, 400 MHz" then "CDCl3, δ 7.26").
Fixed: SI Project: the numbers of a solvent ratio written beside the shifts in a δ bracket, such as "(δ, CDCl3/CD3OD 9:1, 171.36)", are no longer read as shifts.
Fixed: Check NMR Data and the SI Project no longer count the shifts of a literature comparison in brackets before the list, such as "cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5", with the measured ones.
Fixed: SI Project: the number of an isomer, entry or atom label with a colon after it in the peak list, such as "isomer 1: 7 (s, 1H)" or "C-1: 7 (s, 1H)", is no longer read as a shift.
Fixed: SI Project: a very long NMR peak list (tens of thousands of shifts) is read in well under a second instead of many seconds.
