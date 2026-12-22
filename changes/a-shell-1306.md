Fixed: Desktop app: when Chemweave stopped partway through an update, after copying tabs but before writing its list of them, the next start sets those copies aside in a folder and says where, instead of deleting them.
Fixed: Desktop app: an update names a tab as not kept when the tab is still being changed after the last copy of it was made.
Fixed: Panes: a pane docked at the side of the window (Font, Charts, Analysis and the others) ends above the status bar instead of covering its end, and docked or not it follows the bar when Read Mode hides it or brings it back.
Fixed: Panes: the Assistant as a window, the predicted spectrum, the User Guide, an energy diagram's settings, Compare with Original, Symbol, the spreadsheet's tool windows, the periodic table, the Ligand Library and the Knowledge Base end above the status bar.
Fixed: Lab Calculator: stays where it opened when the window is resized, instead of moving.
Fixed: Insert ▸ Symbol: Up and Down go to the symbol straight above or below, whatever the window's width.
Fixed: Help: What's New and the update offer no longer overlap when an install fails, and both sit above the status bar.
Fixed: SI Project: the limit on what Undo keeps in memory also counts the Redo steps held in case the last change is taken back.
Fixed: Undo: the names of several steps (animations, canvas background and show options, Keep Ink, a canceled Goal Seek) are in Title Case, as commands are.
Fixed: Web version: in a browser that doesn't know the :modal selector, a drop-down opened from a window shows in the window instead of under it.
Fixed: Copy and paste: after a drawing's copy was refused by the browser, Ctrl+V in a window's text box leaves the box as it is and says why, instead of pasting older text still on the clipboard.
Fixed: Insert ▸ Diagram: moving an item in or out a level drops the spaces at the ends of its name, as typing the name does, also when it has formatting.
Fixed: Ribbon: the Commands list closes when the File page opens, and the Symbol and Spacing drop-downs close when the ribbon is collapsed.
Fixed: Library: Find Structure in Files names files that need a password first among those it couldn't read, so they are seen when many others failed.
Fixed: Compound Library: compounds are no longer noted from a drawing changed while its file was being written; the next save or AutoSave notes them.
Fixed: Assistant: the "Will send" list is read again when you click in the question box, so it shows what is selected now.
Fixed: Assistant: an item you left out of the "Will send" list stays left out for its tab while you go to other tabs and back. When the page can't be read, the list stays and the question isn't sent without it.
Fixed: Canvas: a pinch or pan goes on from the new view when a zoom command changes the view meanwhile, and text being typed then is measured at the new zoom.
Fixed: Document: a document linked to an SI project notices a changed section text, table, picture or spectrum PDF in the project's folder, not only changed structures and data.
Fixed: Document: Update from SI reads an SI project again when it could not be read the time before, such as from a cloud folder that was offline.
Fixed: Import Structures: closing the structure reader while it is starting leaves nothing running, and what was waiting for it is told.
Fixed: Newman Projection: xTB calculations for a method or bond you have left start no more conformers or angles, and going back to the method works them all out.
Fixed: Spreadsheet: cells pasted from another window are checked first. A structure that can't be read is left out with a message, instead of going into the sheet damaged.
Fixed: Settings: the sample butane chart for Newman and Torsion passes through the energies written on it.
Fixed: Assistant: the whole document's text is no longer cut at 20,000 characters without a word; past 100,000 it is cut and the list says so.
Under the hood: Whether the file opened was a recovered copy is kept for each file, so two opened at once can't mix it up.
Under the hood: A timer in an SI Project test no longer fires after the test file has ended. One shared check says whether a window is modal. The Hotkeys check script finds its row again.
