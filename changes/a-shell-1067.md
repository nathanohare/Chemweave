Fixed: Print: for a drawing with more than 10,000 pages to print, the Print screen says that only the first 10,000 are printed, instead of leaving the rest out silently.
Fixed: Desktop app: following a link to a file on a mapped network drive (Z:), or through a folder link or junction that leads to a network share, asks first, as a link straight to the share does.
Fixed: Desktop app: a workspace opened from a link also asks before reading files it lists on a mapped network drive or through a link to a network share.
Fixed: Workspaces: when some of the files a workspace lists were not opened (No to files on another computer, not found, not readable, or damaged and opened as a recovered copy), Save Workspace asks where to save and offers another name, instead of writing the workspace again without those files.
Fixed: Files: Reload on a file changed on disk no longer replaces a tab while that tab is being saved, its Save As window open included; it says the tab is being saved.
Fixed: Versions and Recovery: restoring a version no longer replaces a tab while that tab is being saved; it says the tab is being saved.
Fixed: Assistant: a proposed structure's card says before Accept which parts of its CXSMILES (link nodes, polymer brackets) the drawing will leave out, where Accept draws it.
Fixed: Assistant: a proposed structure with a query bond, such as an any-bond (~), says the bond was drawn as a single bond, as pasting one does.
Fixed: Copy and paste: a reaction SMILES with a query bond, such as an any-bond (~), says the bond was drawn as a single bond, as pasting one structure does.
Fixed: Smart Scheme, Energy Diagram and Diagram: a SMILES with a query bond, such as an any-bond (~), pasted into a species box or pasted or typed as a structure, says the bond was drawn as a single bond.
Fixed: Command line, MCP server and Convert Files: a SMILES with a query bond, such as an any-bond (~), says the bond was drawn as a single bond; so do the command line's and MCP server's Newman projections and torsion charts.
Fixed: Copy and paste, command line, MCP server and Convert Files: a * in a CXSMILES is drawn as R, as in a plain SMILES, instead of as the text “NOT [H]”.
Fixed: Copy and paste: a reaction CXSMILES with atom labels or coordinates says so in those words, instead of listing pieces of them as fields left out.
Fixed: Copy and paste: an atom label with “LN:”, “LO:” or “Sg:” in its text is no longer reported as a link node, ligand order or S-group left out of a CXSMILES.
Fixed: Windows app: a drawing copied for Word and PowerPoint as an object pastes as its SMILES into the text box of a comment on a spreadsheet cell or in an SI Project.
Fixed: Windows app: a drawing copied for Word and PowerPoint as an object pastes as its SMILES into the selected cell of the chart pane, instead of into the page behind it.
Fixed: Desktop app: logs written beside the error log while it couldn't be read are added to it and taken away once it can be, instead of piling up.
Under the hood: logs kept beside the error log that can't be read themselves are kept to the newest five; in a browser, one another tab may still be writing is left alone.
Under the hood: the desktop app's tests no longer give an unused import warning on Windows.
