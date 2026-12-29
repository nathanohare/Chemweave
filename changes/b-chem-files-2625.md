Fixed: Canvas: a wedge on a label between two bonds of different lengths, such as CH(OH)CH2, no longer gives the same R or S as its mirror image when the bend is shallow.
Fixed: ChemDraw files: a label H1+, D1+ or H1− is saved as that ion, not as text with no atom.
Fixed: Molfiles: a metal's partial bonds to a hydrogen and to a label such as CH2SiMe2 are no longer written as one bond from two atoms that aren't bonded to each other.
Fixed: CML files: a bond marked as wavy only by its reference (cml:S) opens as wavy, also with an older note of another style beside it.
Fixed: ChemDraw files: a file with a damaged note of where a stereo label was placed opens.
Fixed: Chemistry files: two bonded atoms placed extremely far off stay a bond apart when they are moved closer, instead of landing on one spot.
Fixed: Chemistry files: a reaction with no arrow and one molecule extremely far off opens where it can be seen, not far off the page.
Fixed: Spreadsheet: a copied cell with a tin, titanium or zinc complex keeps its structure in the reopened Excel file when its ligands were drawn in another order round the metal.
Fixed: Import Structures: a structure drawn in the same gray as a card elsewhere on the page is read.
Fixed: Copy and paste: of two Copy as SVG commands one after the other, the later one is copied, also when the first is ready sooner.
Fixed: Copy and paste: Copy as SVG works when a text copied just before it is refused.
Fixed: Desktop app: a drawing being copied is still copied when a text copied after it is refused.
Fixed: Copy and paste: an empty table with one column pastes back on the canvas as the table that was copied, with its title and column width.
Fixed: Spreadsheet: Paste from the menu pastes a copied drawing when the browser doesn't give the text beside it.
Under the hood: Four steps no longer slow down with the square of the drawing's size (pasting many ChemDraw objects from PowerPoint, saving many metals as CML, wedged biaryls in a molfile, groups in a molfile), and a drawing without bonds is drawn once for a copy on Windows, not twice.
