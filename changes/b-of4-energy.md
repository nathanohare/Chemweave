Fixed: Files: renaming one MO Diagram level in an opened CDXML file no longer changes the bond order when another level, with its text erased, has the same name.
Fixed: Canvas: recoloring or moving one lobe of an orbital stuck to a structure on an Energy Diagram keeps it, and the other orbitals, as the separate orbitals they were.
Fixed: Canvas: erasing the "E" text of an MO Diagram takes away its Energy Axis arrow and never an electron arrow, also in a file that was saved and opened again.
Fixed: Canvas: erasing the "E" text and arrow of an MO Diagram no longer moves the diagram inside its frame the next time you change it.
Fixed: Canvas: pasting an energy of 0 or another whole number before a species named with locants, such as "2-propanol", into the Energy Diagram window keeps the number in its own cell.
Fixed: Canvas: typing the same name back for an MO Diagram level whose name text was erased draws the name again.
Fixed: Canvas: erasing atoms of a structure that a reaction step lists twice no longer makes both entries name the same piece; each names its own piece.
Fixed: Canvas: erasing atoms and a bond together names a structure in a reaction step by its largest remaining piece, also one that lies past another erased atom.
Fixed: Canvas: erasing atoms and a bond together in a structure inside its own Smart Scheme frame names the largest piece in a reaction step, not a smaller one.
Fixed: Canvas: erasing atoms and a bond together moves a label to the largest remaining piece of its structure.
Fixed: Canvas: erasing the Energy Axis arrow of an MO Diagram takes its "E" text away with it.
Changed: Canvas: naming the remaining piece of a structure in a reaction step after many atoms are erased is quicker.
Changed: Canvas: erasing every second atom of a long chain in a Smart Scheme is quicker.
Changed: Canvas: pasting a long row of whole numbers into the Energy Diagram window is quicker.
Fixed: Canvas: pasting a line with a double quote in it into the Energy Diagram window splits it only where a cell is quoted, so a decimal-comma energy after a quoted name and a name such as 2",3"-diol stay whole.
Fixed: Canvas: pasting a line like "SM,0,TS, 15", with a comma and space after only some commas, into the Energy Diagram window splits it into four cells.
Fixed: Canvas: pasting names with several locant sets, a prefix or prime marks, such as "1,2-dibromo-4,5-dimethylbenzene", "cis-1,2-diol" and "N,N'-DCC", into the Energy Diagram window keeps each name in one cell.
Fixed: Canvas: pasting a name with commas followed by a decimal-comma energy with no space, such as "1,2-diol,1,5e-3 a.u.", into the Energy Diagram window keeps the energy in one cell.
