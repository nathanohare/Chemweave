Fixed: Slides: placing a comment, fitting a keyframe, spotlighting a selection, or adding a reaction step on a structure of more than 5,000 atoms now includes drawn atom labels in the selection bounds.
Fixed: Slides: deleting an object on a slide removes animations on it and animations triggered by clicking it, and keeps structure or highlight animations on any remaining part of the object, all undone in one step.
Fixed: Canvas: deleting a reaction arrow clears any reagent-arrow link pointing to it.
Fixed: Canvas: frames and reaction steps drop parts removed in bulk updates or created and deleted within the same edit.
Fixed: Canvas: deleting the only starting material or product of an automatic reaction step no longer leaves an incomplete step in scheme analysis or saved files, and curved steps adopt a replacement structure drawn in its place.
Fixed: Canvas: setting a bond's order by hand, sketching over a triple bond, or converting between aromatic circles and Kekulé bonds clears any fractional ChemDraw order kept from the file, and the Style panel shows when a bond carries a fractional order from a file.
Fixed: Canvas: a frame whose contents were all deleted stays empty when reopened instead of adopting objects drawn inside its box, until Fit Frame is run.
Fixed: Canvas: wavy arrow shafts now draw with a wavy line on straight, elbow, retrosynthetic, arc, and curved arrows.
Fixed: Design: flipped shapes filled with a picture export and copy with the flipped shape outline.
Fixed: Files: Batch Convert and Copy as SVG wait for picture fills inside shapes to finish loading before rendering SVG or PNG output.
Fixed: Slides: hidden ChemDraw objects no longer leave their effect highlights visible.
Fixed: Spreadsheet: area charts with series of different lengths end each shorter series at its own last category instead of sloping down to the end of the longest series.
Fixed: Canvas: importing quantum chemistry output in the Energy Diagram window stays locked to the pathway active when the import started.
Fixed: Knowledge Base: saving imported tables in two windows at once no longer overwrites one of the imports.
Fixed: Analysis: the isotope pattern table and chart shift their 12-peak window when needed so the 100% base peak is always shown, and new lab calculations never reuse the ID of a deleted calculation.
Fixed: Canvas: hidden structures and hidden figures no longer trigger overlap warnings on visible atoms or bonds nearby.
Fixed: Canvas: rotating, flipping, aligning, or moving a diagram carries its held structures together with their attached labels, captions, and pinned marks.
