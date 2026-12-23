Fixed: In typed NMR reports, more ways to write literature values are left out of the measured list: "lit. δH 7.30", "lit δ = 7.30", "Lit: 7.30", ranges such as "5.32 ppm–5.35 ppm", and whole lists after "in agreement with the lit. in CDCl3".
Fixed: Check NMR Data no longer reads literature values in square brackets, "[lit. δ 171.5]", as measured peaks.
Fixed: A 13C list goes on after a carbene or metal carbonyl shift written "and 310.2" or "NHC 280.3" instead of ending there.
Fixed: The SI Project reads decimal commas after a heading such as "RMN de ¹³C" when other numbers stand before it.
Fixed: Shifts written as "C-1 (170,5 ppm, CH2)", "C1 (170.5 ppm, 2C)" or "δC1, 14, C2, 21" are read, without the number of the label as a shift.
Fixed: The SI Project ends a 13C list at "α²⁰D +25.3" and at a mass such as "298.2 [M+H]+" instead of reading them as shifts.
Fixed: The locants of a name with a capital letter in a 13C list, "1,2-Dichloroethane 43.5", are no longer read as shifts, and the list goes on after the name.
Fixed: A 13C list typed before its header, "C1 (170.5, C=O), C2 (60.5) (101 MHz, CDCl3)", is read whole.
Fixed: Check NMR Data reads "H-2 (7.26, d, J = 8.0 Hz)", and goes on after a first shift whose label holds brackets of its own, "170 ((C=O) ester)".
Fixed: Couplings written "J = 245.0; 21.0, 8.0 Hz" are all read, and those of literature peaks are not.
