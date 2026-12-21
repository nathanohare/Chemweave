Fixed: SI Project: a report whose header names no solvent reads one written in the text before its first shift, taking the one after "in" ("10% CD₃OD in CDCl₃" is CDCl₃), else the first it names outside a peak's brackets and before any "lit." comparison, so "exchanges in D₂O" is not its solvent.
Fixed: SI Project: a spectrum page header or caption for a report that writes two solvents, "10% [D₄]-methanol in CDCl₃" or "(400 MHz) 10% CD₃OD in CDCl₃", names the one after "in" (CDCl₃) when the report writes them before its first shift.
Fixed: NMR: a coupling written "J F/1H", "J {¹H-¹⁹F}", "J_{F;1H}" or "J F-1H" no longer gives its ¹H as the peak's proton count, in Check NMR Data and the SI Project checks.
Fixed: NMR: Check NMR Data no longer joins two peak lists of whole numbers with no δ, "7 (s, 1H)" and a second "¹H NMR (500 MHz, …) 8 (s, 2H)", into one list with the first one's frequency and solvent.
Fixed: NMR: a temperature such as "25.0 °C", a ratio such as "dr 3:1" or a note with digits such as "of 3 (major isomer, 60%)" or "of 3 (CDCl₃)" in a heading no longer splits it from its peak list or adds a peak at 3, so the list keeps its frequency and solvent.
Fixed: NMR: "of 3 (major isomer)" after a decimal temperature in a heading is no longer read as a peak at 3.
Fixed: NMR: Check NMR Data reads a peak whose bracket is never closed, "(2H, J(H,P) = 12 Hz, s (broad", with its multiplicity, adds no coupling value as a ¹³C peak, and keeps the next peak or bare ¹³C shift after it ("7.26 (d, J = 8 Hz, 2H, 1.25 (s, 3H)", "(d, J(C,P) = 245.0 Hz, 128.5, 77.2").
Fixed: SI Project: a peak whose bracket is never closed keeps its multiplicity and proton count in the SI Project checks, and the next peak or bare ¹³C shift after it is read as in Check NMR Data.
Fixed: Knowledge Base: an impurity table whose shift column is headed "¹H benzene (d₆)" gives its peaks for benzene-d₆ in Check NMR Data.
Fixed: Knowledge Base: a Solvent cell written "d-DMSO", "d-acetone", "d-MeOH" or "d-DCM" now gives its rows to that solvent in Check NMR Data, instead of dropping them.
Fixed: NMR: a header solvent written "d-MeOH" or "d-DCM" is read as methanol-d₄ or dichloromethane-d₂.
Fixed: NMR: "(600 MHzs, CDCl₃)" in a bracketed header is no longer read as 600 MHz.
Fixed: Analysis: the electron count of a grouped salt lists only d-block metals that have ligands or counterions, so sodium or the aluminum of [AlCl₄]⁻ no longer gets a d⁰ or 18-electron line, while Fe²⁺ with two Cl⁻ still does.
Fixed: Energy Diagram: a Gaussian route written "#opt" or an ORCA line written "!Opt" or "! B3LYP,Opt" now counts as a geometry job, so an older imaginary-frequency count is not kept for it, and a "#" comment that names opt does not; a comment ends at a second "#".
Fixed: Gaussian/ORCA Input: a charge such as 1.4 or a multiplicity of 0, 1.4 or a negative number is no longer rounded; no file is written and the window says to type a whole number.
Fixed: Gaussian/ORCA Input: ZINDO/S saved while Gaussian was chosen comes back as ZINDO/S, not the bare ZINDO, when ORCA is chosen again.
Fixed: Energy Diagram: an ORCA auxiliary basis set such as def2/JK, cc-pVTZ/JK, SARC/J or cc-pVDZ-F12-CABS is no longer read as the orbital basis, and ZORA, X2C, IORA or DKH is no longer read as the method.
Fixed: Gaussian/ORCA Input: the charge message says "1 electron" and shows a negative number with a minus sign, and its messages open alike.
Fixed: Lab Calculator: a gas density written "0.637,20 °C (GAS)" or "0.637,−20 °C, GAS" is no longer taken for a liquid's density.
Fixed: Knowledge Base: a density written "1.25,293 K", "0.98,−20 °C" or "0.98,100 °C" is read as 1.25 or 0.98 g/mL.
