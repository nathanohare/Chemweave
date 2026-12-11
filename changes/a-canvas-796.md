Fixed: Canvas: redrawing an energy diagram keeps a copy of a species' structure put on the diagram by hand, however many times it is redrawn, instead of deleting it with the drawn one.
Fixed: Canvas: deleting, cutting or erasing an energy diagram, TLC plate, Newman projection, torsion chart, diagram or Smart Scheme takes all of its parts, including the structures a diagram holds, not just its frame.
Fixed: Canvas: a Newman projection writes every element's symbol (Li, Al, Fe, Pd, Te and the rest), instead of * for elements outside a short list.
Fixed: Canvas: changing one of several orbitals grouped together redraws only that orbital, instead of deleting them all and drawing one.
Fixed: Canvas: the Whole Scheme reaction animation keeps square brackets and orbitals drawn on the structures, both halves of a bracket pair and every part of an orbital.
Fixed: Canvas: in the Energy Diagram window, the ‡ Transition State button marks the species shown in the inspector, not the one whose name was typed last.
Fixed: Settings: in Drawing Style, changing only the color of ID labels or tied text turns Apply on, so the change is kept.
Fixed: Canvas: a reaction step opened from a file counts a starting material or product drawn in line with its arrow later, in the reaction's roles and in Arrange Scheme.
Fixed: Canvas: Arrange Scheme gives new arrows the first arrow's equilibrium look, points them forward when the first arrow was drawn backwards, and moves text written over a step since it was stored with its arrow.
