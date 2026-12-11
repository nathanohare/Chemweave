Fixed: Files: saving as Ketcher KET keeps the charge, isotope, radical, atom map number and enhanced stereochemistry of a numbered R group (R1), saving it as a label and saying so, since a Ketcher R group has no place for them.
Fixed: Files: opening a Marvin MRV file with query atoms, atom lists (NOT lists too, as Marvin writes them) or query bonds, or a ChemDraw file with element lists, now says what was simplified.
Fixed: Knowledge Base: Find Structure in Files now says when the files it searched had atom lists, query atoms, query bonds or ChemDraw element lists that were simplified.
Fixed: Files: ℃ and ℉ typed or pasted into a drawing are saved for ChemDraw as °C and °F instead of being left out.
Fixed: Files: opening a ChemDraw file now shows carbon labels where the file turns on Show Carbon for the whole document, a page or a structure.
Fixed: Files: saving a ChemDraw file whose objects had to be given new numbers keeps Chemweave's own settings pointing at the right objects.
Fixed: Files: Show Carbon on a carbon in the middle of a chain is saved in ChemDraw files so ChemDraw shows it too, and a ChemDraw file's own carbon label settings show labels only on the carbons ChemDraw shows them on.
Fixed: Files: saving a Word, PowerPoint or Excel file with ChemDraw objects (an SI project's Word snapshot too) now says when a position more than 32,767 points from the page's origin was stopped at that distance, as a ChemDraw file can hold no more.
Fixed: Files: a structure drawn or pasted into an SI project, Add to SI Project, Add to Compound Library and NMR ▸ Save to Library now say when a bond or label couldn't be saved as drawn, as Save As MOL does.
Fixed: Files: V3000 RXN files and molfiles with extra spaces after "M  V30" now open as drawings, as they already did when pasted, a value wrapped onto the next line included.
Fixed: Files: an η⁵-carbazolyl metal complex is saved as a molfile with the right number of hydrogens, without an extra NH hydrogen.
Fixed: Files: an η⁵,η⁵-pentalenyl complex is saved as a molfile with alternating single and double bonds in both five-membered rings, none left aromatic, and opens again with both rings drawn aromatic.
Fixed: Files: a V2000 molfile whose superatom group names atoms it doesn't have no longer keeps that group when opened.
Fixed: Files: a Chem4Word structure whose dative bond was turned round, or whose dative, dashed, hydrogen or ionic bond was made a plain bond, no longer keeps its old saved name, and one with a dashed partial bond keeps it.
Fixed: Files: saving a ChemDraw table with a merged cell keeps each cell's borders and settings from the file.
Under the hood: Files: the crystal structure code cites the covalent radii paper by its title, journal and DOI, and the key that tells kept ChemDraw objects apart is worked out once for each.
