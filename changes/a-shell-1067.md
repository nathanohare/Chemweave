Fixed: Print: a drawing with more than 10,000 pages to print says that only the first 10,000 are printed, instead of leaving the rest out silently.
Fixed: Desktop app: following a link to a file on a mapped network drive (Z:), or through a folder link or junction that leads to a network share, asks first, as a link straight to the share does.
Fixed: Desktop app: a workspace opened from a link also asks before reading files it lists on a mapped network drive or through a link to a network share.
Fixed: Workspaces: after No to opening a workspace's files on another computer, Save Workspace asks where to save instead of writing the workspace again without those files.
Fixed: Files: Reload on a file changed on disk no longer replaces a tab while that tab is being saved; it says the tab is being saved.
Fixed: Assistant: a proposed structure's card says before Accept which parts of its CXSMILES (link nodes, polymer brackets) the drawing will leave out.
Fixed: Assistant: a proposed structure with a query bond, such as an any-bond (~), says the bond was drawn as a single bond, as pasting one does.
Fixed: Copy and paste: a reaction SMILES with a query bond, such as an any-bond (~), says the bond was drawn as a single bond, as pasting one structure does.
Fixed: Copy and paste: an atom label with “LN:”, “LO:” or “Sg:” in its text is no longer reported as a link node, ligand order or S-group left out of a CXSMILES.
Fixed: Windows app: a drawing copied for Word and PowerPoint as an object pastes as its SMILES into the text box of a comment on a spreadsheet cell or in an SI Project.
Fixed: Windows app: a drawing copied for Word and PowerPoint as an object pastes as its SMILES into the selected cell of the chart pane, instead of into the page behind it.
Fixed: Desktop app: logs written beside the error log while it couldn't be read are added to it and taken away once it can be, instead of piling up.
Under the hood: the desktop app's tests no longer give an unused import warning on Windows.
