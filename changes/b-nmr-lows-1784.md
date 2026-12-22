Fixed: In Check NMR Data and the SI Project checks, details such as "J = 8.0(2) Hz" or "3 (minor)" inside a peak's brackets are no longer read as a peak.
Fixed: A compound's number followed by a solvent, a temperature or a name in brackets, such as "of 3 (298 K)", is no longer read as a shift.
Fixed: Check NMR Data keeps two reports of whole-number shifts apart when their peaks say "quint" or "C=O" in brackets.
Fixed: Check NMR Data keeps the frequency and solvent of a report that gives a diastereomer ratio such as "dr 3:1" before the compound's number.
Fixed: The SI Project no longer takes the D2O of "exchanges in D2O", or the solvent of a literature comparison, for the solvent of the spectrum.
Fixed: When only the text after the peaks names a solvent, the SI Project reads the first one named.
Fixed: A long NMR report with many brackets that are never closed is now read quickly.
Fixed: Shifts after a bracket that is never closed are read even when the bracket gives no coupling.
Fixed: Check NMR Data keeps two reports apart when their first shifts are whole numbers right after δH or δC, such as "δH7 (s, 1H)".
Fixed: A coupling written between two others in a bracket that is never closed is no longer read as a shift.
Fixed: The SI Project no longer reads the number of an atom's label, such as "C1 171.36" or "C 1: 171.36", as a shift.
Fixed: Check NMR Data reads on past a number too large for a shift in a list of whole numbers.
Fixed: A solvent ratio written with decimals, such as "CDCl3/CD3OD 9.5/0.5", is no longer read as two shifts.
