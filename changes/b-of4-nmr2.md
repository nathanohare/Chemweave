Fixed: Canvas: Copy as Molfile Text with only a text box read as chemistry selected copies that text box's chemistry instead of saying there is nothing to copy, as Copy as SMILES and Export Molfile do.
Fixed: Check NMR Data: a temperature or a year after a header that follows the shifts ("7 (ArH), 2 (CH3) (400 MHz, CDCl₃), 25 °C") no longer drops every shift before the header.
Fixed: SI Project: the first shift after the header is counted when it is a whole number ("(101 MHz, CDCl₃) 170, 128.4") or given with an atom label ("C1 (170.5)").
Fixed: SI Project: a ²H report's solvent formula in a bracket of its own, "((CH₃)₂SO)", is shown as (CH₃)₂SO, not CH₃.
Fixed: SI Project: the nucleus in a ²H report's header, "(2H, 61 MHz, CHCl₃)", is no longer shown as its solvent.
Fixed: SI Project: "δ/ppm" or "δ ppm" in a ²H report's header is no longer shown as its solvent.
Fixed: SI Project: a plain solvent name in a ²H report's bracket with no frequency, such as chloroform or MeOH, is shown as its solvent.
Fixed: SI Project: spectrum headers and captions write long solvent names ("dimethyl sulfoxide-d₆") and the formulas of solvents that are not deuterated (CH₂Cl₂) with real subscripts, and compiled documents keep the subscripts of [D₆]DMSO and tetrahydrofuran-d₈.
Fixed: Check NMR Data and SI Project: CHCl₃ beside another deuterated solvent, "CD₃OD + CHCl₃", is read as that solvent, not CDCl₃, and the caption of CHCl₃ with D₂O keeps the D₂O ("CDCl₃ + D₂O").
Fixed: Check NMR Data and SI Project: a deuterated reference in the header, "acetone, external reference CDCl₃", is no longer read as the solvent, so the note on plain acetone is kept.
Fixed: Check NMR Data and SI Project: the frequency and solvent after a semicolon, a line break or "ref." in the header are read, and a compound's number ("compound 1.2") or a name's locants ("1,2-dichloroethane") are no longer read as shifts.
Fixed: SI Project: a report whose nucleus is written 13C{1H}, 31P{1H} or ¹³C no longer gets a warning that its spectrum or heteroatom has no report, and its note on an assumed solvent is labeled with its nucleus.
Fixed: Check NMR Data and SI Project: a literature note far before a nested header, or two brackets out, still keeps that header from being read as the report's.
Fixed: SI Project: a temperature in a header with a δ and no frequency, "(δ, ppm, DMSO, 25 °C)", is no longer counted as a ¹³C signal.
Fixed: Check NMR Data and SI Project: a solvent inside tens of thousands of nested brackets no longer slows the check down.
Fixed: SI Project: spectrum headers and captions read only the reports of their own nucleus, so a project with many reports compiles faster.
Fixed: Canvas: the tooltips of Copy Reaction as SMILES and Copy Reaction as RXN both say they copy the only step when something else is selected.
Fixed: Check NMR Data and SI Project: the note for CHCl₃ in a header is worded more plainly, and CHCl₃-d gets a note of its own that says what was written.
