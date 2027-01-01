Fixed: Files: saving a ChemDraw file keeps a polymer or repeat group whose brackets are missing from the file. It was deleted, without a word.
Fixed: Files: a bond drawn to an atom that a ChemDraw file gives no id is still there when the saved file is opened again.
Fixed: Files: a table cell with a ℃ or ℉ sign keeps its highlight when a drawing is saved and opened again.
Fixed: Crystal structures: a CIF file without element symbols of its own reads atoms named Cu1, Co1 or Ca1 as copper, cobalt or calcium with their bonds, not as carbon, unless the file's formula has no such element.
Fixed: PubChem: hazard statements written as H300 + H310, with spaces, keep both codes instead of the first alone.
Fixed: 3-D models: an xTB result whose atoms come back in another order is refused instead of putting each atom in another one's place.
Fixed: Molfiles: a V3000 file names an abbreviation such as Ar once instead of twice.
Fixed: Canvas: Show/Hide Explicit Hydrogens keeps a hydrogen whose atom number is shown, as it keeps colored and charged ones.
Fixed: Analysis: a radical gets no Joback boiling and melting point, which the method has no values for.
Fixed: Hammett constants: an attachment point or a * between two rings gives an error instead of the constants of one of the two.
Fixed: SI Project: Check Against SI tells a reaction under air from one under oxygen.
Fixed: SI Project: the automatic caption of a crystal structure says “solvent molecules” only when solvents are hidden.
Fixed: SI Project: the automatic caption of a crystal structure says “the minor disorder component” only when the less occupied part is hidden.
Fixed: HRMS: the calculated m/z of a compound with two different labels of one element no longer depends on the order its formula was typed in.
Fixed: Import SI: a sentence for the literature that you typed on a compound with no reference linked yet is kept.
Fixed: SI Project: restoring a compound from the Trash while another one can't be read, such as one not synced yet, no longer changes the IDs of the others.
Fixed: SI Project: deleting a figure or table no longer writes over a change that another program made to the section's text meanwhile.
Fixed: Smart Schemes: Add Step on a scheme that branches adds it on the step you selected, not on the first one from the same species.
Fixed: Smart Schemes: the gallery says that the selected structures take the places of a catalytic cycle's first species.
Fixed: Check NMR Data: the list is compared as it is now when you go on typing while it is being read.
Fixed: NMR: choosing another solvent takes the old spectrum out of the Spectrum window at once, so it can't be copied as the new one.
Changed: Crystal structures: a CIF file with many atoms and symmetry operations opens in about a second instead of several.
