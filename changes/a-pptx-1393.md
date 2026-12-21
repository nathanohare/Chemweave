Fixed: Slides: a shape whose pattern Chemweave doesn't show is saved to PowerPoint with the plain fill it shows, never as a broken pattern.
Fixed: Slides: opening a PowerPoint file keeps line breaks that another program wrote as a code inside a piece of text as line breaks, and text typed with such a code in it is saved so that it opens again as typed (also in files saved by earlier versions).
Fixed: Slides: text beside a very wide equation in a PowerPoint file leaves room as wide as the equation, so the two no longer overlap.
Fixed: Slides: text that a PowerPoint file keeps in several versions, nested very deep, is handled the same way when the text is read and when it is placed beside an equation.
Fixed: Slides: the gray stand-in picture Chemweave writes where a structure's picture couldn't be made is still recognized after PowerPoint's Compress Pictures saves it again, so the structure is drawn again on the next save.
Fixed: Slides: opening a PowerPoint file now says when picture, gradient or pattern fills in table cells were left out, and when a placeholder's picture fill, its own or from its layout, was left out.
Fixed: Slides: a tiled background picture that PowerPoint crops keeps its crop when the file is saved again, and opening it says that it shows uncropped in Chemweave. Changing its Size in Format Background to or from Tile as a texture drops that crop.
Fixed: Slides: a ChemDraw object whose parts were hidden one by one and then hidden as a whole opens again with each part still hidden.
Fixed: Slides: a PowerPoint slide with something that can't be read no longer stops the whole file from opening: the rest of the deck opens, with as much of that slide as could be read (its layout, background, Hide Slide, transition, tables, comments, animations and header and footer too, where they could be read), and a note names what could not be kept.
Fixed: Slides: opening a PowerPoint file keeps line breaks written inside the text of a comment as line breaks.
Fixed: Slides: choosing another picture in Format Background no longer puts the old picture's crop on the new one.
Under the hood: the wording check now also checks the User Guide for "worked out" (use "calculated"), and the guide's lines that said it are reworded.
