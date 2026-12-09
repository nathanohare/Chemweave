Fixed: Ribbon: the arrow keys move through the Themes, Style Set, Watermark and Cover Page galleries as a grid of tiles, left and right included, as in Office.
Fixed: Ribbon: a menu command copied into a custom group is no longer stuck greyed out when the button it was copied from was unavailable at the time; it says why when it can't run.
Fixed: Quick Access Toolbar: commands added past the 40th are kept after a restart (the bar now holds up to 200).
Fixed: Quick Access Toolbar: a command shown as text keeps an "&" or "<" in its name, as in "Find & Replace".
Fixed: Ribbon: Import in Customize the Ribbon takes a layout exported with nothing changed and puts the ribbon back as it comes, instead of saying the file has no valid layout.
Fixed: Ribbon: a hand-edited ribbon layout with a command name ending in a backslash or holding a quote no longer stops the layout from being applied.
Fixed: Toolboxes: a built-in fly-out emptied on purpose in Customize Toolboxes stays empty after a restart instead of coming back with its usual tools.
Fixed: Document: Delete in the Styles pane turns off when the pane has no document text to show, so it can't remove a style that is no longer listed.
Fixed: Tracing: two pictures that end alike are no longer shown with each other's tracing.
Fixed: Check Accessibility: text on a shape filled in its outline color, or on a faded (partly transparent) fill, is checked against the color that shows, in drawings and slides.
Fixed: Check Accessibility: in a document, text with no color of its own is checked on a dark highlight or page, and faint text after a line break is listed under the paragraph it is in.
Fixed: Format Favorites: two favorites whose names differ only past 60 characters are no longer kept as two of the same name, and a shape filled in its outline color gives that fill to cells.
Fixed: Send Feedback: a title made from details with an emoji near the 60th character no longer stops the report from opening on GitHub, and an iPhone or iPad is reported as iOS rather than macOS.
Fixed: Settings: an empty settings file is restored from its backup, with a note saying so, instead of the defaults being used.
Fixed: Settings: Import Settings keeps the AI model linked on this computer (its service, address, model and Local only), so a settings file can't send a saved key to another address; the Assistant's look still comes from the file.
Fixed: Check NMR Data: an imported impurity table with a column per solvent gives no peaks for a solvent it has no column for, instead of every solvent's shifts.
Fixed: Desktop: a request carrying an API key (Zotero) follows a redirect only to the same host and port over https, never to plain http or another port.
Fixed: Command line: a SMILES file or structure description says when a quadruple bond was read as a single bond.
Fixed: Assistant: a structure proposed as a CXSMILES (a SMILES with extras between bars, such as stereo groups) is offered to accept instead of being dropped.
Fixed: AI Model: in a browser, a key saved before its address was recorded is tied to the address in the settings when they load, so it is never sent to an address set later.
Fixed: Command line: converting several files into one output folder named two ways (through a link) no longer writes two results to the same file.
Fixed: AI Model: in a browser, Remember the Key no longer loses the key when the browser refuses to store it; it says so and keeps the key where it was.
Fixed: Command line: paging through a big SD or SMILES file with the MCP server splits the file once instead of again for every page.
Fixed: Knowledge Base: Copy Table, and Copy Table on the SI crystal structure page and in the Crystal Structure window, no longer say the table was copied when the clipboard couldn't be used.
Fixed: References: Add by PubMed ID's message when PubMed can't be reached ends the reason with a period before "Are you online?", and says "PubMed ID" as the window does.
