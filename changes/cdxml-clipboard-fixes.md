Fixed: Copy and paste: an SVG copied from Chemweave as text pastes as its drawing from the Paste menu in a browser and on Windows, and a molfile or SD record with a tab in it pastes as a structure, not a table.
Fixed: Files: a ChemDraw file with a comment before its content, saved again or exported to a picture that keeps the drawing, opens again as a drawing.
Fixed: Canvas: a picture with a drawing inside, dropped on the canvas while a Smart Scheme species box is selected, goes where it was dropped instead of into the box.
Fixed: Files: a picture saved at a lower resolution than asked (a very large page) still says when the drawing was left out of it.
Fixed: Files: ring fills keep their name, hidden state and animation step when saved as CDXML.
Fixed: Files: an abbreviation label written differently from how it was typed (OMe shown as MeO, or with a charge) keeps its structure when a CDXML file is opened again.
Fixed: Files: page guides and other page settings survive ChemDraw grouping the object that carries them, and a label with a subscript edited in ChemDraw comes back without stray marks or lost letters.
Fixed: Files: a CDXML file with a damaged table cell opens, and a very large custom page keeps its paper size.
Fixed: Files: a PDF whose attached drawing was replaced when it was saved again opens with the newer drawing.
Under the hood: the build and check scripts run when the checkout is reached through a symlinked folder, instead of silently doing nothing.
