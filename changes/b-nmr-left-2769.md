Fixed: NMR: Check NMR Data and Import SI no longer take the reference of the shifts, "CDCl₃ = 77.16 ppm" or "(CDCl₃, 77.16 ppm)", for a signal of the compound.
Fixed: NMR: a relaxation time in a list of shifts, "T1 (0.8 s)", is no signal.
Fixed: NMR: tetramethylsilane written "Si(CH₃)₄ (0.0)" is read as the standard, like "SiMe₄ (0.0)".
Fixed: NMR: labels with the number before the carbon, "2-C, 6-C (128.4)" or "2,6-C (128.4)", no longer add a signal at 2 ppm.
Fixed: NMR: "C2,6 (br, 128.4)" is read as one broad signal at 128.4 ppm.
Fixed: NMR: Import SI reads the shifts of rings named in small letters, "2-thienyl (128.4)" and "pyridyl (150.1, 124.0)".
Fixed: NMR: "2 × 128.4" is two carbons at 128.4 ppm, not a signal at 2 ppm.
Fixed: NMR: a minor isomer's list in square brackets, "[170.1, 128.0] (minor)", is not added to the main compound's signals.
Fixed: NMR: a range written "7.26 TO 7.20" is read as a range.
Fixed: NMR: fluorine labels such as "4-F (−115.2)" in Import SI no longer give a signal at 4 ppm or lose the shift.
Fixed: NMR: Import SI keeps every coupling of "ddd, 10.2 Hz, 7.5 Hz, J = 2.0 Hz", not only the last.
Fixed: Knowledge Base: a temperature a substance loses its water at, "120 °C (loses H₂O)", is not shown as its boiling point.
Fixed: Analysis: densities written "0.98 – 20 °C" or "Density at 25 about 1.08" are read.
Fixed: SI Project: Import SI reads an enantiomeric ratio in brackets after a diastereomeric ratio, "10:1 dr (97:3 er)".
