Fixed: Files: a structure in a Word file whose picture was replaced in Word by a JPEG of the same shape, keeping its name and alt text, opens as the new picture, not as the old structure.
Fixed: Files: in an RTF file, a paragraph that ends just after deleted text keeps its paragraph break, so accepting the changes or saving the file no longer joins it to the next paragraph.
Fixed: Files: in an RTF file, a paragraph break inserted while changes were tracked opens as an insertion, so rejecting it joins the paragraphs again.
Fixed: Files: a content control around a paragraph or text that holds a text box in a Word file stays out of the text box, and is saved once instead of twice.
Fixed: Files: a diagram whose shape fill, outline or shape was changed in Word, that had a shape added or taken out there, or that had a picture added to its group, opens as Word has it, as text boxes, shapes and arrows kept together in a group, with its boxes at their height, instead of as it was saved here.
Fixed: Files: lines, straight, elbow and curved connectors and freeform shapes drawn in Word open as arrows and shapes instead of being left out, a Word shape with no match here opens as a box (and says so), and the shapes of a group centered or right-aligned on the page each keep their own place.
Fixed: Slides: Hide All on a ChemDraw object made only of text no longer drops it from the saved file, and one opened hidden from PowerPoint, or whose text was also hidden on its own, is saved again too.
Fixed: Slides: the pictures and tables of a hidden ChemDraw object converted to pictures, and the tables' titles and notes, are saved hidden, so they no longer show in PowerPoint.
Fixed: Copy and paste: Copy as SVG of a picture cut to a shape or with its background removed leaves the picture out, and says so, when it can't be read yet, instead of copying the whole original.
Fixed: Files: Export Picture to SVG, of a drawing or a slide, and Batch Convert to SVG leave out a picture cut to a shape or with its background removed when it can't be read yet, and say so, instead of writing the whole original.
Fixed: Copy and paste: Copy as SVG of a structure in a spreadsheet cell, or of a figure in a Document, says when a picture in it could not be read and was left out.
Fixed: Document: Copy as SVG of a picture cut to a shape or with its background removed copies it as it is shown, at the size it is placed, not the original picture.
Fixed: Canvas: the bond tool no longer joins a new bond to an atom of a hidden ChemDraw object.
Fixed: Canvas: an atom dragged onto an atom of a hidden ChemDraw object no longer joins it, and Sketch no longer erases, labels, fuses to or makes aromatic what a hidden ChemDraw object holds.
Fixed: Canvas: Tab (Next Structure) skips structures of hidden ChemDraw objects, also from a keyboard highlight left on one, and Space no longer selects them, so Delete after it no longer removes something not shown.
Fixed: Spreadsheet: a series name such as CO2 or H2 typed in Add Series or the chart panel's Name box stays that name even when the cell with that address has something in it; type = or $ (=B2, $B$2) for a cell.
