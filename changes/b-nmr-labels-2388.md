Fixed: NMR: in typed ¹³C lists, Check NMR Data reads whole numbers after labels, "170.5, C-1 145, C-2 136" and "C1 145 C2 136", which it left out.
Fixed: NMR: a narrow range of shifts written in words is read as one range also after "from", with "To", or above 100 ppm, "169.0 to 168.0".
Fixed: NMR: Check NMR Data no longer leaves out a peak such as "4.12 q (OCH2, J = 7.1 Hz, 2H)".
Fixed: NMR: Check NMR Data reads all the couplings of "ddd, 10.2 Hz, 7.5 Hz, J = 2.0 Hz", not only the last.
Fixed: NMR: shifts from the literature before the measured ones, "lit. 175.0, 61.0; found: 170.5, 60.5", are no longer read as measured.
Fixed: NMR: a literature list of whole numbers with semicolons after the measured shifts, "170.5, 60.5; lit. 175; 61", no longer adds a shift.
Fixed: NMR: couplings from the literature inside a peak's brackets, or in the brackets after it, are no longer taken for the measured ones.
Fixed: NMR: a decimal point typed as another raised dot, as in "128∙4" or "128•4", is read as one.
Fixed: NMR: the label in "δC1, 14, C2 (21.0)" is no longer read as a shift.
Fixed: NMR: Check NMR Data reads every shift of a short list with no frequency or δ, "13C NMR: 171 (2×C); 97".
Fixed: SI Project: in an SI Project, a pH after peaks assigned to oH and mH is no longer read as a shift.
Fixed: NMR: the second pH of "in buffers of pH 7.4, 9.0" is no longer read as a shift.
Fixed: SI Project: importing an SI reads spectra whose heading is written "RMN 13C" or "NMR 13C".
Fixed: SI Project: importing an SI no longer gives the product the ee of its starting material, "94% ee (Chiralpak AD-H) in starting material, 99% ee product".
Fixed: Libraries and References: reference titles with a sign raised in LaTeX outside math, "R^\bullet" or "10^\circ C", are shown without the "^".
