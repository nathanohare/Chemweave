Fixed: SD files: a compound name of more than 80 characters is saved whole and comes back whole. The file's title line holds 80, so the rest was lost.
Fixed: SD files: of two columns with the same heading, an empty first value no longer takes the second column's value when the file is opened again.
Fixed: SD files: text with old Mac line ends is read to its last record when pasted or opened.
Fixed: Excel files: cis and trans isomers whose ligands differ only in an isotope or a charge are not taken for each other when a workbook changed in Excel is opened again.
Fixed: Molecule files: when one file holds a molecule in space and another drawn flat with wedges, you are told that the first could not be laid out flat, instead of its stereocenter being lost with nothing said.
Fixed: Version History: two files with the same name no longer share a history when the browser refuses to store which is which.
Fixed: Library: measured NMR reports kept with a compound are found when the library has that compound twice.
Fixed: PDF: a drawing attached to a PDF is found when another program has rewritten the names inside the file.
Fixed: Word files: a web page embedded in one file (MHTML) keeps its text where a line holds the same letters as the page's own divider.
Fixed: Word files: a Chemweave picture whose clear color was changed in another program is seen as changed.
Changed: Excel files: a workbook with a different link in each of thousands of cells is saved much faster.
