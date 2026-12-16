Fixed: Canvas: Clean Up Arrow, Make S-Shaped Arrow, Attach to Structure and the reading of electron-pushing arrows take an arrow head at the middle of two unbonded atoms as pointing at the bond forming there, even when a lone pair of one of them is within reach of the head or a wide arrow gap; it was taken as pointing at that atom.
Fixed: Canvas: Draw Next Intermediate keeps the lone pairs, radical dots and circled charges of atoms in a locked figure, so an ion there no longer loses the charge it shows.
Fixed: Canvas: a loose chiral flag is saved in CDXML with the structure it belongs to in a molfile, not merely the nearest one, and a hidden chiral flag, loose or stuck to an atom, no longer belongs to a structure or is given to a nearby one.
Fixed: Canvas: grouping a typed ion as a salt counts the charge of atoms added to a grouped structure after it was grouped, and leaves alone a group that holds a locked or hidden arrow or shape.
Fixed: Canvas: typing an ion beside a large grouped structure no longer checks the structure's group once for every atom in it.
Fixed: Canvas: Clean Up Reaction leaves a structure where it is when a step with a structure in a locked figure shares it, goes on from it in the steps after, and says steps were left as they are, not that the scheme is tidy; the steps before it stay as they are.
Fixed: Canvas: Smart Clean, Clean Up Cycle and the Smart pane's Arrange and Format leave a Smart Scheme as it is under Lock Structures and say the structures are locked.
Fixed: Canvas: Clean Up Structure on a structure Alt+clicked under Lock Structures no longer moves the other structures of its reaction scheme; it fits the arrow of its step between the structures where they are.
Fixed: Canvas: Animate Reaction says the other atoms stay unpaired on a 3-D rotation step whose saved pairing is set to use only your pairs.
Fixed: Canvas: in Check Figure for Journal, Select says an issue is locked or hidden when it is over the middle of a held bond, and that message no longer speaks of structures when it is text, an arrow or a shape that is held.
Fixed: Canvas: an arrow drawn from an atom no longer starts at a lone pair of that atom that is hidden.
Fixed: Canvas: an atom of a hidden object between two atoms no longer stops an arrow head from pointing at the bond forming between them.
Fixed: Canvas: Attachment Point under Lock Structures no longer joins its new bond to an atom of another structure where the bond ends; it makes a new atom there.
Fixed: Canvas: a reaction pasted under Lock Structures gives one message saying both what was left out of the pasted text and that Clean Up Reaction was not applied, instead of the second replacing the first.
Fixed: Canvas: ribbon and toolbox tooltips give the same Lock Structures reason that a click gives, and with no structure on the page a command says what it needs instead of saying the structures are locked.
