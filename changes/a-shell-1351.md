Fixed: Comments: choosing a name from the @mention list after moving the cursor no longer replaces the comment text after the cursor, and Undo takes the name back in one step.
Fixed: Import Structures: when reading a picture again fails, Place no longer places the earlier reading of that picture; pressing Enter in its SMILES box still checks the SMILES shown there.
Fixed: Library: changing only the collections of references, or editing a compound, keeps a tag that has a comma or semicolon in it (1,2-addition) as one tag. Type a tag like that in double quotes (curly quotes work too).
Fixed: Canvas: a no-go arrow (cross or hash) and a dipole arrow keep their marks when the arrow has square bends.
Fixed: Settings: Discard no longer takes away a drawing style that was saved with Save in the Drawing Style window.
Fixed: Expand Generic Structure: R = H keeps a drawn H on a metal (Pd–H), on tin, and on an atom bonded to a metal (the H of a phosphine or amine ligand), instead of leaving the atom without its hydrogen.
Fixed: Desktop app: a recovery copy written just before the app stopped, but not yet in its session's list, is offered at the next start instead of being deleted.
Fixed: Desktop app: when the list of tabs kept from an earlier failed restart can't be read, an update stops with a message instead of deleting those tabs' unsaved copies. A list that is damaged is moved, with those copies, into a folder of its own in the app's data folder, the update goes on, and the next start says where.
Fixed: Make Editable: "HCl," in a reaction's conditions stays HCl followed by a comma, instead of becoming HCl2.
Fixed: Spreadsheet: a HYPERLINK formula whose address is worked out (="https://example.org/"&A1) opens the whole address, as it is now, instead of its first part.
Fixed: Desktop app (Windows): Cut keeps the selection when the clipboard can't be written, instead of deleting it.
Fixed: SI Project: saving stops with a message when a file or folder in the project can't be read, instead of saving a project file without it.
Fixed: Slides: a command from a section heading's menu (Collapse All Sections, Expand All Sections, Add Section) no longer makes a later Remove Section and Slides act on that section instead of the current one.
Fixed: Document: Check Against SI uses the values just typed into an open SI project, instead of an earlier copy.
Fixed: Web version: an unsaved SI project is offered for recovery even when its name file is damaged or can't be read, instead of being deleted.
Fixed: Slides: clicking another layout in Slide Master view selects it, instead of closing Slide Master view.
Fixed: Spreadsheet: opening a file while typing in the first cell of a new blank workbook keeps the workbook and what was typed.
Fixed: Spreadsheet: closing a workbook while it is being saved asks about typing done during the save, instead of closing without it.
Fixed: R-Group Table: formulas and masses count the units of a numbered repeat group, and show ? for a repeat group that can't be counted (n) instead of one unit's formula.
Fixed: Expand Generic Structure: in a table with positional groups, every valid position is made, instead of some being left out without a message, and too many combinations are reported.
Fixed: Make Editable: a formula read right that ends like dichloromethane or a carbonate keeps the comma after it: ClCH2CH2Cl, PhCH2Cl, ClCH2Cl, Me2CO and Ph2CO no longer gain a second chlorine or a third oxygen.
Fixed: CDXML: a no-go arrow's cross or hash and a dipole arrow's stroke are kept when an arrow with square bends or a curved arrow is saved and opened again.
Fixed: Slides: Next Slide, Previous Slide (Page Down, Page Up) and clicking a page in Outline View go to the next, previous or clicked layout in Slide Master view, instead of closing Slide Master view.
