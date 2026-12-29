Fixed: Check NMR Data no longer reads proton shifts in a group's bracket, "Ar (7.40, 7.30)" or "NH (8.10)" in a ¹³C list, as carbons; it names them in its note, as SI Projects do.
Fixed: Check NMR Data no longer reads another atom's shift, "F-2 (141.2)", or the literature's, "lit. Rotamer 1 (80.1, 79.5)", as a carbon.
Fixed: The shifts of a salt written in a ¹³C list, "Pd(OAc)2 (23.1, 180.2)", are no longer taken for the compound's; the note names them.
Fixed: SI Projects leave out, and name, ¹H shifts above 20 ppm and ¹³C shifts below −50 ppm, as Check NMR Data does.
Fixed: A range with one end outside the possible shifts, "390.0–410.0", is left out and named whole.
Fixed: Impossible shifts at the start or end of a list, or written "401 (C=O)" or "401.0 s", are named in the note.
Fixed: Whole numbers under 10 in a group's bracket, "NH (8)" or "SiMe3 (0)", are named in the note instead of vanishing.
Fixed: "O-H (5.10)", "N-H (8.10)", "NH (br, 8.10)" and "NH (~8.10)" are named in the note instead of vanishing.
Fixed: SI Projects name an unread group that comes right after "δH" or "δ =".
Fixed: SI Projects read the carbons of more groups: ethyl, ester, acid, triflate, mesylate, sulfone, nitrile, cyclohexyl, THP and silyl groups, "carbonyls", "esters" and "mixture of rotamers".
Fixed: SI Projects read the carbons of "(CH3)3C", "(CH3)3Si", "CON(CH3)2" and "PO(OEt)2".
Fixed: SI Projects read a methyl carbon below 0 ppm, "CH3 (-1.1)".
Fixed: SI Projects read a group's bracket that has "~", "br", "× 3", "[2C]", a last comma or four decimals in it.
Fixed: A whole number beside a decimal shift in a group's bracket, "Boc (80.1, -28)", is read instead of dropped without a word.
Fixed: SI Projects read "CH2 (2.45, 0.5H)".
Fixed: The position number of a group, the 2 of "2-Py (149.9, 123.8)" or the 3 of "3-H (8.10)", is no longer read as a shift.
Fixed: SI Projects no longer read infrared bands after an NMR list, "ν = 2950 (m), 1715 (s)", as shifts.
Fixed: In SI Projects, a remark such as "C=O (170.5, lit. 170.9)", "in agreement with lit. values" or "reported as 2 rotamers" no longer keeps the groups after it from being read, and its number is no shift.
Fixed: The number after "cf." or "lit." in the middle of a list, before a group, is no longer read as one of the compound's shifts.
Fixed: The literature's own list after the measured one, "cf. lit. 13C NMR (101 MHz, CDCl3): δ …", is left out.
Fixed: The solvent shift in "referenced to 77.16 ppm" after a list is not read as one of its shifts.
Fixed: A temperature such as "25.0 C" beside a list with decimal commas no longer splits its shifts into whole numbers.
Fixed: Shifts with decimal commas and no spaces between them, "170,0,128,4", are read.
Fixed: The note on unread shifts names each item as it was typed, "C(CH3)3 (1.25)" rather than "tBu (1.25)", with a carbon example for a ¹³C list.
Fixed: The note no longer names counts and isomer ratios, "carbons (12)" or "rotamers (85, 15)", as unread shifts.
Fixed: Check NMR Data also says what it left out of a second list that has no readable peak.
