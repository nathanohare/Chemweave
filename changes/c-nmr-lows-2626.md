Fixed: Check NMR Data and SI Project: a retention time in square brackets after a carbon list, "HPLC [12.4]", is no longer read as a ¹³C shift.
Fixed: Check NMR Data: a text with thousands of literature or spectrometer notes is read in a moment.
Fixed: SI Project: the numbers of a very long note in square brackets after a peak list are no longer read as shifts.
Fixed: Check NMR Data and SI Project: a para proton with a whole-number shift, "pH 7 (t, 1H)", is no longer taken for an acidity.
Fixed: Check NMR Data: carbons with labels and whole-number shifts, "δ C-1 145, C-2 136", are read as a ¹³C list also when the heading does not name the nucleus.
Fixed: Check NMR Data: a multiplet written from its lower end, "7.20 to 7.80", is read as the range it is.
Fixed: Import SI: in an ion's formula with an isotope label, "C19[13C]N2H32+", the last digit of the hydrogen count is no longer read as the charge.
Fixed: Check NMR Data and SI Project: a first shift with too many digits is also read after "δ =", rounded, as the others are.
Fixed: Check NMR Data and SI Project: two shifts padded with many zeros, "000000170,000000128", are read as two shifts.
Fixed: Check NMR Data and SI Project: the only shift of a report, written before the frequency, is no longer left out when it is near a solvent peak of the other nucleus.
Fixed: Import SI: a benzoate, formate, propionate or pivalate counterion is read as an anion of its own also when the metal's name has no oxidation state.
Fixed: Analysis panel: in "Specific gravity 20/2.00: 0.98" the temperature after the slash is no longer read as the density.
Fixed: Analysis panel and Physical Constants: a pure compound's flash point after a mixture's, "for the 80:20 mixture, 127 °C (closed cup) for the pure compound", is read.
Fixed: Analysis panel and Physical Constants: a liquid's density is no longer left out when the vapor's follows as "vapor; (air = 1) 2.4".
Fixed: Analysis panel and Physical Constants: "distills without decomposition at 760 mm Hg" or "at 101.3 kPa" no longer leaves out the boiling point given beside it.
Fixed: Energy Diagram: the thermal values of one job are no longer used with an energy at another geometry when three or more atoms of an element hide the difference.
Fixed: Check NMR Data: a comparison made again in the background no longer replaces that of a list checked since.
Fixed: SI Project: when a large table was changed in another program and in Chemweave at once, a changed second row of a compound is put below with that compound's name where the table has room for it, no longer under another's.
Fixed: SI Project: cells merged another way in another program are no longer left out without a word when a large table was changed in Chemweave too.
Changed: SI Project: a large table with merged cells in every row, or a very long group of rows, that was changed in two places at once is put together faster.
