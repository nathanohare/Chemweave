Fixed: Ribbon: the arrow keys move through the Themes, Style Set, Watermark and Cover Page galleries as a grid of tiles, left and right included, as in Office.
Fixed: Ribbon: a menu command copied into a custom group is no longer stuck grayed out when the button it was copied from was unavailable at the time; when it can't run, it says why, or that it isn't available here.
Fixed: Quick Access Toolbar: commands added past the 40th are kept after a restart (the bar now holds up to 200, and says when it is full).
Fixed: Quick Access Toolbar: a command shown as text keeps an "&" or "<" in its name, as in "Find & Replace", as do a button's sign in Customize the Ribbon and Search Commands and a formula in a label's tool tip.
Fixed: Ribbon: Import in Customize the Ribbon takes a layout exported with nothing changed and puts the ribbon back as it comes, instead of saying the file has no valid layout.
Fixed: Ribbon: a hand-edited ribbon layout with a command name ending in a backslash or holding a quote no longer stops the layout from being applied or the command's buttons from being found.
Fixed: Toolboxes: a built-in fly-out emptied on purpose in Customize Toolboxes stays empty after a restart instead of coming back with its usual tools.
Fixed: Document: Delete in the Styles pane turns off when the pane has no document text to show, so it can't remove a style that is no longer listed.
Fixed: Tracing: two pictures that end alike are no longer shown with each other's tracing, and showing them by turns no longer traces them again each time.
Fixed: Check Accessibility: text on a shape filled in its outline color, or on a faded (partly transparent) fill, is checked against the color that shows, in drawings and slides; for text in a faded shape, only what is stacked below it counts.
Fixed: Check Accessibility: in a document, text with no color of its own is checked on a dark highlight or page color, and faint text after a line break is listed under the paragraph it is in.
Fixed: Format Favorites: a name is kept to the 60 characters the settings keep, so it is the same after a restart; two whose names differ only past that are both kept (the second as "name 2"), and a shape filled in its outline color gives that fill to cells.
Fixed: Send Feedback: a title or details with half of an emoji in them, or cut near an emoji, no longer stop the report from opening on GitHub or in email, and an iPhone or iPad is reported as iOS rather than macOS.
Fixed: Settings: an empty settings file is restored from its backup, with a note saying so, instead of the defaults being used.
Fixed: Settings: Import Settings keeps this computer's AI settings (the model linked, its address, Local only, whether the Assistant is on and whether the whole document starts ticked to send), so a settings file can't send a saved key elsewhere or switch the Assistant on; only the Assistant's look comes from the file.
Fixed: Check NMR Data: an imported impurity table with a column per solvent gives no peaks for a solvent it has no column for, instead of every solvent's shifts, and a column named by a solvent's plain name or formula, such as DMSO or (CD3)2SO, is read as that solvent's.
Fixed: Desktop app: a request carrying an API key (Zotero) follows a redirect only to the same host and port over https, never to plain http or another port.
Fixed: Command line: a SMILES file or structure description says when a quadruple bond was written as a single bond in the SMILES.
Fixed: Assistant: a structure proposed as a CXSMILES (a SMILES with extras between bars, such as stereo groups) is offered to accept instead of being dropped; one with markup or quotes between the bars still isn't.
Fixed: AI Model: in a browser, a key saved before its address was recorded is tied to the address in the settings when they load, so it is never sent to an address set later, and a key for Other with no address known isn't shown as remembered.
Fixed: Command line: converting several files into one output folder named two ways (through a link, or in other letter case on Windows and Mac) no longer writes two results to the same file.
Fixed: AI Model: in a browser, saving or remembering the key no longer loses it when the browser refuses to store it or can't read the keys saved; it says so, as it does when a copy it should remove is left.
Fixed: Command line: paging through a big SD or SMILES file with the MCP server splits the file once instead of again for every page, and reads it once while it is unchanged.
Fixed: Copy and paste: Copy Table in the Knowledge Base, on the SI crystal structure page and in the Crystal Structure window, and text or a structure the Assistant copies, no longer say they were copied when the clipboard couldn't be used.
Fixed: References: Add by PubMed ID's message when PubMed can't be reached ends the reason with a period before "Are you online?", and says "PubMed ID" as the window does.
