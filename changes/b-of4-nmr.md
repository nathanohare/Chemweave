Fixed: SI Project: a report with no header reads its solvent as the first one it names, so "[D6]-DMSO + D2O … exchanges in D2O" is DMSO-d6, not D2O.
Fixed: SI Project: a spectrum page header or caption for a report that writes two solvents, "10% [D4]-methanol in CDCl3", names the one after "in" (CDCl3) when the report names them before its first shift.
Fixed: NMR: a coupling written "J F/1H", "J {1H-19F}", "J_{F;1H}" or "J F-1H" no longer gives its 1H as the peak's proton count, in Check NMR Data and the SI Project checks.
Fixed: NMR: Check NMR Data no longer joins two peak lists of whole numbers with no δ, "7 (s, 1H)" and a second "1H NMR (500 MHz, …) 8 (s, 2H)", into one list with the first one's frequency and solvent.
Fixed: NMR: a temperature such as "25.0 °C" or a ratio such as "dr 3:1" in a heading no longer splits it from its peak list, so the list keeps its frequency and solvent.
Fixed: NMR: "of 3 (major isomer)" after a decimal temperature in a heading is no longer read as a peak at 3.
Fixed: NMR: Check NMR Data reads a peak whose bracket is never closed, "(2H, J(H,P) = 12 Hz, s (broad", with its multiplicity, and no longer adds the coupling value as a 13C peak.
Fixed: SI Project: a peak whose bracket is never closed keeps its multiplicity and proton count in the SI Project checks.
Fixed: Knowledge Base: an impurity table whose shift column is headed "1H benzene (d6)" gives its peaks for benzene-d6 in Check NMR Data.
Fixed: Knowledge Base: a Solvent cell written "d-DMSO" or "d-acetone" now gives its rows to that solvent in Check NMR Data, instead of dropping them.
Fixed: NMR: a header solvent written "d-MeOH" or "d-DCM" is read as methanol-d4 or dichloromethane-d2.
Fixed: NMR: "(600 MHzs, CDCl3)" in a bracketed header is no longer read as 600 MHz.
Fixed: Analysis: the electron count of a grouped salt lists only d-block metals that have ligands, so sodium or the aluminum of [AlCl4]- no longer gets a d0 or 18-electron line.
Fixed: Energy Diagram: a Gaussian route written "#opt" or an ORCA line written "!Opt" now counts as a geometry job, so an older imaginary-frequency count is not kept for it, and a "#" comment that names opt does not.
Fixed: Gaussian/ORCA Input: a multiplicity of 0, 1.4 or a negative number is no longer rounded to a singlet; no file is written and the window says to type a whole number, 1 or more.
Fixed: Gaussian/ORCA Input: ZINDO/S saved while Gaussian was chosen comes back as ZINDO/S, not the bare ZINDO, when ORCA is chosen again.
Fixed: Energy Diagram: an ORCA auxiliary basis set such as jun-cc-pVTZ/JK or SARC/J is no longer read as the orbital basis, and ZORA or DKH is no longer read as the method.
Fixed: Gaussian/ORCA Input: the charge message says "1 electron" and shows a negative number with a minus sign, and its messages open alike.
Fixed: Lab Calculator: a gas density written "0.637,20 °C (GAS)" is no longer taken for a liquid's density.
Fixed: Knowledge Base: a density written "1.25,293 K" or "0.98,100 °C" is read as 1.25 or 0.98 g/mL.
