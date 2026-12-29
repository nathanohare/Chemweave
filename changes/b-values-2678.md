Fixed: Import SI knows a melting point given again in °F, as a range or after "(DSC)", and no longer takes that second value for the melting point where the first says "(loses H2O)".
Fixed: Import SI passes over a temperature in °F or K at which a compound loses water, "248 °F (loses H2O), 210 °C", and reads 210 °C.
Fixed: Import SI reads a melting point in kelvins after a temperature at which water is lost.
Fixed: The specific gravity of a solution "AT 25" or "at 25: ~1.08" is no longer shown as the compound's density.
Fixed: A liquid's density is read where a vapor density relative to nitrogen or another gas follows it with a comma, "relative to nitrogen, 1.53".
Fixed: A vapor density relative to Ar, He or "nitrogen gas" is no longer read as a liquid's density.
Fixed: A pressure in barg, bara or µbar, or a range in bar with a dash, is no longer read as a density.
Fixed: The density of a pure compound is read where its remark has several commas, or where the solution's density after it has no unit.
Fixed: A density marked "(not pure)" is no longer taken for the pure compound's.
Fixed: A boiling point's pressure in powers of ten is read right after a period or a comma, "b.p.1.0×10³ Pa".
Fixed: A vapor pressure is no longer read below zero because the temperature before it is, "-10 ± 1 °C: 2 kPa".
Fixed: An imported column headed "δ Carbon, 1H-decoupled" is searched as carbon shifts, and "δ Fluorine" as no proton's.
Fixed: The solvent of an external lock is not taken for the sample's where water's temperature is written "25 deg C", in °F or "room temp.".
Fixed: SI Projects reads "Product 4.25 (ArH, 2H)" after a list as a shift, as Check NMR Data does.
Fixed: A relaxation time, "T1 (2.50, spin-lattice)" or "T1 = 2.5 s", is no longer read as a proton's shift.
Fixed: Check NMR Data no longer reads a relaxation time, "T1 (12.50, inversion recovery)", as a carbon's shift.
Fixed: Check NMR Data no longer reads the number in "See Figure 2.1 (s)" as a shift.
Fixed: Import SI keeps how a dr was measured after an abbreviation, "10:1 after (det. NMR)".
Fixed: Import SI gives no spectrum of a page to a compound 4A, 4aa or 4a′ that only ends a column of labels.
Fixed: Import SI gives a spectrum to compound 4a where its label stands away from an axis numbered 1, 2 and 3.
