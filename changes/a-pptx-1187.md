Added: Side Panel: a design shape's outline can be Dotted, as a line's can.
Changed: Slides: notes about a deck's ChemDraw objects say “in the ChemDraw objects” rather than “in this file”, and count them over the whole deck.
Fixed: Slides: a PowerPoint shape's fill, glow and shadow are as see-through as PowerPoint has them where its file gives the transparency as a change to the color.
Fixed: Slides: see-through text in a PowerPoint file keeps its transparency where the file gives it as a change to the color.
Fixed: Files: Set Transparent Color on a picture is kept where an Office file gives the transparency as a change to the color, and a color the file makes only partly see-through no longer becomes fully clear.
Fixed: Slides: a PowerPoint shape whose gradient is see-through all over, not only in part, comes in see-through on opening, by its least see-through color.
Fixed: Slides: a PowerPoint shape's dotted outline comes in dotted, not dashed, and is saved back dotted.
Fixed: Document: a diagram's dotted outlines are dotted in a saved Word file, not dashed.
Fixed: Slides: opening a deck says when an action on a click (on a text box, line or group, or one that runs a custom show, a macro or a sound) or on mouse over was left out, instead of dropping it with no note.
Fixed: Slides: opening a deck says when a hidden line with an arrowhead came in shown.
Fixed: Slides: Show Guides and Snap to Grid are read from decks that write them as true and false rather than 1 and 0.
Fixed: Slides: a notes or handout page's date, header or footer turned off stays off in decks that write it as false rather than 0.
Fixed: Slides: text beside an extremely wide equation no longer moves down.
Fixed: Slides: a slide that could be read only in part keeps its sound and video settings, its highlight animations and its unlocked layout items, or the note names what is missing.
Fixed: Files: what a ChemDraw object in a Word file has that isn't kept or shown (an abbreviation's stereochemistry, an element list) is said when it becomes a structure, as for a PowerPoint file.
Fixed: Slides: several ChemDraw objects with the same kind of note give one note with their number, not one note for each count.
Fixed: Document: a ChemDraw object that holds its drawing as CDXML text opens as a structure from a Word file, as it does from a PowerPoint file.
Fixed: Copy and paste: pasting a ChemDraw object copied in PowerPoint or Word says what it has that isn't kept or shown.
Fixed: Spreadsheet: a structure changed in ChemDraw from Excel says what its ChemDraw object has that isn't kept or shown.
Fixed: SI Project: Import SI says when a ChemDraw drawing has something its structure doesn't keep, such as an abbreviation's stereochemistry or a bond order Chemweave has no bond for.
Fixed: SI Project: Import SI takes the structure from a ChemDraw object that holds its drawing as CDXML text.
Fixed: Slides: a design shape's dashed outline has dashes that suit its own width, so a thick one no longer looks almost solid.
Fixed: Canvas: a bold dotted line shows its dots apart, not run together.
Fixed: Document: damaged line spacing in a Word file (negative, or larger than Word allows) no longer spreads the text out of sight.
Fixed: Document: damaged line spacing in an OpenDocument file (negative, or larger than Word allows) no longer spreads the text out of sight.
Fixed: Document: damaged line spacing in an RTF file (larger than Word allows) no longer spreads the text out of sight.
Fixed: Side Panel: Dotted is offered for a line whichever shape was selected first with it, not only when the line was.
Under the hood: `npm run precheck` checks the wording of the change-file lines a branch adds against the UI style guide.
Under the hood: tests for links removed or added in PowerPoint on shape and table text, a named and hidden Summary Zoom saved and reopened, and the stereo groups of structure pictures pasted on a layout.
