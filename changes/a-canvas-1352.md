Fixed: Canvas: a no-go arrow drawn as an elbow connector now shows its cross, and on a curved (Bézier) arrow the cross and a dipole arrow's plus stroke sit on the curve, halfway along it, rather than on the straight line between its ends.
Fixed: Spreadsheet: in an XY (scatter) chart, a value whose partner cell is blank no longer stretches the axes or the fitted line.
Fixed: Spreadsheet: a combo chart on a logarithmic axis no longer loses a column whose value is an exact power of ten; the axis starts a power of ten lower, as it already did for column and bar charts.
Fixed: Analysis panel: a structure with a repeat group that can't be weighed unit by unit (for example brackets round the whole molecule with a count) now says so instead of showing the formula and mass of a single unit.
Fixed: Energy Diagram: pasting several columns of energies written with a power of ten (1e-3) puts them in as energies instead of renaming the species.
Fixed: Energy Diagram: an energy typed with another unit than the diagram's (52 kJ/mol in a diagram in kcal/mol) is converted and drawn instead of being dropped when the diagram is saved, and an energy that can't be read is now pointed out before the diagram is drawn without it.
Fixed: Crystal structures: a site shared by two elements (half Cl, half Br) counts as one atom in the molecule's formula, not one of each.
Fixed: Canvas: an attached descriptors caption with every property turned off, then one turned back on, now shows that property again straight away instead of keeping its old text until the structure changes.
Fixed: Canvas: Contract Label and Define Abbreviation refuse a group with a quadruple bond inside it, instead of making the bond single.
Fixed: Canvas: adding or removing a species in a Smart Scheme made from a scheme that branches keeps each step's own starting materials and products (A → B no longer becomes A → B + C).
Fixed: Canvas: replacing a Smart Scheme species with a structure (or turning one back into text) also updates a reaction step outside the scheme that used it, so that step no longer loses the species.
Fixed: Canvas: adding a second loop to a catalytic cycle no longer removes a "−" or "+" typed by hand at the start of a step's text (− 78 °C); only the marks the cycle put there itself are taken off again.
