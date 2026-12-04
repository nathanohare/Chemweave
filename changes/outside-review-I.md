Fixed: Files: a Word file with a table style whose name has an ampersand (such as "R&D") is saved so Word can open it again.
Fixed: Files: a damaged old Word document (.doc) no longer makes opening it hang.
Fixed: Files: footnotes whose numbers are in a table cell or a text box are kept when saving as Word.
Fixed: Files: table rows that sit inside a Word content control are no longer left out when the file is opened.
Fixed: Files: a structure whose picture was replaced in Word (Change Picture) opens as the new picture, not as the old structure, even when the new picture has the same shape; a structure whose picture Word only compressed still opens as the structure.
Fixed: Files: Word files keep a finer record of each structure's picture, so a similar drawing of the same size put in its place (cyclohexane for benzene, say) is told apart too, and saving many structures stays quick.
Fixed: Files: changing one copy of a Chem4Word structure no longer changes the other copies when the file is opened in Chem4Word.
Fixed: Files: saving as RTF or OpenDocument saves tracked changes as accepted, so deleted text is no longer saved as ordinary text.
Fixed: Files: saving as RTF or OpenDocument keeps only the part of a cropped picture that is shown, so the cropped-away part is not in the file; cropped SVG pictures are kept this way too.
Fixed: Files: a line break (Shift+Enter) in a Word list item stays a line break when the file is saved, instead of becoming a new paragraph.
Fixed: Files: OpenDocument tables with repeated cells or rows open with every cell in its own column, and empty rows repeated at the end of a table are left out. Very wide or damaged tables from other programs open at most 63 columns wide (Word's limit), with a note saying so; a table made in Chemweave opens with all its columns from Word, RTF and OpenDocument files.
Fixed: Files: a table from a Word, RTF or OpenDocument file marked as made in Chemweave opens at most 1024 columns wide and with at most a million cells, with a note, so a damaged or made-up file can't stop the program responding.
Fixed: Files: Word text with strikethrough keeps it when double strikethrough is turned off beside it, text that turns off its style's double strikethrough shows none, and a document password's spin count of 0 is kept.
Fixed: Documents: OpenDocument (.odt) files saved here open in LibreOffice again; the file's first entry was packed in a way LibreOffice refuses.
