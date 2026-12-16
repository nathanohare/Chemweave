Fixed: SI Project: a 2H NMR report in a protiated solvent ("2H NMR (61 MHz, chloroform)") keeps the solvent as written in its spectrum header and caption, and gets no note that a deuterated solvent was assumed.
Fixed: SI Project: a spectrum's header and caption show a solvent written deuterated as it was written ((CD₃)₂SO, methanol-d₄); only a plain name (chloroform, DMSO) is shown as its deuterated solvent.
Fixed: Check NMR Data and SI Project: both read the same solvent from a report's header, such as "(400 MHz, acetone, D₂O)" (acetone-d₆ with its note), and only a header before the first shift, so a later "(cf. lit. 300 MHz, acetone)" no longer replaces it.
Fixed: Check NMR Data and SI Project: acetone spelled "acet-one" or "acetone." is no longer read as acetone-d₆ without a note.
Fixed: SI Project: a frequency in brackets later in a report no longer changes the solvent, the assumption warning or the impurity table.
Fixed: SI Project: the note that a deuterated solvent was assumed has no empty "NMR:" or doubled "NMR NMR:" in front of it for a report with no nucleus or a 2D NMR one.
Fixed: Check NMR Data and SI Project: a plain acetone or methanol-d is read when the frequency is written outside the brackets ("1H NMR, 400 MHz, acetone, δ …") or in a group of its own, with the same note.
Fixed: Canvas, Slides and Design: Copy, Copy as CDXML Text and Copy as SVG with nothing selected now say "Select something to copy." (Cut says it for cutting), not "There is nothing to copy.".
