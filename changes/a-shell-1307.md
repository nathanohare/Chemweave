Fixed: Files: Restore Version on a workbook saved here as .csv first keeps a version with everything in it (formatting, formulas, other sheets), instead of skipping it because the .csv on disk was a version already.
Fixed: Files: Restore Version first keeps a version of what the tab has when its file on disk was changed or replaced since it was opened or saved.
Fixed: Files: a file whose time and size couldn't be read as it was opened or reloaded is marked, so the first Save asks before writing over it.
Fixed: Library: a save that finds, on its last try, a library written by a newer version of Chemweave leaves that file alone and says so, instead of replacing it.
Fixed: Library: a save made while another computer keeps writing the same library file merges what its last read found before it writes, instead of leaving those entries out.
Fixed: Library: Sync with Zotero brings the same changes again next time when the library with them couldn't be kept, because a newer Chemweave's library took its place just after the save.
Fixed: Library: a Library Location that couldn't be changed, or couldn't be kept for the next start, is no longer taken as done: the choice is kept only after the library has moved, and a choice that can't be kept is said.
Fixed: Desktop app: when an update fails after a damaged list of tabs was set aside, the next start says where the list is, also if the note about it couldn't be written at the time.
Fixed: Customize the Ribbon: the ▾ on a copy of a button in a custom group opens its options instead of running the command.
Fixed: Customize the Ribbon: the menus of Smart Scheme, Shape Fill, Section, Zotero, Check Figure for Journal and Check Accessibility open under the button's copy in a custom group when it was the one pressed.
Fixed: Spreadsheet: menus such as Insert Cells and Delete Cells open under a button's copy in a custom group when the ribbon's own button is on a tab that isn't showing.
Fixed: Customize the Ribbon: copies of the Align and Distribute buttons show the layout preview on hover, and right-clicking a copy offers to add its command to the Quick Access Toolbar; a copy's tip changes with the way chosen in its menu, as the button's own does.
Fixed: Canvas: Delete and Backspace pressed in a pop-up over the page, such as Shape Styles, Insert ▸ Shapes or a color palette, no longer delete what is selected in the drawing.
Fixed: Canvas: Delete no longer reaches the drawing from a ribbon list opened with every button in it grayed out.
Fixed: Slides: a click outside a window while a ribbon list, a Smart Scheme format pop-up or a diagram's settings is open closes only that, not the window too.
Fixed: Slides: Esc closes the References box also while a tip is left showing in another window.
Fixed: Import Structures: an AI model's answer that isn't quite JSON is read past a mention of "smiles" with no value and past a first try broken off, and its \/ and \u escapes are read.
Fixed: Import Structures: CD2Cl2 read from a picture as "CD,Cl," gets both its subscripts back, as does CH2Cl2 in closed brackets or before a slash ("CH,Cl,/MeOH"); CD3OD, CD3CN, (CD3)2SO, CDCl3 and CHCl3 read the same way get their 3.
Fixed: Canvas: a Newman or sawhorse projection writes the isotopes in its groups (D, CDO, CO2D, N(CD3)2, ¹³CH3, C¹⁸OOH, ¹H) instead of the plain group's name, or R* for a labeled group too long to write; a sawhorse keeps each one on its own atom, so its formula and mass are right. On the left, a label ending in R* (OR* typed by hand too) is turned round as OR is: R*O, the bond at the O.
Fixed: CDXML files: opening a file no longer gives a label typed later the group of one in the file when that label is a formula with an R in it (NR over an azide) or its group has isotopes the label doesn't show; and the mass number of a labeled atom written with D or T on it (¹⁸OD, ¹⁵ND2) is kept on the O or N.
Fixed: Canvas: Check Accessibility no longer lists structures in a hidden figure, which Go To then selected unseen.
Fixed: Assistant: turning on Local Only, or turning the Assistant off, while a question is being prepared stops the question, which goes back in the box.
Fixed: Assistant: an assistant's change still waiting its turn in an SI project is not made once Live Link is turned off, the assistant is no longer allowed, or its request has waited too long.
Fixed: Desktop app: a dropped picture that is slow to read is no longer placed in another tab brought to the front meanwhile; Chemweave says to drop it again.
Fixed: Spreadsheet: Round-Trip Check no longer lists a workbook's undo history and change counters as differences.
Under the hood: One way to find a command's ribbon button, copies in groups of your own included, instead of a lookup at each place a menu opens.
Under the hood: Esc on the File page counts only the page's own tips and menus. A typed correction in Import Structures that can't be shown leaves no earlier reading behind it.
Under the hood: New tests for a compound's tag with quotes through an SD file and for an SI recovery copy that can't be read; two timing tests no longer fail when the runner stalls for a moment.
