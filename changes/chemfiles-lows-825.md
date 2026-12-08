Fixed: Files: Opening a CML file whose molecule has atoms with no coordinates now says how many atoms were left out, as it does for a molecule inside a reaction; the command line and Batch Convert say it too.
Fixed: Document: Saving a Word document with Chem4Word structures keeps each of two identical structures' names and formulas on that structure, also after the other one is deleted or changed.
Fixed: Document: Saving a Word document keeps Chem4Word's names and formulas on structures that have deuterium or tritium, hydrogen bonds or partial bonds.
Fixed: Files: A crossed (either) double bond in a ChemDoodle JSON file is read as a crossed bond, and a wedge or hash on a double bond is kept, so both are written again when the drawing is saved.
Fixed: Design: A crystal structure whose CIF names a space group but lists no symmetry operations other than x,y,z now says that only the asymmetric unit is shown, also among an SI project's warnings; symmetry operations that cannot be read are said too.
Fixed: Design: A crystal structure keeps both atoms of two disordered sites that sit on one place (such as chlorine and bromine), instead of drawing only one.
Fixed: Design: The Final R indexes row of the Crystal Structure data table names the observed-data criterion the CIF gives (such as I > 3σ(I)), or shows the CIF's own words for it, not always I ≥ 2σ(I).
Changed: Design: Opening a CIF file with a long list of atoms is a little quicker.
Fixed: Files: A reaction with 1000 or more starting materials, products or agents is saved as an RXN V3000 file, not as a V2000 file whose counts overlap; Copy Reaction as RXN says a reaction that large cannot be copied.
Fixed: Files: Saving a ChemDraw file keeps the piece tag of a table that was read from a file and changed.
Fixed: Files: Saving a ChemDraw file keeps the piece tag of a ring fill that ChemDraw's ring fill cannot show (one with a shadow, for instance).
Fixed: Files: Saving a ChemDraw file keeps the settings of a reaction step whose arrow is a curved arrow.
Fixed: Files: Opening a ChemDraw file with a damaged table settings tag opens the table, with what the tag still holds, instead of failing.
Fixed: Files: Opening a ChemDraw file whose objects have a very large or non-numeric id no longer makes new objects share one id.
Fixed: Files: Saving a ChemDraw file with a structure in a table cell no longer fails when the structure's id has a quote in it.
Fixed: Files: Turning off Show C and its H on an atom of a ChemDraw file keeps it off after the file is saved and opened again.
Fixed: Files: Saving or copying a drawing as CDX more than 32,767 points from the origin stops those positions at the edge and says so, instead of moving them to the other side of the page.
Fixed: Files: Opening a ChemDraw file (CDX or CDXML) with thousands of objects nested in each other says the file cannot be read instead of failing, and saving such a drawing as CDX does the same.
Fixed: Copy and paste: Pasting damaged ChemDraw (CDXML) text into a sheet, document or canvas pastes it as text instead of showing an error.
Fixed: Copy and paste: Pasting a picture from the Windows clipboard whose bitmap is cut short or has an OS/2 header pastes the text copied with it instead; one with the old core header, four color masks or a PNG inside is read from the right place.
Fixed: Copy and paste: Pasting HTML from the Windows clipboard leaves out the padding after it, and no longer cuts off the end of text with accented or other non-English letters.
Fixed: Copy and paste: Pasting a drawing whose table has no rows or columns, rows of the wrong length, or cells joined past its edge is no longer accepted; the pasted ChemDraw text is used instead.
Fixed: Files: Opening or pasting a drawing whose picture settings have a color that is not text no longer makes the picture fail to draw, or saving it as a Word or PowerPoint file fail.
