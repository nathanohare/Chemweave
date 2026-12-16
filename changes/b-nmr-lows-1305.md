Fixed: NMR: the SI Project checks read a peak's multiplicity wherever it stands in the brackets, so "(9H, s)" counts as a singlet for the impurity warning, as in Check NMR Data.
Fixed: NMR: a J label written with a no-break space around its dash ("J 19F –1H = 47.4 Hz, 2H") no longer changes the number of hydrogens read for the peak.
Fixed: NMR: Check NMR Data says "0.7H of its 1.7H has no match" instead of "have" when less than one hydrogen of a peak is left over.
Fixed: NMR: Copy as SI text and the spectrum's atom labels no longer print "-0.0" or "-0.00" for a 13C, 19F or 31P shift (or a second 1H shift) that rounds to zero.
Fixed: NMR: Check NMR Data and the SI Project checks know the same spellings of each deuterated solvent, including nitromethane-d3 and the bracket forms such as [D6]acetone.
Fixed: SI Project: "245HZ" is spaced like "245 Hz" in NMR text, and a frequency written "400 MHZ" is read.
Fixed: Settings: NMR Prediction says both problems when a range is out of order and too far from 0, and says an empty box needs a number instead of calling it out of order.
