Fixed: Check NMR Data and SI Project: a carbon shift labeled with a bare C, as in "170.5 C, 128.4 CH", is read as a shift again instead of a temperature, so a quaternary carbon is no longer left out of the peak list.
Fixed: Check NMR Data and SI Project: a count of scans or a temperature after a carbon peak list ("16 scans", "25 °C") is no longer read as a shift.
Fixed: SI Project: a 2H report whose header names only a reference capillary, such as "CDCl₃ capillary", no longer shows that reference as the sample's solvent in the spectrum caption, and Check NMR Data no longer takes it as the solvent either.
Fixed: Check NMR Data and SI Project: a very long run of letters and digits pasted into a report is read at once instead of freezing the app.
Fixed: Check NMR Data and SI Project: a reference written "CDCl₃ in capillary" or "external reference (TMS, CDCl₃)" is no longer read as the sample's solvent, so the solvent named before it, such as acetone, is the one used.
