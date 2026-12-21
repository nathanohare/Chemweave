Fixed: Files: renaming one MO Diagram level in an opened CDXML file no longer changes the bond order when another level, with its text erased, has the same name, and an orbital made from a level on each side is named by the one name once both are renamed to it.
Fixed: Canvas: recoloring or moving one lobe of an orbital stuck to a structure on an Energy Diagram keeps it, and the other orbitals, as the separate orbitals they were, also when the diagram lists the lobes in another order.
Fixed: Canvas: erasing the "E" text of an MO Diagram takes away its Energy Axis arrow and never an electron arrow, also in a file that was saved and opened again or when the arrow was dragged to the right; with no arrow as tall as the diagram, none is taken.
Fixed: Canvas: erasing the "E" text and arrow of an MO Diagram no longer moves the diagram inside its frame the next time you change it, and moving all of its parts together, without its frame, no longer pulls it back.
Fixed: Canvas: pasting an energy of 0, or a whole number larger than the name's first locant, before a species named with locants, such as "2-propanol", into the Energy Diagram window keeps the number in its own cell.
Fixed: Canvas: typing the same name back for an MO Diagram level whose name text was erased draws the name again.
Fixed: Canvas: erasing atoms of a structure that a reaction step lists twice no longer makes both entries name the same piece; each names its own piece.
Fixed: Canvas: erasing atoms and a bond together names a structure in a reaction step by its largest remaining piece, also one that lies past another erased atom.
Fixed: Canvas: erasing atoms and a bond together in a structure inside its own Smart Scheme frame names the largest piece in a reaction step, not a smaller one.
Fixed: Canvas: erasing atoms and a bond together moves a label to the largest remaining piece of its structure, the one with the lowest atom number when two are as large.
Fixed: Canvas: erasing the Energy Axis arrow of an MO Diagram takes its "E" text away with it.
Changed: Canvas: naming the remaining piece of a structure in a reaction step after many atoms are erased is quicker.
Changed: Canvas: erasing every second atom of a long chain in a Smart Scheme is quicker.
Changed: Canvas: pasting a long row of whole numbers into the Energy Diagram window is quicker.
Fixed: Canvas: pasting a line with a quoted cell into the Energy Diagram window splits what is not quoted like any other line, so "a",12,15 is three cells, and a decimal-comma energy after a quoted name stays whole.
Fixed: Canvas: pasting a line like "SM,0,TS, 15" or "SM,0,1,2-diol, 15", with a comma and space after only some commas, into the Energy Diagram window splits it into its cells, each name with locants whole.
Fixed: Canvas: pasting names with several locant sets, a prefix or prime marks, such as "1,2-dibromo-4,5-dimethylbenzene", "cis-1,2-diol", "N,N'-DCC" and "2,2′-bipyridine", into the Energy Diagram window keeps each name in one cell, and a label such as "TS-1" stays a cell of its own.
Fixed: Canvas: pasting a name with commas followed by a decimal-comma energy with no space, such as "1,2-diol,1,5e-3 a.u.", into the Energy Diagram window keeps the energy in one cell.
