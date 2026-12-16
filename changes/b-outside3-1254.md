Fixed: Check NMR Data and SI Project: a frequency and solvent written after "13C NMR:" ("13C NMR: 100.6 MHz, acetone, δ …") are read; the colon straight after the label no longer ends the header.
Fixed: Check NMR Data and SI Project: a compound's number before the header ("1H NMR of 3 (major isomer) (400 MHz, CDCl₃):") or a temperature ("25.0 °C") is no shift: the header, frequency and solvent are kept, and no peak at 3 ppm is added or counted as a signal.
Fixed: Check NMR Data and SI Project: a number in the text before the "NMR" label (Rf 0.35, 0.25 g) no longer makes the words before the label ("hexane, acetone") read as the solvent.
Fixed: Check NMR Data and SI Project: a header that also gives a reference ("ref. 77.16"), a nucleus ("1H,") or a time ("24 h") is read as the header, so its frequency and solvent are kept and the reference is not read as a shift.
Fixed: SI Project: a 2H report stored as 2H{1H}, or with no nucleus set, gives its frequency and solvent to the 2H spectrum's header and caption.
Fixed: Check NMR Data and SI Project: a literature note with brackets inside it, "(cf. lit. (300 MHz, acetone))", is no longer read as the report's header.
Fixed: Check NMR Data and SI Project: a later bracket, such as "cf. lit. (300 MHz, acetone)", no longer overrides the frequency or solvent written before the shifts.
Fixed: Check NMR Data and SI Project: a solvent formula in a bracket of its own, "((CD₃)₂SO)", is shown without the extra brackets.
Fixed: SI Project: a report labeled "²H NMR" with a superscript is known as a 2H report, so it gets no note that a deuterated solvent was assumed.
Fixed: SI Project: the solvent of a 2H report is shown without a leading "in", is read from a bracket with no frequency ("2H NMR (CHCl₃)"), and is the first solvent named, not a deuterated reference after it.
Fixed: SI Project: a concentration, time or reference in a 2H report's header ("0.1 M", "24 h", "ref. TMS") is no longer shown as its solvent.
Fixed: Check NMR Data and SI Project: a mixture with a deuterated solvent ("CDCl₃ + D₂O") is read as that solvent, even when plain acetone is also named in the header.
Fixed: Check NMR Data and SI Project: a δ inside the header ("1H NMR (δ, ppm, CDCl₃):") no longer hides the solvent, and a frequency after a δC or δH heading ("δC, 100.6 MHz, 170.5") is read.
Fixed: Check NMR Data and SI Project: a long paste with thousands of bracketed frequencies is read at once instead of freezing the app for seconds.
Fixed: Check NMR Data and SI Project: a five-digit frequency in brackets ("12345 MHz") is no longer read as 2345 MHz.
Fixed: Check NMR Data: a frequency in a later literature note ("(cf. lit. 100.6 MHz, CDCl₃)") is no longer read as a ¹³C shift.
Fixed: SI Project: a temperature in a header that has a δ in it ("(δ, ppm, 101 MHz, DMSO, 25 °C)") is no longer counted as a ¹³C signal.
Changed: Check NMR Data and SI Project: CHCl₃ named as the solvent in a bracketed NMR header ("(400 MHz, CHCl₃)", also with D₂O, or with no frequency) is read as CDCl₃, with a note that CHCl₃ is not the deuterated formula. Not read from an eluent, the Knowledge Base's tables or a ²H report.
Changed: Check NMR Data and SI Project: DMSO-d in a header is read as DMSO-d₆, with a note asking whether DMSO-d₆ was meant, as for acetone-d.
Changed: Canvas, Slides and Design: Copy as SMILES, Copy as Molfile Text, Copy Reaction as SMILES and Copy Reaction as RXN copy nothing when nothing is selected ("Select something to copy."); SMILES and Molfile Text copy nothing with only an arrow or text selected ("Select a structure to copy."). Document and Spreadsheet already copied nothing.
Fixed: SI Project: a report whose nucleus is written 13C{1H} or ¹³C gets the checks of 13C (signal count, solvent peaks, frequency), as one written 13C does.
Changed: SI Project: spectrum headers and captions write the solvent's formula with real subscripts (CDCl₃, CD₃OD, (CD₃)₂SO, D₂O).
