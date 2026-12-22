Fixed: Diagrams: a slow structure lookup in the Diagram or Energy Diagram window no longer replaces a structure you put in the same row while it was looking. The newer structure stays, and a message says so.
Fixed: References: Fill in from Crossref keeps what you type in a box while the lookup is running. If you change the DOI meanwhile, nothing is filled in and a message says so.
Fixed: Check Figure for Journal: Fix, Select and Export for Journal use the drawing as it is now, not as it was when it was last checked. If the problem is no longer where it was found, or the figure can't be checked, Fix changes nothing and says so.
Fixed: Selection Pane: dropping a dragged row after another slide has come up, or after the order was changed from the keyboard during the drag, no longer reorders anything.
Fixed: Find Structure in Files: a result you select while the search is still running stays selected when it ends.
Fixed: Spreadsheet: text typed in the structure column of a row with no structure, such as "pending", is written to an SD file as a data item. It used to be left out. A note alone in its row under the table, after an empty row, is still left out.
Fixed: Customize Ribbon: up to 60 commands added to one of the ribbon's built-in groups are kept at the next start; past 30 they were lost. When a group is full, a command dragged to it stays where it was, and a message says so.
Fixed: Compound Library: importing an SD file no longer gives a compound its own long ID as its name when the ID is also the record's title.
Fixed: Print (Windows app): a page range with a comma left out, such as "1 2", is refused with a message. It used to be read as page 12.
Fixed: Guides: a tick spacing smaller or larger than a file can keep is set to the nearest one it can, and the box shows it. It used to go back to the usual spacing when the file was opened again.
Fixed: Format Picture: cropping to the whole picture's proportions keeps the exact shape of a very wide or very tall picture.
Fixed: Templates: pictures of templates show bold, dashed and other styled double bonds, and bold triple bonds, with all their lines.
Fixed: Peptides: a FASTA record whose lines are all capitals is always read as one-letter codes, so short lines such as ALA and GLY are no longer read as three-letter codes.
Fixed: Library Location: if this setting is damaged, the message now has a Forget This Setting button, so you can use the library on this computer or choose its folder again. No library file is deleted. If the library is already open from a folder, the setting names that folder again.
Fixed: Library: a message that a library file or setting could not be read gives the reason without the app's internal name for it.
Fixed: Desktop app: when the app restarts after an update, SI projects open behind the tab showing, like the other tabs, instead of each coming to the front.
Fixed: Open Workspace: files open behind the tab showing, and only the tab the workspace was last showing comes to the front.
Fixed: Open Workspace: a tab you close while the workspace's other files are still opening is no longer shown again afterward, with what you then drew in it left out of the question about unsaved changes.
Under the hood: Import Structures from PDF lets go of the page pictures it made when a later page can't be read.
Under the hood: importing many SD records of one compound, saving a very large template and growing a very large crystal structure do less repeated work.
