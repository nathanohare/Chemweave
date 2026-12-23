Fixed: An m/z, an exact mass or an αD after a typed NMR list is no longer read as a shift.
Fixed: SI Project: "C1 (170.5 ppm, C=O)" and "C-1 (170,5 ppm)" give their shift, and "Si1 (−5.2)" does in a ²⁹Si list.
Fixed: SI Project: a proton range typed with decimal commas and no brackets, "7,26–7,20", is read as one range beside shifts with points.
Fixed: Headings written "NMR 13C" or "RMN de ¹³C" start a list, so an Rf or an amount before them is no shift.
Fixed: The SI Project no longer reads the fragments of a mass spectrum typed after a ¹³C list as shifts.
Fixed: Check NMR Data reads the ¹³C shifts of metal carbenes, up to 400 ppm as the SI Project does.
Fixed: A list headed "Carbon-13 NMR" is read as a ¹³C list.
Fixed: Literature shifts typed among or after the measured ones, "cf. lit. CDCl3: δ 7.30", are left out.
Fixed: Ratios of isomers beside a list, "3:1 dr", "2:1 mixture of rotamers" and "cis/trans = 4:1", are no longer read as shifts.
Fixed: Check NMR Data reads the whole-number shifts between ones with a label in brackets, "14 (C2), 21, 128.4 (C3)".
Fixed: The locants of a name typed in a peak list, "1,2,3-trichlorobenzene", are no shifts.
Fixed: Whole-number shifts after labels with commas are read, "δC1, 171, C2, 60".
Fixed: Every coupling is read when a semicolon or another J stands between them, "J = 8.0; 2.0 Hz" and "J1 = 11.0, J2 = 4.5 Hz".
Fixed: For two calculations that list the atoms in another order, the note on their geometries says "at least", as the difference may be larger.
