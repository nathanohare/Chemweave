Fixed: Check NMR Data and SI Project: the shift a list is referenced to is left out when written "CDCl₃: 77.16", "CDCl₃ = 77.16 (t)" or "CDCl₃ = 77" too.
Fixed: Check NMR Data: a minor isomer's list in brackets of its own, "[170.1, 128.0] minor" or "minor: [170.1, 20.8]", is not added to the main one.
Fixed: SI Project: "Ar (br, 128.4)", "Cq (br, 128.4)" and "128.4 × 2" are read as the shift 128.4.
Fixed: SI Project: the numbers of labels, "2-H, 6-H (7.10)" or "C-2, C-6 (128)", are not taken for shifts.
Fixed: Check NMR Data and SI Project: "7.30 (2H, d)–7.26 (2H, d)" is a range of 4H, not a shift below zero.
Fixed: SI Project: the ¹⁹F shifts of "4-CF₃ (−62.5)", "p-F (−115.2)" and "4-F: −115.2" are read.
Fixed: SI Project: coupling constants with no J before them, "(ddd, 10.2 Hz, 7.5 Hz, 2.0 Hz, 1H)", are read.
Fixed: SI Project: a whole NMR report in square brackets is read.
Fixed: Knowledge Base and Analysis: "120 °C / 248 °F (loses H₂O)", "120 °C (with loss of water)" and "120 °C (lit.) (loses H₂O)" are not boiling points.
Fixed: Knowledge Base and Analysis: vapor pressures on lines of their own under the first are not boiling points under vacuum.
Fixed: Analysis: a melting point that is only a limit, ">300 °C", keeps its sign.
Fixed: Knowledge Base, Analysis and Import SI: a compound that loses water and remelts, "120 °C (loses 0.5 H₂O, remelts at 200 °C)", has its melting point at 200 °C.
Fixed: Knowledge Base and Analysis: densities written "0.98 – 4 °C", "0.98 – 293 K" and "Density at 100 about 1.08" are read.
Fixed: Import SI: an er after a dr in square brackets or with "major" beside it, "10:1 dr [97:3 er]", is read.
Fixed: Import SI: an HRMS formula with bonds in it, C₆H₅-CH=CH₂ or CH₃CH(F)–CH₃, is read to its end.
